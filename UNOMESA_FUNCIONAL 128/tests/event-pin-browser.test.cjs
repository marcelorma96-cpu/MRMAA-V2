// Run against the shipped React components and CSS with a delayed, local-only database adapter.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

test('PIN forms preserve position and require the combined permissions in desktop and mobile layouts', async t => {
  if (process.env.UNOMESA_RUN_BROWSER_TESTS !== '1') return t.skip('Opt in to Chromium verification');
  const {chromium} = require('playwright');
  const root = path.resolve(__dirname,'..');
  const build = await require('esbuild').build({
    absWorkingDir:root, bundle:true, write:false, outdir:'out', platform:'browser', jsx:'automatic',
    entryNames:'pin', logLevel:'silent', define:{'process.env.NODE_ENV':'"production"'},
    plugins:[{name:'test-db',setup(b) {
      b.onResolve({filter:/^@\/lib\/supabase$/},()=>({path:'db',namespace:'mock'}));
      b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:'export const supabase={rpc:(...args)=>window.mockRPC(...args)};'}));
    }}],
    stdin:{sourcefile:'pin.tsx',resolveDir:root,loader:'tsx',contents:`
      import {createRoot} from 'react-dom/client';
      import {useState} from 'react';
      import {ReservationPinSettings} from './components/reservation-pin-settings';
      import {ReservationDeletionDialog} from './components/reservation-deletion-dialog';
      import {useEventNamePin} from './components/event-name-pin';
      import './app/globals.css';import './app/mobile.css';import './app/app-polish.css';import './app/app-refinements.css';
      import './app/workspace-design.css';import './app/surface-motion.css';
      function Fixture(){
        const [del,setDel]=useState(false), pin=useEventNamePin('shop',false);
        return <><div style={{height:1200}}/><ReservationPinSettings restaurantId="shop" en={false}/>
          <button onClick={()=>setDel(true)}>Abrir eliminación</button>
          {del && <ReservationDeletionDialog restaurantId="shop" en={false} ids={['r']} description="Prueba" busy={false} error="" onClose={()=>setDel(false)} onConfirm={()=>setDel(false)}/>}
          <button onClick={()=>pin.authorize({entity:'v2_reservations',id:'r',before:{event_date:'2026-12-08',deposit:0},
            after:{event_date:'2026-12-10',deposit:25}}).then(result=>window.approved=result.approved)}>Editar evento</button>
          {pin.dialog}<div style={{height:1200}}/></>;
      }
      createRoot(document.querySelector('#app')).render(<Fixture/>);`}
  });
  const js=build.outputFiles.find(f=>f.path.endsWith('.js')).text;
  const css=build.outputFiles.find(f=>f.path.endsWith('.css')).text;
  const browser=await chromium.launch({executablePath:process.env.UNOMESA_BROWSER_EXECUTABLE||chromium.executablePath(),args:['--no-sandbox']});
  t.after(()=>browser.close());
  for (const mobile of [false,true]) await t.test(mobile?'mobile':'desktop',async()=>{
    const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:800},isMobile:mobile});
    try {
      const errors=[];page.on('pageerror',e=>errors.push(String(e)));
      await page.setContent('<html lang="es"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="app"></div></body></html>');
      await page.evaluate(mobile=>{
        if(mobile)document.documentElement.dataset.unomesaApp='true';
        let people=[{id:'a',name:'Ana',digits:4,admin:true,edit_rights:['client','date','deposit']}];
        window.mockRPC=(rpc,args)=>{
          if(rpc==='v2_reservation_pin_prompt')return {abortSignal:()=>new Promise(resolve=>window.finishPrompt=()=>resolve({data:{enabled:true,signers:people,deposit:0,count:1}}))};
          let data;
          if(rpc.endsWith('_options'))data={enabled:true,signers:[...people]};
          if(rpc==='v2_save_person_pin_permissions'){
            people.push({id:'g',name:args.p_name,admin:false,digits:4,edit_rights:args.p_edit_rights});data='ok';
            window.saved=args.p_edit_rights;
          }
          if(rpc==='v2_authorize_event_edit')data={code:'ok'};
          const promise=Promise.resolve({data,error:null});promise.abortSignal=()=>promise;return promise;
        };
      },mobile);
      await page.addStyleTag({content:css});await page.addScriptTag({content:js});
      await page.getByRole('button',{name:'Configurar PIN'}).click();
      const add=page.getByRole('button',{name:'Agregar persona'});
      await add.scrollIntoViewIfNeeded();
      const y=await page.evaluate(()=>scrollY);
      await add.click();
      const dialog=page.getByRole('dialog');
      const dialogY=async()=> (await dialog.boundingBox()).y;
      const opening=await dialogY();
      await dialog.getByLabel('Nombre de la persona').fill('Luz');
      await dialog.getByLabel('Cambiar cliente o nombre').uncheck();
      await dialog.getByLabel('Cambiar fecha del evento').check();
      await dialog.getByLabel('PIN personal de 4 dígitos').fill('0024');
      await dialog.getByLabel('Confirmar PIN').fill('0024');
      assert.ok(Math.abs(await dialogY()-opening)<=1);
      await dialog.getByRole('button',{name:'Guardar PIN'}).click();
      await page.getByText('Luz',{exact:true}).waitFor();
      assert.deepEqual(await page.evaluate(()=>window.saved),['date']);
      assert.ok(Math.abs(await page.evaluate(()=>scrollY)-y)<=1,'scroll after adding employee');
      await page.getByRole('button',{name:'Abrir eliminación'}).click();
      const checking=await dialogY();
      const reason=dialog.getByLabel('Motivo de la eliminación');
      const reasonY=(await reason.boundingBox()).y;
      await page.waitForFunction(()=>typeof window.finishPrompt==='function');
      await page.evaluate(()=>window.finishPrompt());
      await dialog.getByLabel('Persona que autoriza').waitFor();
      assert.ok(Math.abs(await dialogY()-checking)<=1);
      assert.ok(Math.abs((await reason.boundingBox()).y-reasonY)<=1,'reason stays put after server response');
      await dialog.getByRole('button',{name:'Cancelar'}).click();
      await page.getByRole('button',{name:'Editar evento'}).click();
      const who=dialog.getByLabel('Persona que autoriza');
      assert.deepEqual(await who.locator('option').allTextContents(),['Seleccionar persona','Ana']);
      await who.selectOption('a');
      await dialog.getByLabel('PIN de 4 dígitos').fill('1224');
      await dialog.getByRole('button',{name:'Autorizar cambios'}).click();
      await page.waitForFunction(()=>window.approved===true);
      assert.deepEqual(errors,[]);
    } finally {await page.close();}
  });
});
