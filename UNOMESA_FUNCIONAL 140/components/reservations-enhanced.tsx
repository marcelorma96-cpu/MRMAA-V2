"use client";
import {EventSearchInput} from "./event-search-input";
import {applyEventSearch,eventSearchSpec,normalizeEventSearch,eventSearchFields,type EventSearchField} from "@/lib/event-search";
import {CustomerPhone} from './customer-phone';
import {StableReservationCards} from "./stable-reservation-cards";
import type {useReservationPeriod} from "./use-reservation-period";
import {DateNavigator} from "./date-navigator";
import {EventFollowupButton} from "./event-followup-button";
import {ReservationReceiptButton} from "./reservation-receipt-action";
import {AppRecord,AppOptions,useAppMode} from "./app-context";
import {reservationMenuLabel} from '@/lib/reservation-menu-label';

import {useFloorAreaLabels} from './use-floor-area-labels';
import {readEventAreaLabels} from '@/lib/floor-area-label';
import { ReservationQuoteLink } from "./reservation-quote-link";
import { useAppPreferences } from "./app-preferences";
import { EXPORT_ROW_LIMIT, PRINT_ROW_LIMIT } from "@/lib/export-limits";
import { useDataRefresh } from "@/components/restaurant-sync";

import { useExcelExportAccess } from "@/components/excel-permission";

