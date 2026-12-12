import type { SupabaseClient } from "@supabase/supabase-js";

export type DeletionDetails = { name: string; reason: string; approval?: { signer: string; pin: string } };
export const editPermissions = {
  all: ["Editar todo el formulario", "Edit the entire form"],
  area: ["Cambiar área", "Change area"],
  guests: ["Cambiar cantidad de invitados", "Change guest count"],
  time: ["Cambiar hora del evento", "Change event time"],
  client: ["Cambiar cliente o nombre", "Change customer or name"], date: ["Cambiar fecha del evento", "Change event date"], deposit: ["Cambiar anticipo o forma de pago", "Change deposit or payment method"]} as const;
export type EditPermission = keyof typeof editPermissions;
export const pinSectionLabels = {
  client: ["Cliente o nombre", "Customer or name"], date: ["Fecha del evento", "Event date"],
  time: ["Hora del evento", "Event time"], guests: ["Cantidad de invitados", "Guest count"],
  area: ["Área", "Area"], deposit: ["Anticipo o forma de pago", "Deposit or payment method"],
  delete_free: ["Eliminar sin anticipo", "Delete without a deposit"], delete_paid: ["Eliminar con anticipo", "Delete with a deposit"],
} as const;
export type PinSection = keyof typeof pinSectionLabels;
export const fieldSections = ["client","date","time","guests","area","deposit"] as const;
export const deleteSections = ["delete_free","delete_paid"] as const;
export const defaultSections: PinSection[] = [...fieldSections.filter(k=>k!=="area"), ...deleteSections];
export type PinSigner = { can_open_form?: boolean; id: string; name: string; admin: boolean; digits?: 4 | 6; edit_rights?: EditPermission[]; delete_without_deposit?: boolean; delete_with_deposit?: boolean };
export type PinSettings = { protected_sections?: PinSection[]; enabled: boolean; protect_form?: boolean; signers: PinSigner[] };
export type PinPrompt = PinSettings & { count: number; deposit: number; admin_required: boolean };

const pinErrors: Record<string, [string, string]> = {
  need_full: ["Asigne el permiso de formulario completo a otra persona antes de continuar.", "Give someone full form access first."],
  need_admin: ["Debe quedar al menos una persona con PIN de administrador para activar o mantener la protección.", "At least one administrator PIN is required to enable or keep protection."],
  format: ["El PIN debe tener 4 dígitos.", "Enter a 4-digit PIN."],
  name: ["Escriba el nombre de la persona que autoriza.", "Enter the authorizer’s name."],
  duplicate_name: ["Ya hay una persona registrada con ese nombre.", "A person with this name is already registered."],
  duplicate_pin: ["Elija otro PIN personal.", "Choose a different personal PIN."],
  invalid_pin: ["El PIN es incorrecto para la persona seleccionada.", "Incorrect PIN for the selected person."],
  locked: ["PIN bloqueado temporalmente. Espere 15 minutos o pida al administrador que lo restablezca.", "This PIN is temporarily locked. Wait 15 minutes or ask an administrator to reset it."],
  deletion_not_allowed: ["Esta persona no tiene permiso para eliminar esta reserva. Vuelva a abrir la confirmación y elija a una persona autorizada.", "This person cannot delete this reservation. Reopen the confirmation and select an authorized person."],
  edit_not_allowed: ["El PIN seleccionado no autoriza todos los cambios.", "This PIN cannot authorize all of these changes."],
  admin_required: ["Esta eliminación requiere el PIN de un administrador. Vuelva a abrir la confirmación.", "An administrator PIN is required. Reopen the confirmation."],
  refresh: ["La selección o la configuración cambió. Cierre y vuelva a abrir para actualizar.", "The selection or settings changed. Close and reopen to refresh."],
};
export function checkPinResult(code: unknown, en: boolean) {
  if (code === "ok") return;
  const entry = typeof code === "string" && pinErrors[code] || pinErrors.refresh;
  throw new Error(entry[en ? 1 : 0]);
}

export async function deleteReservations(
  client: SupabaseClient, restaurantId: string, ids: string[], details: DeletionDetails, permanent = false, en = false,
) {
  const args = { p_restaurant: restaurantId, p_ids: ids, p_reason: details.reason.trim(), p_permanent: permanent };
  if (details.approval) {
    const { data, error } = await client.rpc("v2_delete_reservations_with_pin", {
      ...args, p_signer: details.approval.signer, p_pin: details.approval.pin,
    });
    if (error) throw error;
    checkPinResult(data, en);
    return;
  }
  const { error } = await client.rpc("v2_delete_reservations_with_reason", { ...args, p_name: details.name.trim() });
  if (error) throw error;
}
