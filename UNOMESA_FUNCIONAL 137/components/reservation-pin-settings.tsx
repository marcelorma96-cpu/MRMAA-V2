"use client";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { checkPinResult, defaultSections, deleteSections, editPermissions, fieldSections, pinSectionLabels, type PinSection, type EditPermission, type PinSettings, type PinSigner } from "@/lib/reservation-deletion";
import { userMessage } from "@/lib/user-message";
import { confirmApp } from "@/components/app-preferences";

import { KeyRound, ChevronDown } from "lucide-react";
import { Modal } from "./dashboard-ui";

export function ReservationPinSettings({ restaurantId, en }: { restaurantId: string; en: boolean }) {
  const say = (es: string, english: string) => en ? english : es;
  const [open, setOpen] = useState(false);
  return <section className="pinSettings teamPin" translate="no">
    <button type="button" className="teamPinToggle" aria-expanded={open} aria-label={say("Configurar PIN", "Configure PINs")} onClick={() => setOpen(value => !value)}>
      <span className="teamPinIcon" aria-hidden="true"><KeyRound size={19}/></span>
      <span className="teamPinCaption">
        <strong>{say("Configurar PIN", "Configure PINs")}</strong>
        <small>{say("Reservaciones y cotizaciones", "Reservations and quotes")}</small>
      </span>
      <ChevronDown className="teamPinArrow" size={19} aria-hidden="true"/>
    </button>
    {open && <PinEditor key={restaurantId} restaurantId={restaurantId} en={en} />}
  </section>;
}