import { userMessage } from "@/lib/user-message";
import { useEffect, useRef, useState } from "react";
import {
  Download,
  MoreHorizontal,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  FileText,
  Pencil,
  Printer,
  Trash2,
  Upload,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { requirePermission, ACCESS_DENIED } from "@/lib/permissions";
import { printHtml, needsNativePdfViewer, reserveQuotePrintWindow, openQuotePrintDocument } from "@/lib/print";
import { Modal } from "./dashboard-ui";
import { reservationReportHtml, type ReservationReport, type ReservationReportMode } from "@/lib/reservation-report";
import type { Reservation } from "@/lib/types";
import { readListPage } from "@/lib/cursor-pagination";
import { confirmReservationPage, watchReservationView } from "@/lib/reservation-revalidation";
import { readNumberedListPage, useNumberedPagination } from "@/lib/numbered-pagination";
import { Pagination } from "@/components/pagination";
import { appLocale, currentAppLanguage, formatAppMoney } from "@/components/app-preferences";
import { translate, translateRecord } from "@/lib/translations";
import { recordAuditActivity } from "@/lib/audit-activity";
import { findExactReservationArea } from "@/lib/reservation-area";
import { localDateISO, formatEventTime } from "@/lib/local-date";
import { useListSearch } from "@/lib/list-search";
import { useListQuery } from "@/lib/list-query";
import { ReservationStatus } from "@/components/reservation-status";
import {ReservationPrintTimeOptions} from './reservation-print-time-options';
import {allReservationPrintTimes,applyReservationPrintTime,reservationPrintTimeError,reservationPrintTimeLabel,type ReservationPrintTime} from '@/lib/reservation-print-time';
import {ReservationCancelledOption} from './reservation-cancelled-option';
import {ReservationOutputColumnOptions} from './reservation-output-column-options';
import {useReservationOutputColumns} from './use-reservation-output-columns';
import {reservationListColumns,reservationExcelColumns,reservationColumnsError,selectReservationTableColumns,selectReservationReportColumns} from '@/lib/reservation-output-columns';
import {readReservationExport} from '@/lib/reservation-export';
import {useLegacyReservationDurations} from './use-legacy-reservation-durations';
import {reservationDurationText} from '@/lib/reservation-duration';
import {readReservationSummary} from '@/lib/reservation-summary';
import { reservationGuestTotal } from "@/lib/reservation-totals";

const EMPTY_ROWS:Reservation[]=[];
const today = () => localDateISO();
const displayDate = (value?: string | null) => {
  if (!value) return "—";
  const [year, month, day] = value.slice(0, 10).split("-");
  return year && month && day ? `${day}/${month}/${year}` : value;
};
const money = (n: number) => formatAppMoney(n);

export function ReservationsEnhanced({
  canEdit = false,
  canDelete = false,
  restaurantId,
  restaurantName,
  refreshToken = 0,
  preferences = {},
  rows: initialRows = EMPTY_ROWS,
  edit,
  openQuote,
  createQuote,
  reload,
  remove,
  removeMany,
  focusedReservationId = null,
  focusedReservationDate = null,
  newlyCreated = false,
  clearFocusedReservation,
  panelDate, period,
}: {
  canEdit?: boolean;
  canDelete?: boolean;
  restaurantId: string;
  restaurantName: string;
  refreshToken?: number;
  preferences?: { time_format?: string; reservation_show_people?: boolean; reservation_show_deposits?: boolean; reservation_show_deposits_list?: boolean };
  rows?: Reservation[];
  edit: (r: Reservation) => void;
  openQuote: (quoteId: string) => void;
  createQuote: (reservation: Reservation) => void;
  reload: () => Promise<void>;
  remove: (r: Reservation) => void;
  removeMany?: (ids: string[]) => Promise<void>;
  focusedReservationId?: string | null;
  focusedReservationDate?: string | null;
  newlyCreated?: boolean;
  clearFocusedReservation?: () => void;
  /** Compact daily panel; shares rows, details, permissions and actions with the main list. */
  panelDate?: string;
  period: ReturnType<typeof useReservationPeriod>;
}) {
  const nativeApp=useAppMode(),app=nativeApp||!!panelDate;const [selecting,setSelecting]=useState(false);
  const { language } = useAppPreferences();
  const [linkReservation, setLinkReservation] = useState<Reservation | null>(null);
  const remoteVersion = useDataRefresh(restaurantId, "v2_reservations,v2_reservation_areas,v2_restaurants,v2_quotes");
  const [checkVersion, setCheckVersion] = useState(0);
  useEffect(()=>restaurantId ? watchReservationView(()=>setCheckVersion(v=>v+1),window,document) : undefined,[restaurantId]);
  const listVersion = [refreshToken,remoteVersion,checkVersion].join(':');
  const excelAccess = useExcelExportAccess(restaurantId);
  const { mode: selectedMode, setMode, date: selectedDate, setDate, from, setFrom, to, setTo } = period;
  const [printMode, setPrintMode] = useState<ReservationReportMode>("both"),
    [notice, setNotice] = useState(""),
    [search, setSearch] = useState(""),
    [searchField,setSearchField] = useState<EventSearchField>("all"),
    [selected, setSelected] = useState<string[]>([]),
    [snapshot,setSnapshot] = useState<{key:string;rows:Reservation[]}|null>(null),
    [summaryCount, setSummaryCount] = useState(0),
    [people, setPeople] = useState(0),
    [deposits, setDeposits] = useState(0),
    [loading, setLoading] = useState(false),
    [summaryLoading, setSummaryLoading] = useState(false),
    [loadError, setLoadError] = useState(""),
    [summaryError, setSummaryError] = useState("");
  const mode = panelDate ? "single" : selectedMode;
  const date = panelDate || selectedDate;
  const settings = { reservation_show_people: true, reservation_show_deposits: true, reservation_show_deposits_list: true, ...preferences };
  const fileRef = useRef<HTMLInputElement>(null);
  const moreRef=useRef<HTMLDetailsElement>(null),outputLock=useRef(false);
  const [reportAction,setReportAction]=useState<'print'|'pdf'|'excel'|null>(null),[reportBusy,setReportBusy]=useState(false),[reportError,setReportError]=useState(''),[pdfUrl,setPdfUrl]=useState('');
  const [excludeCancelled,setExcludeCancelled]=useState(false);
  const [printTime,setPrintTime]=useState<ReservationPrintTime>(allReservationPrintTimes);
  const en=language==='en',say=(es:string,eng:string)=>en?eng:es;
  const [outputColumns,setOutputColumns]=useReservationOutputColumns();
  const reportColumns=reportAction==='excel'?reservationExcelColumns:reservationListColumns(settings.reservation_show_deposits_list);
  const [excelMode,setExcelMode]=useState<ReservationReportMode>('reservations');
  const documentMode=reportAction==='excel'?excelMode:printMode;
  const columnsError=documentMode!=='summary'?reservationColumnsError(reportColumns,outputColumns,en):'';

  const closeMore=()=>{if(moreRef.current)moreRef.current.open=false};
  useEffect(()=>{const close=(event:PointerEvent)=>{if(moreRef.current?.open&&!moreRef.current.contains(event.target as Node))closeMore()};document.addEventListener('pointerdown',close);return()=>document.removeEventListener('pointerdown',close)},[]);
  useEffect(()=>()=>{if(pdfUrl)URL.revokeObjectURL(pdfUrl)},[pdfUrl]);
  function chooseOutput(action:'print'|'pdf'|'excel'){closeMore();setOutputColumns({});setReportError('');setReportAction(action)}

  const filterReservationId = newlyCreated ? null : focusedReservationId;
  const focusedCardRef = useRef<HTMLElement>(null);
  const lastFocusedId = useRef<string | null>(null);
  const normalizedSearch = normalizeEventSearch(search);
  const querySearch = useListSearch(search, () => {},normalizeEventSearch);
  const pager = useNumberedPagination(JSON.stringify([restaurantId, focusedReservationId, mode, mode === "today" ? today() : date, from, to, querySearch, searchField]));
  const { page, setPage } = pager;
  const listKey=JSON.stringify([restaurantId,filterReservationId,focusedReservationId,focusedReservationDate,newlyCreated,mode,mode==="today"?today():date,from,to,querySearch,searchField,page]);
  const hasCurrentPage = snapshot?.key === listKey;
  const loadingPage = loading && !hasCurrentPage;
  const rows = hasCurrentPage ? snapshot.rows : (!snapshot ? initialRows : EMPTY_ROWS);
  const legacyDurations=useLegacyReservationDurations(restaurantId,rows,listVersion);
  const durationLabel=(r:Reservation)=>reservationDurationText(r.area_duration_minutes??legacyDurations[r.id]);
  const lastPage=useRef({key:"",length:0});
  const areaLabels=useFloorAreaLabels(restaurantId,'reservation',rows,en,listVersion);
  const applyFilters = (query: any, term = normalizedSearch) => {
    if (filterReservationId) return query.eq("id", filterReservationId);
    if (mode === "today") query = query.eq("event_date", today());
    else if (mode === "single") query = query.eq("event_date", date);
    else if (mode === "range") query = query.gte("event_date", from).lte("event_date", to);
    return applyEventSearch(query,'reservations',term,searchField);
  };
  useEffect(() => {
    setSelected([]); setPage(1);
    lastFocusedId.current = null;
    if (focusedReservationId && focusedReservationDate) setSearch("");
  }, [restaurantId, focusedReservationId, focusedReservationDate, panelDate]);
  useEffect(() => {
    if (newlyCreated || !focusedReservationId || lastFocusedId.current === focusedReservationId || !rows.some(row => row.id === focusedReservationId)) return;
    const frame = requestAnimationFrame(() => {
      if (!focusedCardRef.current || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      focusedCardRef.current.scrollIntoView({ block: "start" });
      focusedCardRef.current.focus({ preventScroll: true });
      lastFocusedId.current = focusedReservationId;
    });
  return () => cancelAnimationFrame(frame);
  }, [focusedReservationId, rows]);
  useEffect(() => setPage(1), [mode, date, from, to]);
  useListQuery({
    queryKey: restaurantId ? listKey : undefined,
    version: listVersion,
    read: async signal => {
      const result = await confirmReservationPage(attempt=>readNumberedListPage<Reservation>(supabase, restaurantId, "reservations", {
        id: filterReservationId, mode, date: mode === "today" ? today() : date, from, to, search: querySearch, search_field: searchField,
      }, page, attempt),lastPage.current.key===listKey?lastPage.current.length:0,50,signal);
      // Keep the conversion result visible even if its time falls on a later page.
      if (newlyCreated && focusedReservationId && page === 1 && mode === "single" && date === focusedReservationDate && !querySearch) {
        const existing = result.rows.find(row => row.id === focusedReservationId);
        const created = existing || (await readListPage<Reservation>(supabase, restaurantId, "reservations", {id: focusedReservationId}, null, signal)).rows[0];
        if (created && created.event_date===date) return {...result, rows: [created, ...result.rows.filter(row => row.id !== created.id)]};
      }
      return result;
    },
    onData: result => { lastPage.current={key:listKey,length:result.rows.length};setSnapshot({key:listKey,rows:result.rows});pager.accept(result);setLoadError(""); },
    onError: error => {const code=String((error as {code?:string})?.code||'');if(['42501','PGRST301','PGRST303'].includes(code))setSnapshot(null);
      setLoadError(say('No se pudo verificar la lista de reservas.','Could not verify the reservation list.'));},
    onLoading: setLoading,
  });
  // Totals cover the filter, not the current page. They load alongside the rows.
  const pageSummary = !!filterReservationId || mode === "all";
  const showSummary = !panelDate && !pageSummary && (settings.reservation_show_people || settings.reservation_show_deposits);
  const visiblePeople = pageSummary ? reservationGuestTotal(rows) : people;
  const visibleDeposits = pageSummary ? rows.reduce((sum, row) => sum + Number(row.deposit || 0), 0) : deposits;
  useListQuery({
    queryKey: restaurantId && showSummary ? JSON.stringify([restaurantId, mode, date, from, to, querySearch, searchField]) : undefined,
    version: listVersion,
    read: async signal => {
      return readReservationSummary(supabase, {
        p_restaurant_id: restaurantId, p_mode: mode,
        p_date: mode === "today" ? today() : date, p_from: from, p_to: to, p_search: eventSearchSpec(querySearch,searchField),
      },signal);
    },
    onData: metrics => { setSummaryCount(Number(metrics?.reservations ?? 0)); setPeople(Number(metrics?.people ?? 0)); setDeposits(Number(metrics?.deposits ?? 0)); setSummaryError(""); },
    onError: error => setSummaryError(userMessage(error)),
    onLoading: setSummaryLoading,
  });
  useEffect(() => setSelected((ids) => ids.filter((id) => rows.some((row) => row.id === id))), [rows]);
  const visibleIds = rows.map((row) => row.id),
    allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selected.includes(id));
  async function allMatchingReservations(maxRows = EXPORT_ROW_LIMIT, timeSelection = allReservationPrintTimes) {
    return readReservationExport<Reservation>((first,last)=>applyReservationPrintTime(applyFilters(supabase.from("v2_reservations").select("*")
      .eq("restaurant_id", restaurantId).is("deleted_at", null)),timeSelection)
      .order("event_date").order("event_time").order("id").range(first,last),maxRows,excludeCancelled);
  }
  async function exportRows(outputRows:Reservation[],labels:Record<string,string>,content:ReservationReportMode='reservations') {
      await excelAccess.ensureAllowed();
      const XLSX = await import("xlsx");
      const language = currentAppLanguage();
      const wb = XLSX.utils.book_new();
      if(content!=='summary'){
      const data = outputRows.map((r) => translateRecord({
        Fecha: r.event_date, Hora: formatEventTime(r.event_time, settings.time_format, ""),
        Cliente: r.client_name, Telefono: r.phone, Area: labels[r.id]||r.area, Invitados: r.guests,
        Menu: reservationMenuLabel(r.menu), Anticipo: money(Number(r.deposit || 0)),
        MetodoPago: r.payment_method || "", Saldo: money(Number(r.balance || 0)),
        Estado: translate(r.status, language), Observaciones: r.notes,
      }, language));
      const table=selectReservationTableColumns(reservationExcelColumns,data.map(row=>Object.values(row)),outputColumns);
      const headers=Object.keys(data[0]);
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([table.indexes.map(index=>headers[index]),...table.rows]), translate("Reservaciones", language));
      }
      if(content!=='reservations'){
        const summary=[ [translate("Reservaciones",language),outputRows.length],
          ...(settings.reservation_show_people?[[say('Personas','Guests'),reservationGuestTotal(outputRows)]]:[]),
          ...(settings.reservation_show_deposits?[[say('Anticipos','Deposits'),money(outputRows.reduce((sum,r)=>sum+Number(r.deposit||0),0))]]:[]) ];
        XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(summary),say('Resumen','Summary'));
      }
      await excelAccess.ensureAllowed();
      XLSX.writeFile(wb, `${language === "en" ? "reservations" : "reservaciones"}-${today()}.xlsx`);
      void recordAuditActivity(restaurantId, "excel_exportado", "reservaciones", { label: "Listado de reservaciones", rows: outputRows.length, mode, date, from, to, exclude_cancelled:excludeCancelled, time_scope:printTime.mode, time_from:printTime.from, time_to:printTime.to });
  }
  const navigationDate = panelDate || period.navigationDate;
  function showNextDay() {
    const base = navigationDate;
    const next = new Date(`${base}T12:00:00`);
    next.setDate(next.getDate() + 1);
    setDate(`${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}-${String(next.getDate()).padStart(2, "0")}`);
    setMode("single");
  }
  function showPreviousDay() {
    const base = navigationDate;
    const previous = new Date(`${base}T12:00:00`);
    previous.setDate(previous.getDate() - 1);
    setDate(`${previous.getFullYear()}-${String(previous.getMonth() + 1).padStart(2, "0")}-${String(previous.getDate()).padStart(2, "0")}`);
    setMode("single");
  }
  async function template() {
    try {
      await excelAccess.ensureAllowed();
      const XLSX = await import("xlsx");
      const language = currentAppLanguage();
      const wb = XLSX.utils.book_new();
      const data = [translateRecord({
          Fecha: "2026-12-15",
          Hora: formatEventTime("19:00", settings.time_format),
          Cliente: translate("Nombre del cliente", language),
          Telefono: "+502 5555 5555",
          Area: language === "en" ? "Dining room" : "Salón",
          Invitados: 12,
          Menu: language === "en" ? "Selected menu" : "Menú seleccionado",
          Anticipo: 500,
          MetodoPago: "transferencia",
          Estado: language === "en" ? "pending" : "pendiente",
          Observaciones: language === "en" ? "Special request" : "Solicitud especial",
        }, language),
      ];
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(data),
        translate("Plantilla", language),
      );
      await excelAccess.ensureAllowed();
      XLSX.writeFile(wb, language === "en" ? "reservation-import-template.xlsx" : "plantilla-importacion-reservaciones.xlsx");
    } catch (error) { setNotice(userMessage(error)); }
  }
  async function importRows(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      if (!canEdit) throw new Error(ACCESS_DENIED);
      await requirePermission(supabase, restaurantId, "canOperate");
      if (file.size > 5 * 1024 * 1024)
        throw new Error("El archivo supera el límite de 5 MB.");
      if (!/\.(xlsx|xls|csv)$/i.test(file.name))
        throw new Error("Use únicamente archivos XLSX, XLS o CSV.");
      const XLSX = await import("xlsx");
      const book = XLSX.read(await file.arrayBuffer()),
        sheet = book.Sheets[book.SheetNames[0]],
        data = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
          defval: "",
        });
      if (!data.length) throw new Error("El archivo está vacío.");
      if (data.length > 5000)
        throw new Error("La importación admite un máximo de 5,000 filas por archivo.");
      const omitted: number[] = [];
      const reservationAreasResult = await supabase.from("v2_reservation_areas")
        .select("id,name").eq("restaurant_id", restaurantId).eq("active", true).order("name");
      if (reservationAreasResult.error) throw reservationAreasResult.error;
      const reservationAreas = reservationAreasResult.data || [];
      const payload = data
        .map((original, index) => {
          const x = Object.fromEntries(
              Object.entries(original).map(([key, value]) => [normalizeHeader(key), value]),
            ),
            rawDate = importCell(x, "fecha", "fechadelevento", "eventdate"),
            eventDate = excelDate(rawDate),
            clientName = String(importCell(x, "cliente", "nombre", "nombredecliente") || "").trim();
          if (!rawDate || !eventDate || !clientName) {
            omitted.push(index + 2);
            return null;
          }
          const importedArea = String(importCell(x, "area", "salon") || "").trim();
          const matchedArea = findExactReservationArea(reservationAreas, importedArea);
          return {
            restaurant_id: restaurantId,
            client_name: clientName,
            phone: String(importCell(x, "telefono", "tel", "phone") || "").trim(),
            event_date: eventDate,
            event_time: excelTime(importCell(x, "hora", "horadelevento", "eventtime")),
            area: matchedArea?.name || importedArea,
            guests: importOptionalNumber(importCell(x, "invitados", "personas", "noinvitados"), true),
            menu: String(importCell(x, "menu", "producto", "servicio") || "").trim(),
            deposit: importOptionalNumber(importCell(x, "anticipo", "deposito", "deposit")),
            payment_method: String(importCell(x, "metodopago", "metododepago", "paymentmethod") || "").trim().toLowerCase(),
            status: String(importCell(x, "estado", "status") || "").trim().toLowerCase(),
            notes: String(importCell(x, "observaciones", "notas", "notes") || "").trim(),
            subtotal: 0,
            discount_pct: 0,
            tip_pct: 0,
            total: 0,
            balance: 0,
            client_id: null as string | null,
          };
        })
        .filter(Boolean) as any[];
      if (!payload.length) throw new Error("No se encontraron filas válidas.");
      const warningResult = await supabase.rpc("v2_import_reservation_warnings", {
        p_restaurant_id: restaurantId,
        p_rows: payload,
      });
      if (warningResult.error) throw new Error("No se pudo comprobar si hay reservas cercanas. Intente nuevamente o contacte al administrador.");
      const warnings = Array.isArray(warningResult.data) ? warningResult.data : [];
      if (warnings.length) {
        const examples = warnings.slice(0, 5).map((warning: any) =>
          `${warning.client_name || "Reserva"}: ${displayDate(warning.event_date)} ${formatEventTime(warning.event_time, settings.time_format, "")} · ${warning.area || "Sin área"}`,
        ).join("\n");
        const count = `${warnings.length === 100 ? (currentAppLanguage() === "en" ? "at least " : "al menos ") : ""}${warnings.length}`;
        const question = currentAppLanguage() === "en"
          ? `Found ${count} possible conflicts in the same or a similar area, on the same day, within 3 hours before or after:\n\n${examples}${warnings.length > 5 ? "\n…" : ""}\n\nContinue importing?`
          : `Se encontraron ${count} posible(s) coincidencia(s) en áreas iguales o similares, el mismo día y hasta 3 horas antes o después:\n\n${examples}${warnings.length > 5 ? "\n…" : ""}\n\n¿Desea continuar con la importación?`;
        if (!window.confirm(question)) {
          setNotice("Importación cancelada para revisar posibles cruces de horario.");
          return;
        }
      }
      let created = 0, updated = 0, unchanged = 0;
      for (let start = 0; start < payload.length; start += 500) {
        const result = await supabase.rpc("v2_import_reservations", {
          p_restaurant_id: restaurantId,
          p_rows: payload.slice(start, start + 500),
        });
        if (result.error) throw result.error;
        const counts: any = Array.isArray(result.data) ? result.data[0] : result.data;
        created += Number(counts?.created || 0);
        updated += Number(counts?.updated || 0);
        unchanged += Number(counts?.unchanged || 0);
      }
      setNotice(`Importación terminada: ${created} nuevas, ${updated} actualizadas, ${unchanged} sin cambios y ${omitted.length} omitidas.`);
      await reload();
    } catch (err: any) {
      setNotice(userMessage(err, "No se pudo importar el archivo."));
    } finally {
      e.target.value = "";
    }
  }
  function reportContext(){
    const period=filterReservationId?say('Reservación seleccionada','Selected reservation'):mode==='all'?say('Todas las fechas','All dates'):mode==='range'?`${displayDate(from)} - ${displayDate(to)}`:displayDate(mode==='today'?today():date);
    return period+` · ${reservationPrintTimeLabel(printTime,en,settings.time_format)} · ${excludeCancelled?say('Sin canceladas','Canceled excluded'):say('Incluye canceladas','Canceled included')}`+(normalizedSearch?` · ${eventSearchFields.find(([key])=>key===searchField)?.[en?2:1]||say('Búsqueda','Search')}: ${normalizedSearch}`:'');
  }
  function buildReport(outputRows:Reservation[],labels:Record<string,string>={}):ReservationReport {
    const t=(text:string)=>translate(text,language);
    const report:ReservationReport={restaurant:restaurantName,title:say('Reporte de reservaciones','Reservation report'),context:reportContext(),generated:`${say('Generado','Generated')}: ${new Date().toLocaleDateString(appLocale())}`,language,mode:printMode,
      metrics:[{label:t('Reservaciones'),value:String(outputRows.length)},...(settings.reservation_show_people?[{label:say('Personas','Guests'),value:String(reservationGuestTotal(outputRows))}]:[]),...(settings.reservation_show_deposits?[{label:t('Anticipos'),value:money(outputRows.reduce((sum,r)=>sum+Number(r.deposit||0),0))}]:[])],
      repeatColumns:4,
      columns:[['Fecha',22],['Hora',18],['Cliente',35],[say('Teléfono','Phone'),31],['Área',28],[say('Inv.','Guests'),13],['Menú',26],...(settings.reservation_show_deposits_list?[['Anticipo',23],[say('Método','Method'),23]]:[]),['Estado',22],['Observaciones',32]].map(([label,weight])=>({label:t(String(label)),weight:Number(weight)})),
      rows:outputRows.map(r=>[displayDate(r.event_date),formatEventTime(r.event_time,settings.time_format,''),r.client_name||'',r.phone?.trim()||'—',labels[r.id]||r.area||'',String(r.guests??''),reservationMenuLabel(r.menu),...(settings.reservation_show_deposits_list?[r.deposit==null?'':money(Number(r.deposit)),t(paymentMethodLabel(r.payment_method))]:[]),t(r.status||''),r.notes||''])};
    return selectReservationReportColumns(report,reservationListColumns(settings.reservation_show_deposits_list),outputColumns);
  }
  async function exportReport(){
    if(!reportAction||outputLock.current)return;
    if(columnsError){setReportError(columnsError);return;}
    const timeError=reservationPrintTimeError(printTime,en);if(timeError){setReportError(timeError);return;}
    outputLock.current=true;setReportBusy(true);setReportError('');setPdfUrl('');
    const action=reportAction,nativeViewer=action==='pdf'&&needsNativePdfViewer();
    const target=nativeViewer?reserveQuotePrintWindow(say('Reservaciones','Reservations'),say('Preparando PDF…','Preparing PDF…')):null;
    try{
      if(action==='excel')await excelAccess.ensureAllowed();
      const outputRows=await allMatchingReservations(action==='excel'?EXPORT_ROW_LIMIT:PRINT_ROW_LIMIT,printTime);
      if(!outputRows.length)throw Error(say('No hay reservaciones para los filtros seleccionados.','No reservations match the selected filters.'));
      const labels=outputColumns.area===false||documentMode==='summary'?{}:await readEventAreaLabels(supabase,restaurantId,'reservation',outputRows,en,new AbortController().signal);
      if(action==='excel'){await exportRows(outputRows,labels,excelMode);setReportAction(null);return;}
      const report=buildReport(outputRows,labels);
      if(action==='pdf'){
        const {createReservationPdf}=await import('@/lib/reservation-pdf');
        const document=createReservationPdf(report);
        if(nativeViewer){const result=openQuotePrintDocument(document.output('blob'),target);if(!result.opened)setPdfUrl(result.url)}
        else document.save(`${en?'reservations':'reservaciones'}-${today()}.pdf`);
      }else{
        printHtml(reservationReportHtml(report),{translated:true});
        void recordAuditActivity(restaurantId,'impresion','reservaciones',{label:'Reporte de reservaciones',rows:outputRows.length,mode,date,from,to,print_mode:printMode,exclude_cancelled:excludeCancelled,time_scope:printTime.mode,time_from:printTime.mode==='range'?printTime.from:null,time_to:printTime.mode==='range'?printTime.to:null});
      }
      setReportAction(null);
    }catch(error){target?.close();setReportError(userMessage(error,say('No se pudo preparar el documento.','Could not prepare the document.')))}
    finally{outputLock.current=false;setReportBusy(false)}
  }
  const focusedDay = rows.find(row => row.id === focusedReservationId)?.event_date || focusedReservationDate;
    const reservationActions=(r:Reservation)=>(              <div className="rowActions">
                <EventFollowupButton restaurantId={restaurantId} target={{kind:"reservation",id:r.id}} en={language==="en"}/>
                <ReservationReceiptButton reservationId={r.id} compact={!app}/>
                {canEdit && !r.quote_id && r.status !== "cancelada" && <>
                  <button type="button" translate="no" onClick={() => createQuote(r)}><FileText />{language === "en" ? "Create quote" : "Crear cotización"}</button>
                </>}
                {canEdit && !r.quote_id && <button type="button" translate="no" onClick={() => setLinkReservation(r)}>{language === "en" ? "Link quote" : "Vincular a cotización"}</button>}
                {r.quote_id && (
                  <button
                    title="Ver cotización"
                    onClick={() => openQuote(r.quote_id!)}
                  >
                    <FileText />
                    Cotización
                  </button>
                )}
                {canEdit && <button title="Editar reservación" onClick={() => edit(r)}>
                  <Pencil />
                  Editar
                </button>}
                {canDelete && <button title="Enviar a la papelera" onClick={() => remove(r)}>
                  <Trash2 /><span className="appOnlyActionLabel">{say("Enviar a papelera","Move to trash")}</span>
                </button>}
              </div>);
  return (
    <div className={`moduleStack${panelDate?" reservationDayList":""}`}>
      {areaLabels.error&&<p className="moduleNotice moduleError" role="alert">{say('No se pudieron consultar las mesas asignadas. Se reintentará automáticamente.','Could not load assigned tables. Retrying automatically.')}</p>}
      {canEdit && linkReservation && <ReservationQuoteLink restaurantId={restaurantId} reservation={linkReservation}
        close={() => setLinkReservation(null)} linked={() => { setLinkReservation(null); void reload(); }} />}

      {reportAction&&<Modal title={reportAction==='excel'?say('Descargar Excel','Download Excel'):say(reportAction==='pdf'?'Descargar PDF':'Opciones de impresión',reportAction==='pdf'?'Download PDF':'Print options')} close={()=>{if(!reportBusy)setReportAction(null)}}>
        <div className="reservationReportOptions" translate="no">
          <p>{reportContext()}</p><small>{say('Incluye todas las páginas del filtro actual. Para otro período, cambie las fechas del listado.','Includes every page of the current filter. Change the list dates to use a different period.')}</small>
          <fieldset disabled={reportBusy}><legend>{say('¿Qué desea incluir?','What would you like to include?')}</legend>
            {([['both','Todo: reservaciones y resumen','Everything: reservations and summary'],['reservations','Solo reservaciones','Reservations only'],['summary','Solo resumen','Summary only']] as const).map(([value,es,eng])=><label key={value} className={documentMode===value?'active':''}><input type="radio" name="reservation-report-content" value={value} checked={documentMode===value} onChange={()=>reportAction==='excel'?setExcelMode(value):setPrintMode(value)}/><span>{say(es,eng)}</span></label>)}
          </fieldset>
          {documentMode!=='summary'&&<ReservationOutputColumnOptions columns={reportColumns} value={outputColumns} onChange={value=>{setOutputColumns(value);setReportError('')}} en={en} disabled={reportBusy}/>}
          <ReservationPrintTimeOptions value={printTime} onChange={value=>{setPrintTime(value);setReportError('')}} en={en} disabled={reportBusy}/>
          <ReservationCancelledOption exclude={excludeCancelled} onChange={value=>{setExcludeCancelled(value);setReportError('')}} en={en} disabled={reportBusy}/>
          {reportError&&<p className="moduleError" role="alert">{reportError}</p>}
          <div className="buttonRow"><button type="button" className="secondary" disabled={reportBusy} onClick={()=>setReportAction(null)}>{say('Cancelar','Cancel')}</button><button type="button" className="primary" disabled={reportBusy||!!columnsError||!!reservationPrintTimeError(printTime,en)} onClick={exportReport}>{reportBusy?say('Preparando…','Preparing…'):reportAction==='excel'?say('Descargar Excel','Download Excel'):reportAction==='pdf'?say('Descargar PDF','Download PDF'):say('Imprimir','Print')}</button></div>
        </div>
      </Modal>}
      {panelDate ? <EventSearchInput resource="reservations" value={search} onChange={setSearch} field={searchField} onField={setSearchField} en={en}/> : <section className="reservationToolbar moduleCard">
        {focusedReservationId ? <div className="reservationFocusNotice" translate="no">
          <div><strong>{newlyCreated ? (language === "en" ? "Reservation created" : "Reservación creada") : (language === "en" ? "Linked reservation" : "Reservación vinculada")}</strong>
            <p>{newlyCreated ? (language === "en" ? "Your quote was converted successfully." : "Su cotización se convirtió correctamente.") : (language === "en" ? "Showing the reservation linked to your selected quote." : "Está viendo la reservación vinculada a la cotización seleccionada.")}
              {focusedDay && <> · <time dateTime={focusedDay}>{displayDate(focusedDay)}</time></>}</p></div>
          <button type="button" className="secondary" onClick={() => { setMode(focusedDay ? "single" : "all"); if (focusedDay) setDate(focusedDay); setSearch(""); setPage(1); clearFocusedReservation?.(); }}>{newlyCreated ? say("Quitar resaltado", "Clear highlight") : focusedDay ? (language === "en" ? "View this day's reservations" : "Ver reservaciones de esta fecha") : (language === "en" ? "View all reservations" : "Ver todas las reservaciones")}</button>
        </div> : null}
        {!filterReservationId && <>
        <DateNavigator date={navigationDate} en={language==='en'} caption={mode==='all'?say('Todas las fechas','All dates'):mode==='range'?`${say('Desde','From')} → ${displayDate(to)}`:undefined} onPrevious={showPreviousDay} onNext={showNextDay} onToday={()=>{setDate(today());setMode('today')}} onChange={value=>{if(mode==='range'){setFrom(value);if(to<value)setTo(value)}else{setDate(value);setMode('single')}}}/>

        <AppOptions title={say("Fecha y filtros","Date and filters")} summary={mode==='range'?`${displayDate(from)} – ${displayDate(to)}`:mode==='all'?say("Todas las fechas","All dates"):displayDate(navigationDate)}>
        <div className="reservationDateFilters" translate="no">
        {(app||mode==='range')&&<div className="reservationDateFields">
          <label className="reservationCurrentDate">
            <span>{mode==='range'?say('Desde','From'):say('Fecha','Date')}</span>
            <input type="date" aria-label={mode==='range'?say('Desde','From'):say('Fecha de reservaciones','Reservation date')} value={navigationDate}
              onChange={e=>{if(!e.target.value)return;if(mode==='range'){setFrom(e.target.value);if(to<e.target.value)setTo(e.target.value)}else{setDate(e.target.value);setMode('single')}}}/>
          </label>
          {mode==='range'&&<label className="reservationCurrentDate">
            <span>{say('Hasta','To')}</span>
            <input type="date" aria-label={say('Hasta','To')} min={from} value={to} onChange={e=>{if(e.target.value)setTo(e.target.value)}}/>
          </label>}
        </div>}
        <div className="filterButtons reservationPeriodFilters">
          <button
            className={mode === "single" ? "active" : ""}
            onClick={() => {setDate(navigationDate);setMode("single")}}
          >
            {say('Una fecha','One date')}
          </button>
          <button
            className={mode === "range" ? "active" : ""}
            onClick={() => {if(mode!=="range"){setFrom(navigationDate);if(to<navigationDate)setTo(navigationDate)}setMode("range")}}
          >
            {say('De–a','From–to')}
          </button>
          <button
            className={mode === "all" ? "active" : ""}
            onClick={() => setMode("all")}
          >
            {say('Todas','All')}
          </button>
        </div>
        </div>
        </AppOptions>
        <div className="filterDates">
          <EventSearchInput resource="reservations" value={search} onChange={setSearch} field={searchField} onField={setSearchField} en={en}/>
        </div>
        </>}
        <AppOptions title={say("Opciones de reservaciones","Reservation options")}>
        <div className="exportButtons reservationActions">
          {app&&canDelete&&<button type="button" onClick={()=>setSelecting(v=>!v)}>{selecting?say("Terminar selección","Finish selection"):say("Seleccionar reservaciones","Select reservations")}</button>}
          {canDelete && <label className="selectVisible"><input type="checkbox" disabled={!visibleIds.length} checked={allVisibleSelected} onChange={() => setSelected(allVisibleSelected ? selected.filter((id) => !visibleIds.includes(id)) : Array.from(new Set([...selected, ...visibleIds])))} /> Seleccionar esta página</label>}
          {canDelete && removeMany && selected.length>0 && <button className="dangerButton" onClick={async () => { await removeMany(selected); setSelected([]); }}><Trash2 /> Eliminar seleccionadas (<span className="reservationSelectionCount">{selected.length}</span>)</button>}
          <div className="reservationOutputActions" translate="no">
            <button type="button" data-app-dismiss className="primary" disabled={reportBusy} onClick={()=>chooseOutput('print')}><Printer/>{say('Imprimir','Print')}</button>
            <details ref={moreRef} className="reservationMoreOptions" onKeyDown={e=>{if(e.key==='Escape'){closeMore();moreRef.current?.querySelector('summary')?.focus()}}}>
              <summary className="secondary"><MoreHorizontal/>{say('Más opciones','More options')}<ChevronDown size={15}/></summary>
              <div className="reservationOptionsMenu">
                <button type="button" data-app-dismiss disabled={reportBusy} onClick={()=>chooseOutput('pdf')}><FileText/>{say('Descargar PDF','Download PDF')}</button>
                <button type="button" data-app-dismiss disabled={!excelAccess.allowed} title={excelAccess.allowed?undefined:excelAccess.hint} onClick={()=>chooseOutput('excel')}><FileSpreadsheet/>{say('Descargar Excel','Download Excel')}</button>
                {canEdit&&!filterReservationId&&<>
                  <button type="button" data-app-dismiss disabled={!excelAccess.allowed} title={excelAccess.allowed?undefined:excelAccess.hint} onClick={()=>{closeMore();void template()}}><Download/>{say('Descargar plantilla','Download template')}</button>
                  <button type="button" data-app-dismiss onClick={()=>{closeMore();fileRef.current?.click()}}><Upload/>{say('Importar reservaciones','Import reservations')}</button>
                </>}
              </div>
            </details>
          </div>
          {canEdit&&!filterReservationId&&<input hidden ref={fileRef} type="file" accept=".xlsx,.xls,.csv" onChange={importRows}/>}
        </div>
        </AppOptions>
        {pdfUrl&&<p role="status" translate="no">{say('PDF listo. Puede guardarlo o compartirlo desde el visor.','PDF ready. Save or share it from the viewer.')} <a href={pdfUrl} target="_blank" rel="noopener noreferrer">{say('Abrir PDF','Open PDF')}</a></p>}

      </section>}
      {app&&selecting&&<div className="appSelectionStatus"><span>{selected.length} {say("seleccionadas","selected")}</span><button type="button" onClick={()=>{setSelecting(false);setSelected([])}}>{say("Terminar","Done")}</button>{canDelete&&removeMany&&selected.length>0&&<button type="button" onClick={async()=>{await removeMany(selected);setSelected([])}}>{say("Enviar a papelera","Move to trash")}</button>}</div>}
      {!panelDate&&<section className="reservationSummary">
        <div className="reservationMetrics" aria-busy={loading || (showSummary && summaryLoading)}>
          <article>
            <small>{pageSummary || !showSummary ? (language === "en" ? "Reservations on this page" : "Reservaciones en esta página") : (language === "en" ? "Reservations in period" : "Reservaciones del período")}</small>
            <strong>{showSummary ? summaryCount : rows.length}</strong>
          </article>
          {settings.reservation_show_people && (
            <article>
              <small>Total de personas</small>
              <strong>{visiblePeople}</strong>
            </article>
          )}
          {settings.reservation_show_deposits && (
            <article>
              <small>Total de anticipos</small>
              <strong>{money(visibleDeposits)}</strong>
            </article>
          )}
        </div>
      </section>}
      {notice && <p className="moduleNotice">{userMessage(notice)}</p>}
      {loadError && <p className="moduleNotice moduleError" role="alert">{loadError}{hasCurrentPage && say(' Se muestran los últimos datos disponibles.', ' Showing the last available data.')}</p>}
      {mode === "all" && (settings.reservation_show_people || settings.reservation_show_deposits) && <p>{language === "en" ? "Totals on this page. Select a date or range for period totals." : "Totales de esta página. Elija una fecha o rango para ver los totales del período."}</p>}
      {showSummary && summaryError && <p className="moduleNotice moduleError" role="alert">{summaryError}</p>}
      {loadingPage && !loadError && !rows.length ? <div className="empty">{say("Cargando información…","Loading…")}</div> : rows.length ? (
        <StableReservationCards queryKey={listKey} rows={rows} labels={areaLabels.labels} noticeState={JSON.stringify([loadError, summaryError, areaLabels.error])}>
          {rows.map((r) => app?<AppRecord key={r.id} defaultOpen={r.id===focusedReservationId} title={r.client_name} subtitle={[displayDate(r.event_date),formatEventTime(r.event_time,settings.time_format),durationLabel(r)].filter(Boolean).join(' · ')} meta={`${areaLabels.labels[r.id]||r.area||say('Sin área','No area')} · ${r.guests??'—'} ${say('personas','guests')}`} badge={<ReservationStatus status={r.status}/>} actions={reservationActions(r)} selecting={selecting&&canDelete} selected={selected.includes(r.id)} onSelect={()=>setSelected(ids=>ids.includes(r.id)?ids.filter(id=>id!==r.id):[...ids,r.id])}><dl><dt>{say('Fecha y hora','Date and time')}</dt><dd>{displayDate(r.event_date)} · {formatEventTime(r.event_time,settings.time_format)}</dd><dt>{say('Área y mesas','Area and tables')}</dt><dd>{areaLabels.labels[r.id]||r.area||say('Sin área','No area')}</dd><dt>{say('Personas','Guests')}</dt><dd>{r.guests??'—'}</dd><dt>{say('Estado','Status')}</dt><dd><ReservationStatus status={r.status}/></dd><dt>{say('Teléfono','Phone')}</dt><dd><CustomerPhone phone={r.phone} name={r.client_name} en={en}/></dd><dt>{say('Menú','Menu')}</dt><dd>{reservationMenuLabel(r.menu)||'—'}</dd>{settings.reservation_show_deposits_list&&<><dt>{say('Anticipo','Deposit')}</dt><dd>{r.deposit==null?'—':money(Number(r.deposit))} · {paymentMethodLabel(r.payment_method)}</dd></>}<dt>{say('Observaciones','Notes')}</dt><dd>{r.notes||'—'}</dd></dl></AppRecord>:( 
            <article key={r.id} ref={r.id === focusedReservationId ? focusedCardRef : undefined} tabIndex={r.id === focusedReservationId ? -1 : undefined}
              className={`${selected.includes(r.id) ? "selectedRecord" : ""} ${r.id === focusedReservationId ? "reservationFocusCard" : ""}`}>
              {canDelete && <input className="recordCheckbox" type="checkbox" aria-label={`Seleccionar reservación de ${r.client_name}`} checked={selected.includes(r.id)} onChange={() => setSelected((ids) => ids.includes(r.id) ? ids.filter((id) => id !== r.id) : [...ids, r.id])} />}
              <div className="reservationTime">
                <small>Fecha</small>
                <span>{displayDate(r.event_date)}</span>
                <small>Hora</small>
                <strong>{formatEventTime(r.event_time, settings.time_format)}</strong>
                {durationLabel(r)&&<small className="reservationDuration" title={say('Duración','Duration')}>{durationLabel(r)}</small>}
              </div>
              <div className="reservationMain">
                <h3>{r.client_name}</h3>
                <p className="reservationPhone">
                  <b>Teléfono:</b> <CustomerPhone phone={r.phone} name={r.client_name} en={en}/>
                </p>
                <p>
                  {areaLabels.labels[r.id] || r.area || "Sin área"} · {r.guests ?? "—"} invitados · <ReservationStatus status={r.status} />
                </p>
                {r.menu && (
                  <small>
                    <b>Menú:</b> {reservationMenuLabel(r.menu)}
                  </small>
                )}
                {settings.reservation_show_deposits_list && <div className="reservationDeposit">
                  <span>
                    <b>Anticipo:</b> {r.deposit == null ? "—" : money(Number(r.deposit))}
                  </span>
                  <span>
                    <b>Método:</b> {paymentMethodLabel(r.payment_method)}
                  </span>
                </div>}
                {r.notes && (
                  <div className="reservationNotes">
                    <b>Observaciones:</b> {r.notes}
                  </div>
                )}
              </div>
              {reservationActions(r)}
            </article>
          ))}
        </StableReservationCards>
      ) : loadError ? null : (
        <div className="empty" translate="no">
          {focusedReservationId
            ? (language === "en" ? "This reservation is no longer available. It may have been moved to trash or your access may have changed." : "Esta reservación ya no está disponible. Puede haberse enviado a la papelera o haber cambiado su acceso.")
            : (language === "en" ? "No reservations for the selected dates." : "No hay reservaciones en las fechas seleccionadas.")}
        </div>
      )}
      {!filterReservationId && <Pagination total={pager.total} page={page} onPage={setPage} language={language} shown={rows.length} loading={loadingPage} />}
    </div>
  );
}

