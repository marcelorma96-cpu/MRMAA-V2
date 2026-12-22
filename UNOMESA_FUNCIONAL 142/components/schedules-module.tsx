"use client";
import {usePanelSwipe} from "./use-panel-swipe";
import {useRefreshTask} from "./pull-refresh";
import {CatalogSetupNotice} from "./catalog-setup-notice";
import {useModulePending} from "./presentation-loading";
import {AppOptions,AppContextPanel,useAppMode} from "./app-context";
import { useSuccessToast } from "@/components/success-toast";
import { readCatalog } from "@/lib/account-access";
import { SCHEDULE_COLORS, scheduleCellColor, scheduleEntryLabel, scheduleShiftLabel, scheduleEndpointLabel } from "@/lib/schedule-range";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ChevronRight, PanelRightOpen, Copy, FileDown, FileSpreadsheet, Info, Maximize2, Minimize2, Move, Printer, Trash2, Undo2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { requirePermission, ACCESS_DENIED } from "@/lib/permissions";
import { needsNativePdfViewer, openQuotePrintDocument, reserveQuotePrintWindow } from "@/lib/print";
import { useExcelExportAccess } from "@/components/excel-permission";
import { confirmApp, appLocale, currentAppLanguage, useAppPreferences } from "@/components/app-preferences";
import { userMessage } from "@/lib/user-message";
import { useUnsavedChanges, useDraftBaseline } from "@/lib/unsaved-changes";
import { useDataRefresh, useOnDataRefresh } from "@/components/restaurant-sync";
import { recordAuditActivity } from "@/lib/audit-activity";
import { EventTimeInput, Modal } from "@/components/dashboard-ui";
import { localDateISO, formatEventTime } from "@/lib/local-date";
import { readScheduleRange, readScheduleReferences, validateScheduleRange, type ScheduleRow } from "@/lib/schedule-range";
import { translate } from "@/lib/translations";
import { ScheduleAreaInstruction } from './schedule-area-instruction';
import { readScheduleAreaNotes,scheduleDateBlocks,scheduleBlockInstructions,type AreaInstruction } from '@/lib/schedule-area-notes';
import "./schedule-shift-areas.css";
import {employeeAreaKey,shiftFitsArea,shiftsForAreas} from "@/lib/schedule-shift-areas";
import { useScheduleGridTools } from "./schedule-grid-tools";
import { ScheduleCatalogActions, ScheduleCatalogDialog } from "./schedule-catalog-dialog";
import type { CatalogKind, CatalogEmployee, CatalogShift } from "@/lib/schedule-catalog";
import { SYNC_EVENT } from "@/lib/restaurant-sync";
import { ScheduleCopyDialog } from "@/components/schedule-copy-dialog";
import { scheduleChanges, scheduleGridChanges, normalizeSchedule } from "@/lib/schedule-undo";
import { useScheduleUndo } from "./use-schedule-undo";
import "./schedule-undo.css";
import "./schedule-calendar-window.css";

// Extracted verbatim from components/advanced-modules.tsx — no behavior
// change, only moved to its own file so MonthlySchedules is a separate bundle
// chunk from EnhancedSettings (previously both lived in the same file, so
// dynamic-importing either one likely pulled in the other's code too).

export type Area = { id: string; name: string; color: string; active: boolean };
export type Employee = {
  id: string;
  name: string;
  employee_code: string;
  phone: string;
  area_id: string | null;
  active: boolean;
};
export type Shift = {
  schedule_area_ids?: string[] | null;
  id: string;
  name: string;
  start_time: string | null;
  end_time: string | null;
  start_text?: string | null;
  end_text?: string | null;
  break_minutes: number;
  active: boolean;
};
type Schedule = {
  id: string;
  employee_id: string;
  area_id: string | null;
  shift_id: string | null;
  work_date: string;
  color?: string | null;
  entry_type: string;
  break_start: string | null;
  break_end: string | null;
  notes: string;
};
const iso = (d: Date) => localDateISO(d);
const monthStart = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
const daysIn = (month: string) =>
  new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
const esc = (v: unknown) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );

function centerScheduleDate(table: HTMLElement, date: string) {
  const column = table.querySelector<HTMLElement>(`[data-column-date="${date}"]`);
  if (!column) { table.scrollLeft = 0; return; }
  const nameWidth = table.querySelector<HTMLElement>('.monthHeader > b')?.getBoundingClientRect().width || 150;
  const bounds = table.getBoundingClientRect(), cell = column.getBoundingClientRect();
  table.scrollLeft = Math.max(0, table.scrollLeft + cell.left - bounds.left + cell.width / 2 - nameWidth - (table.clientWidth - nameWidth) / 2);
}

