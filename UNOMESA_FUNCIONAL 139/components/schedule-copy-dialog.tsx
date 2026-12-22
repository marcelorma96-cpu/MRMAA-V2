"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, CalendarDays, Users } from "lucide-react";
import { Modal } from "@/components/dashboard-ui";
import { useAppPreferences } from "@/components/app-preferences";
import { supabase, SESSION_SIGN_OUT_EVENT } from "@/lib/supabase";
import { requirePermission } from "@/lib/permissions";
import { readScheduleRange } from "@/lib/schedule-range";
import { prepareScheduleCopy, scheduleCopyDates } from "@/lib/schedule-copy";
import { userMessage } from "@/lib/user-message";
import { translate } from "@/lib/translations";
import type { Area, Employee } from "@/components/schedules-module";
import { scheduleChanges, type ScheduleChange, type ScheduleAction, type ScheduleActionLabel } from "@/lib/schedule-undo";
import "./schedule-copy-dialog.css";

type Preview = ReturnType<typeof prepareScheduleCopy> & { user: string };
const addDays = (value: string, days: number) => new Date(Date.parse(value + "T12:00:00Z") + days * 86400000).toISOString().slice(0, 10);
export function ScheduleCopyDialog({ restaurantId, month, employees, areas, initialArea="", close, onSaved, apply }: {
  restaurantId: string; month: string; employees: Employee[]; areas: Area[]; initialArea?:string; close: () => void; onSaved: () => void;
  apply: (changes:ScheduleChange[],label:ScheduleActionLabel)=>Promise<ScheduleAction|null>;
}) {
  const { language } = useAppPreferences(), en = language === "en";
  const tx = (es: string, english: string) => en ? english : es;
  const [from, setFrom] = useState(`${month}-01`), [to, setTo] = useState(`${month}-07`);
  const [destination, setDestination] = useState(`${month}-08`);
  const [area, setArea] = useState(initialArea==="unassigned"?"none":initialArea), [search, setSearch] = useState("");
  // null means everyone in the chosen area; a manual selection is always explicit.
  const [selected, setSelected] = useState<string[] | null>(null);
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!preview) return;
    const frame = requestAnimationFrame(() => {
      summaryRef.current?.scrollIntoView?.({block: "start", behavior: "auto"});
      summaryRef.current?.focus({preventScroll: true});
    });
    return () => cancelAnimationFrame(frame);
  }, [preview]);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [done, setDone] = useState<number | null>(null);
  const locked = useRef(false), mounted = useRef(true), revision = useRef(0);
  const identity = useRef<string | null | undefined>(undefined);
  const current = useRef({ restaurantId, employees }); current.current = { restaurantId, employees };
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; revision.current++; }; }, []);
  useEffect(() => {
    const clear = () => { revision.current++; setPreview(null); setDone(null); setError(""); };
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      const next = session?.user.id ?? null;
      if (identity.current !== undefined && identity.current !== next) clear();
      identity.current = next;
    });
    window.addEventListener(SESSION_SIGN_OUT_EVENT, clear);
    return () => { data.subscription.unsubscribe(); window.removeEventListener(SESSION_SIGN_OUT_EVENT, clear); };
  }, []);
  const areaNames = useMemo(() => new Map(areas.map(a => [a.id, a.name])), [areas]);
  const eligible = employees.filter(e => e.active && (area === "" || (area === "none" ? !e.area_id : e.area_id === area)));
  const visible = eligible.filter(e => `${e.name} ${e.employee_code} ${areaNames.get(e.area_id || "") || ""}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  const ids = selected === null ? eligible.map(e => e.id) : selected.filter(id => eligible.some(e => e.id === id));
  const reset = () => { revision.current++; setPreview(null); setDone(null); setError(""); };
  const employeeScope = ids.slice().sort().join("|");
  const previousScope = useRef({restaurantId, employeeScope});
  useEffect(() => {
    if (previousScope.current.restaurantId !== restaurantId || previousScope.current.employeeScope !== employeeScope) {
      revision.current++; setPreview(null); setDone(null);
      previousScope.current = {restaurantId, employeeScope};
    }
  }, [restaurantId, employeeScope]);
  let end = "", dayCount = 0;
  try { const range = scheduleCopyDates(from, to, destination); end = range.end; dayCount = range.days; } catch { /* Review displays date validation. */ }
  const dateLabel = (value: string) => new Date(value + "T12:00:00").toLocaleDateString(en ? "en-US" : "es-GT", { day: "numeric", month: "short", year: "numeric" });
  const dismiss = () => { if (!locked.current) close(); };
  const valid = (entered: number) => mounted.current && entered === revision.current && current.current.restaurantId === restaurantId;
  async function userId() {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    if (!data.session?.user.id) throw new Error(tx("Tu sesión cambió. Vuelve a abrir Horarios.", "Your session changed. Reopen Schedules."));
    if (identity.current === undefined) identity.current = data.session.user.id;
    return data.session.user.id;
  }
  function changeFrom(value: string) {
    setFrom(value);
    try {
      scheduleCopyDates(value, value, value);
      if (dayCount > 0) {
        const nextTo = addDays(value, dayCount - 1);
        scheduleCopyDates(value, nextTo, value);
        if (destination === addDays(to, 1)) {
          const nextDestination = addDays(nextTo, 1);
          scheduleCopyDates(value, nextTo, nextDestination);
          setDestination(nextDestination);
        }
        setTo(nextTo);
      }
    } catch { /* The chosen dates stay visible for correction before review. */ }
    reset();
  }
  function preset(days: number) {
    try {
      scheduleCopyDates(from, from, from);
      const nextTo = addDays(from, days - 1), nextDestination = addDays(from, days);
      scheduleCopyDates(from, nextTo, nextDestination);
      setTo(nextTo); setDestination(nextDestination); reset();
    }
    catch { setError(tx("Elige primero una fecha de origen válida.", "Choose a valid source date first.")); }
  }
  async function review() {
    if (locked.current) return;
    const entered = revision.current;
    locked.current = true; setBusy(true); setError(""); setDone(null); setPreview(null);
    try {
      const range = scheduleCopyDates(from, to, destination);
      prepareScheduleCopy([], [], ids, from, to, destination);
      const user = await userId();
      await requirePermission(supabase, restaurantId, "canManageSchedules");
      if (!valid(entered)) return;
      const [source, existing] = await Promise.all([
        readScheduleRange(supabase, restaurantId, from, to),
        readScheduleRange(supabase, restaurantId, destination, range.end),
      ]);
      if (!valid(entered)) return;
      if (await userId() !== user) throw new Error(tx("Tu sesión cambió. Revisa la copia nuevamente.", "Your session changed. Review the copy again."));
      if (valid(entered)) setPreview({ ...prepareScheduleCopy(source, existing, ids, from, to, destination, { replaceExisting }), user });
    } catch (error) { if (valid(entered)) setError(translate(userMessage(error), language)); }
    finally { locked.current = false; if (mounted.current) setBusy(false); }
  }
  async function copy() {
    if (locked.current || !preview?.payload.length) return;
    const entered = revision.current, reviewed = preview;
    locked.current = true; setBusy(true); setError("");
    try {
      if (await userId() !== reviewed.user) throw new Error(tx("Tu sesión cambió. Revisa la copia nuevamente.", "Your session changed. Review the copy again."));
      await requirePermission(supabase, restaurantId, "canManageSchedules");
      if (!valid(entered)) return;
      if (await userId() !== reviewed.user) throw new Error(tx("Tu sesión cambió. Revisa la copia nuevamente.", "Your session changed. Review the copy again."));
      if (!valid(entered)) return;
      if (reviewed.payload.some(row => !current.current.employees.some(employee => employee.active && employee.id === row.employee_id))) {
        throw new Error(tx("Un empleado ya no está activo. Revisa la selección antes de copiar.", "An employee is no longer active. Review the selection before copying."));
      }
      // The RPC compares the reviewed snapshots atomically, including empty cells.
      const result = await apply(scheduleChanges(reviewed.payload, reviewed.before), "copy");
      if (valid(entered)) { setDone(result?.count || 0); setPreview(null); onSaved(); }
    } catch (error) { if (valid(entered)) { setPreview(null); setError(translate(userMessage(error), language)); } }
    finally { locked.current = false; if (mounted.current) setBusy(false); }
  }
  return <Modal title={tx("Copiar horarios", "Copy schedules")} close={dismiss}>
    <div className="scheduleCopyDialog scheduleCopySimple" translate="no" onKeyDown={e => { if (e.key === "Escape") { e.stopPropagation(); dismiss(); } }}>
      <p className="scheduleCopyIntro">{tx("Repite los horarios de tus empleados en otras fechas.", "Repeat your employees’ schedules on other dates.")}</p>
      <fieldset disabled={busy}>
        <legend><CalendarDays size={17}/>{tx("1. Qué fechas copiar", "1. Choose dates to copy")}</legend>
        <div className="scheduleCopyPresets" aria-label={tx("Duración del período", "Period length")}>
          {[1,7,14].map(days => <button type="button" key={days} aria-pressed={dayCount === days} onClick={() => preset(days)}>{days === 1 ? tx("Un día", "One day") : days === 7 ? tx("Una semana", "One week") : tx("Dos semanas", "Two weeks")}</button>)}
        </div>
        <div className="scheduleCopyDates">
          <label>{tx("Desde", "From")}<input autoFocus type="date" required value={from} onChange={e => changeFrom(e.target.value)}/></label>
          <label>{tx("Hasta", "Through")}<input type="date" required min={from} value={to} onChange={e => { setTo(e.target.value); reset(); }}/></label>
        </div>
      </fieldset>
      <ArrowDown className="scheduleCopyArrow" size={20} aria-hidden="true"/>
      <fieldset disabled={busy}>
        <legend><CalendarDays size={17}/>{tx("2. Dónde pegarlos", "2. Choose where to paste")}</legend>
        <label>{tx("Pegar a partir del", "Paste starting on")}<input type="date" required value={destination} onChange={e => { setDestination(e.target.value); reset(); }}/></label>
        {end && <p className="scheduleCopyRange">{dayCount === 1 ? dateLabel(destination) : `${dateLabel(destination)} — ${dateLabel(end)}`}<small>{dayCount} {tx(dayCount === 1 ? "día" : "días", dayCount === 1 ? "day" : "days")}</small></p>}
        <label className="scheduleCopyReplace"><input type="checkbox" checked={replaceExisting} onChange={e => { setReplaceExisting(e.target.checked); reset(); }}/><span>{tx("Reemplazar horarios existentes", "Replace existing schedules")}<small>{replaceExisting ? tx("Revisarás los reemplazos antes de guardar.", "Review replacements before saving.") : tx("Solo se llenarán las casillas vacías.", "Only empty cells will be filled.")}</small></span></label>
      </fieldset>
      <fieldset disabled={busy} className="scheduleCopyPeopleSection">
        <legend><Users size={17}/>{tx("Empleados", "Employees")}</legend>
        <details>
          <summary>{ids.length} {tx("empleados", "employees")} · {area === "none" ? tx("Sin área", "No area") : areaNames.get(area) || tx("Todas las áreas", "All areas")}<span>{tx("Cambiar", "Change")}</span></summary>
          <div className="scheduleCopyPeopleControls">
            <label>{tx("Área", "Area")}<select value={area} onChange={e => { setArea(e.target.value); setSelected(null); reset(); }}>
              <option value="">{tx("Todas las áreas", "All areas")}</option><option value="none">{tx("Sin área", "No area")}</option>
              {areas.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select></label>
            <input type="search" aria-label={tx("Buscar empleados", "Search employees")} placeholder={tx("Buscar empleado…", "Search employees…")} value={search} onChange={e => setSearch(e.target.value)}/>
            <div className="scheduleCopySelection"><span>{ids.length} {tx("seleccionados", "selected")}</span><button type="button" onClick={() => { setSelected([...new Set([...ids, ...visible.map(e => e.id)])]); reset(); }}>{tx("Seleccionar visibles", "Select visible")}</button><button type="button" onClick={() => { setSelected([]); reset(); }}>{tx("Limpiar", "Clear")}</button></div>
            <div className="scheduleCopyEmployees" role="group" aria-label={tx("Empleados a copiar", "Employees to copy")}>
              {visible.map(e => <label key={e.id}><input type="checkbox" checked={ids.includes(e.id)} onChange={event => { setSelected(event.target.checked ? [...ids, e.id] : ids.filter(id => id !== e.id)); reset(); }}/><span>{e.name}{e.employee_code ? ` · ${e.employee_code}` : ""}<small>{areaNames.get(e.area_id || "") || tx("Sin área", "No area")}</small></span></label>)}
              {!visible.length && <p>{tx("No hay empleados que coincidan con este filtro.", "No employees match this filter.")}</p>}
            </div>
          </div>
        </details>
      </fieldset>
      <small className="scheduleCopyFootnote">{tx("Las vacaciones no se copian ni se reemplazan. Las casillas vacías del origen no borran horarios.", "Vacations are neither copied nor replaced. Empty source cells do not clear schedules.")}</small>
      {error && <p className="moduleNotice moduleError" role="alert">{error}</p>}
      {preview && <div ref={summaryRef} className="scheduleCopySummary" role="status" tabIndex={-1}>
        <strong>{preview.payload.length ? tx("Revisa antes de guardar", "Review before saving") : tx("No hay horarios que cambiar", "No schedules need changing")}</strong>
        <div className="scheduleCopyCounts"><span><b>{preview.created}</b>{tx("nuevos", "new")}</span><span className={preview.replaced ? "scheduleCopyWarning" : ""}><b>{preview.replaced}</b>{tx("se reemplazan", "replaced")}</span></div>
        {(preview.skipped > 0 || preview.unchanged > 0) && <span>{preview.skipped + preview.unchanged} {tx("casillas existentes se conservan", "existing cells kept")}</span>}
        {(preview.vacations > 0 || preview.protectedVacations > 0) && <span>{preview.vacations} {tx("vacaciones no copiadas", "vacation days not copied")} · {preview.protectedVacations} {tx("vacaciones protegidas en destino", "vacation days kept at destination")}</span>}
        {!!preview.payload.length && <>
          <details className="scheduleCopyDestinations"><summary>{tx("Ver destinos", "View destinations")}</summary><ul>{preview.payload.map(row => <li key={`${row.employee_id}|${row.work_date}`}><span>{employees.find(e => e.id === row.employee_id)?.name || row.employee_id}<small>{dateLabel(row.work_date)}</small></span><b>{preview.before.some(before => before.employee_id === row.employee_id && before.work_date === row.work_date) ? tx("Reemplazar", "Replace") : tx("Nuevo", "New")}</b></li>)}</ul></details>
          <span>{tx("Podrás revertir esta copia con Deshacer.", "You can revert this copy with Undo.")}</span>
        </>}
      </div>}
      {done !== null && <p className="moduleNotice" role="status">{done ? tx(`${done} horarios copiados. Puedes usar Deshacer para volver al estado anterior.`, `${done} schedules copied. Use Undo to restore the previous state.`) : tx("No se realizaron cambios.", "No changes were made.")}</p>}
      <div className="scheduleCopyActions">
        <button type="button" disabled={busy} onClick={dismiss}>{tx("Cerrar", "Close")}</button>
        {preview ? <><button type="button" disabled={busy} onClick={reset}>{tx("Cambiar selección", "Change selection")}</button><button type="button" className="primary" disabled={busy || !preview.payload.length} onClick={() => void copy()}>{busy ? tx("Guardando…", "Saving…") : tx("Confirmar copia", "Confirm copy")}</button></>
          : <button type="button" className="primary" disabled={busy || !ids.length} onClick={() => void review()}>{busy ? tx("Revisando…", "Checking…") : tx("Revisar copia", "Review copy")}</button>}
      </div>
    </div>
  </Modal>;
}
