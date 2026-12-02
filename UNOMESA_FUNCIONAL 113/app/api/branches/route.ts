import {NextRequest,NextResponse} from 'next/server';
import {billingContext,requestBody,strictRateLimit,BillingError} from '@/lib/billing-server';
import {sessionTokenId} from '@/lib/session-verification';
import {runBranchJobs} from '@/lib/branch-server';
export const maxDuration=30;
export async function POST(req:NextRequest){try{
 const b=await requestBody(req),{admin,client,user,restaurant}=await billingContext(req,b.restaurant_id);
 await strictRateLimit(req,'branches:'+user.id,30);
 let result;
 let sandboxSession: string | null = null;
 if(b.action==='create'||b.action==='restore'){
  const access=await client.rpc('v2_application_access',{p_restaurant:restaurant.id});
  if(access.error&&!['42883','PGRST202'].includes(access.error.code))throw new BillingError('No se pudo comprobar el paquete.',503);
  if(access.data?.sandbox_session===true){
   sandboxSession=sessionTokenId(req.headers.get('authorization')?.replace(/^Bearer /i,'')||'');
   if(!sandboxSession)throw new BillingError('Inicie sesión nuevamente.',401);
  }
 }
 if(b.action==='create'){
  if(typeof b.request_id!=='string'||!/^[-0-9a-f]{36}$/i.test(b.request_id)||typeof b.name!=='string')throw new BillingError('Revise el nombre de la sucursal.');
  const args={p_root:restaurant.id,p_user:user.id,p_request:b.request_id,p_name:b.name,p_source:b.source_id||null,p_options:b.options||{}};
  result=sandboxSession?await admin.rpc('v2_apple_create_branch',{...args,p_session:sandboxSession}):await admin.rpc('v2_branch_create',args);
 }else if(b.action==='archive'||b.action==='restore'){
  const target=await admin.from('v2_branches').select('root_id').eq('restaurant_id',b.branch_id).maybeSingle();
  if(target.error||target.data?.root_id!==restaurant.id)throw new BillingError('Sucursal no disponible en esta empresa.',403);
  result=sandboxSession?await admin.rpc('v2_apple_restore_branch',{p_root:restaurant.id,p_user:user.id,p_session:sandboxSession,p_branch:b.branch_id}):await admin.rpc('v2_branch_archive',{p_restaurant:b.branch_id,p_user:user.id,p_archived:b.action==='archive'});
 }else if(b.action==='rename'){
  if(typeof b.name!=='string')throw new BillingError('Revise el nombre de la sucursal.');
  result=await admin.rpc('v2_branch_rename',{p_root:restaurant.id,p_restaurant:b.branch_id,p_user:user.id,p_name:b.name});
 }else if(b.action==='trash'||b.action==='recover'){
  result=await admin.rpc('v2_branch_trash',{p_root:restaurant.id,p_restaurant:b.branch_id,p_user:user.id,p_restore:b.action==='recover'});
 }else if(b.action==='progress'){
  await runBranchJobs(admin,Date.now()+15000,restaurant.id);result={data:true,error:null};
 }else throw new BillingError('Operación no válida.');
 if(result.error){const code=result.error.message;
  const messages:Record<string,string>={BRANCH_ACCESS:'Solo el propietario principal puede administrar las sucursales.',BRANCH_SOURCE:'Seleccione una sucursal de esta empresa como origen.',BRANCH_CAPACITY:'Su paquete no tiene espacios disponibles. Amplíelo en Suscripción.',BRANCH_INPUT_OR_PLAN:'Necesita acceso Avanzado vigente y un nombre válido.',BRANCH_PRIMARY_OWNER:'El propietario principal debe conservar su acceso.'};
  Object.assign(messages,{BRANCH_NAME:'El nombre debe tener entre 2 y 160 caracteres.',BRANCH_IN_TRASH:'Recupere primero la sucursal desde la papelera.',BRANCH_TRASH_EXPIRED:'Terminó el plazo de recuperación de 30 días.',BRANCH_ARCHIVE_FIRST:'Archive primero la sucursal para enviarla a la papelera.',BRANCH_COPY_IN_USE:'Esta sucursal es el origen de una copia pendiente. Termine o recupere esa copia antes de eliminar el origen.'});
  throw new BillingError(messages[code]||'No se pudo completar la operación. Revise que esté instalada la actualización SQL 57.',409,code.startsWith('BRANCH_')?code:'BRANCH_UNAVAILABLE');
 }
 return NextResponse.json({ok:true,restaurant_id:typeof result.data==='string'?result.data:undefined},{headers:{'Cache-Control':'no-store'}});
}catch(e){return NextResponse.json({error:e instanceof BillingError?e.message:'No se pudo cargar la cuenta. Intente nuevamente.'},{status:e instanceof BillingError?e.status:503});}}
