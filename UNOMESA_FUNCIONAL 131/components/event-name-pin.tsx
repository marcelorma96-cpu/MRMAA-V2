"use client";
import { useEffect, useRef, useState } from "react";
import { Modal } from "./dashboard-ui";
import { supabase } from "@/lib/supabase";
import { userMessage } from "@/lib/user-message";
import { defaultSections, checkPinResult, editPermissions, type PinSettings, type PinSigner } from "@/lib/reservation-deletion";

import { protectedEdit, eventEditFromError, requiredPermissions, type EventEdit } from "@/lib/event-edit-pin";

type Decision = {approved: boolean; clientId?: string};
type Prompt = {opening: boolean; change: EventEdit; signers: PinSigner[]; finish: (approved: boolean, clientId?: string, token?: string) => void};

export function useEventNamePin(restaurantId: string, en: boolean) {
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const active = useRef<Prompt | null>(null);
  const generation = useRef(0);
  const grant = useRef<{entity: EventEdit["entity"]; id:string; token:string} | null>(null);
  const openingEditor=useRef(false);
  function clearEditor(){ grant.current=null; }
  function tokenFor(entity: EventEdit["entity"], id?: string | null) {
    const g=grant.current;
    return g && g.entity===entity && g.id===id ? g.token : undefined;
  }
  useEffect(() => () => {
    generation.current++;
    clearEditor();
    active.current?.finish(false);
    active.current = null;
  }, [restaurantId]);

  async function openEditor(entity: EventEdit["entity"], id:string, label?:string) {
    if(openingEditor.current)return false;
    openingEditor.current=true;
    clearEditor();
    try {
      const result=await authorize({entity,id,before:{client_name:label},after:{}},true);
      return result.approved;
    } finally {openingEditor.current=false;}
  }

  async function authorize(change: EventEdit, opening=false): Promise<Decision> {
    if(!opening&&tokenFor(change.entity,change.id))return {approved:true};
    let required = opening ? ["all" as const] : requiredPermissions(change);
    if (!required.length) return {approved:true};
    const version = generation.current;
    const response = await supabase.rpc("v2_event_name_pin_options", { p_restaurant: restaurantId });
    if (version !== generation.current) return {approved:false};
    if (response.error) throw response.error;
    const settings = response.data as PinSettings;
    if (settings.enabled === false || (opening && !settings.protect_form)) return {approved:true};
    if(!opening && !settings.protect_form){
      change=protectedEdit(change,settings.protected_sections??defaultSections);
      required=requiredPermissions(change);
      if(!required.length)return {approved:true};
    }
    if (!opening && settings.protect_form) throw new Error(en?"Reopen Edit to authorize this form.":"Vuelve a tocar Editar para autorizar el formulario.");
    return new Promise<Decision>(resolve => {
      active.current?.finish(false);
      const request = { change, opening, signers: settings.signers.filter(s => s.edit_rights?.includes("all") || required.every(key=>s.edit_rights?.includes(key))), finish(approved: boolean, clientId?: string, token?:string) {
        if (approved && (version!==generation.current || active.current!==request)) return;
        if (opening && approved && token) grant.current={entity:change.entity,id:change.id,token};
        if (active.current === request) {
          active.current = null;
          setPrompt(null);
        }
        resolve({approved,clientId});
      }};
      active.current = request;
      setPrompt(request);
    });
  }

  // An existing save or link routine may also update the other saved event.
  async function guardSave<T extends {error: unknown}>(save: () => PromiseLike<T | null>) {
    const result = await save();
    const previous=grant.current;
    if(previous && (result?.error as {code?:string})?.code==="UM003"){
      // The original write rolled back. Keep the draft open while renewing an expired approval.
      if(!await openEditor(previous.entity,previous.id)) {
        if(!grant.current)grant.current=previous;
        return null;
      }
      return await save();
    }
    const change = eventEditFromError(result?.error);
    if (!change) return result;
    if (!(await authorize(change)).approved) return null;
    return await save();
  }
  return { openEditor, clearEditor, tokenFor, authorize, guardSave, dialog: prompt && <NamePinDialog key={prompt.change.id} restaurantId={restaurantId} prompt={prompt} en={en}/> };
}

