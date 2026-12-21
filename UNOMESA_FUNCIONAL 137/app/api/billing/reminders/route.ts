import { timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import nodemailer from 'nodemailer';
import { mailSender, brandMail } from '@/lib/mail-brand';
import { siteOrigin } from '@/lib/site-origin';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
// Never log SMTP replies, recipients, credentials or raw database messages.
function diagnostic(error:unknown) {
 const e=error as {code?:unknown,responseCode?:unknown}|null;
 const codes=['EAUTH','ETIMEDOUT','ESOCKET','ECONNECTION','ECONNRESET','ECONNREFUSED','ENOTFOUND','EAI_AGAIN','EDNS','ETLS','EENVELOPE','EMESSAGE','EPIPE','PGRST202','42501','42883','42703','42P01'];
 const code=typeof e?.code==='string' && codes.includes(e.code)?e.code:'OTHER';
 const smtp=typeof e?.responseCode==='number' && Number.isInteger(e.responseCode) && e.responseCode>=400 && e.responseCode<600 ? e.responseCode : undefined;
 return {code,smtp};
}
export async function GET(req: NextRequest) {
 const expected=Buffer.from(process.env.CRON_SECRET || '');
 const received=Buffer.from(req.headers.get('authorization')?.replace(/^Bearer\s+/i,'') || '');
 if (!expected.length || expected.length!==received.length || !timingSafeEqual(expected,received)) return NextResponse.json({error:'Unauthorized'},{status:401});
 let sent=0,failed=0,skipped=0,stage='CONFIG';
 let transport:ReturnType<typeof nodemailer.createTransport>|undefined;
 try {
 const host=process.env.MRMAA_SMTP_HOST?.trim(),user=process.env.MRMAA_SMTP_USER?.trim(),pass=process.env.MRMAA_SMTP_PASSWORD;
 const from=mailSender("support");
 const port=Number(process.env.MRMAA_SMTP_PORT||465);
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY;
 if (!host||!user||!pass||!from||![465,587].includes(port)||!url||!key) throw new Error('REMINDER_CONFIG_MISSING');
  stage='ORIGIN';
  const link=siteOrigin()+'/?billing=return';
  stage='DATABASE';
  const admin=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:(input,init)=>fetch(input,{...init,signal:AbortSignal.timeout(5000)})}});
  // The database still decides who is due under its own lock. This cheap
  // preflight avoids logging in to Gmail 288 times/day with an empty queue.
  stage='CANDIDATES';
  const now=Date.now();
  const candidates=await admin.from('v2_restaurants').select('id').eq('billing_cancel_at_period_end',true)
   .gt('billing_current_period_end',new Date(now).toISOString())
   .lte('billing_current_period_end',new Date(now+7*86400000).toISOString()).limit(1);
  if(candidates.error)throw candidates.error;
  if(!Array.isArray(candidates.data))throw new Error('REMINDER_QUEUE');
  // Even with no pending recipients, keep an hourly authenticated health check.
  // It does not send mail or claim a notice.
  if(!candidates.data.length && new Date(now).getUTCMinutes()>=5)
   return NextResponse.json({sent,failed,skipped,smtp:'idle'});
  stage='SMTP_VERIFY';
  transport=nodemailer.createTransport({host,port,secure:port===465,requireTLS:true,auth:{user,pass},
   connectionTimeout:8000,greetingTimeout:8000,socketTimeout:10000,disableFileAccess:true,disableUrlAccess:true});
  await transport.verify();
  if(!candidates.data.length){
   console.info('[UnoMesa reminders] UM-MAIL-SMTP-OK');
   return NextResponse.json({sent,failed,skipped,smtp:'verified'});
  }
  // Reserve only after authentication. Do not retry ambiguous deliveries.
  const deadline=now+35000;
  for(let i=0;i<20 && Date.now()<deadline;i++) {
   stage='CLAIM';
   const claim=await admin.rpc('v2_claim_expiry_notice');
   if(claim.error) throw claim.error;
   const n=claim.data; if(!n) break;
   let status='failed';
   try {
    stage='RECHECK';
    const [current,owner,exempt]=await Promise.all([
     admin.from('v2_restaurants').select('owner_id,billing_cancel_at_period_end,billing_current_period_end,access_status').eq('id',n.restaurant_id).single(),
     admin.auth.admin.getUserById(n.owner_id),
     admin.rpc('v2_expiry_notice_valid',{p_notice:n.id}),
    ]);
    if(current.error||owner.error||exempt.error) throw new Error('REMINDER_RECHECK_FAILED');
    const r=current.data;
    if(exempt.data!==true||r.owner_id!==n.owner_id||!r.billing_cancel_at_period_end||Date.parse(r.billing_current_period_end)!==Date.parse(n.paid_until)||Date.parse(n.paid_until)<=Date.now()||['deleted','suspended'].includes(r.access_status)||owner.data.user?.email!==n.email) {status='skipped';skipped++;}
    else {
     const en=n.language==='en';
     const date=new Intl.DateTimeFormat(en?'en-US':'es-GT',{dateStyle:'long',timeStyle:'short',timeZone:'UTC'}).format(new Date(n.paid_until))+' UTC';
     const subject=en?'UnoMesa · Your paid period is ending':'UnoMesa · Su período pagado está por terminar';
     const text=en?`${n.name}\n\nYour renewal is canceled. Your paid period ends on ${date}. To keep access to your restaurant modules, reactivate your subscription before that date.\n\nManage subscription (sign in as the restaurant owner):\n${link}\n\nIf you already reactivated it, check the current status in UnoMesa.\nSupport: support@unomesa.com`:`${n.name}\n\nSu renovación está cancelada. El período pagado termina el ${date}. Para conservar el acceso a los módulos de su restaurante, reactive la suscripción antes de esa fecha.\n\nGestionar suscripción (ingrese como administrador principal):\n${link}\n\nSi ya la reactivó, consulte el estado actual en UnoMesa.\nSoporte: support@unomesa.com`;
     stage='SMTP_SEND';
     await transport.sendMail(brandMail({from,to:n.email,subject,text,messageId:`<expiry-${n.id}@mrmaa.com>`}));status='sent';sent++;
    }
   } catch(error) {
    failed++;
    console.error('[UnoMesa reminders] UM-MAIL-'+stage,diagnostic(error));
   }
   stage='FINISH';
   const finish=await admin.from('v2_expiry_notices').update({status,finished_at:new Date().toISOString()}).eq('id',n.id).eq('status','sending');
   if(finish.error) throw finish.error;
  }
  if(failed) console.error('MRMAA expiry reminders failed',{failed});
  return NextResponse.json({sent,failed,skipped},{status:failed?503:200});
 } catch(error) {
  console.error('[UnoMesa reminders] UM-MAIL-'+stage,diagnostic(error));
  return NextResponse.json({error:stage==='CONFIG'?'REMINDER_CONFIG_MISSING':'REMINDER_FAILED',sent,failed,skipped},{status:503});
 } finally {transport?.close();}

}
