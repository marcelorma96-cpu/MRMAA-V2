import type { EditPermission } from "./reservation-deletion";

type EventValues = {
  client_name?: string | null; client_id?: string | null; event_date?: string | null;
  event_time?: string | null; guests?: number | string | null;
  deposit?: number | string | null; payment_method?: string | null;
};
export type EditFields = Partial<Record<keyof EventValues, string | number | null>>;
export type EventEdit = {
  entity: "v2_quotes" | "v2_reservations"; id: string; before: EditFields; after: EditFields;
  customer?: {phone: string; email: string};
};
function normalized(event: EventValues) {
  const deposit = Number(event.deposit) || 0;
  return {client_name: (event.client_name ?? "").trim(), client_id: event.client_id || null,
    guests: Number(event.guests) || 0,
    event_time: event.event_time ? (event.event_time.length === 5 ? event.event_time + ":00" : event.event_time.split(".")[0]) : null,
    event_date: event.event_date || null, deposit, payment_method: deposit ? (event.payment_method ?? "").trim() : ""};
}
export function eventEdit(entity: EventEdit["entity"], saved: EventValues & {id: string}, values: EventValues,
  contact: {phone: string; email: string}): EventEdit {
  const old = normalized(saved), next = normalized(values);
  const before: EditFields = {}, after: EditFields = {};
  for (const key of Object.keys(next) as (keyof EventValues)[]) {
    if (old[key] !== next[key]) { before[key] = old[key]; after[key] = next[key]; }
  }
  const customer = !next.client_id && ("client_name" in after || "client_id" in after) ? contact : undefined;
  return {entity, id:saved.id, before, after, customer};
}
export function requiredPermissions(change: EventEdit): EditPermission[] {
  const keys = change.after, required: EditPermission[] = [];
  if ("client_name" in keys || "client_id" in keys || change.customer) required.push("client");
  if ("event_date" in keys) required.push("date");
  if ("deposit" in keys || "payment_method" in keys) required.push("deposit");
  if ("guests" in keys) required.push("guests");
  if ("event_time" in keys) required.push("time");
  return required;
}
export function eventEditFromError(error: unknown): EventEdit | null {
  if (!error || typeof error !== "object" || !("code" in error) || !["UM001","UM002"].includes(String(error.code)) ||
      !("details" in error) || typeof error.details !== "string") return null;
  try {
    const data = JSON.parse(error.details);
    if (!["v2_quotes","v2_reservations"].includes(data.entity) || typeof data.id !== "string") return null;
    if (error.code === "UM001") return {...data, before:{client_name:data.before ?? ""}, after:{client_name:data.after}};
    if (data.before && data.after && typeof data.before === "object" && typeof data.after === "object") return data;
  } catch { /* Unrecognized errors use the form's usual error display. */ }
  return null;
}
