"use client";
import { useState } from "react";
import { Modal } from "@/components/dashboard-ui";
import type { DeletionDetails } from "@/lib/reservation-deletion";

export function ReservationDeletionDialog({ en, description, permanent = false, busy, error, onClose, onConfirm }: {
  en: boolean; description: string; permanent?: boolean; busy: boolean; error: string;
  onClose: () => void; onConfirm: (details: DeletionDetails) => void;
}) {
  const [name, setName] = useState("");
  const [reason, setReason] = useState("");
  const ready = Boolean(name.trim() && reason.trim() && !busy);
  const title = permanent
    ? (en ? "Permanently delete reservation" : "Eliminar reservación definitivamente")
    : (en ? "Move to trash" : "Enviar a la papelera");
  return <Modal title={title} close={onClose}>
    <form className="formStack" translate="no" onSubmit={event => {
      event.preventDefault();
      if (ready) onConfirm({ name, reason });
    }}>
      <p>{description}</p>
      <p>{permanent
        ? (en ? "This action cannot be undone." : "Esta acción es irreversible.")
        : (en ? "An administrator can restore the reservation for 365 days. Any linked quote returns to Pending." : "Un administrador puede restaurar la reservación durante 365 días. Si tiene una cotización vinculada, esta vuelve a Pendiente.")}</p>
      <label>{en ? "Name of the person deleting" : "Nombre de quien elimina"}
        <input required maxLength={120} autoComplete="off" value={name} disabled={busy} onChange={event => setName(event.target.value)} />
      </label>
      <label>{en ? "Reason for deletion" : "Motivo de la eliminación"}
        <textarea required maxLength={500} rows={3} value={reason} disabled={busy} onChange={event => setReason(event.target.value)} />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="rowActions">
        <button type="button" className="secondary" disabled={busy} onClick={onClose}>{en ? "Cancel" : "Cancelar"}</button>
        <button type="submit" className="dangerButton" disabled={!ready}>{busy ? (en ? "Processing…" : "Procesando…") : title}</button>
      </div>
    </form>
  </Modal>;
}
