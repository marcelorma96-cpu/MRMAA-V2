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
      b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:'export const supabase={auth:{getSession:async()=>({data:{session:{access_token:"local"}}}),getUser:async()=>({data:{user:{id:"me"}}})},rpc:(...args)=>window.mockRPC(...args)};'}));
    }}],
    stdin:{sourcefile:'pin.tsx',resolveDir:root,loader:'tsx',contents:`
      import {createRoot} from 'react-dom/client';
      import {useState} from 'react';
      import {SettingsNavigation} from './components/settings-navigation';
      import {UsersModule} from './components/users-module';
      import {AppPreferencesContext} from './components/app-preferences';
      import {ReservationDeletionDialog} from './components/reservation-deletion-dialog';
      import {useEventNamePin} from './components/event-name-pin';
      import './app/globals.css';import './app/mobile.css';import './app/app-context.css';import './app/app-polish.css';import './app/app-refinements.css';
      import './app/workspace-design.css';import './app/surface-motion.css';import './app/settings-navigation.css';
      function Fixture(){
        const [del,setDel]=useState(false), pin=useEventNamePin('shop',false);
        const [tab,setTab]=useState('general');
        return <><div className={document.documentElement.dataset.unomesaApp?"dashboardFrame mobileAppFrame":"dashboardFrame"}><main className="workspace"><div className="settingsLayout">
          <SettingsNavigation language="es" tabs={["general","publica","reservaciones","cotizaciones","horarios","usuarios","verificación en dos pasos","seguridad","cuenta","suscripción","soporte"]} active={tab}
            onBack={()=>true} onSelect={key=>{setTab(key);return true}}>
            {tab==="usuarios" ? <AppPreferencesContext.Provider value={{language:"es",t:v=>v}}><UsersModule restaurantId="shop"/></AppPreferencesContext.Provider> : <article data-testid="detail">{tab}</article>}
          </SettingsNavigation></div></main></div>
          <button onClick={()=>pin.openEditor("v2_quotes","q","Evento").then(ok=>window.opened=ok&&pin.tokenFor("v2_quotes","q"))}>Editar todo</button>
          <div style={{height:1200}}/>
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
  for (const width of [1280,390,360,320]) await t.test('viewport '+width,async()=>{
    const mobile=width<850;
    const page=await browser.newPage({viewport:mobile?{width,height:width===320?660:844}:{width,height:800},isMobile:mobile,userAgent:width===360?"UnoMesa-Android/1.0":width===390?"UnoMesa-iOS/1.0":"Browser"});
    try {
      const errors=[];page.on('pageerror',e=>errors.push(String(e)));
      await page.setContent('<html lang="es"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="app"></div></body></html>');
      await page.evaluate(mobile=>{
        if(mobile&&innerWidth!==320){document.documentElement.dataset.unomesaApp='true';document.documentElement.dataset.theme='dark';}
        window.fetch=async url=>({ok:true,json:async()=>url==='/api/users'?
          [{user_id:"me",name:"Principal",role:window.testRole||"administrador",status:"activo",email:"test@example.com"}]:
          {items:[],assigned_count:1,next:null,can_manage_branches:false}});
        let sections=["client","date","time","guests","deposit","delete_free","delete_paid"];
        let people=[{id:'a',name:'Ana',digits:4,admin:true,edit_rights:['client','date','deposit']}];
        window.mockRPC=(rpc,args)=>{
          if(rpc==='v2_reservation_pin_prompt')return {abortSignal:()=>new Promise(resolve=>window.finishPrompt=()=>resolve({data:{enabled:true,signers:people,deposit:0,count:1}}))};
          let data;
          if(rpc==='v2_excel_export_access')data=[{allowed:true,can_manage:true,team_enabled:true}];
          if(rpc==='v2_set_pin_section'){
            const k=args.p_section;
            if(k==='all')window.full=args.p_enabled;
            else sections=args.p_enabled?[...sections,k]:sections.filter(x=>x!==k);
            data='ok';
          }
          if(rpc.endsWith('_options'))data={enabled:true,protected_sections:sections,protect_form:!!window.full,signers:window.full?[...people,{id:'s',name:'Sofi',digits:4,edit_rights:['all']}]:[...people]};
          if(rpc==='v2_open_event_edit')data=args.p_pin==='1224'?{code:'ok',token:'editor'}:{code:'invalid_pin'};
          if(rpc==='v2_save_person_pin_permissions'){
            people.push({id:'g',name:args.p_name,admin:false,digits:4,edit_rights:args.p_edit_rights});data='ok';
            window.saved=args.p_edit_rights;
          }
          if(rpc==='v2_authorize_event_edit')data={code:'ok'};
          const promise=Promise.resolve({data,error:null});promise.abortSignal=()=>promise;return promise;
        };
      },mobile);
      await page.addStyleTag({content:css});await page.addScriptTag({content:js});
      page.setDefaultTimeout(5000);
      const detail=page.getByTestId("detail");
      await page.getByRole('button',{name:/Seguridad/}).waitFor();
      assert.equal(await detail.count(),mobile?0:1);
      assert.equal(await page.locator('.settingsNavGroup button').count(),11);
      if(width===390&&process.env.UM_SHOTS)await page.locator('.settingsIndex').screenshot({path:'../menu.png'});
      await page.getByRole('button',{name:/Seguridad/}).click();
      assert.equal(await detail.textContent(),'seguridad');
      if(mobile){
        await page.getByRole("button",{name:"Todas las configuraciones"}).click();
        assert.equal(await detail.count(),0);
        assert.equal(await page.locator('.settingsNavGroup button').count(),11);
      }
      const team=page.getByRole('button',{name:/Usuarios y accesos/});
      assert.equal(await page.locator('.teamPin').count(),0);
      await team.click();
      const configure=page.getByRole('button',{name:'Configurar PIN',exact:true});
      await configure.waitFor();
      assert.equal(await page.locator('form .teamPin').count(),0);
      assert.equal(await page.locator('.teamPin').count(),1);
      if(process.env.UM_SHOTS)await page.screenshot({path:'../user-'+width+'.png'});
      await configure.click();
      const add=page.getByRole('button',{name:'Agregar persona'});
      const flip=async(name,on)=>{
        const item=page.getByRole("switch",{name,exact:true});
        await item.setChecked(on);
        assert.equal(await item.isChecked(),on);
      };
      await flip("Fecha del evento",false);
      await flip("Área",true);
      if(width===390&&process.env.UM_SHOTS)await page.locator(".pinPolicy").screenshot({path:'../sections.png'});
      await add.scrollIntoViewIfNeeded();
      if(mobile) assert.ok(await page.evaluate(()=>document.body.scrollWidth<=visualViewport.width+1),"PIN controls fit the phone screen");
      const y=await page.evaluate(()=>scrollY);
      await add.click();
      const dialog=page.getByRole('dialog');
      const dialogY=async()=> (await dialog.boundingBox()).y;
      const opening=await dialogY();
      await dialog.getByLabel('Nombre de la persona').fill('Luz');
      const bounds=await dialog.locator('label.pinOption').evaluateAll(items=>items.map(item=>{
        const check=item.querySelector('input').getBoundingClientRect(),text=item.querySelector('span').getBoundingClientRect();
        return check.right<text.left && Math.abs(check.y+check.height/2-text.y-text.height/2)<2 && check.width>=18 && check.width<=24;
      }));
      assert.equal(bounds.length,7);assert.ok(bounds.every(Boolean),'checkbox beside text');
      assert.equal(await dialog.getByLabel("Cambiar fecha del evento").count(),0);
      assert.equal(await dialog.getByLabel("Editar todo el formulario").count(),0);
      await dialog.getByLabel('Cambiar cliente o nombre').uncheck();
      await dialog.getByLabel('Cambiar área').check();
      await dialog.getByLabel('PIN personal de 4 dígitos').fill('0024');
      await dialog.getByLabel('Confirmar PIN').fill('0024');
      assert.ok(Math.abs(await dialogY()-opening)<=1);
      await dialog.getByRole('button',{name:'Guardar PIN'}).click();
      await page.getByText('Luz',{exact:true}).waitFor();
      assert.deepEqual(await page.evaluate(()=>window.saved),['area']);
      assert.ok(Math.abs(await page.evaluate(()=>scrollY)-y)<=1,'scroll after adding employee');
      await page.getByRole("button",{name:"Editar permisos"}).last().click();
      assert.equal(await dialog.getByLabel("Cambiar fecha del evento").count(),0);
      assert.equal(await dialog.getByLabel("Cambiar área").isChecked(),true);
      await dialog.getByLabel('Cambiar cantidad de invitados').check();
      if(width===390&&process.env.UM_SHOTS) await page.screenshot({path:'../permisos.png'});
      await dialog.getByRole('button',{name:'Cancelar'}).click();
      await flip("Eliminar con anticipo",false);
      await flip("Fecha del evento",true);
      await page.getByRole("button",{name:"Editar permisos"}).last().click();
      assert.equal(await dialog.getByLabel("Cambiar fecha del evento").count(),1);
      assert.equal(await dialog.getByLabel("Eliminar reservas con anticipo").count(),0);
      await dialog.getByRole('button',{name:'Cancelar'}).click();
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
      await flip("Pedir PIN al tocar Editar",true);
      await page.locator(".pinFirst select").selectOption("a");
      await page.getByRole("button",{name:"Activar PIN al editar"}).click();
      await page.locator(".pinFirst").waitFor({state:"detached"});
      await page.getByRole('button',{name:'Editar todo',exact:true}).click();
      assert.deepEqual(await who.locator('option').allTextContents(),['Seleccionar persona','Sofi']);
      await dialog.getByRole('button',{name:'Cancelar'}).click();
      await page.waitForFunction(()=>window.opened===false);
      await page.getByRole('button',{name:'Editar todo',exact:true}).click();
      await who.selectOption('s');
      await dialog.getByLabel('PIN de 4 dígitos').fill('0000');
      await dialog.getByRole('button',{name:'Abrir formulario'}).click();
      await dialog.getByRole('alert').waitFor();
      await dialog.getByLabel('PIN de 4 dígitos').fill('1224');
      await dialog.getByRole('button',{name:'Abrir formulario'}).click();
      await page.waitForFunction(()=>window.opened==='editor');
      await page.getByRole("button",{name:"Editar permisos"}).last().click();
      assert.equal(await dialog.getByLabel("Editar todo el formulario").count(),1);
      assert.equal(await dialog.getByLabel("Cambiar fecha del evento").count(),0);
      assert.equal(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth+1),true);
      await dialog.getByRole('button',{name:'Cancelar'}).click();
      if (mobile) await page.getByRole('button',{name:'Todas las configuraciones'}).click();
      else await page.getByRole('button',{name:/Seguridad/}).click();
      await page.evaluate(()=>window.testRole="gerente");
      await team.click();
      await page.getByText('Principal',{exact:true}).first().waitFor();
      assert.equal(await configure.count(),0,'a manager cannot configure PINs');
      assert.deepEqual(errors,[]);
    } finally {await page.close();}
  });
});
