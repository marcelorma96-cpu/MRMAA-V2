import { validateScheduleRange, type ScheduleRow } from "./schedule-range";
import { normalizeSchedule } from "./schedule-undo";

const DAY = 86_400_000;
const utc = (date: string) => Date.parse(`${date}T12:00:00Z`);
const dateAt = (time: number) => new Date(time).toISOString().slice(0, 10);

export function scheduleCopyDates(from: string, to: string, destination: string) {
  validateScheduleRange(from, to);
  validateScheduleRange(destination, destination);
  const days = Math.round((utc(to) - utc(from)) / DAY) + 1;
  if (days > 366) throw new Error("Seleccione un período de hasta 366 días.");
  const end = dateAt(utc(destination) + (days - 1) * DAY);
  validateScheduleRange(destination, end);
  if (end > "9999-12-31") throw new Error("Seleccione un rango de fechas válido.");
  return { days, end, offset: utc(destination) - utc(from) };
}

export function prepareScheduleCopy(source: ScheduleRow[], existing: ScheduleRow[], employeeIds: string[], from: string, to: string, destination: string, options: { replaceExisting?: boolean } = {}) {
  const dates = scheduleCopyDates(from, to, destination);
  const selected = new Set(employeeIds);
  if (!selected.size) throw new Error("Seleccione uno o varios empleados.");
  if (selected.size * dates.days > 5000) throw new Error("Seleccione menos empleados o un período más corto (máximo 5000 días de empleado).");
  const occupied = new Map(existing.map(row => [`${row.employee_id}|${row.work_date}`, row]));
  const targets = new Set<string>();
  const payload: Omit<ScheduleRow, "id">[] = [];
  const before: ScheduleRow[] = [];
  let skipped = 0, vacations = 0, protectedVacations = 0, created = 0, replaced = 0, unchanged = 0;
  for (const row of source) {
    if (!selected.has(row.employee_id) || row.work_date < from || row.work_date > to) continue;
    if (row.entry_type === "vacation") { vacations++; continue; }
    const work_date = dateAt(utc(row.work_date) + dates.offset);
    const key = `${row.employee_id}|${work_date}`;
    if (targets.has(key)) throw new Error("Casillas repetidas.");
    targets.add(key);
    const previous = occupied.get(key);
    if (previous?.entry_type === "vacation") { skipped++; protectedVacations++; continue; }
    if (previous && !options.replaceExisting) { skipped++; continue; }
    const next = { employee_id: row.employee_id, work_date, area_id: row.area_id, entry_type: row.entry_type,
      shift_id: row.entry_type === "work" ? row.shift_id : null, color: row.color || null,
      break_start: row.entry_type === "work" ? row.break_start : null,
      break_end: row.entry_type === "work" ? row.break_end : null, notes: row.notes || "" };
    if (previous && JSON.stringify(normalizeSchedule(previous)) === JSON.stringify(normalizeSchedule({ ...next, id: previous.id }))) { unchanged++; continue; }
    payload.push(next);
    if (previous) { before.push(normalizeSchedule(previous)); replaced++; }
    else created++;
  }
  return { payload, before, skipped, vacations, protectedVacations, created, replaced, unchanged, end: dates.end };
}