type Editor = { operation: "add" } | { operation: "reset" | "permissions"; signer: PinSigner };
type PinOperation = "section" | "permissions" | "add" | "reset" | "remove" | "enable" | "disable";
function PinEditor({ restaurantId, en }: { restaurantId: string; en: boolean }) {
  const say = (es: string, english: string) => en ? english : es;
  const [options, setOptions] = useState<PinSettings | null>(null);
  const [first,setFirst]=useState("");
  const [chooseFirst,setChooseFirst]=useState(false);
  const selected=options?.protected_sections??defaultSections;
  const fullSigners=options?.signers.filter(s=>s.can_open_form??s.edit_rights?.includes("all"))??[];
  const visible:EditPermission[]=options?.protect_form?["all"]:fieldSections.filter(key=>selected.includes(key));
  const unassigned=fieldSections.filter(key=>selected.includes(key) && !options?.signers.some(s=>s.edit_rights?.includes(key)));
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
    const previous:EditPermission[]=signer?.edit_rights ?? (signer?.admin ? ["client","date","deposit"] : ["client"]);
    setRights(visible.filter(key=>previous.includes(key)));
    setWithoutDeposit(signer?.delete_without_deposit ?? selected.includes("delete_free"));
    setWithDeposit(signer?.delete_with_deposit ?? false);
    setMode(next); setName(""); setAdmin(false); setPin(""); setRepeat(""); setError(""); setNotice("");
  }
  async function save(operation: PinOperation, signer?: PinSigner, section?: PinSection|"all", enabled?:boolean) {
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
      }) : operation === "section" ? await supabase.rpc("v2_set_pin_section", {
        p_restaurant:restaurantId,p_section:section,p_enabled:enabled,p_first:section==="all"&&enabled&&chooseFirst?first:null,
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
      setFirst(""); setChooseFirst(false);
      setNotice(say("Cambios guardados.", "Changes saved."));
    } catch (err: any) {
      setError(err?.code==="UM004"?say("Asigne el formulario completo a otra persona o desactive el PIN al editar.", "Give someone else full form access or turn off PIN on edit."):userMessage(err));
    }
    finally { setPin(""); setRepeat(""); lock.current = false; setBusy(false); }
  }
  function toggleSection(key:PinSection){
    const checked=selected.includes(key);
    return <label className="pinSwitch" key={key}>
      <span>{pinSectionLabels[key][en?1:0]}</span>
      <input type="checkbox" role="switch" checked={checked} disabled={busy || !options?.protected_sections}
        onChange={e=>void save("section",undefined,key,e.currentTarget.checked)}/>
    </label>;
  }
  const editingPermissions = mode?.operation === "permissions";
  const showDeletion=((mode?.operation==="permissions"&&!mode.signer.admin)||(mode?.operation==="add"&&!admin)) && deleteSections.some(k=>selected.includes(k));
  const canSave = !busy && (editingPermissions || (pin.length === 4 && pin === repeat && (mode?.operation !== "add" || Boolean(name.trim()))));
  return <div className="formStack">
    <p>{say("Elija cuándo pedir el PIN en reservaciones y cotizaciones guardadas. Después asigne los permisos a cada persona.", "Choose when to require a PIN for saved reservations and quotes. Then assign permissions to each person.")}</p>
    {!mode && error && <p className="error" role="alert">{error} {options && <button type="button" className="secondary" onClick={()=>{setError("");setVersion(v=>v+1);}}>{say("Actualizar lista","Reload list")}</button>}</p>}
    {!options && (error ? <button type="button" className="secondary" onClick={() => {setError(""); setVersion(v => v + 1);}}>{say("Reintentar", "Retry")}</button> : <p role="status">{say("Cargando…", "Loading…")}</p>)}
    {options && <>
      <p><b>{say("Protección", "Protection")}</b> · {options.enabled ? say("Activada", "On") : say("Desactivada", "Off")}</p>
      <div className="rowActions">
        <button type="button" className="primary" disabled={busy} onClick={() => edit({operation: "add"})}>{say("Agregar persona", "Add person")}</button>
        <button type="button" className="secondary" disabled={busy || (!options.enabled && !options.signers.some(s => s.admin))}
          onClick={() => void save(options.enabled ? "disable" : "enable")}>{options.enabled ? say("Desactivar protección", "Turn protection off") : say("Activar protección", "Turn protection on")}</button>
      </div>
      {!options.protected_sections && <p role="alert">{say("Aplique el SQL 97 para configurar el PIN por sección.","Install SQL 97 to configure PIN sections.")}</p>}
      {!options.enabled && <small>{say("Puede preparar los permisos ahora. Active la protección con al menos un administrador para empezar a pedir el PIN.","Set up permissions now. Add an administrator and turn on protection to start requiring a PIN.")}</small>}
      <div className="pinPolicy" translate="no">
        <div className="pinPolicyTitle"><strong>{say("Cuándo pedir el PIN","When to ask for a PIN")}</strong>
          <small role="status">{busy?say("Guardando…","Saving…"):notice}</small></div>
        {options.enabled && <div className="pinPolicyCard">
          <label className="pinSwitch">
            <span>{say("Pedir PIN al tocar Editar","Ask for a PIN when Edit is tapped")}</span>
            <input type="checkbox" role="switch" disabled={busy||!options.protected_sections} checked={!!options.protect_form || chooseFirst}
              onChange={e=>{
                if(chooseFirst){setChooseFirst(false);setFirst("");return;}
                if(e.currentTarget.checked && !fullSigners.length){setChooseFirst(true);return;}
                void save("section",undefined,"all",e.currentTarget.checked);
              }}/>
          </label>
          {chooseFirst ? <div className="pinFirst">
            <label>{say("¿Quién podrá abrir el formulario completo?","Who can open the entire form?")}
              <select value={first} disabled={busy} onChange={e=>setFirst(e.target.value)}>
                <option value="">{say("Seleccionar persona","Select a person")}</option>
                {options.signers.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <button className="primary" type="button" disabled={!first||busy} onClick={()=>void save("section",undefined,"all",true)}>{say("Activar PIN al editar","Enable PIN on edit")}</button>
          </div> : <small>{options.protect_form?say("Se pide un solo PIN antes de abrir el formulario completo. Desactive esta opción para elegir los campos por separado.","One PIN is required before opening the entire form. Turn this off to choose individual fields."):
           say("Si lo activa, se pedirá el PIN antes de abrir el formulario y se conservará su selección por campo.","When enabled, a PIN is required before opening the form. Your individual field choices are retained.")}</small>}
          {fullSigners.length>0 && <small>{say("Formulario completo","Entire form")} · {fullSigners.map(s=>s.name).join(", ")}</small>}
        </div>}
        {!options.protect_form && <div className="pinPolicyCard">
          <h4>{say("Al guardar cambios","When saving changes")}</h4>
          {fieldSections.map(toggleSection)}
          {options.enabled && unassigned.length>0 && <small className="pinNoSigner" role="status">
            {say("Falta asignar quién puede autorizar estos cambios","Assign someone to authorize these changes")}
            {" · "}{unassigned.map(k=>pinSectionLabels[k][en?1:0]).join(", ")}.
            {" "}{say("Use «Editar permisos» en la lista de personas.","Use “Edit permissions” in the list of people.")}
          </small>}
          <small>{say("Solo los campos activos aparecerán al asignar permisos. Al reactivar un campo, se recuperan sus permisos anteriores.","Only enabled fields appear when assigning permissions. Enabling a field again restores its previous permissions.")}</small>
        </div>}
        <div className="pinPolicyCard">
          <h4>{say("Al eliminar una reserva","When deleting a reservation")}</h4>
          {deleteSections.map(toggleSection)}
          <small>{say("El nombre y el motivo siempre se registran. Con la protección activa, eliminar en grupo o definitivamente requiere PIN de administrador.","Name and reason are always recorded. When protection is on, bulk and permanent deletions require an administrator PIN.")}</small>
        </div>
      </div>
      <strong>{say("Personas autorizadas","Authorized people")}</strong>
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
        {(editingPermissions || mode.operation === "add") && visible.length>0 && <fieldset className="pinOptions" disabled={busy}>
          <legend>{say("Cambios que puede autorizar", "Changes this person can authorize")}</legend>
          {visible.map(key=><label key={key} className="pinOption">
            <input type="checkbox" checked={rights.includes(key)}
              onChange={e => {const checked=e.currentTarget.checked;setRights(current => checked ? [...current,key] : current.filter(it=>it!==key));}}/>
            <span>{editPermissions[key][en ? 1 : 0]}</span>
          </label>)}
        </fieldset>}
        {showDeletion && <fieldset className="pinOptions" disabled={busy}>
          <legend>{say("Permisos de eliminación", "Deletion permissions")}</legend>
          {selected.includes("delete_free") && <label className="pinOption"><input type="checkbox" checked={withoutDeposit} onChange={e => setWithoutDeposit(e.target.checked)} /><span>{say("Eliminar reservas sin anticipo", "Delete reservations without a deposit")}</span></label>}
          {selected.includes("delete_paid") && <label className="pinOption"><input type="checkbox" checked={withDeposit} onChange={e => setWithDeposit(e.target.checked)} /><span>{say("Eliminar reservas con anticipo", "Delete reservations with a deposit")}</span></label>}
          <small>{say("Se aplican a una reserva a la vez.", "These permissions apply to one reservation at a time.")}</small>
        </fieldset>}
        {!visible.length&&!showDeletion&&mode.operation!=="reset"&&<small>{say("No hay permisos individuales activos para esta persona. Puede elegirlos en «Cuándo pedir el PIN».","No individual permissions are enabled for this person. Choose them in When to ask for a PIN.")}</small>}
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