export function MonthlySchedules({ configureCatalog, restaurantId, canEdit = false, canManageCatalog = false, preferences = {} }: { configureCatalog?: () => void; restaurantId: string; canEdit?: boolean; canManageCatalog?: boolean; preferences?: { time_format?: string } }) {
  const app=useAppMode();
  const scheduleRoot=useRef<HTMLDivElement>(null);
  const [today, setToday] = useState(() => iso(new Date()));
  const [centerRevision, setCenterRevision] = useState(0);
  useEffect(() => {
    const update = () => setToday(iso(new Date()));
    const timer = window.setInterval(update, 60000);
    document.addEventListener('visibilitychange', update);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', update); };
  }, []);
  const remoteVersion = useDataRefresh(restaurantId, 'v2_schedules,v2_employees,v2_shifts,v2_areas');
  const loadGeneration = useRef(0);
  const [loadedScope,setLoadedScope] = useState("");
  const [calendarError, setCalendarError] = useState<{scope: string; message: string} | null>(null);
  const [initialLoading,setInitialLoading]=useState(true);
  useModulePending(initialLoading);
  const excelAccess = useExcelExportAccess(restaurantId);
  const { language } = useAppPreferences();
  const showSuccess = useSuccessToast();
  function savedNotice(message: string) { setNotice(""); showSuccess(message); }
  const [catalogKind,setCatalogKind]=useState<CatalogKind|null>(null);
  const [copyDatesOpen, setCopyDatesOpen] = useState(false);
  const copyPreviousLock = useRef(false);
  const [copyPreviousBusy, setCopyPreviousBusy] = useState(false);
  const [printLayout,setPrintLayout]=useState<'continuous'|'area'>('continuous');
  const [printScale,setPrintScale]=useState(100);
  const [month, setMonth] = useState(monthStart()),
    [areas, setAreas] = useState<Area[]>([]),
    [excludedPrintAreas, setExcludedPrintAreas] = useState<string[]>([]),
    [employees, setEmployees] = useState<Employee[]>([]),
    [shifts, setShifts] = useState<Shift[]>([]),
    [rows, setRows] = useState<Schedule[]>([]),
    [notice, setNotice] = useState(""),
    [search, setSearch] = useState(""),
    [dragged, setDragged] = useState<Schedule | null>(null),
    [dragTarget, setDragTarget] = useState(""),
    [printFrom, setPrintFrom] = useState(`${month}-01`),
    [printTo, setPrintTo] = useState(
      `${month}-${String(daysIn(month)).padStart(2, "0")}`,
    ),
    [form, setForm] = useState({
      employee_id: "",
      work_date: iso(new Date()),
      work_date_to: iso(new Date()),
      area_id: "",
      shift_id: "",
      entry_type: "work",
      color: "",
      break_start: "",
      break_end: "",
      notes: "",
    });
  const [monthCount, setMonthCount] = useState<1 | 2>(1);
  const [focusToday, setFocusToday] = useState(false);
  const calendar = useMemo(() => {
    const nextMonth = new Date(month + "-01T12:00:00");
    nextMonth.setMonth(nextMonth.getMonth() + 1);
    const followingMonth = iso(nextMonth).slice(0, 7);
    const months = monthCount === 1 ? [month] : [month, followingMonth];
    const days = months.flatMap(value => Array.from({length:daysIn(value)}, (_, index) =>
      value + "-" + String(index + 1).padStart(2, "0")));
    return { months, days, followingMonth, start: days[0], end: days[days.length - 1] };
  }, [month, monthCount]);
  const calendarScope = restaurantId + "|" + calendar.start + "|" + calendar.end;
  const activeCalendar = useRef(calendarScope);
  activeCalendar.current = calendarScope;
  const calendarReady = loadedScope === calendarScope;
  const areaRequest = useRef<{areaId: string; fromScope: string} | null>(null);
  // Keep the clicked area mounted while its next month loads. Unloaded cells must never look empty.
  const singleMonthScope = restaurantId + "|" + calendar.start + "|" + month + "-" + daysIn(month);
  const extendingArea = !calendarReady && monthCount === 2 && loadedScope === singleMonthScope &&
    areaRequest.current?.fromScope === loadedScope;
  const displayedDays = extendingArea ? calendar.days.slice(0, daysIn(month)) : calendar.days;
  const calendarStyle = { gridTemplateColumns: `150px repeat(${displayedDays.length}, minmax(48px, 1fr))`,
    width: `${150 + displayedDays.length * 50}px`, minWidth: "100%" };
  const dateLabels = useMemo(() => {
    const locale = language === "en" ? "en-US" : "es-GT";
    const monthYear = new Intl.DateTimeFormat(locale, {month:"long", year:"numeric"});
    const shortDate = new Intl.DateTimeFormat(locale, {day:"numeric", month:"short"});
    const shortMonth = new Intl.DateTimeFormat(locale, {month:"short"});
    const compactRange = calendar.months.map((value, index) => {
      const includeYear = index === calendar.months.length - 1 || value.slice(0, 4) !== calendar.end.slice(0, 4);
      const name = shortMonth.format(new Date(value + "-01T12:00:00")).replace(/\.$/, "");
      return includeYear ? name + " " + value.slice(0, 4) : name;
    }).join(" – ");
    const fullDate = new Intl.DateTimeFormat(locale, {dateStyle:"full"});
    const weekday = new Intl.DateTimeFormat(locale, {weekday:"short"});
    return {
      compactRange,
      followingMonth: new Intl.DateTimeFormat(locale, {month: "long"}).format(new Date(calendar.followingMonth + "-01T12:00:00")),
      months: calendar.months.map(value => monthYear.format(new Date(value + "-01T12:00:00"))),
      days: calendar.days.map(date => {
        const day = new Date(date + "T12:00:00");
        return { date, label: monthCount === 2 ? shortDate.format(day) : String(day.getDate()),
          title: fullDate.format(day), weekday: weekday.format(day), startsMonth: day.getDate() === 1 };
      })
    };
  }, [calendar, monthCount, language]);
  const rangeTitle = dateLabels.months.join(" – ");
  const assignmentStart = calendar.start <= today && today <= calendar.end ? today : calendar.start;
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState<string[]>([]);
  const [calendarArea,setCalendarArea]=useState("");
  const [assignmentError,setAssignmentError]=useState("");
  const [assignmentBusy,setAssignmentBusy]=useState(false);
  const assignmentLock=useRef(false);
  const [employeeSelectionSearch, setEmployeeSelectionSearch] = useState("");
  const [assignmentDateMode, setAssignmentDateMode] = useState<"single" | "range">("single");
  const scheduleDraft = useDraftBaseline({ form, selectedEmployeeIds });
  const clearScheduleUnsavedWarning = useUnsavedChanges(canEdit && scheduleDraft.dirty, scheduleDraft.markSaved);

  const [assignmentPanelCollapsed, setAssignmentPanelCollapsed] = useState(false);
  usePanelSwipe(scheduleRoot, app && canEdit && assignmentPanelCollapsed, target => {
    const id = target?.closest<HTMLElement>('[data-schedule-employee]')?.dataset.scheduleEmployee;
    const employee = employees.find(person => person.id === id);
    if (employee) openEmployeeAssignment(employee, assignmentStart);
    else setAssignmentPanelCollapsed(false);
  });
  const assignmentPanelRef = useRef<HTMLElement>(null);
  useEffect(() => { if (app||window.matchMedia("(max-width: 1199px)").matches) setAssignmentPanelCollapsed(true); }, [app]);
  const en = language === "en";
  const [outputMode, setOutputMode] = useState<"print" | "download" | "excel" | null>(null);
  const [outputError, setOutputError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [printObservations, setPrintObservations] = useState("");
  useEffect(() => {
    try { setPrintObservations(sessionStorage.getItem(`mrmaa-schedule-observations:${restaurantId}`) || ""); }
    catch { setPrintObservations(""); }
  }, [restaurantId]);
  const exportLock = useRef(false);

  const areaById = useMemo(() => new Map(areas.map(area => [area.id, area])), [areas]);
  const shiftById = useMemo(() => new Map(shifts.map(shift => [shift.id, shift])), [shifts]);
  const selectableEmployees = useMemo(() => {
    const query = employeeSelectionSearch.trim().toLowerCase();
    return employees.filter((employee) => {
      if(employeeAreaKey(employee.area_id)!==form.area_id) return false;
      if(!query)return true;
      const areaName = areaById.get(employee.area_id || "")?.name || "Sin área";
      return [employee.name, employee.employee_code, areaName].some((value) =>
        String(value || "").toLowerCase().includes(query),
      );
    });
  }, [employees, areaById, employeeSelectionSearch,form.area_id]);
  const areaPeople=employees.filter(e=>employeeAreaKey(e.area_id)===form.area_id);
  const areaShifts=shiftsForAreas(shifts,[form.area_id]);
  const originalShift=selectedEmployeeIds.length===1&&form.work_date===form.work_date_to
    ? rows.find(row=>row.employee_id===selectedEmployeeIds[0]&&row.work_date===form.work_date&&row.entry_type==="work")?.shift_id : null;
  const currentOnly=!!form.shift_id&&originalShift===form.shift_id&&!areaShifts.some(s=>s.id===form.shift_id);
  function chooseArea(area:string){
    setAssignmentError("");setEmployeeSelectionSearch("");setSelectedEmployeeIds([]);
    setForm(f=>({...f,area_id:area,employee_id:"",shift_id:"",entry_type:"work",break_start:"",break_end:"",color:"",notes:""}));
  }
  function selectPeople(ids:string[]){
    setAssignmentError("");setSelectedEmployeeIds(ids);setForm(f=>({...f,employee_id:ids[0]||"",shift_id:shiftFitsArea(shiftById.get(f.shift_id),f.area_id)?f.shift_id:""}));
  }
  useEffect(()=>{setCalendarArea("");chooseArea("");},[restaurantId]);
  const areaChoices=[...areas.filter(a=>a.active||employees.some(e=>e.area_id===a.id)),...(employees.some(e=>!e.area_id)?[{id:"unassigned",name:en?"No area":"Sin área"}]:[])];
  const [noteRevision,bumpNotes]=useState(0);
  const noteVersion=useDataRefresh(restaurantId,'v2_schedule_area_notes');
  const [scheduleRevision, setScheduleRevision] = useState(0);
  // A PDF is an immutable snapshot. Retire its shortcut when its roster or inputs change.
  const rosterKey = useMemo(() => JSON.stringify(employees.map(e => [e.id, e.active, e.area_id, e.name])), [employees]);
  const pdfInputs = useMemo(() => ({ restaurantId, rosterKey, remoteVersion, scheduleRevision, noteVersion, noteRevision, printFrom,
    printTo, printLayout, printScale, printObservations, excludedPrintAreas, language, timeFormat: preferences.time_format }),
    [restaurantId, rosterKey, remoteVersion, scheduleRevision, noteVersion, noteRevision, printFrom, printTo, printLayout, printScale,
      printObservations, excludedPrintAreas, language, preferences.time_format]);
  const currentPdfInputs = useRef<typeof pdfInputs | null>(pdfInputs);
  const [lastPdf, setLastPdf] = useState<{inputs: typeof pdfInputs; url: string} | null>(null);
  const schedulePdfLink = lastPdf?.inputs === pdfInputs ? lastPdf.url : "";
  useLayoutEffect(() => {
    currentPdfInputs.current = pdfInputs;
    setLastPdf(previous => previous?.inputs === pdfInputs ? previous : null);
    return () => { currentPdfInputs.current = null; };
  }, [pdfInputs]);
  useEffect(() => () => { if (lastPdf) URL.revokeObjectURL(lastPdf.url); }, [lastPdf]);
  const [areaNotes,setAreaNotes]=useState<{scope:string;rows:AreaInstruction[];failed?:boolean}>({scope:'',rows:[]});
  const noteScope=calendarScope;
  useEffect(()=>{
    let active=true;
    readScheduleAreaNotes(supabase,restaurantId,calendar.start,calendar.end).then(rows=>{
      if(active)setAreaNotes({scope:noteScope,rows});
    }).catch(()=>{if(active)setAreaNotes({scope:noteScope,rows:[],failed:true})});
    return ()=>{active=false};
  },[restaurantId,calendar,noteScope,noteRevision,noteVersion]);
  async function saveAreaNote(noteMonth:string,area:string,value:string,expected:string){
    if(!canEdit)throw new Error(ACCESS_DENIED);
    await requirePermission(supabase,restaurantId,'canManageSchedules');
    if(activeCalendar.current!==calendarScope)throw new Error(en?'The calendar changed. Reopen these instructions.':'Cambió el calendario. Vuelve a abrir las instrucciones.');
    const {error}=await supabase.rpc('v2_set_schedule_area_note',{p_restaurant:restaurantId,p_month:noteMonth+'-01',p_area:area,p_text:value,p_expected:expected});
    if(error){
      if(error.code==='40001'){bumpNotes(v=>v+1);throw new Error(language==='en'?'Someone changed these instructions. Keep your text and reopen the editor to review the saved change.':'Alguien modificó estas instrucciones. Conserva tu texto y vuelve a abrir el editor para revisar el cambio guardado.')}
      throw new Error(userMessage(error));
    }
    setAreaNotes(previous=>previous.scope!==noteScope?previous:{scope:noteScope,rows:[...previous.rows.filter(n=>n.area!==area||n.month!==noteMonth),...(value?[{month:noteMonth,area,text:value}]:[])]});
    bumpNotes(v=>v+1);
  }
  const load = useCallback(async () => {
    if (activeCalendar.current !== calendarScope) return;
    const generation = ++loadGeneration.current;
    setCalendarError(null);
    try {
      const [areaCatalog, employeeCatalog, shiftCatalog, monthsOfRows] = await Promise.all([
        readCatalog(supabase, restaurantId, "v2_areas", "name", false),
        readCatalog(supabase, restaurantId, "v2_employees", "name", true),
        readCatalog(supabase, restaurantId, "v2_shifts", "start_time", true),
        Promise.all(calendar.months.map(value =>
          readScheduleRange(supabase, restaurantId, value + "-01", value + "-" + daysIn(value)))),
      ]);
      if (generation !== loadGeneration.current || activeCalendar.current !== calendarScope) return;
      const error = areaCatalog.error || employeeCatalog.error || shiftCatalog.error;
      if (error) throw error;
      setAreas((areaCatalog.data || []) as Area[]);
      setEmployees((employeeCatalog.data || []) as Employee[]);
      setShifts((shiftCatalog.data || []) as Shift[]);
      setRows(monthsOfRows.flat());
      setLoadedScope(calendarScope);
    } catch (error) {
      if (generation === loadGeneration.current && activeCalendar.current === calendarScope) {
        setCalendarError({scope: calendarScope, message: userMessage(error)});
      }
    } finally {
      if(generation===loadGeneration.current)setInitialLoading(false);
    }
  }, [restaurantId, calendar, calendarScope]);
  const undo = useScheduleUndo({restaurantId, enabled:canEdit, en, onChanged:() => {
    setScheduleRevision(value => value + 1);
    return load();
  }});
  const writesBlocked = !calendarReady || !undo.ready || undo.busy;
  const lastChangeName=undo.last?({assign:en?'Assignment':'Asignación',edit:en?'Edit':'Modificación',move:en?'Move':'Movimiento',copy:en?'Copy':'Copia',delete:en?'Removal':'Eliminación'}[undo.last.label]):'';
  const undoDate=(value:string)=>value.split('-').reverse().join('/');
  const lastChangeDates=undo.last?.from?undoDate(undo.last.from)+(undo.last.to&&undo.last.to!==undo.last.from?' – '+undoDate(undo.last.to):''):'';
  async function assignmentsForChange(from:string,to:string):Promise<ScheduleRow[]> {
    validateScheduleRange(from,to);
    // Preserve the exact snapshots displayed in both months for conflict checks.
    if(!calendarReady || activeCalendar.current !== calendarScope) throw new Error(en?"Wait for this calendar to load.":"Espera a que cargue este calendario.");
    const visible = rows.filter(row => row.work_date >= from && row.work_date <= to);
    if(from >= calendar.start && to <= calendar.end) return visible;
    const outsideReads: Promise<ScheduleRow[]>[] = [];
    if (from < calendar.start) {
      const previousDay = new Date(calendar.start + "T12:00:00");
      previousDay.setDate(previousDay.getDate() - 1);
      outsideReads.push(readScheduleRange(supabase, restaurantId, from, to < calendar.start ? to : iso(previousDay)));
    }
    if (to > calendar.end) {
      const nextDay = new Date(calendar.end + "T12:00:00");
      nextDay.setDate(nextDay.getDate() + 1);
      outsideReads.push(readScheduleRange(supabase, restaurantId, from > calendar.end ? from : iso(nextDay), to));
    }
    const outside = await Promise.all(outsideReads);
    if(activeCalendar.current !== calendarScope)throw new Error(en?'The calendar changed. Review the dates again.':'Cambió el calendario. Revisa las fechas nuevamente.');
    return [...outside.flat(), ...visible];
  }
  async function undoLastChange() {
    if(writesBlocked||!undo.last)return;
    try {
      await undo.undo();
      setAssignmentPanelCollapsed(true);
      savedNotice(en?"Last saved change undone.":"Se deshizo el último cambio guardado.");
    } catch(error) {setNotice(userMessage(error));}
  }
  function catalogSaved(kind:CatalogKind,row:CatalogEmployee|CatalogShift) {
    // An earlier read must not replace the newly saved catalog with stale data.
    loadGeneration.current++;
    if(kind==="employee")setEmployees(current=>[...current.filter(e=>e.id!==row.id),...(row.active?[row as Employee]:[])].sort((a,b)=>a.name.localeCompare(b.name)));
    else setShifts(current=>[...current.filter(s=>s.id!==row.id),...(row.active?[row as Shift]:[])]);
    window.dispatchEvent(new CustomEvent(SYNC_EVENT,{detail:{restaurantId,tables:[kind==="employee"?"v2_employees":"v2_shifts"]}}));
    void load();
  }
  useRefreshTask(()=>load());
  useEffect(() => () => { loadGeneration.current++; }, [load]);
  useOnDataRefresh(remoteVersion, () => { void load(); });
  useEffect(() => {
    void load().catch((error) => setNotice(userMessage(error)));
  }, [load]);
  // Keep a manually selected print range when switching between one and two months.
  const previousPrintWindow = useRef({restaurantId, start:calendar.start, end:calendar.end});
  useEffect(() => {
    const previous = previousPrintWindow.current;
    if (previous.restaurantId !== restaurantId || previous.start !== calendar.start ||
        (previous.end !== calendar.end && printFrom === previous.start && printTo === previous.end)) {
      setPrintFrom(calendar.start);
      setPrintTo(calendar.end);
    }
    previousPrintWindow.current = {restaurantId, start:calendar.start, end:calendar.end};
  }, [calendar, restaurantId, printFrom, printTo]);
  async function authorizeSchedule() {
    try {
      if (!canEdit) throw new Error(ACCESS_DENIED);
      await requirePermission(supabase, restaurantId, "canManageSchedules");
      return activeCalendar.current === calendarScope && calendarReady;
    } catch (error) {
      setNotice(error instanceof Error ? userMessage(error) : ACCESS_DENIED);
      return false;
    }
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if(assignmentLock.current||writesBlocked) return;
    assignmentLock.current=true;setAssignmentBusy(true);setAssignmentError("");
    try{
    if(!calendarReady || activeCalendar.current!==calendarScope) return setAssignmentError(en?"Wait for this calendar to load.":"Espera a que cargue este calendario.");
    if (!(await authorizeSchedule())) return setAssignmentError(en?"You cannot edit this schedule.":"No tienes permiso para editar este horario.");
    const targetIds = selectedEmployeeIds.length ? selectedEmployeeIds : [form.employee_id].filter(Boolean),
      start = new Date(`${form.work_date}T12:00:00`),
      end = new Date(`${form.work_date_to || form.work_date}T12:00:00`),
      payload = [];
    if(!form.area_id || !targetIds.length || targetIds.some(id=>!areaPeople.some(e=>e.id===id&&e.active)))return setAssignmentError(en?"Select employees from this area.":"Selecciona empleados de esta área.");
    if(form.entry_type==="work"&&!currentOnly&&!areaShifts.some(s=>s.id===form.shift_id))return setAssignmentError(en?"Choose a shift available in this area.":"Elige un turno disponible en esta área.");
    if (targetIds.some(id => !employees.some(employee => employee.id === id && employee.active)))
      return setNotice(language === "en" ? "Select active employees. An employee in the previous selection is no longer available." : "Seleccione empleados activos. Un empleado de la selección anterior ya no está disponible.");
    if (end < start)
      return setAssignmentError(en?"The end date cannot precede the start.":"La fecha final no puede ser anterior a la inicial.");
    validateScheduleRange(form.work_date,form.work_date_to||form.work_date);
    if((Math.round((Date.parse(form.work_date_to||form.work_date)-Date.parse(form.work_date))/86400000)+1)*targetIds.length>5000)
      throw new Error(en?"Select fewer employees or a shorter period (up to 5000 employee-days).":"Seleccione menos empleados o un período más corto (máximo 5000 días de empleado).");
    for (const employeeId of targetIds) {
      const employee = employees.find((x) => x.id === employeeId);
      for (const day = new Date(start); day <= end; day.setDate(day.getDate() + 1))
        payload.push({
        restaurant_id: restaurantId,
        employee_id: employeeId,
        work_date: iso(day),
        area_id: employee?.area_id || null,
        shift_id: form.entry_type === "work" ? form.shift_id || null : null,
        entry_type: form.entry_type,
        color: form.color || null,
        break_start:
          form.entry_type === "work" ? form.break_start || null : null,
        break_end: form.entry_type === "work" ? form.break_end || null : null,
        notes: form.notes,
      });
    }
    const before=await assignmentsForChange(form.work_date,form.work_date_to||form.work_date);
    const result=await undo.apply(scheduleChanges(payload,before),'assign');
    scheduleDraft.markSaved();
    clearScheduleUnsavedWarning();
    savedNotice(
      !result?.count ? (en?"There are no changes to save.":"No hay cambios para guardar.") : result.count === 1
        ? "Horario guardado."
        : `${result.count} días asignados.`,
    );
    if(app) setAssignmentPanelCollapsed(true);
    }catch(error){setAssignmentError(userMessage(error));}
    finally{assignmentLock.current=false;setAssignmentBusy(false);}
  }
  async function deleteAssignment() {
    if(writesBlocked||!(await authorizeSchedule()))return;
    const targetIds=selectedEmployeeIds.length?selectedEmployeeIds:[form.employee_id].filter(Boolean);
    if(!targetIds.length||!form.work_date||!confirmApp("¿Eliminar la asignación de este día?"))return;
    try {
      const before=await assignmentsForChange(form.work_date,form.work_date);
      const changes=before.filter(row=>targetIds.includes(row.employee_id)).map(row=>({before:normalizeSchedule(row),after:null}));
      const result=await undo.apply(changes,'delete');
      savedNotice(result?.count?"Asignación eliminada.":(en?"No assignments to remove.":"No hay asignaciones para quitar."));
    } catch(error){setNotice(userMessage(error));}
  }
  async function deletePeriod() {
    if(writesBlocked||!(await authorizeSchedule()))return;
    const targetIds=selectedEmployeeIds.length?selectedEmployeeIds:[form.employee_id].filter(Boolean);
    if(!targetIds.length||!form.work_date||!form.work_date_to)return setNotice("Seleccione empleado y rango de fechas.");
    if(!confirmApp(`¿Borrar los horarios de ${targetIds.length} empleado(s) entre ${form.work_date} y ${form.work_date_to}?`))return;
    try {
      const before=await assignmentsForChange(form.work_date,form.work_date_to);
      const changes=before.filter(row=>targetIds.includes(row.employee_id)).map(row=>({before:normalizeSchedule(row),after:null}));
      const result=await undo.apply(changes,'delete');
      savedNotice(result?.count?"Horarios del periodo eliminados.":(en?"No assignments to remove.":"No hay asignaciones para quitar."));
    } catch(error){setNotice(userMessage(error));}
  }
  async function copyByDrag(employee: Employee, date: string) {
    if(writesBlocked||!(await authorizeSchedule())||!dragged)return;
    if(dragged.entry_type==="work"&&!shiftFitsArea(shiftById.get(dragged.shift_id||""),employeeAreaKey(employee.area_id)))
      return setNotice(en?"This shift is unavailable in the destination area.":"Este turno no está disponible en el área de destino.");
    try {
      const {id,...source}=dragged;
      const payload=[{...source,employee_id:employee.id,area_id:employee.area_id,work_date:date}];
      const before=await assignmentsForChange(date,date);
      const result=await undo.apply(scheduleChanges(payload,before),'copy');
      savedNotice(!result?.count?(en?"There are no changes to save.":"No hay cambios para guardar."):
        en?`Schedule copied to ${employee.name} · ${date}.`:`Horario copiado a ${employee.name} · ${date}.`);
      setDragged(null);
    } catch(error){setNotice(userMessage(error));}
  }
  async function copyPrevious() {
    if (copyPreviousLock.current||writesBlocked) return;
    copyPreviousLock.current = true;
    setCopyPreviousBusy(true);
    try {
    if (!(await authorizeSchedule())) return;
    const d = new Date(`${month}-01T12:00:00`);
    d.setMonth(d.getMonth() - 1);
    const prev = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const formatMonth = (value: string) => new Date(`${value}-01T12:00:00`).toLocaleDateString(language === "en" ? "en-US" : "es-GT", { month: "long", year: "numeric" });
    const copyAreaName=calendarArea?areaChoices.find(a=>a.id===calendarArea)?.name:undefined;
    if (!confirmApp(language === "en"
      ? `Copy the entire month of ${formatMonth(prev)} into the selected month, ${formatMonth(month)}, for ${copyAreaName?"active employees in "+copyAreaName:"ALL active employees"} with schedules in the previous month? Existing assignments on matching dates may be replaced. Vacations are not repeated or overwritten. Dates that do not exist in the destination month are skipped.`
      : `¿Copiar todo el mes de ${formatMonth(prev)} al mes seleccionado, ${formatMonth(month)}, para ${copyAreaName?"los empleados activos de "+copyAreaName:"TODOS los empleados activos"} con horarios en el mes anterior? Se pueden reemplazar las asignaciones existentes en las fechas coincidentes. Las vacaciones no se repiten ni se sobrescriben. Se omiten las fechas que no existen en el mes de destino.`)) return;
    const [previousRows, destinationRows] = await Promise.all([
      readScheduleRange(supabase, restaurantId, `${prev}-01`, `${prev}-${String(daysIn(prev)).padStart(2, "0")}`),
      readScheduleRange(supabase, restaurantId, `${month}-01`, `${month}-${String(daysIn(month)).padStart(2, "0")}`),
    ]);
    if (activeCalendar.current !== calendarScope) return;
    if (!previousRows.length)
      return setNotice("El mes anterior no tiene horarios para copiar.");
    const payload = previousRows
      .filter((x) => employees.some(employee => employee.id === x.employee_id && employee.active && (!calendarArea||employeeAreaKey(employee.area_id)===calendarArea)) && x.entry_type !== "vacation" && Number(x.work_date.slice(8, 10)) <= daysIn(month)
        && !destinationRows.some(current => current.employee_id === x.employee_id && current.work_date === `${month}-${x.work_date.slice(8, 10)}` && current.entry_type === "vacation"))
      .map(({ id, ...x }) => ({
        ...x,
        restaurant_id: restaurantId,
        work_date: `${month}-${x.work_date.slice(8, 10)}`,
      }));
    if (!payload.length) return setNotice(language === "en" ? "No shifts to copy. Vacation dates are preserved and are not repeated." : "No hay turnos para copiar. Las vacaciones se conservan y no se repiten.");
    const saved = await undo.apply(scheduleChanges(payload,destinationRows),'copy');
    savedNotice(saved?.count?"Horario del mes anterior copiado.":(en?"There are no changes to save.":"No hay cambios para guardar."));
    } catch (error) { setNotice(userMessage(error)); }
    finally { copyPreviousLock.current = false; setCopyPreviousBusy(false); }
  }
  function showOutputOptions(mode: "print" | "download" | "excel") {
    setOutputError("");
    setOutputMode(mode);
  }
  const outputInvalid = !printFrom || !printTo || printFrom > printTo
    ? (en ? "Select a valid date range." : "Seleccione un rango de fechas válido.")
    : outputMode !== "excel" && [...areas.map(a => a.id), "unassigned"].every(id => excludedPrintAreas.includes(id))
      ? (en ? "Select at least one area." : "Seleccione al menos un área.") : "";
  async function scheduleDocument(mode: "print" | "download", viewer: Window | null) {
    const { selected, exportEmployees, exportAreas, exportShifts } = await schedulesForSelectedRange("active"),
      dates: string[] = [];
    for (
      const d = new Date(`${printFrom}T12:00:00`),
        end = new Date(`${printTo}T12:00:00`);
      d <= end;
      d.setDate(d.getDate() + 1)
    )
      dates.push(iso(d));
    // Read current employee status at export time, even for shifts saved months ago.
    const activeEmployees = exportEmployees.filter(employee => employee.active === true);
    const activeEmployeeIds = new Set(activeEmployees.map(employee => employee.id));
    const selectedByCell = new Map<string, Schedule>();
    for (const row of selected) {
      if (!activeEmployeeIds.has(row.employee_id)) continue;
      const key = `${row.employee_id}|${row.work_date}`;
      if (!selectedByCell.has(key)) selectedByCell.set(key, row);
    }
    const exportShiftById = new Map(exportShifts.map(shift => [shift.id, shift]));
    const printGroups = [
      ...exportAreas,
      { id: "unassigned", name: "Sin área", color: "#71717a", active: true },
    ]
      .filter((area) => !excludedPrintAreas.includes(area.id))
      .map((area) => ({
        area,
        people: activeEmployees.filter((e) =>
          area.id === "unassigned" ? !e.area_id : e.area_id === area.id,
        ),
      }))
      .filter(group => group.people.length > 0);
    if (!printGroups.length) {
      throw new Error(en ? "No active employees have schedules in the selected areas and dates." : "No hay empleados activos con horarios en las áreas y fechas seleccionadas.");
    }
    const printedEmployees = new Set(printGroups.flatMap(g => g.people.map(e => e.id)));
    const cell = (employeeId: string, date: string) => {
      const x = selectedByCell.get(`${employeeId}|${date}`);
      if (!x) return "-";
      const en = language === "en";
      if (x.entry_type === "rest") return en ? "DAY OFF" : "DESCANSO";
      if (x.entry_type === "permission") return `${en ? "LEAVE" : "PERMISO"}${x.notes ? `\n${x.notes}` : ""}`;
      if (x.entry_type === "vacation") return `${en ? "VACATION" : "VACACIONES"}${x.notes ? `\n${x.notes}` : ""}`;
      const shift = exportShiftById.get(x.shift_id || "");
      return `${scheduleShiftLabel(shift,preferences.time_format) || (en ? "Shift" : "Turno")}${x.break_start && x.break_end ? `\n${en ? "Meal" : "Comida"} ${formatEventTime(x.break_start,preferences.time_format)}-${formatEventTime(x.break_end,preferences.time_format)}` : ""}${x.notes ? `\n${x.notes}` : ""}`;
    };
    // A whole month in one table is wider than a Windows/Letter printable
    // area. Fixed two-week blocks keep the same geometry on Mac and Windows
    // without depending on a browser-specific "fit to page" option.
    const selectedAreas=new Set(printGroups.map(g=>g.area.id));
    const notes=(await readScheduleAreaNotes(supabase,restaurantId,printFrom,printTo)).filter(n=>selectedAreas.has(n.area));
    const notesByAreaMonth=new Map(notes.map(n=>[n.area+'|'+n.month,n.text]));
    const dateBlocks=scheduleDateBlocks(dates);
    const pages = dateBlocks.flatMap((block) => printGroups.map((g) => ({ block, group: g })));
    const { createSchedulePdf } = await import("@/lib/schedule-pdf");
    if (currentPdfInputs.current !== pdfInputs) {
      throw new Error(en ? "Schedule information changed while preparing the PDF. Generate it again." : "Los datos del horario cambiaron mientras se preparaba el PDF. Genéralo de nuevo.");
    }
    const doc = createSchedulePdf(pages.map(({ block, group }) => ({
      area: group.area.name === "Sin área" && language === "en" ? "No area" : group.area.name,
      instructions: scheduleBlockInstructions(block, group.area.id, notesByAreaMonth, language),
      dates: block.map(date => ({ label: `${new Date(`${date}T12:00:00`).toLocaleDateString(appLocale(), { weekday: "short" })}\n${date.slice(8,10)}/${date.slice(5,7)}` })),
      rows: group.people.map(employee => ({ name: employee.name, cells: block.map(date => ({text: cell(employee.id,date), color:scheduleCellColor(selectedByCell.get(`${employee.id}|${date}`))})) }))
    })), printFrom, printTo, language, printObservations, {layout:printLayout,scale:printScale});
    const blob = doc.output("blob");
    if (mode === "print" || needsNativePdfViewer()) {
      const result = openQuotePrintDocument(blob,viewer);
      // The viewer owns its URL until it closes. The shortcut has its own lifetime.
      setLastPdf({inputs: pdfInputs, url: result.opened ? URL.createObjectURL(blob) : result.url});
      setNotice(language === "en" ? "PDF ready. Use the viewer to print or save it." : "PDF listo. Use el visor para imprimirlo o guardarlo.");
    } else {
      const url = URL.createObjectURL(blob);
      setLastPdf({inputs: pdfInputs, url});
      const link=document.createElement("a");link.href=url;link.download=`${language === "en" ? "schedules" : "horarios"}-${printFrom}-${printTo}.pdf`;
      document.body.appendChild(link);link.click();link.remove();
    }
    await recordAuditActivity(restaurantId, "impresion", "horarios", { label: mode === "print" ? "Horario de empleados" : "PDF de horarios", from: printFrom, to: printTo, areas: printGroups.map(g=>g.area.name), rows: selected.filter(row=>printedEmployees.has(row.employee_id)).length, format:"pdf" });
  }
  function openScheduleDocument(mode: "print" | "download") {
    if (exportLock.current) return;
    setLastPdf(null);
    const viewer = mode === "print" || needsNativePdfViewer() ? reserveQuotePrintWindow(language === "en" ? "Schedules" : "Horarios",language === "en" ? "Preparing PDF…" : "Preparando PDF…") : null;
    void performScheduleExport(async()=>{try{await scheduleDocument(mode,viewer);}catch(error){viewer?.close();throw error;}});
  }

  async function schedulesForSelectedRange(roster: "active" | "historical") {
    const selected = await readScheduleRange(supabase, restaurantId, printFrom, printTo);
    if (!selected.length) throw new Error(en ? "No schedules in the selected date range." : "No hay horarios en el rango seleccionado.");
    const [exportEmployees, exportShifts] = await Promise.all([
      readScheduleReferences<Employee>(supabase, restaurantId, "v2_employees", "id,name,employee_code,area_id,active", selected.map((row) => row.employee_id), roster === "active"),
      readScheduleReferences<Shift>(supabase, restaurantId, "v2_shifts", "id,name,start_time,end_time,start_text,end_text,break_minutes,active", selected.flatMap((row) => row.shift_id ? [row.shift_id] : [])),
    ]);
    const exportAreas = await readScheduleReferences<Area>(supabase, restaurantId, "v2_areas", "id,name,color,active",
      [...selected.map((row) => row.area_id), ...exportEmployees.map((employee) => employee.area_id)].filter((id): id is string => Boolean(id)));
    exportEmployees.sort((a, b) => a.name.localeCompare(b.name, appLocale()));
    return { selected, exportEmployees, exportShifts, exportAreas };
  }
  async function performScheduleExport(action: () => Promise<void>) {
    if (exportLock.current) return;
    exportLock.current = true;
    setExporting(true);
    setNotice("");
    setOutputError("");
    try { await action(); setOutputMode(null); }
    catch (error) { setOutputError(userMessage(error)); }
    finally { exportLock.current = false; setExporting(false); }
  }
  async function exportScheduleExcel() {
    await excelAccess.ensureAllowed();
    const { selected, exportEmployees, exportAreas, exportShifts } = await schedulesForSelectedRange("historical");
    const language = currentAppLanguage();
    const employeeById = new Map(exportEmployees.map((item) => [item.id, item]));
    const areaById = new Map(exportAreas.map((item) => [item.id, item]));
    const shiftById = new Map(exportShifts.map((item) => [item.id, item]));
    const data = selected.map((row) => {
      const employee = employeeById.get(row.employee_id);
      const area = areaById.get(row.area_id || employee?.area_id || "");
      const shift = row.entry_type === "work" ? shiftById.get(row.shift_id || "") : undefined;
      return language === "en" ? {
        Date: row.work_date,
        Employee: employee?.name || "",
        "Employee ID": employee?.employee_code || "",
        Area: area?.name || "No area",
        Type: scheduleEntryLabel(row.entry_type, "en"),
        Shift: shift?.name || "",
        Start: shift ? scheduleEndpointLabel(shift.start_time,shift.start_text,preferences.time_format) : "",
        End: shift ? scheduleEndpointLabel(shift.end_time,shift.end_text,preferences.time_format) : "",
        "Meal start": formatEventTime(row.break_start,preferences.time_format,""),
        "Meal end": formatEventTime(row.break_end,preferences.time_format,""),
        Notes: row.notes || "",
      } : {
        Fecha: row.work_date,
        Empleado: employee?.name || "",
        "ID empleado": employee?.employee_code || "",
        Área: area?.name || "Sin área",
        Tipo: scheduleEntryLabel(row.entry_type, "es"),
        Turno: shift?.name || "",
        Entrada: shift ? scheduleEndpointLabel(shift.start_time,shift.start_text,preferences.time_format) : "",
        Salida: shift ? scheduleEndpointLabel(shift.end_time,shift.end_text,preferences.time_format) : "",
        "Inicio comida": formatEventTime(row.break_start,preferences.time_format,""),
        "Fin comida": formatEventTime(row.break_end,preferences.time_format,""),
        Notas: row.notes || "",
      };
    });
    const XLSX = await import("xlsx");
    const workbook = XLSX.utils.book_new();
    const worksheet = XLSX.utils.json_to_sheet(data);
    worksheet["!cols"] = [12, 24, 14, 18, 14, 20, 10, 10, 14, 14, 30].map((wch) => ({ wch }));
    XLSX.utils.book_append_sheet(workbook, worksheet, language === "en" ? "Schedules" : "Horarios");
    await excelAccess.ensureAllowed();
    XLSX.writeFile(workbook, `${language === "en" ? "schedules" : "horarios"}-${printFrom}-${printTo}.xlsx`);
    await recordAuditActivity(restaurantId, "excel_exportado", "horarios", { label: "Horario de empleados", from: printFrom, to: printTo, rows: selected.length });
  }
  const grouped = useMemo(() => {
      const query = search.trim().toLocaleLowerCase(appLocale());
      return [
        ...areas,
        { id: "unassigned", name: "Sin área", color: "#71717a", active: true },
      ]
        .filter(a=>!calendarArea||a.id===calendarArea)
        .map((a) => ({
          area: a,
          people: employees.filter((e) => {
            if (!(a.id === "unassigned" ? !e.area_id : e.area_id === a.id)) return false;
            if (!query) return true;
            const areaName = (a.id === "unassigned" && language === "en" ? "No area" : a.name)
              .toLocaleLowerCase(appLocale());
            return areaName.includes(query)
              || e.name.toLocaleLowerCase(appLocale()).includes(query)
              || e.employee_code.toLocaleLowerCase(appLocale()).includes(query);
          }),
        }))
        .filter((g) => g.people.length);
    }, [areas, employees, search, language,calendarArea]);
  const scheduleByEmployeeAndDate = useMemo(
    () => new Map(rows.map((row) => [`${row.employee_id}|${row.work_date}`, row])),
    [rows],
  );
  const grid = useScheduleGridTools({
    scope:JSON.stringify([calendarScope,search,calendarArea]), en, enabled:canEdit&&undo.ready&&calendarReady, blocked:undo.busy,
    clipboardScope:undo.scope,
    people:grouped.flatMap(g=>g.people), destinations:employees.filter(e=>e.active),
    days:calendar.days,
    rows:scheduleByEmployeeAndDate, shifts, format:preferences.time_format, done:savedNotice,
    apply:async(mode,cells,patch)=>{
      if(!canEdit)throw new Error(ACCESS_DENIED);
      await requirePermission(supabase,restaurantId,"canManageSchedules");
      if(activeCalendar.current!==calendarScope||!calendarReady)throw new Error(en?'The calendar changed. Review the destination again.':'Cambió el calendario. Revisa nuevamente el destino.');
      try {
        await undo.apply(scheduleGridChanges(mode,cells,patch,employees),mode==='move'?'move':'edit');
      } catch(error) {
        if(activeCalendar.current===calendarScope) await load();
        throw error;
      }
    },
    paste:async(changes)=>{
      if(!canEdit)throw new Error(ACCESS_DENIED);
      if(activeCalendar.current!==calendarScope||loadedScope!==calendarScope)throw new Error(en?'Wait for this calendar to load.':'Espera a que cargue este calendario.');
      await requirePermission(supabase,restaurantId,"canManageSchedules");
      if(activeCalendar.current!==calendarScope)throw new Error(en?'The calendar changed. Review the destination again.':'Cambió el calendario. Revisa nuevamente el destino.');
      try {
        const result=await undo.apply(changes,'copy');
        return result?.count||0;
      } catch(error) {
        if(activeCalendar.current===calendarScope)await load();
        throw error;
      }
    },
  });
  function openEmployeeAssignment(e: Employee, date: string) {
    const x = scheduleByEmployeeAndDate.get(`${e.id}|${date}`);

    if (!canEdit || !calendarReady) return;
    setAssignmentError("");setAssignmentPanelCollapsed(false);
    setAssignmentDateMode("single");
    setEmployeeSelectionSearch("");
    requestAnimationFrame(() => {
      if (!app&&window.matchMedia("(max-width: 1199px)").matches) assignmentPanelRef.current?.scrollIntoView({ block: "start", behavior: "auto" });
    });
    setSelectedEmployeeIds([e.id]);
    setForm({
      ...form,
      employee_id: e.id,
      area_id: employeeAreaKey(e.area_id),
      work_date: date,
      work_date_to: date,
      shift_id: x?.shift_id || "",
      entry_type: x?.entry_type || "work",
      color: x?.color || "",
      break_start: x?.break_start?.slice(0, 5) || "",
      break_end: x?.break_end?.slice(0, 5) || "",
      notes: x?.notes || "",
    });

  }
  // All employees in an area share this horizontal calendar. Center once per
  // view/date, not on polling or assignment edits, so manual scrolling stays put.
  const visibleAreaKey = grouped.map(group => group.area.id).join('|');
  useEffect(() => {
    if (initialLoading || !calendarReady) return;
    const root = scheduleRoot.current;
    if (!root) return;
    const center = () => {
      root.querySelectorAll<HTMLElement>('.monthlyTable').forEach(table => {
        const focusDate = monthCount === 2 && !focusToday ? calendar.months[1] + "-01" : today;
        centerScheduleDate(table, focusDate);
      });
      const request = areaRequest.current;
      if (request && monthCount === 2 && request.fromScope === singleMonthScope) {
        const table = Array.from(root.querySelectorAll<HTMLElement>('.monthlyTable')).find(t => t.dataset.scheduleArea === request.areaId);
        const button = table?.querySelector<HTMLElement>('.scheduleNextMonth');
        // Monthly notes can change the heights of areas above the one the user opened.
        button?.scrollIntoView?.({block: "nearest", inline: "nearest", behavior: "instant"});
        areaRequest.current = null;
      }
    };
    const frame = requestAnimationFrame(center);
    return () => cancelAnimationFrame(frame);
  }, [calendar, calendarReady, monthCount, focusToday, today, visibleAreaKey, initialLoading, centerRevision, app, singleMonthScope]);
  function showFollowingMonth(areaId: string, button: HTMLButtonElement) {
    if (!calendarReady) return;
    if (monthCount === 2) {
      const table = button.closest<HTMLElement>('.monthlyTable');
      if (table) centerScheduleDate(table, calendar.followingMonth + "-01");
      return;
    }
    areaRequest.current = {areaId, fromScope: calendarScope};
    setFocusToday(false);
    setMonthCount(2);
  }
  return (
    <div ref={scheduleRoot} className="moduleStack scheduleModule">
      {loadedScope === calendarScope && !calendarError && <>
        {!areas.some(row => row.active) && <CatalogSetupNotice english={en} es="Aún no tienes áreas de trabajo activas." en="You have no active work areas." configure={configureCatalog} />}
        {!employees.some(row => row.active) && <CatalogSetupNotice english={en} es="Aún no tienes empleados activos." en="You have no active employees." configure={configureCatalog} />}
        {!shifts.some(row => row.active) && <CatalogSetupNotice english={en} es="Aún no tienes turnos activos." en="You have no active shifts." configure={configureCatalog} />}
      </>}
      <section className="moduleCard">
        <div className="moduleTitle">
          <div>
            <h2>{en ? "Employee schedules" : "Horarios de empleados"}</h2>
            <p>
              {canEdit ? "Empleados agrupados por área. Asigne, copie y ajuste horarios." : "Consulte los horarios por mes y empleado, o imprima el rango que necesite."}
            </p>
          </div>
          <div className="monthSelectors">
            <button type="button" className="secondary" onClick={() => { areaRequest.current=null; setMonth(today.slice(0, 7)); setFocusToday(true); setCenterRevision(value => value + 1); }}>{language === 'en' ? 'Today' : 'Hoy'}</button>
            <select
              value={month.slice(5, 7)} aria-label={en ? "Starting month" : "Mes inicial"}
              onChange={e => { areaRequest.current=null; setFocusToday(false); setMonth(`${month.slice(0, 4)}-${e.target.value}`); }}
            >
              {Array.from({ length: 12 }, (_, i) => (
                <option key={i} value={String(i + 1).padStart(2, "0")}>
                  {new Date(2026, i, 1).toLocaleDateString(appLocale(), {
                    month: "long",
                  })}
                </option>
              ))}
            </select>
            <select
              value={month.slice(0, 4)} aria-label={en ? "Starting year" : "Año inicial"}
              onChange={e => { areaRequest.current=null; setFocusToday(false); setMonth(`${e.target.value}-${month.slice(5, 7)}`); }}
            >
              {Array.from(
                { length: 7 },
                (_, i) => new Date().getFullYear() - 2 + i,
              ).map((y) => (
                <option key={y}>{y}</option>
              ))}
            </select>
            <div className="schedulePeriodSwitch" role="group" aria-label={en ? "Calendar view" : "Vista del calendario"} translate="no">
              {([1, 2] as const).map(count => <button key={count} type="button" aria-pressed={monthCount===count}
                onClick={() => { areaRequest.current=null; setFocusToday(false); setMonthCount(count); }}>
                {count === 1 ? (en ? "1 month" : "1 mes") : (en ? "2 months" : "2 meses")}
              </button>)}
            </div>
          </div>
        </div>
        <div className="buttonRow">
          <label className="scheduleAreaFilter">{en?"Area":"Área"}<select value={calendarArea} onChange={event=>{
            const area=event.target.value;setCalendarArea(area);chooseArea(area);
          }}>
            <option value="">{en?"All areas":"Todas las áreas"}</option>{areaChoices.map(a=><option value={a.id} key={a.id}>{a.name}</option>)}
          </select></label>
          <input
            className="moduleSearch"
            placeholder={language === "en" ? "Search employee or area…" : "Buscar empleado o área…"}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {app&&canEdit&&<button className="secondary scheduleAssignmentTrigger" type="button" aria-haspopup="dialog" aria-expanded={!assignmentPanelCollapsed} onClick={()=>setAssignmentPanelCollapsed(false)}><PanelRightOpen size={18}/>{language==="en"?"Assign shifts":"Asignar turnos"}</button>}
          <ScheduleCatalogActions allowed={canManageCatalog} open={setCatalogKind}/>
          <AppOptions title={language==="en"?"Schedule options":"Opciones de horarios"}>
          {canEdit && <>
          <button className="secondary" disabled={copyPreviousBusy||writesBlocked} onClick={copyPrevious}>
            <Copy />
            Copiar mes anterior
          </button>
          <button className="secondary" translate="no" disabled={writesBlocked} onClick={() => setCopyDatesOpen(true)}><Copy />{language === "en" ? "Copy by date" : "Copiar por fechas"}</button>
          </>}
          </AppOptions>
        </div>
        {canEdit&&<div className="scheduleUndoBar" translate="no">
          <button type="button" className="secondary" disabled={writesBlocked||!undo.last} onClick={()=>void undoLastChange()} aria-label={en?"Undo last saved schedule change":"Deshacer último cambio guardado en horarios"}>
            <Undo2 size={18}/>{undo.busy?(en?"Saving…":"Guardando…"):(en?"Undo":"Deshacer")}
          </button>
          <span aria-live="polite">{undo.last?
            `${lastChangeName} · ${undo.last.count} ${undo.last.count===1?(en?'cell':'casilla'):(en?'cells':'casillas')}${lastChangeDates?' · '+lastChangeDates:''}`:
            undo.ready?(en?'Your next saved schedule change can be undone here.':'Aquí podrás deshacer tu próximo cambio guardado de horarios.'):
            en?'Checking the last change…':'Consultando el último cambio…'}</span>
        </div>}
        {canEdit&&undo.error&&<div className="scheduleUndoError" role="alert" translate="no"><span>{undo.error}</span><button type="button" className="secondary" disabled={undo.busy} onClick={()=>void undo.refresh()}>{en?'Retry':'Reintentar'}</button></div>}
        {app && canEdit && <p className="scheduleSwipeHint" translate="no"><ArrowLeft aria-hidden="true"/>{language === "en" ? "Swipe left on an employee’s name to assign shifts. Swipe the dates to browse the calendar." : "Desliza a la izquierda sobre el nombre del empleado para asignar turnos. Desliza las fechas para recorrer el calendario."}</p>}
        {canEdit && (
          <p className="scheduleDragGuide" role="note">
            <Move aria-hidden="true" />
            {language === "en"
              ? "Select cells and choose Copy. Select the destination, then choose Paste to review it. To move a group, choose Move and tap the destination."
              : "Selecciona las casillas y pulsa Copiar. Marca el destino y pulsa Pegar para revisarlo. Para mover un grupo, pulsa Mover y toca el destino."}
          </p>
        )}
        {notice && <p className="moduleNotice">{userMessage(notice)}</p>}
      </section>
      {canManageCatalog && catalogKind && <ScheduleCatalogDialog key={`${restaurantId}:${catalogKind}`} restaurantId={restaurantId} kind={catalogKind} areas={areas} initialArea={calendarArea||form.area_id} timeFormat={preferences.time_format} close={()=>setCatalogKind(null)} onSaved={catalogSaved}/>}
      {canEdit && copyDatesOpen && <ScheduleCopyDialog key={restaurantId} restaurantId={restaurantId} month={month} employees={employees} areas={areas} initialArea={calendarArea} close={() => setCopyDatesOpen(false)} apply={undo.apply} onSaved={() => { setNotice(""); }}/>}
      <div className={`scheduleWorkspace${canEdit ? " editable" : ""}${assignmentPanelCollapsed ? " panelCollapsed" : ""}`}>
      {canEdit && (
      <AppContextPanel placement="right" open={!assignmentPanelCollapsed} title={language==="en"?"Edit schedule":"Editar horario"} close={()=>setAssignmentPanelCollapsed(true)}>
      <section ref={assignmentPanelRef} className={`moduleCard scheduleAssignmentCard${assignmentPanelCollapsed ? " collapsed" : ""}`}>
        <div className="scheduleAssignmentHeader">
          <p className="scheduleHelp">
            <b>Asignar empleados y turnos</b>
            {!assignmentPanelCollapsed && (
              <span>Asigne un día o periodo.</span>
            )}
          </p>
          <button
            type="button"
            className="secondary schedulePanelToggle"
            aria-expanded={!assignmentPanelCollapsed}
            onClick={() => setAssignmentPanelCollapsed((collapsed) => !collapsed)}
          >
            {assignmentPanelCollapsed ? <Maximize2 /> : <Minimize2 />}
            {assignmentPanelCollapsed ? "Abrir" : "Minimizar"}
          </button>
        </div>
        {!assignmentPanelCollapsed && (
        <>
        <div className="scheduleAssignmentBody">
        <form className="scheduleEditor" onSubmit={save}>
          <label className="assignmentScope">{en?"Area":"Área"}
            <select required value={form.area_id} onChange={event=>chooseArea(event.target.value)}>
              <option value="">{en?"Choose an area…":"Elige un área…"}</option>{areaChoices.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
          {form.area_id&&<>
          {selectedEmployeeIds.length<=1&&<label className="assignmentScope">{en?"Employee":"Empleado"}
            <select value={selectedEmployeeIds[0]||""} required onChange={event=>selectPeople(event.target.value?[event.target.value]:[])}>
              <option value="">{en?"Choose an employee…":"Elige un empleado…"}</option>
              {areaPeople.map(e=><option key={e.id} value={e.id}>{e.name}{e.employee_code?" · "+e.employee_code:""}</option>)}
            </select>
          </label>}
          <details className="assignmentPeople" key={"people:"+form.area_id+":"+String(assignmentPanelCollapsed)}>
          <summary>{selectedEmployeeIds.length>1?selectedEmployeeIds.length+(en?" employees selected":" empleados seleccionados"):(en?"Select several employees":"Seleccionar varios empleados")}</summary>
          <div className="employeeMultiSelect">
            <div className="employeeMultiSelectHeader">
              <b>
                {selectedEmployeeIds.length
                  ? `${selectedEmployeeIds.length} empleado(s) seleccionado(s)`
                  : "Seleccione empleados"}
              </b>
              <span>
                <button
                  type="button"
                  onClick={() => {
                    const ids = Array.from(new Set([
                      ...selectedEmployeeIds,
                      ...selectableEmployees.map((employee) => employee.id),
                    ]));
                    selectPeople(ids);
                  }}
                >
                  Todos visibles
                </button>
                <button
                  type="button"
                  onClick={() => {
                    selectPeople([]);
                  }}
                >
                  Limpiar
                </button>
              </span>
            </div>
            <div className="employeeSelectionSearch">
              <input
                type="search"
                placeholder={en?"Name or employee ID…":"Nombre o ID de empleado…"}
                value={employeeSelectionSearch}
                onChange={(event) => setEmployeeSelectionSearch(event.target.value)}
              />
              {employeeSelectionSearch && (
                <button type="button" onClick={() => setEmployeeSelectionSearch("")} aria-label="Limpiar búsqueda">×</button>
              )}
            </div>
            <div className="employeeMultiSelectOptions">
              {selectableEmployees.map((employee) => {
                const checked = selectedEmployeeIds.includes(employee.id);
                return (
                  <label key={employee.id}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        const ids = checked
                          ? selectedEmployeeIds.filter((id) => id !== employee.id)
                          : [...selectedEmployeeIds, employee.id];
                        selectPeople(ids);
                      }}
                    />
                    <span>
                      <small>{areaById.get(employee.area_id || "")?.name || "Sin área"}</small>
                      {employee.name}
                    </span>
                  </label>
                );
              })}
              {!selectableEmployees.length && (
                <p className="employeeSelectionEmpty">No se encontraron empleados.</p>
              )}
            </div>
          </div>
          </details>
          <div className="dateModeToggle">
            <button
              type="button"
              className={assignmentDateMode === "single" ? "active" : ""}
              onClick={() => {
                setAssignmentDateMode("single");
                setForm({ ...form, work_date_to: form.work_date });
              }}
            >
              Una fecha
            </button>
            <button
              type="button"
              className={assignmentDateMode === "range" ? "active" : ""}
              onClick={() => setAssignmentDateMode("range")}
            >
              Rango
            </button>
          </div>
          <label className="compactField">
            {assignmentDateMode === "single" ? "Fecha" : "Desde"}
            <input
              required
              type="date"
              value={form.work_date}
              onChange={(e) =>
                setForm({ ...form, work_date: e.target.value, work_date_to: e.target.value })
              }
            />
          </label>
          {assignmentDateMode === "range" && <label className="compactField">
            Hasta
            <input
              required
              type="date"
              value={form.work_date_to}
              min={form.work_date}
              onChange={(e) => setForm({ ...form, work_date_to: e.target.value })}
            />
          </label>}
          <select
            aria-label={language === "en" ? "Assignment type" : "Tipo de asignación"}
            translate="no"
            value={form.entry_type}
            onChange={(e) => setForm({ ...form, entry_type: e.target.value })}
          >
            {["work", "rest", "permission", "vacation"].map(type => <option key={type} value={type}>{scheduleEntryLabel(type, language)}</option>)}
          </select>
          {form.entry_type === "vacation" && <small className="scheduleVacationHint" translate="no">{language === "en" ? "Vacation does not add scheduled work hours. Use Range for several days." : "Las vacaciones no suman horas de trabajo programadas. Use Rango para varios días."}</small>}
          {form.entry_type === "work" && (
            <label className="assignmentShift">{en?"Shift":"Turno"}<select
              required
              value={form.shift_id}
              onChange={(e) => setForm({ ...form, shift_id: e.target.value })}
            >
              <option value="">{en?"Choose a shift…":"Elige un turno…"}</option>
              {currentOnly&&<option value={form.shift_id} disabled>{shiftById.get(form.shift_id)?.name|| (en?"Previous shift":"Turno anterior")} · {en?"existing assignment":"asignación existente"}</option>}
              {areaShifts.map((s) => (
                <option key={s.id} value={s.id} translate="no">
                  {scheduleShiftLabel(s,preferences.time_format).replace('\n',' · ')}
                </option>
              ))}
            </select></label>
          )}
          {form.entry_type==="work"&&!areaShifts.length&&<p className="assignmentNoShifts"><small>{en?"No shifts configured for this area. Assign one in Settings → Schedules → Shifts.":"Esta área aún no tiene turnos. Puedes asignarlos en Configuración → Horarios → Turnos."}</small></p>}
          <details className="assignmentExtras" key={"extras:"+form.area_id+":"+form.employee_id+":"+form.work_date}><summary>{en?"Color, meals and notes":"Color, comida y notas"}</summary><div>
          <fieldset className="scheduleColorPicker" translate="no">
            <legend>{language === "en" ? "Cell color" : "Color de casilla"}</legend>
            <div>
              <button type="button" className="scheduleColorAuto" aria-pressed={!form.color} onClick={() => setForm({ ...form, color: "" })}>{language === "en" ? "Auto" : "Auto"}</button>
              {SCHEDULE_COLORS.map(option => <button type="button" key={option.value}
                style={{ background: option.value }} aria-label={option[language === "en" ? "en" : "es"]}
                title={option[language === "en" ? "en" : "es"]} aria-pressed={form.color === option.value}
                onClick={() => setForm({ ...form, color: option.value })}>{form.color === option.value ? "✓" : ""}</button>)}
            </div>
            <small>{language === "en" ? "Applies to the selected employees and dates when saved." : "Se aplica a los empleados y fechas seleccionados al guardar."}</small>
          </fieldset>
          {form.entry_type === "work" && <><div className="field scheduleMealTime" translate="no"><span>{language === "en" ? "Meal start" : "Inicio comida"}</span>
              <EventTimeInput label={language === "en" ? "Meal start" : "Inicio comida"} value={form.break_start} format={preferences.time_format} onChange={value => setForm({ ...form, break_start: value })}/>
            </div>
            <div className="field scheduleMealTime" translate="no"><span>{language === "en" ? "Meal end" : "Fin comida"}</span>
              <EventTimeInput label={language === "en" ? "Meal end" : "Fin comida"} value={form.break_end} format={preferences.time_format} onChange={value => setForm({ ...form, break_end: value })}/>
            </div></>}
          <input
            placeholder="Notas o motivo"
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
          />
          </div></details>
          {assignmentError&&<p role="alert" className="assignmentMessage">{assignmentError}</p>}
          <button className="primary" disabled={assignmentBusy||writesBlocked||!selectedEmployeeIds.length||(form.entry_type==="work"&&!currentOnly&&!areaShifts.some(s=>s.id===form.shift_id))}>{assignmentDateMode === "single" ? "Guardar o modificar fecha" : "Guardar o modificar rango"}</button>
          <button type="button" className="dangerButton" disabled={writesBlocked} onClick={deletePeriod}>
            <Trash2 /> {assignmentDateMode === "single" ? "Borrar fecha" : "Borrar rango"}
          </button>
          {rows.some(
            (x) =>
              x.employee_id === form.employee_id &&
              x.work_date === form.work_date,
          ) && (
            <button
              type="button"
              className="dangerButton"
              disabled={writesBlocked}
              onClick={deleteAssignment}
            >
              <Trash2 /> Borrar este día
            </button>
          )}
          </>}
        </form>
        </div>
        <small className="scheduleResizeHint" translate="no"><Info aria-hidden="true" />{language === "en" ? "Select employees and dates, then save. Click a calendar cell to edit it." : "Seleccione empleados y fechas; luego guarde. Toque una casilla del calendario para editarla."}</small>
        </>
        )}
      </section>
      </AppContextPanel>
      )}
      <div className="scheduleCalendarContent">
      {grid.tools}
      <section className="scheduleOutputActions" aria-label={en ? "Schedule exports" : "Exportar horarios"} translate="no">
        <button type="button" className="primary" aria-haspopup="dialog" disabled={exporting} onClick={() => showOutputOptions("print")}><Printer />{en ? "Print" : "Imprimir"}</button>
        <button type="button" className="secondary" aria-haspopup="dialog" disabled={exporting} onClick={() => showOutputOptions("download")}><FileDown />{en ? "Download PDF" : "Descargar PDF"}</button>
        <button type="button" className="secondary" aria-haspopup="dialog" disabled={exporting || !excelAccess.allowed} title={excelAccess.allowed ? undefined : excelAccess.hint} onClick={() => showOutputOptions("excel")}><FileSpreadsheet />Excel</button>
        {schedulePdfLink && <a href={schedulePdfLink} target="_blank" rel="noopener noreferrer">{en ? "Open PDF" : "Abrir PDF"}</a>}
      </section>
      {outputMode && <Modal title={outputMode === "print" ? (en ? "Print options" : "Opciones de impresión") : outputMode === "download" ? (en ? "Download schedule PDF" : "Descargar horarios en PDF") : (en ? "Export schedules to Excel" : "Exportar horarios a Excel")} close={() => {if (!exportLock.current) setOutputMode(null);}}>
        <form className="scheduleOutputForm" translate="no" onChange={() => setOutputError("")} onSubmit={e => {
          e.preventDefault();
          if (outputInvalid || exportLock.current) return;
          if (outputMode === "excel") void performScheduleExport(exportScheduleExcel);
          else openScheduleDocument(outputMode);
        }}>
          <div className="scheduleOutputFields">
            <label className="field">{en ? "From" : "Desde"}<input type="date" required disabled={exporting} value={printFrom} onChange={e => setPrintFrom(e.target.value)} /></label>
            <label className="field">{en ? "To" : "Hasta"}<input type="date" required min={printFrom} disabled={exporting} value={printTo} onChange={e => setPrintTo(e.target.value)} /></label>
          </div>
          {outputMode !== "excel" && <>
            <small>{en ? "Includes only employees who are currently active." : "Solo se incluyen empleados activos al generar el PDF."}</small>
            <div className="scheduleOutputFields">
              <label className="field">{en ? "Page layout" : "Distribución"}<select disabled={exporting} value={printLayout} onChange={e => setPrintLayout(e.target.value as 'continuous'|'area')}><option value="continuous">{en ? "Continuous" : "Corrido"}</option><option value="area">{en ? "Page per area" : "Página por área"}</option></select></label>
              <label className="field">{en ? "Print scale" : "Escala de impresión"}<select disabled={exporting} value={printScale} onChange={e => setPrintScale(Number(e.target.value))}>{[70,80,90,100,110,120].map(value => <option key={value} value={value}>{value}%</option>)}</select></label>
            </div>
        <details className="scheduleOutputAreas" translate="no">
          <summary>{language === "en" ? "Areas for PDF and print" : "Áreas para PDF e impresión"}</summary>
          <fieldset disabled={exporting} style={{ border: 0, padding: "12px 0", display: "flex", flexWrap: "wrap", gap: 16 }}>
            <legend>{language === "en" ? "Select one or more areas (PDF and print)" : "Seleccione una o varias áreas (PDF e impresión)"}</legend>
            <button type="button" onClick={() => setExcludedPrintAreas([])}>{language === "en" ? "All" : "Todas"}</button>
            <button type="button" onClick={() => setExcludedPrintAreas([...areas.map(a => a.id), "unassigned"])}>{language === "en" ? "None" : "Ninguna"}</button>
            {[...areas, { id: "unassigned", name: language === "en" ? "No area" : "Sin área" }].map(area =>
              <label key={area.id} style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                <input type="checkbox" style={{ width: "auto" }} checked={!excludedPrintAreas.includes(area.id)} onChange={e => setExcludedPrintAreas(previous => e.target.checked ? previous.filter(id => id !== area.id) : [...previous, area.id])} />
                {area.name}
              </label>)}
          </fieldset>
        </details>
        <label className="schedulePrintObservations" translate="no">
          <span>{language === "en" ? "Print observations" : "Observaciones para impresión"}</span>
          <textarea rows={3} maxLength={1000} disabled={exporting} value={printObservations}
            placeholder={language === "en" ? "Notes for the entire team…" : "Indicaciones para todo el equipo…"}
            onChange={e => {
              setPrintObservations(e.target.value);
              try { sessionStorage.setItem(`mrmaa-schedule-observations:${restaurantId}`, e.target.value); } catch {}
            }}/>
          <small>{language === "en" ? "Optional. Appears on every page and is kept as a draft in this tab." : "Opcional. Se repite al pie de cada página y se conserva como borrador en esta pestaña."} {printObservations.length}/1000</small>
        </label>
          </>}
          {(outputInvalid || outputError) && <p className="moduleError" role="alert">{outputInvalid || outputError}</p>}
          <div className="scheduleOutputActions">
            <button type="button" className="secondary" disabled={exporting} onClick={() => setOutputMode(null)}>{en ? "Cancel" : "Cancelar"}</button>
            <button type="submit" className="primary" disabled={exporting || !!outputInvalid || (outputMode === "excel" && !excelAccess.allowed)}>{exporting ? (en ? "Preparing…" : "Preparando…") : outputMode === "print" ? (en ? "Print" : "Imprimir") : outputMode === "download" ? (en ? "Download PDF" : "Descargar PDF") : (en ? "Download Excel" : "Descargar Excel")}</button>
          </div>
        </form>
      </Modal>}
      {areaNotes.scope===noteScope&&areaNotes.failed&&<p role="status">{en?'Area instructions could not be loaded.':'No se pudieron cargar las instrucciones de las áreas.'} <button onClick={()=>bumpNotes(v=>v+1)}>{en?'Retry':'Reintentar'}</button></p>}
      <section className="monthlyWrap" data-grid-selecting={grid.active?"true":undefined} data-menu-swipe={grid.active?"off":undefined} aria-busy={grid.busy}>
        {calendarError?.scope === calendarScope
          ? <div role="alert"><p>{calendarError.message}</p><button type="button" className="secondary" onClick={() => void load()}>{en ? "Retry loading schedules" : "Volver a cargar horarios"}</button></div>
          : !calendarReady && <p role="status">{en ? "Loading schedules…" : "Cargando horarios…"}</p>}
        {(calendarReady || extendingArea) && grouped.map((g) => (
          <div className="monthlyArea" key={g.area.id}>
            <div className="monthlyTable" data-schedule-area={g.area.id} data-month-count={monthCount} tabIndex={0} role="region" aria-label={`${g.area.name} · ${rangeTitle}`}>
              <div className="monthAreaHeader scheduleAreaNavigation">
                <h3 title={`${g.area.name} · ${rangeTitle}`}><i style={{ background: g.area.color }} /><span>{g.area.name} · {monthCount===2 ? dateLabels.compactRange : rangeTitle}</span></h3>
                <button type="button" className="scheduleNextMonth" aria-disabled={!calendarReady}
                  onClick={event => showFollowingMonth(g.area.id, event.currentTarget)} translate="no">
                  {extendingArea ? (en ? "Loading…" : "Cargando…") : (monthCount===1 ? (en ? "View " : "Ver ") : (en ? "Go to " : "Ir a ")) + dateLabels.followingMonth}
                  <ChevronRight size={15} aria-hidden="true"/>
                </button>
              </div>
              <div
                className="monthHeader"
                style={calendarStyle}
              >
                <b>{en ? "Employee" : "Empleado"}</b>
                {dateLabels.days.slice(0, displayedDays.length).map(day => (
                  <span key={day.date} data-column-date={day.date} data-month-start={day.startsMonth && monthCount===2 ? "true" : undefined}
                    data-schedule-today={day.date===today ? "true" : undefined} aria-current={day.date===today ? "date" : undefined}
                    title={day.title} aria-label={day.title} translate="no">
                    <small>{day.weekday}</small>{day.label}
                  </span>
                ))}
              </div>
              {g.people.map((e) => (
                <div
                  className="monthRow"
                  key={e.id}
                  style={calendarStyle}
                >
                  <b title={e.name} data-panel-swipe={app && canEdit ? 'assignment' : undefined} data-menu-swipe="off" data-schedule-employee={e.id}>
                    {app && canEdit ? <button type="button" className="scheduleEmployeeAction" aria-label={`${language === 'en' ? 'Assign shifts to' : 'Asignar turnos a'} ${e.name}`} onClick={() => openEmployeeAssignment(e, assignmentStart)}>{e.name}<ArrowLeft size={14} aria-hidden="true"/></button> : e.name}
                  </b>
                  {displayedDays.map(date => {
                    const x = scheduleByEmployeeAndDate.get(`${e.id}|${date}`);
                    const cellKey = `${e.id}|${date}`;
                    return (
                      <button
                        key={date}
                        data-schedule-today={date === today ? 'true' : undefined}
                        aria-label={`${e.name} · ${date} · ${x ? scheduleEntryLabel(x.entry_type, language) : translate("Sin asignar", language)}`}
                        style={x ? { background: scheduleCellColor(x), color: "#18181b" } : undefined}
                        aria-pressed={grid.active?grid.selected.has(cellKey):undefined}
                        data-grid-employee={e.id}
                        data-grid-date={date}
                        data-month-start={monthCount===2 && date.endsWith("-01") ? "true" : undefined}
                        onPointerDown={event=>grid.pointerDown(event,{employee_id:e.id,work_date:date})}
                        onPointerMove={event=>grid.pointerMove(event,{employee_id:e.id,work_date:date})}
                        onPointerUp={grid.pointerUp}
                        onPointerCancel={grid.pointerCancel}
                        onLostPointerCapture={grid.pointerCancel}
                        onPointerLeave={()=>{if(grid.active)grid.clearPreview()}}
                        onContextMenu={event=>{if(grid.active)event.preventDefault()}}
                        draggable={!grid.active && canEdit && !writesBlocked && Boolean(x)}
                        aria-disabled={!canEdit}
                        onDragStart={(event) => {
                          if (grid.active || !canEdit || writesBlocked || !x) {event.preventDefault();return;}
                          event.dataTransfer.effectAllowed = "copy";
                          event.dataTransfer.setData("text/plain", x.id);
                          setDragged(x);
                        }}
                        onDragOver={(event) => {
                          if (!canEdit || writesBlocked || !dragged) return;
                          event.preventDefault();
                          event.dataTransfer.dropEffect = "copy";
                          setDragTarget(cellKey);
                        }}
                        onDragLeave={() => setDragTarget((current) => current === cellKey ? "" : current)}
                        onDragEnd={() => { setDragged(null); setDragTarget(""); }}
                        onDrop={(event) => {
                          event.preventDefault();
                          setDragTarget("");
                          if (canEdit && !writesBlocked && !grid.active) void copyByDrag(e, date);
                        }}
                        className={`${x?.entry_type || "scheduleEmpty"}${grid.active&&grid.selected.has(cellKey)?" gridPicked":""}${grid.active&&grid.preview.keys.has(cellKey)?(grid.preview.invalid?" gridDestinationBlocked":" gridDestination"):""}${dragged && dragged.id === x?.id ? " dragging" : ""}${dragTarget === cellKey ? " dropTarget" : ""}`}
                        title={
                          x
                            ? `${scheduleEntryLabel(x.entry_type, language)} ${x.break_start || ""} ${x.notes || ""}`
                            : "Sin asignar"
                        }
                        onClick={event => {if(!grid.hit(event,{employee_id:e.id,work_date:date}))openEmployeeAssignment(e,date);}}
                      >
                        {x?.entry_type === "rest" ? (
                          <b>{language === "en" ? "OFF" : "D"}</b>
                        ) : x?.entry_type === "permission" ? (
                          <b>{language === "en" ? "LV" : "P"}</b>
                        ) : x?.entry_type === "vacation" ? (
                          <b translate="no">VAC</b>
                        ) : (
                          <>
                            <b className="scheduleShiftText" translate="no">
                              {(() => {
                                const shift = shiftById.get(x?.shift_id || "");
                                return scheduleShiftLabel(shift,preferences.time_format,true) || "·";
                              })()}
                            </b>
                            {x?.break_start && x?.break_end && (
                              <small>
                                Comida {formatEventTime(x.break_start,preferences.time_format)}–
                                {formatEventTime(x.break_end,preferences.time_format)}
                              </small>
                            )}
                          </>
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
            {areaNotes.scope===noteScope && !areaNotes.failed && calendar.months.map((noteMonth, index) =>
              <ScheduleAreaInstruction key={restaurantId+"|"+g.area.id+"|"+noteMonth} en={en} area={g.area.name} canEdit={canEdit}
                monthLabel={monthCount===2 ? dateLabels.months[index] : undefined}
                value={areaNotes.rows.find(n => n.area===g.area.id && n.month===noteMonth)?.text || ""}
                save={(value,expected) => saveAreaNote(noteMonth,g.area.id,value,expected)} reload={()=>bumpNotes(v=>v+1)}/>)}

          </div>
        ))}
      </section>
      </div>
      </div>
    </div>
  );
}