function NamePinDialog({ restaurantId, prompt, en }: { restaurantId: string; prompt: Prompt; en: boolean }) {
  const [person, setPerson] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const signer = prompt.signers.find(candidate => candidate.id === person);
  const digits = signer?.digits ?? 6;
  const valid = !!signer && pin.length === digits && /^[0-9]+$/.test(pin);
  const change = prompt.change;
  const isQuote = change.entity === "v2_quotes";
  const title = prompt.opening ? (en ? (isQuote?"Edit quote":"Edit reservation") : (isQuote?"Editar cotización":"Editar reservación")) : en ? (isQuote ? "Authorize quote changes" : "Authorize reservation changes")
    : (isQuote ? "Autorizar cambios en la cotización" : "Autorizar cambios en la reservación");
  const required = requiredPermissions(change);
  const close = () => { if (!lock.current) prompt.finish(false); };
  async function confirm(event: React.FormEvent) {
    event.preventDefault(); event.stopPropagation();
    if (!valid || lock.current) return;
    lock.current = true; setBusy(true); setError("");
    try {
      const check = prompt.opening ? await supabase.rpc("v2_open_event_edit", {
        p_restaurant:restaurantId,p_entity:change.entity,p_id:change.id,p_signer:person,p_pin:pin,
      }) : await supabase.rpc("v2_authorize_event_edit", {
        p_restaurant: restaurantId, p_entity: change.entity, p_id: change.id,
        p_before: change.before, p_after: change.after, p_signer: person, p_pin: pin, p_client: change.customer ?? null,
      });
      if (check.error) throw check.error;
      checkPinResult(check.data?.code, en);
      if(prompt.opening && !check.data.token)checkPinResult("refresh",en);
      setPin("");
      prompt.finish(true, check.data.client_id || undefined, check.data.token);
    } catch (err) { setPin(""); setError(userMessage(err)); }
    finally { lock.current = false; setBusy(false); }
  }
  return <Modal title={title} close={close}>
    <form className="formStack pinChallenge" translate="no" onSubmit={confirm}>
      {prompt.opening ? <div><strong>{change.before.client_name}</strong><p>{en?"Enter an authorized PIN to open the entire form.":"Ingresa un PIN autorizado para abrir el formulario completo."}</p></div> : <ul>{required.map(key => <li key={key}>{editPermissions[key][en ? 1 : 0]}
        {key === "client" && "client_name" in change.after && <> · {change.before.client_name} → {change.after.client_name}</>}
        {key === "area" && "area" in change.after && <> · {change.before.area || "—"} → {change.after.area || "—"}</>}
        {key === "guests" && <> · {change.before.guests} → {change.after.guests}</>}
        {key === "time" && <> · {String(change.before.event_time || "—").replace(/:00$/,"")} → {String(change.after.event_time || "—").replace(/:00$/,"")}</>}
        {key === "date" && <> · {change.before.event_date || "—"} → {change.after.event_date || "—"}</>}
        {key === "deposit" && "deposit" in change.after && <> · {change.before.deposit} → {change.after.deposit}</>}
        {key === "deposit" && "payment_method" in change.after && <> · {change.before.payment_method || "—"} → {change.after.payment_method || "—"}</>}
      </li>)}</ul>}
      {!prompt.signers.length && <p role="status">{en ? "Ask your administrator to give one person all the permissions needed for this change in PIN settings." : "Pide al administrador que asigne a una persona todos estos permisos en la configuración del PIN."}</p>}
      <label>{en ? "Authorized by" : "Persona que autoriza"}
        <select required value={person} disabled={busy} onChange={e => { setPerson(e.target.value); setPin(""); setError(""); }}>
          <option value="">{en ? "Select a person" : "Seleccionar persona"}</option>
          {prompt.signers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>
      <label>{signer ? (en ? `${digits}-digit PIN` : `PIN de ${digits} dígitos`) : "PIN"}
        <input type="password" inputMode="numeric" autoComplete="off" maxLength={digits} required value={pin}
          disabled={busy || !signer} onChange={e => setPin(e.target.value.replace(/[^0-9]/g,""))}/>
      </label>
      {error && <p role="alert" className="moduleError">{error}</p>}
      <div className="rowActions">
        <button type="button" className="secondary" disabled={busy} onClick={close}>{en ? "Cancel" : "Cancelar"}</button>
        <button type="submit" className="primary" disabled={busy || !valid}>{prompt.opening ? (en?"Open form":"Abrir formulario") : en ? "Authorize changes" : "Autorizar cambios"}</button>
      </div>
    </form>
  </Modal>;
}
