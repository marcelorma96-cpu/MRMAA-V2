const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');

test('the subscription back button clears system controls and responds to touch after rotation', async t => {
  if (process.env.UNOMESA_RUN_BROWSER_TESTS !== '1') return t.skip('Enable the opt-in browser suite');
  const {chromium} = require('playwright');
  const executablePath = process.env.UNOMESA_BROWSER_EXECUTABLE || chromium.executablePath();
  if (!fs.existsSync(executablePath)) return t.skip('Chromium is unavailable');
  const browser = await chromium.launch({executablePath, args:['--no-sandbox','--disable-dev-shm-usage']});
  t.after(() => browser.close());
  const page = await browser.newPage({isMobile:true, hasTouch:true});
  const cdp = await page.context().newCDPSession(page);
  const layout = fs.readFileSync(path.join(root,'app/layout.tsx'),'utf8');
  const css = [...layout.matchAll(/import "\.\/(.+?\.css)";/g)].map(([,file]) =>
    fs.readFileSync(path.join(root,'app',file),'utf8')).join('\n');
  await page.setContent(`<html data-unomesa-app="true" data-unomesa-native-launch="true">
    <head><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"></head>
    <body><main class="billingPage"><button class="secondary" type="button">← Volver a UnoMesa</button>
    <section class="billingPanel"><h1>Tu suscripción</h1></section></main></body></html>`);
  await page.addStyleTag({content:css});
  await page.evaluate(() => document.querySelector('button').addEventListener('click', () => {
    document.title = 'Volver';
  }));
  const back = page.getByRole('button',{name:'Volver a UnoMesa'});
  async function check(width,height,top,left,right,bottom,physicalTop = top) {
    await page.setViewportSize({width,height});
    await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets:{top,left,right,bottom}});
    const overlay = await page.addStyleTag({content:`body::after {content:'';position:fixed;inset:0 0 auto;height:${physicalTop}px;z-index:9999;pointer-events:auto;}`});
    const box = await back.boundingBox();
    assert.ok(box.y >= physicalTop && box.x >= left && box.x + box.width <= width - right,
      `button lies in the usable viewport at ${width}x${height}: ${JSON.stringify(box)}`);
    assert.ok(box.height >= 44, 'back button has a full touch target');
    await page.evaluate(() => {document.title = '';});
    await back.tap({timeout:1500, position:{x:5,y:5}});
    assert.equal(await page.title(),'Volver');
    await overlay.evaluate(el => el.remove());
    return page.locator('.billingPage').evaluate(el => parseFloat(getComputedStyle(el).paddingTop));
  }
  await check(402,874,59,0,0,34);
  await check(874,402,0,59,59,21);
  await check(1024,768,24,0,0,20);
  await check(402,874,0,0,0,0,59);
  await page.evaluate(() => {
    delete document.documentElement.dataset.unomesaNativeLaunch;
    delete document.documentElement.dataset.unomesaApp;
  });
  assert.equal(await check(402,874,0,0,0,0),16,'a regular mobile browser keeps its padding');
  assert.equal(await check(1200,800,0,0,0,0),28,'desktop keeps its padding');
});
