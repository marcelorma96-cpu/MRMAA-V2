"use client";
import { useState, useEffect } from "react";
import { Modal } from "@/components/dashboard-ui";
import { supabase } from "@/lib/supabase";
import { userMessage } from "@/lib/user-message";
import { useAppPreferences } from "@/components/app-preferences";
import type { DeletionDetails, PinPrompt } from "@/lib/reservation-deletion";

export function ReservationDeletionDialog({ en, restaurantId, ids, description, permanent = false, busy, error, onClose, onConfirm }: {
  en: boolean; restaurantId: string; ids: string[]; description: string; permanent?: boolean; busy: boolean; error: string;
  onClose: () => void; onConfirm: (details: DeletionDetails) => void;
}) {
  const [name, setName] = useState("");
  const [reason, setReason] = useState("");
  const { money, t } = useAppPreferences();
  const [signer, setSigner] = useState("");
  const [pin, setPin] = useState("");
  const [prompt, setPrompt] = useState<PinPrompt | null>(null);
  const [loadError, setLoadError] = useState("");
  const [retry, setRetry] = useState(0);
  const selection = ids.join(",");
  useEffect(() => {
    const controller = new AbortController();
    setPrompt(null); setLoadError(""); setSigner(""); setPin("");
    async function load() {
      try {
        const { data, error } = await supabase.rpc("v2_reservation_pin_prompt", {
          p_restaurant: restaurantId, p_ids: selection.split(","), p_permanent: permanent,
        }).abortSignal(controller.signal);
        if (error) throw error;
        if (!controller.signal.aborted) setPrompt(data as PinPrompt);
      } catch (failure) {
        if (!controller.signal.aborted) setLoadError(userMessage(failure));
      }
    }
    void load();
    return () => controller.abort();
  }, [restaurantId, selection, permanent, retry]);
  const selectedSigner = prompt?.signers.find(person => person.id === signer);
  // Earlier servers return six-digit signers without length metadata.
  const pinDigits = selectedSigner?.digits ?? 6;
  const validPin = selectedSigner && pin.length === pinDigits && /^[0-9]+$/.test(pin);
  const ready = Boolean(prompt && reason.trim() && !busy && (prompt.enabled ? validPin : name.trim()));
  const title = permanent
    ? (en ? "Permanently delete reservation" : "Eliminar reservación definitivamente")
    : (en ? "Move to trash" : "Enviar a la papelera");
  return <Modal title={title} close={onClose}>
    <form className="formStack" translate="no" onSubmit={event => {
      event.preventDefault();
      if (ready && prompt) {
        onConfirm(prompt.enabled ? { name: "", reason, approval: { signer, pin } } : { name, reason });
        setPin("");
      }
    }}>
      <p>{description}</p>
      <p>{permanent
        ? (en ? "This action cannot be undone." : "Esta acción es irreversible.")
        : (en ? "An administrator can restore the reservation for 365 days. Any linked quote returns to Pending." : "Un administrador puede restaurar la reservación durante 365 días. Si tiene una cotización vinculada, esta vuelve a Pendiente.")}</p>
      <label>{en ? "Reason for deletion" : "Motivo de la eliminación"}
        <textarea required maxLength={500} rows={3} value={reason} disabled={busy} onChange={event => setReason(event.target.value)} />
      </label>
      <div className="formStack deletionAuthorization" aria-busy={!prompt && !loadError}>
      {loadError && <div role="alert">{t(loadError)} <button type="button" className="secondary" onClick={() => setRetry(n => n + 1)}>{en ? "Retry" : "Reintentar"}</button></div>}
      {!prompt && !loadError && <p role="status">{en ? "Checking authorization…" : "Consultando autorización…"}</p>}
      {prompt && prompt.deposit > 0 && <p><b>{en ? "Deposit on selected reservations" : "Anticipo en las reservas seleccionadas"}</b> · {money(prompt.deposit)}</p>}
      {prompt?.enabled && <>
        {prompt.admin_required && <p>{en ? "An administrator must authorize this deletion." : "Un administrador debe autorizar esta eliminación."}</p>}
        <label>{en ? "Authorized by" : "Persona que autoriza"}
          <select required value={signer} disabled={busy} onChange={event => { setSigner(event.target.value); setPin(""); }}>
            <option value="">{en ? "Select a person" : "Seleccionar persona"}</option>
            {prompt.signers.filter(person => !prompt.admin_required || person.admin).map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
          </select>
        </label>
        <label>{selectedSigner ? (en ? `${pinDigits}-digit PIN` : `PIN de ${pinDigits} dígitos`) : "PIN"} <input type="password" inputMode="numeric" autoComplete="off" maxLength={pinDigits} required value={pin} disabled={busy || !selectedSigner}
          onChange={event => setPin(event.target.value.replace(/[^0-9]/g, ""))} /></label>
      </>}
      {prompt && !prompt.enabled && <label>{en ? "Name of the person deleting" : "Nombre de quien elimina"}
        <input required maxLength={120} autoComplete="off" value={name} disabled={busy} onChange={event => setName(event.target.value)} />
      </label>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="rowActions">
        <button type="button" className="secondary" disabled={busy} onClick={onClose}>{en ? "Cancel" : "Cancelar"}</button>
        <button type="submit" className="dangerButton" disabled={!ready}>{busy ? (en ? "Processing…" : "Procesando…") : title}</button>
      </div>
    </form>
  </Modal>;
}
