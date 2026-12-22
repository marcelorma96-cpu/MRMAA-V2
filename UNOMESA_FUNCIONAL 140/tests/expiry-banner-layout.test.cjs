const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');

async function buildFixture() {
  const ts = require('typescript');
  const source = fs.readFileSync(path.join(root, 'components/home-entry.tsx'), 'utf8');
  const ast = ts.createSourceFile('home-entry.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const functions = ['reserveExpiryBannerSpace', 'ExpiryBanner'].map(name => {
    const declaration = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name);
    assert.ok(declaration, name);
    return declaration.getText(ast);
  });
  const script = await require('esbuild').build({
    stdin: {resolveDir:root, loader:'tsx', contents:`
      import React, {useEffect, useState} from 'react';
      import {createRoot} from 'react-dom/client';
      import {isAppMode} from '@/lib/app-mode';
      const useAppPreferences=()=>({language:'es'});
      ${functions.join('\n')}
      const root=createRoot(document.getElementById('root'));
      window.renderNotice=visible=>root.render(<>
        {visible && <ExpiryBanner endsAt={new Date(Date.now()+3600000).toISOString()} canManage={true} onManage={()=>{}}/>}
        <div className="shell dashboardRefined dashboardFrame mobileAppFrame compactMenuFrame">
          <main className="workspace"><header><h1>Reservaciones</h1></header>
            <div className="floorPlan floorTouchMode" style={{display:"none"}}><div className="touchFloorHeader">Plano</div></div>
          </main>
        </div>
      </>);
      window.renderNotice(true);
    `},
    absWorkingDir:root, bundle:true, write:false, jsx:'automatic', define:{'process.env.NODE_ENV':'"production"'},
  });
  const imports = fs.readFileSync(path.join(root,'app/layout.tsx'),'utf8').matchAll(/import "\.\/(.+?\.css)";/g);
  return {
    js:script.outputFiles[0].text,
    css:[...imports].map(([,name])=>fs.readFileSync(path.join(root,'app',name),'utf8')).join('\n'),
  };
}

test('renewal notice stays below system controls and reserves its current height on phone and tablet', async t => {
  const playwright = require('playwright');
  const executablePath=process.env.UNOMESA_BROWSER_EXECUTABLE || playwright.chromium.executablePath();
  if (!fs.existsSync(executablePath)) return t.skip('Chromium is unavailable');
  const browser=await playwright.chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage']});
  t.after(()=>browser.close());
  const fixture=await buildFixture();
  const page=await browser.newPage({viewport:{width:402,height:874}, isMobile:true, hasTouch:true});
  const device=await page.context().newCDPSession(page);
  await device.send('Emulation.setSafeAreaInsetsOverride',{insets:{top:59,left:0,right:0,bottom:34}});
  await page.setContent('<html data-unomesa-app="true"><head><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"></head><body><div id="root"></div></body></html>');
  await page.addStyleTag({content:fixture.css});
  await page.addScriptTag({content:fixture.js});
  async function check(top) {
    await page.waitForFunction(top=>{
      const banner=document.querySelector('.trialBanner');
      return banner && getComputedStyle(document.documentElement).getPropertyValue('--app-notice-height') === banner.offsetHeight+'px' &&
        banner.getBoundingClientRect().top===top;
    },top);
    const geometry=await page.evaluate(()=>{
      const bounds=selector=>document.querySelector(selector).getBoundingClientRect();
      const map=document.querySelector('.floorTouchMode');
      map.style.display='flex';
      const mapHeadingTop=bounds('.touchFloorHeader').top;
      map.style.display='none';
      return {
        bottom:bounds('.trialBanner').bottom,
        textTop:bounds('.trialBanner strong').top,
        actionHeight:bounds('.trialBanner button').height,
        headingTop:bounds('.workspace > header').top,
        mapHeadingTop,
        height:bounds('.trialBanner').height,
      };
    });
    assert.ok(geometry.textTop>=top, 'title clears status bar');
    assert.ok(geometry.actionHeight>=44, 'manage button remains tappable');
    for(const heading of [geometry.headingTop,geometry.mapHeadingTop]) {
      assert.ok(heading>=geometry.bottom && heading<geometry.bottom+40, 'list and map each reserve the inset once');
    }
    return geometry.height;
  }
  const portraitHeight=await check(59);
  await page.setViewportSize({width:1024,height:768});
  await device.send('Emulation.setSafeAreaInsetsOverride',{insets:{top:24,left:0,right:0,bottom:20}});
  const tabletHeight=await check(24);
  assert.ok(portraitHeight>tabletHeight, 'banner reflows and updates its reserved height');
  await page.setViewportSize({width:320,height:650});
  await device.send('Emulation.setSafeAreaInsetsOverride',{insets:{top:0,left:0,right:0,bottom:0}});
  await page.addStyleTag({content:'.trialBanner :is(strong, small, button) {font-size:20px}'});
  assert.ok(await check(0)>portraitHeight, 'large text fits on a narrow screen without a notch');
  await page.evaluate(()=>window.renderNotice(false));
  await page.waitForFunction(()=>!document.querySelector('.trialBanner') && !document.documentElement.style.getPropertyValue('--app-notice-height'));
  assert.ok(await page.locator('.workspace > header').evaluate(el=>el.getBoundingClientRect().top<70), 'notice leaves no gap after dismissal');
});
