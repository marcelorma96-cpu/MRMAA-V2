"use client";
import { useEffect, useRef, useState } from "react";
import { Modal } from "./dashboard-ui";
import { supabase } from "@/lib/supabase";
import { userMessage } from "@/lib/user-message";
import { checkPinResult, type PinSettings, type PinSigner } from "@/lib/reservation-deletion";

type Entity = "v2_quotes" | "v2_reservations";
type Change = { entity: Entity; id: string; before: string; after: string };
type Prompt = { change: Change; signers: PinSigner[]; finish: (approved: boolean) => void };

function requiredChange(error: unknown): Change | null {
  if (!error || typeof error !== "object" || !("code" in error) || error.code !== "UM001" ||
      !("details" in error) || typeof error.details !== "string") return null;
  try {
    const value = JSON.parse(error.details);
    if ((value.entity === "v2_quotes" || value.entity === "v2_reservations") &&
        typeof value.id === "string" && typeof value.after === "string") {
      return { ...value, before: value.before ?? "" };
    }
  } catch { /* Leave unexpected responses to the form's normal error handling. */ }
  return null;
}

export function useEventNamePin(restaurantId: string, en: boolean) {
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const active = useRef<Prompt | null>(null);
  const generation = useRef(0);
  useEffect(() => () => {
    generation.current++;
    active.current?.finish(false);
    active.current = null;
  }, [restaurantId]);

  async function authorize(change: Change) {
    if (change.before.trim() === change.after.trim()) return true;
    const version = generation.current;
    const response = await supabase.rpc("v2_event_name_pin_options", { p_restaurant: restaurantId });
    if (version !== generation.current) return false;
    if (response.error) throw response.error;
    const settings = response.data as PinSettings;
    if (settings.enabled === false) return true;
    return new Promise<boolean>(resolve => {
      active.current?.finish(false);
      const request = { change, signers: settings.signers, finish(approved: boolean) {
        if (active.current === request) {
          active.current = null;
          setPrompt(null);
        }
        resolve(approved);
      }};
      active.current = request;
      setPrompt(request);
    });
  }

  // Linked quotes and reservations can also be renamed by existing SQL save/link routines.
  async function guardSave<T extends {error: unknown}>(save: () => PromiseLike<T | null>) {
    const result = await save();
    const change = requiredChange(result?.error);
    if (!change) return result;
    if (!await authorize(change)) return null;
    return await save();
  }
  return { authorize, guardSave, dialog: prompt && <NamePinDialog key={prompt.change.id} restaurantId={restaurantId} prompt={prompt} en={en}/> };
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
  const title = en ? (isQuote ? "Change quote name" : "Change reservation name")
    : (isQuote ? "Cambiar nombre de la cotización" : "Cambiar nombre de la reservación");
  const close = () => { if (!lock.current) prompt.finish(false); };
  async function confirm(event: React.FormEvent) {
    event.preventDefault(); event.stopPropagation();
    if (!valid || lock.current) return;
    lock.current = true; setBusy(true); setError("");
    try {
      const check = await supabase.rpc("v2_authorize_event_name", {
        p_restaurant: restaurantId, p_entity: change.entity, p_id: change.id,
        p_before: change.before, p_after: change.after, p_signer: person, p_pin: pin,
      });
      if (check.error) throw check.error;
      checkPinResult(check.data, en);
      prompt.finish(true);
    } catch (err) { setPin(""); setError(userMessage(err)); }
    finally { lock.current = false; setBusy(false); }
  }
  return <Modal title={title} close={close}>
    <form className="formStack" translate="no" onSubmit={confirm}>
      <p>{en ? "Current name" : "Nombre actual"} · <b>{change.before || "—"}</b><br/>
        {en ? "New name" : "Nombre nuevo"} · <b>{change.after}</b></p>
      <label>{en ? "Authorized by" : "Persona que autoriza"}
        <select autoFocus required value={person} disabled={busy} onChange={e => { setPerson(e.target.value); setPin(""); setError(""); }}>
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
        <button type="submit" className="primary" disabled={busy || !valid}>{en ? "Authorize name change" : "Autorizar cambio de nombre"}</button>
      </div>
    </form>
  </Modal>;
}
