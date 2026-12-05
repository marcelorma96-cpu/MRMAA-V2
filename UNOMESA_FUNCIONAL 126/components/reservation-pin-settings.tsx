"use client";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { checkPinResult, type PinSettings, type PinSigner } from "@/lib/reservation-deletion";
import { userMessage } from "@/lib/user-message";
import { confirmApp } from "@/components/app-preferences";

export function ReservationPinSettings({ restaurantId, en }: { restaurantId: string; en: boolean }) {
  const say = (es: string, english: string) => en ? english : es;
  const [open, setOpen] = useState(false);
  return <section className="moduleCard">
    <h2>{say("PIN para eliminaciones y cambios de nombre", "Deletion and name change PIN")}</h2>
    <button type="button" className="secondary" aria-expanded={open} onClick={() => setOpen(!open)}>
      {open ? say("Cerrar configuración", "Close settings") : say("Configurar PIN", "Configure PINs")}
    </button>
    {open && <PinEditor key={restaurantId} restaurantId={restaurantId} en={en} />}
  </section>;
}

type PinOperation = "add" | "reset" | "remove" | "enable" | "disable";
function PinEditor({ restaurantId, en }: { restaurantId: string; en: boolean }) {
  const say = (es: string, english: string) => en ? english : es;
  const [options, setOptions] = useState<PinSettings | null>(null);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [mode, setMode] = useState<"add" | PinSigner | null>(null);
  const [name, setName] = useState("");
  const [admin, setAdmin] = useState(false);
  const [pin, setPin] = useState("");
  const [repeat, setRepeat] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const { data, error } = await supabase.rpc("v2_reservation_pin_options", { p_restaurant: restaurantId }).abortSignal(controller.signal);
        if (error) throw error;
        if (!controller.signal.aborted) setOptions(data as PinSettings);
      } catch (err) { if (!controller.signal.aborted) setError(userMessage(err)); }
    }
    void load();
    return () => controller.abort();
  }, [restaurantId, version]);
  function edit(next: typeof mode) {
    setMode(next); setName(""); setAdmin(false); setPin(""); setRepeat(""); setError(""); setNotice("");
  }
  async function save(operation: PinOperation, signer?: PinSigner) {
    if (lock.current) return;
    if (operation === "remove" && !confirmApp(say(`¿Quitar la autorización de ${signer?.name}?`, `Revoke authorization for ${signer?.name}?`))) return;
    if (operation === "disable" && !confirmApp(say("¿Desactivar el PIN para eliminaciones y cambios de nombre?", "Turn off PIN protection for deletions and name changes?"))) return;
    lock.current = true; setBusy(true); setError(""); setNotice("");
    try {
      const { data, error } = await supabase.rpc("v2_manage_reservation_pin", {
        p_restaurant: restaurantId, p_operation: operation, p_signer: signer?.id ?? null,
        p_name: operation === "add" ? name.trim() : null, p_admin: operation === "add" ? admin : null,
        p_pin: operation === "add" || operation === "reset" ? pin : null,
      });
      if (error) throw error;
      checkPinResult(data, en); edit(null); setOptions(null); setVersion(v => v + 1);
      setNotice(say("Cambios guardados.", "Changes saved."));
    } catch (err) { setError(userMessage(err)); }
    finally { setPin(""); setRepeat(""); lock.current = false; setBusy(false); }
  }
  return <div className="formStack">
    <p>{say("El PIN protege la eliminación de reservaciones y los cambios de nombre en reservaciones y cotizaciones guardadas. Agregue al menos un administrador para activar la protección.", "The PIN protects reservation deletions and name changes on saved reservations and quotes. Add at least one administrator to turn protection on.")}</p>
    {error && <p className="error" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {!options && (error ? <button type="button" className="secondary" onClick={() => {setError(""); setVersion(v => v + 1);}}>{say("Reintentar", "Retry")}</button> : <p role="status">{say("Cargando…", "Loading…")}</p>)}
    {options && <>
      <p><b>{say("Protección", "Protection")}</b> · {options.enabled ? say("Activada", "On") : say("Desactivada", "Off")}</p>
      <div className="rowActions">
        <button type="button" className="primary" disabled={busy || mode !== null} onClick={() => edit("add")}>{say("Agregar persona", "Add person")}</button>
        <button type="button" className="secondary" disabled={busy || mode !== null || (!options.enabled && !options.signers.some(s => s.admin))}
          onClick={() => void save(options.enabled ? "disable" : "enable")}>{options.enabled ? say("Desactivar protección", "Turn protection off") : say("Activar protección", "Turn protection on")}</button>
      </div>
      {options.signers.map(s => <div key={s.id}>
        <strong>{s.name}</strong> · {s.admin ? say("Administrador", "Administrator") : say("Gerente", "Manager")}
        <div className="rowActions">
          <button type="button" className="secondary" disabled={busy || mode !== null} onClick={() => edit(s)}>{say("Restablecer PIN", "Reset PIN")}</button>
          <button type="button" className="secondary" disabled={busy || mode !== null} onClick={() => void save("remove", s)}>{say("Quitar autorización", "Revoke access")}</button>
        </div>
      </div>)}
      {mode && <form className="formStack" onSubmit={e => {e.preventDefault(); if (/^[0-9]{4}$/.test(pin) && pin === repeat && (mode !== "add" || name.trim())) void save(mode === "add" ? "add" : "reset", mode === "add" ? undefined : mode);}}>
        {mode === "add" ? <>
          <label>{say("Nombre de la persona", "Person’s name")}<input value={name} maxLength={120} required disabled={busy} onChange={e => setName(e.target.value)} /></label>
          <label>{say("Puede autorizar como", "Authorization level")}<select value={admin ? "admin" : "manager"} disabled={busy} onChange={e => setAdmin(e.target.value === "admin")}>
            <option value="manager">{say("Gerente · cambios de nombre y eliminación de una reserva sin anticipo", "Manager · name changes and deletion of one reservation without a deposit")}</option>
            <option value="admin">{say("Administrador · incluye anticipos, grupos de reservas y borrado definitivo", "Administrator · includes deposits, bulk and permanent deletion")}</option>
          </select></label>
        </> : <strong>{say("Restablecer PIN de", "Reset PIN for")} {mode.name}</strong>}
        <label>{say("PIN personal de 4 dígitos", "Personal 4-digit PIN")}<input type="password" inputMode="numeric" autoComplete="new-password" required maxLength={4} value={pin} disabled={busy} onChange={e => setPin(e.target.value.replace(/[^0-9]/g,""))} /></label>
        <label>{say("Confirmar PIN", "Confirm PIN")}<input type="password" inputMode="numeric" autoComplete="new-password" required maxLength={4} value={repeat} disabled={busy} onChange={e => setRepeat(e.target.value.replace(/[^0-9]/g,""))} /></label>
        {repeat.length === 4 && pin !== repeat && <span role="status">{say("Los PIN no coinciden.", "The PINs do not match.")}</span>}
        <div className="rowActions"><button type="button" className="secondary" disabled={busy} onClick={() => edit(null)}>{say("Cancelar", "Cancel")}</button>
          <button type="submit" className="primary" disabled={busy || pin.length !== 4 || pin !== repeat || (mode === "add" && !name.trim())}>{say("Guardar PIN", "Save PIN")}</button></div>
      </form>}
    </>}
  </div>;
}
