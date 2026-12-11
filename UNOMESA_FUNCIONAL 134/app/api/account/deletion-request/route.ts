import {NextRequest, NextResponse} from 'next/server';
import {randomUUID} from 'node:crypto';
import nodemailer from 'nodemailer';
import {requestBody,serverClients,strictRateLimit,BillingError} from '@/lib/billing-server';
import {requireVerifiedMfa} from '@/lib/mfa';
import {mailSender} from '@/lib/mail-brand';

export const runtime='nodejs';
export const maxDuration=30;
const reply=(status:number,reference?:string)=>NextResponse.json({ok:status===202,reference},{status,headers:{'Cache-Control':'private, no-store'}});

// This endpoint accepts a request for manual processing. It never grants
// permission to erase a business, cancel a store subscription or delete a user.
export async function POST(req:NextRequest) {
  try {
    const token=req.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
    if(!token)return reply(401);
    const input=await requestBody(req,1024);
    if(input?.intent!=='request_personal_deletion'||!['en','es'].includes(input.language))return reply(400);
    const {client}=serverClients(token);
    const {data,error}=await client.auth.getUser(token);
    const user=data?.user;
    if(error||!user?.id||!user.email||!user.email_confirmed_at)return reply(401);
    const alive=await client.rpc('v2_session_alive');
    if(alive.error||alive.data!==true)return reply(401);
    try {await requireVerifiedMfa(user,token);}catch{return reply(403);}
    await strictRateLimit(req,'account:deletion-request',2,user.id);
    const {MRMAA_SMTP_HOST:host,MRMAA_SMTP_USER:login,MRMAA_SMTP_PASSWORD:pass}=process.env;
    const port=Number(process.env.MRMAA_SMTP_PORT||465);
    if(!host||!login||!pass||![465,587].includes(port))return reply(503);
    const reference=randomUUID();
    const transport=nodemailer.createTransport({host,port,secure:port===465,requireTLS:true,auth:{user:login,pass},
      connectionTimeout:6000,greetingTimeout:5000,socketTimeout:10000,disableFileAccess:true,disableUrlAccess:true});
    const result=await transport.sendMail({from:mailSender('support'),to:'support@unomesa.com',
      subject:'UnoMesa · Solicitud de eliminación personal '+reference,
      text:['Solicitud iniciada en la aplicación por la persona autenticada.',reference,user.id,user.email,input.language,
        new Date().toISOString(),'Verifique identidad y alcance antes de actuar. Conserve los datos compartidos de terceros.',
        'Procese la baja de la cuenta y los datos personales. Confirme al titular cuando se complete.',
        'Esta solicitud no autoriza el cierre del restaurante ni la cancelación de suscripciones.'].join('\n')});
    if(!result.accepted?.length)return reply(503);
    return reply(202,reference);
  } catch(err) {return reply(err instanceof BillingError?err.status:503);}
}
