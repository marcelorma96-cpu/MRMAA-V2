const path=require('node:path');
const root=path.join(__dirname,'..');
const fs=require('node:fs'),vm=require('node:vm'),ts=require(path.join(root,'node_modules/typescript'));
const {NextRequest,NextResponse}=require(path.join(root,'node_modules/next/server'));
const rid='00000000-0000-4000-8000-000000000001',actor='00000000-0000-4000-8000-000000000002',victim='00000000-0000-4000-8000-000000000003';
const calls=[];
function query(table){const state={table,op:'select',filters:[],columns:'',options:{}};const q={
select(columns,options){state.columns=columns;state.options=options||{};return q},eq(field,value){state.filters.push([field,value]);return q},neq(){return q},in(){return q},limit(){return q},delete(){state.op='delete';return q},
then(resolve,reject){return Promise.resolve(result()).then(resolve,reject)},maybeSingle(){return Promise.resolve(result())},single(){return Promise.resolve(result())}};
function result(){calls.push({...state});if(table==='v2_members'){
 if(state.filters.some(([k,v])=>k==='user_id'&&v===actor))return{data:{restaurant_id:rid,role:'administrador',status:'activo'},error:null};
 if(state.options.head)return {data:null,count:0,error:null};
 if(state.op==='delete')return {data:null,error:null};
 return {data:null,error:{code:'PGRST116',message:'No matching row'}};
}if(table==='v2_restaurants')return {data:[],error:null};throw Error(table);}
return q;}
const admin={from:query,rpc:async()=>({data:true,error:null}),auth:{getUser:async()=>({data:{user:{id:actor}}}),admin:{deleteUser:async id=>{calls.push({authDeleted:id});return{error:null}}}}};
const moduleStub={exports:{}};const deps={
'@/lib/team-access-server':{},'@/lib/user-message':{userMessage:e=>e.message},'@/lib/mfa':{requireVerifiedMfa:async()=>{}},'@/lib/site-origin':{siteOrigin:()=> 'https://www.unomesa.com'},'next/server':{NextResponse},'@/lib/permissions':{permissionsFor:(role,status)=>({isAdmin:role==='administrador'&&status==='activo'})},'@supabase/supabase-js':{createClient:()=>admin},'@/lib/email-language':{},'@/lib/server-scale':{takeDistributedRateLimit:async()=>{},readBoundedJson:r=>r.json(),RequestSafetyError:class extends Error{}}};
const routeFile=process.env.UNOMESA_USERS_ROUTE_FILE||path.join(root,'app/api/users/route.ts');
const src=ts.transpileModule(fs.readFileSync(routeFile,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
vm.runInNewContext(src,{module:moduleStub,exports:moduleStub.exports,require:id=>deps[id]||require(id),process:{env:{NEXT_PUBLIC_SUPABASE_URL:'https://fixture.supabase.test',NEXT_PUBLIC_SUPABASE_ANON_KEY:'anon',SUPABASE_SERVICE_ROLE_KEY:'service'}},Date,URL,Error,Buffer});
(async()=>{const response=await moduleStub.exports.DELETE(new NextRequest('https://www.unomesa.com/api/users',{method:'DELETE',headers:{authorization:'Bearer synthetic','x-unomesa-restaurant':rid,'content-type':'application/json'},body:JSON.stringify({user_id:victim})}));
console.log(JSON.stringify({status:response.status,body:await response.json(),victimHadMembershipInActorRestaurant:false,authDeletionCalled:calls.some(c=>c.authDeleted===victim),calls},null,2));})();
