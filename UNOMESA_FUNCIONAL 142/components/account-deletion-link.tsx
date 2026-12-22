'use client';
import { useState, useRef } from "react";
import { legalHref } from "@/lib/legal-routes";
import { supabase } from "@/lib/supabase";
import type { AppLanguage } from "@/lib/translations";

export function AccountDeletionLink({language}:{language:AppLanguage}) {
  const en=language==="en";
  const [step,setStep]=useState<'start'|'confirm'|'busy'|'sent'|'error'>('start');
  const [reference,setReference]=useState('');
  const lock=useRef(false);
  async function submit(){
    if(lock.current||step!=='confirm')return;
    lock.current=true;
    setStep('busy');
    try {
      const {data,error}=await supabase.auth.getSession();
      if(error||!data.session)throw Error();
      const r=await fetch('/api/account/deletion-request',{method:'POST',cache:'no-store',
        headers:{Authorization:'Bearer '+data.session.access_token,'Content-Type':'application/json'},
        body:JSON.stringify({intent:'request_personal_deletion',language})});
      const body=await r.json();
      if(r.status!==202||!body.ok||typeof body.reference!=='string')throw Error();
      setReference(body.reference);setStep('sent');
    }catch{setStep('error');}finally{lock.current=false;}
  }
  return <section className="moduleCard settingsPanel" translate="no">
    <h2>{en?'Delete account and personal data':'Eliminar cuenta y datos personales'}</h2>
    <p>{en?'You can request deletion of your personal account here, even if you are the only owner. This does not close the restaurant or cancel store renewals. Manage your subscription separately with the original provider.':'Puede solicitar aquí la eliminación de su cuenta personal aunque sea el único propietario. El restaurante seguirá abierto. Cancele las renovaciones por separado con su proveedor original.'}</p>
    <p>{en?'We review requests manually. Estimated completion within 7 business days. We will email you when deletion is complete or if we need to verify your identity.':'Revisamos cada solicitud manualmente. Estimamos completar la eliminación en 7 días hábiles. Le avisaremos por correo al finalizar o si necesitamos verificar su identidad.'}</p>
    {step==='start'&&<button type="button" className="secondary" onClick={()=>setStep('confirm')}>{en?'Request account deletion':'Solicitar eliminación de cuenta'}</button>}
    {step==='confirm'&&<div className="formStack"><p>{en?'Once processed, deletion of your login and associated personal data is permanent. Submit this request?':'Una vez procesada, la eliminación de su acceso y datos personales será permanente. ¿Desea enviar la solicitud?'}</p>
      <button type="button" className="dangerButton" onClick={()=>void submit()}>{en?'Confirm deletion request':'Confirmar solicitud de eliminación'}</button>
      <button type="button" className="secondary" onClick={()=>setStep('start')}>{en?'Cancel':'Cancelar'}</button></div>}
    {step==='busy'&&<p role="status">{en?'Submitting…':'Enviando…'}</p>}
    {step==='sent'&&<p role="status" style={{overflowWrap:'anywhere'}}>{en?'Request recorded. Keep this reference. There is no need to email us. ':'Solicitud registrada. Guarde esta referencia. No necesita enviar otro correo. '}{reference}</p>}
    {step==='error'&&<div role="alert"><p>{en?'We could not confirm receipt. Check your session and try again in a minute. If the issue persists, email support@unomesa.com.':'No pudimos confirmar la recepción. Verifique su sesión y reintente en un minuto. Si el problema continúa, escriba a support@unomesa.com.'}</p><button type="button" className="secondary" onClick={()=>setStep('confirm')}>{en?'Try again':'Reintentar'}</button></div>}
    <p><a href={legalHref("accountDeletion",language)} target="_blank" rel="noopener noreferrer">{en?'Data retention and other options':'Conservación de datos y otras opciones'}</a></p>
  </section>;
}
