"use client";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { checkPinResult, editPermissions, type EditPermission, type PinSettings, type PinSigner } from "@/lib/reservation-deletion";
import { userMessage } from "@/lib/user-message";
import { confirmApp } from "@/components/app-preferences";

import { Modal } from "./dashboard-ui";

export function ReservationPinSettings({ restaurantId, en }: { restaurantId: string; en: boolean }) {
  const say = (es: string, english: string) => en ? english : es;
  const [open, setOpen] = useState(false);
  return <section className="moduleCard pinSettings">
    <h2>{say("PIN para eliminaciones y cambios de eventos", "Deletion and event change PIN")}</h2>
    <button type="button" className="secondary" aria-expanded={open} onClick={() => setOpen(!open)}>
      {open ? say("Cerrar configuración", "Close settings") : say("Configurar PIN", "Configure PINs")}
    </button>
    {open && <PinEditor key={restaurantId} restaurantId={restaurantId} en={en} />}
  </section>;
}

type Editor = { operation: "add" } | { operation: "reset" | "permissions"; signer: PinSigner };
type PinOperation = "protect_form" | "permissions" | "add" | "reset" | "remove" | "enable" | "disable";
function PinEditor({ restaurantId, en }: { restaurantId: string; en: boolean }) {
  const say = (es: string, english: string) => en ? english : es;
  const [options, setOptions] = useState<PinSettings | null>(null);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [mode, setMode] = useState<Editor | null>(null);
  const [name, setName] = useState("");
  const [admin, setAdmin] = useState(false);
  const [withoutDeposit, setWithoutDeposit] = useState(true);
  const [withDeposit, setWithDeposit] = useState(false);
  const [rights, setRights] = useState<EditPermission[]>([]);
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
    const signer = next?.operation === "permissions" ? next.signer : null;
    setRights(signer?.edit_rights ?? (signer?.admin ? ["client","date","deposit"] : ["client"]));
    setWithoutDeposit(signer?.delete_without_deposit ?? true);
    setWithDeposit(signer?.delete_with_deposit ?? false);
    setMode(next); setName(""); setAdmin(false); setPin(""); setRepeat(""); setError(""); setNotice("");
  }
  async function save(operation: PinOperation, signer?: PinSigner) {
    if (lock.current) return;
    if (operation === "remove" && !confirmApp(say(`¿Quitar la autorización de ${signer?.name}?`, `Revoke authorization for ${signer?.name}?`))) return;
    if (operation === "disable" && !confirmApp(say("¿Desactivar la protección por PIN?", "Turn off PIN protection?"))) return;
    lock.current = true; setBusy(true); setError(""); setNotice("");
    try {
      const personPermissions = operation === "permissions" || operation === "add";
      const { data, error } = personPermissions ? await supabase.rpc("v2_save_person_pin_permissions", {
        p_restaurant: restaurantId, p_signer: signer?.id ?? null, p_admin: operation === "add" ? admin : null,
        p_with_deposit: withDeposit, p_without_deposit: withoutDeposit, p_edit_rights: rights,
        p_name: operation === "add" ? name.trim() : null, p_pin: operation === "add" ? pin : null,
      }) : operation === "protect_form" ? await supabase.rpc("v2_set_event_form_pin", {
        p_restaurant: restaurantId, p_protect: !options?.protect_form,
      }) : await supabase.rpc("v2_manage_reservation_pin", {
        p_restaurant: restaurantId, p_operation: operation, p_signer: signer?.id ?? null,
        p_name: null, p_admin: null,
        p_pin: operation === "reset" ? pin : null,
      });
      if (error) throw error;
      checkPinResult(data, en);
      const refreshed = await supabase.rpc("v2_reservation_pin_options", { p_restaurant: restaurantId });
      edit(null);
      if (refreshed.error) {
        setError(say("Los cambios se guardaron. Vuelva a cargar la lista para verlos.", "Changes saved. Reload the list to see them."));
        return;
      }
      setOptions(refreshed.data as PinSettings);
      setNotice(say("Cambios guardados.", "Changes saved."));
    } catch (err: any) {
      setError(err?.code==="UM004"?say("Asigne el formulario completo a otra persona o desactive el PIN al editar.", "Give someone else full form access or turn off PIN on edit."):userMessage(err));
    }
    finally { setPin(""); setRepeat(""); lock.current = false; setBusy(false); }
  }
  const editingPermissions = mode?.operation === "permissions";
  const canSave = !busy && (editingPermissions || (pin.length === 4 && pin === repeat && (mode?.operation !== "add" || Boolean(name.trim()))));
  return <div className="formStack">
    <p>{say("Cada persona puede autorizar los cambios que seleccione para reservaciones y cotizaciones guardadas. Agregue al menos un administrador para activar la protección.", "Choose which changes each person can authorize on saved reservations and quotes. Add at least one administrator to turn protection on.")}</p>
    {!mode && error && <p className="error" role="alert">{error} {options && <button type="button" className="secondary" onClick={()=>{setError("");setVersion(v=>v+1);}}>{say("Actualizar lista","Reload list")}</button>}</p>}
    {!options && (error ? <button type="button" className="secondary" onClick={() => {setError(""); setVersion(v => v + 1);}}>{say("Reintentar", "Retry")}</button> : <p role="status">{say("Cargando…", "Loading…")}</p>)}
    {options && <>
      <p><b>{say("Protección", "Protection")}</b> · {options.enabled ? say("Activada", "On") : say("Desactivada", "Off")} <small role="status">{notice}</small></p>
      <div className="rowActions">
        <button type="button" className="primary" disabled={busy} onClick={() => edit({operation: "add"})}>{say("Agregar persona", "Add person")}</button>
        <button type="button" className="secondary" disabled={busy || (!options.enabled && !options.signers.some(s => s.admin))}
          onClick={() => void save(options.enabled ? "disable" : "enable")}>{options.enabled ? say("Desactivar protección", "Turn protection off") : say("Activar protección", "Turn protection on")}</button>
      </div>
      {options.enabled && <div className="pinMode" translate="no">
        <label className="pinOption">
          <input type="checkbox" disabled={busy || (!options.protect_form && !options.signers.some(s=>s.edit_rights?.includes("all")))}
            checked={!!options.protect_form} onChange={()=>void save("protect_form")}/>
          <span>{say("Pedir PIN al tocar Editar","Ask for a PIN when Edit is tapped")}</span>
        </label>
        <small>{options.protect_form ? say("Solo las personas con permiso para todo el formulario pueden abrirlo. El PIN se pide una vez por edición.", "Only people with full form access can open the editor. Enter the PIN once per edit.")
          : say("Al guardar, se pide el PIN por los campos protegidos. Para pedirlo al abrir, asigne «Editar todo el formulario» a una persona.", "A PIN is requested when saving protected fields. To ask on opening, grant someone full form access.")}</small>
      </div>}
      {options.enabled && !options.protect_form && !options.signers.some(s=>s.edit_rights?.includes("all") ||
        (s.edit_rights?.includes("guests") && s.edit_rights?.includes("time"))) &&
        <small role="status">{say("Para cambiar hora e invitados juntos, dé ambos permisos a una misma persona.", "To change both time and guest count in one edit, grant both permissions to the same person.")}</small>}
      {options.signers.map(s => <div key={s.id}>
        <strong>{s.name}</strong> · {s.admin ? say("Administrador", "Administrator") : say("Gerente", "Manager")}
        <div className="rowActions">
          <button type="button" className="secondary" disabled={busy} onClick={() => edit({operation: "permissions", signer: s})}>{say("Editar permisos", "Edit permissions")}</button>
          <button type="button" className="secondary" disabled={busy} onClick={() => edit({operation: "reset", signer: s})}>{say("Restablecer PIN", "Reset PIN")}</button>
          <button type="button" className="secondary" disabled={busy} onClick={() => void save("remove", s)}>{say("Quitar autorización", "Revoke access")}</button>
        </div>
      </div>)}
      {mode && <Modal title={mode.operation === "add" ? say("Agregar persona","Add person") : editingPermissions ? say("Editar permisos","Edit permissions") : say("Restablecer PIN","Reset PIN")} close={()=>{if (!lock.current) edit(null);}}><form className="formStack pinEditor" translate="no" onSubmit={e => {e.preventDefault(); e.stopPropagation(); if (canSave) void save(mode.operation, mode.operation === "add" ? undefined : mode.signer);}}>
        {mode.operation === "add" ? <>
          <label>{say("Nombre de la persona", "Person’s name")}<input value={name} maxLength={120} required disabled={busy} onChange={e => setName(e.target.value)} /></label>
          <label>{say("Puede autorizar como", "Authorization level")}<select value={admin ? "admin" : "manager"} disabled={busy} onChange={e => setAdmin(e.target.value === "admin")}>
            <option value="manager">{say("Gerente", "Manager")}</option>
            <option value="admin">{say("Administrador · puede eliminar reservas con anticipo, en grupo o definitivamente", "Administrator · may delete bookings with deposits, in bulk or permanently")}</option>
          </select></label>
        </> : <strong>{editingPermissions ? say("Permisos de", "Permissions for") : say("Restablecer PIN de", "Reset PIN for")} {mode.signer.name}</strong>}
        {(editingPermissions || mode.operation === "add") && <fieldset className="pinOptions" disabled={busy}>
          <legend>{say("Cambios que puede autorizar", "Changes this person can authorize")}</legend>
          {(["all","client","date","time","guests","deposit"] as EditPermission[]).map(key => {
            const included = key !== "all" && rights.includes("all");
            return <label key={key} className="pinOption">
              <input type="checkbox" checked={included || rights.includes(key)} disabled={included}
                onChange={e => setRights(current => e.target.checked ? [...current,key] : current.filter(it=>it!==key))}/>
              <span>{editPermissions[key][en ? 1 : 0]}</span>
            </label>;
          })}
          <small>{say("Para pedir el PIN al abrir, active «Pedir PIN al tocar Editar» en Seguridad.", "To require a PIN before opening the form, turn on PIN on edit in Security.")}</small>
        </fieldset>}
        {((mode.operation === "permissions" && !mode.signer.admin) || (mode.operation === "add" && !admin)) && <fieldset className="pinOptions" disabled={busy}>
          <legend>{say("Permisos de eliminación", "Deletion permissions")}</legend>
          <label className="pinOption"><input type="checkbox" checked={withoutDeposit} onChange={e => setWithoutDeposit(e.target.checked)} /><span>{say("Eliminar reservas sin anticipo", "Delete reservations without a deposit")}</span></label>
          <label className="pinOption"><input type="checkbox" checked={withDeposit} onChange={e => setWithDeposit(e.target.checked)} /><span>{say("Eliminar reservas con anticipo", "Delete reservations with a deposit")}</span></label>
          <small>{say("Se aplican a una reserva a la vez.", "These permissions apply to one reservation at a time.")}</small>
        </fieldset>}
        {!editingPermissions && <><label>{say("PIN personal de 4 dígitos", "Personal 4-digit PIN")}<input type="password" inputMode="numeric" autoComplete="new-password" required maxLength={4} value={pin} disabled={busy} onChange={e => setPin(e.target.value.replace(/[^0-9]/g,""))} /></label>
        <label>{say("Confirmar PIN", "Confirm PIN")}<input type="password" inputMode="numeric" autoComplete="new-password" required maxLength={4} value={repeat} disabled={busy} onChange={e => setRepeat(e.target.value.replace(/[^0-9]/g,""))} /></label>
        {repeat.length === 4 && pin !== repeat && <span role="status">{say("Los PIN no coinciden.", "The PINs do not match.")}</span>}</>}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="rowActions"><button type="button" className="secondary" disabled={busy} onClick={() => edit(null)}>{say("Cancelar", "Cancel")}</button>
          <button type="submit" className="primary" disabled={!canSave}>{editingPermissions ? say("Guardar permisos", "Save permissions") : say("Guardar PIN", "Save PIN")}</button></div>
      </form></Modal>}
    </>}
  </div>;
}