function paymentMethodLabel(value?: string | null) {
  return (
    {
      efectivo: "Efectivo",
      tarjeta: "Tarjeta",
      transferencia: "Transferencia",
      deposito: "Depósito bancario",
      otro: "Otro",
    }[String(value || "").toLowerCase()] || "Sin especificar"
  );
}

function excelDate(value: unknown) {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return "";
    const year = value.getFullYear();
    return year >= 1900 && year <= 2999
      ? `${year}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`
      : "";
  }
  if (typeof value === "number") {
    const digits = String(Math.trunc(value));
    if (/^(19|20)\d{6}$/.test(digits)) {
      const year = digits.slice(0, 4), month = digits.slice(4, 6), day = digits.slice(6, 8);
      return validImportDate(year, month, day) ? `${year}-${month}-${day}` : "";
    }
    const parsed = new Date(Date.UTC(1899, 11, 30) + Math.trunc(value) * 86400000),
      year = parsed.getUTCFullYear(), month = parsed.getUTCMonth() + 1, day = parsed.getUTCDate();
    return year >= 1900 && year <= 2999 && validImportDate(String(year), String(month), String(day))
      ? `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}` : "";
  }
  const text = String(value || "").trim();
  const isoDate = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoDate) return validImportDate(isoDate[1], isoDate[2], isoDate[3]) ? `${isoDate[1]}-${isoDate[2]}-${isoDate[3]}` : "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const local = text.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
  if (local) {
    const [, day, month, year] = local,
      result = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`,
      date = new Date(`${result}T12:00:00`);
    return Number.isNaN(date.getTime()) || !validImportDate(year, month, day) ? "" : result;
  }
  const d = new Date(text);
  return Number.isNaN(d.getTime()) ? "" : localDateISO(d);
}

function validImportDate(year: string, month: string, day: string) {
  const y = Number(year), m = Number(month), d = Number(day);
  if (y < 1900 || y > 2999 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

function normalizeHeader(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function importCell(row: Record<string, unknown>, ...keys: string[]) {
  for (const key of keys) {
    const value = row[key];
    if (value !== undefined && value !== null && value !== "") return value;
  }
  return "";
}

function importNumber(value: unknown) {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  const text = String(value || "").trim().replace(/[^\d,.-]/g, "");
  if (!text) return 0;
  const normalized = text.includes(",") && text.includes(".") ? text.replace(/,/g, "") : text.replace(",", "."),
    result = Number(normalized);
  return Number.isFinite(result) ? result : 0;
}

function importOptionalNumber(value: unknown, integer = false) {
  if (value === "" || value === null || value === undefined) return null;
  const number = Math.max(0, importNumber(value));
  return integer ? Math.trunc(number) : number;
}

function excelTime(value: unknown) {
  if (value === "" || value === null || value === undefined) return null;
  if (typeof value === "number") {
    const totalMinutes = Math.round((value % 1) * 1440) % 1440;
    return `${String(Math.floor(totalMinutes / 60)).padStart(2, "0")}:${String(totalMinutes % 60).padStart(2, "0")}`;
  }
  const text = String(value).trim(),
    match = text.match(/^(\d{1,2})(?::(\d{1,2}))?(?:\s*([ap])\.?\s*m\.?)?$/i);
  if (!match) return null;
  let hours = Number(match[1]);
  const minutes = Number(match[2] || 0), period = match[3]?.toLowerCase();
  if (period === "p" && hours < 12) hours += 12;
  if (period === "a" && hours === 12) hours = 0;
  if (hours > 23 || minutes > 59) return null;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}
