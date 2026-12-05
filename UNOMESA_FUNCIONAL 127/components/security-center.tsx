"use client";
import { ReservationPinSettings } from "@/components/reservation-pin-settings";
import { ReservationDeletionDialog } from "@/components/reservation-deletion-dialog";
import { deleteReservations, type DeletionDetails } from "@/lib/reservation-deletion";
import {notifyFloorChange} from '@/lib/floor-sync';
import { useListSearch } from "@/lib/list-search";
import { exportBudget } from "@/lib/export-limits";
import { useDataRefresh } from "@/components/restaurant-sync";

import { confirmApp } from "@/components/app-preferences";

import { userMessage } from "@/lib/user-message";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Download,
  History,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { requirePermission } from "@/lib/permissions";
import { supabase, signOutCurrentSession } from "@/lib/supabase";
import { currentAppLanguage, appLocale, useAppPreferences } from "@/components/app-preferences";
import { Pagination } from "@/components/pagination";
import { useListQuery } from "@/lib/list-query";
import { useNumberedPagination } from "@/lib/numbered-pagination";
import { readSecurityHistory, readTrashPage, SECURITY_PAGE_SIZE } from "@/lib/security-data";
import { recordAuditActivity } from "@/lib/audit-activity";

import {auditValue,historyFields,historyLabel,type AuditRow} from "@/lib/security-history";

type RecycleEntity = "clientes" | "cotizaciones" | "reservaciones";
type DeletedRow = {
  id: string;
  entity: RecycleEntity;
  label: string;
  detail: string;
  deleted_at: string;
  deletion_name?: string;
  deletion_reason?: string;
  deletion_actor?: string;
  deletion_device?: string | null;
  deletion_pin_verified?: boolean;
};
type MemberIdentity = { user_id: string; name: string; email: string; role: string };

const roleLabel = (role?: string | null) =>
  ({
    administrador: "Administrador",
    admin: "Administrador",
    gerente: "Gerente",
    operacion: "Operación",
    operador: "Operación",
    lectura: "Solo lectura",
    soporte: "Soporte",
  })[String(role || "").toLowerCase()] || "Usuario";

const tableLabels: Record<string, string> = {
  v2_support_grants: "Acceso de soporte",
  v2_clients: "Cliente",
  v2_quotes: "Cotización",
  v2_reservations: "Reservación",
  clientes: "Clientes",
  reservaciones: "Reservaciones",
  horarios: "Horarios",
  reportes: "Reportes",
  respaldo: "Respaldo completo",
};

const actionLabels: Record<string, string> = {
  excel_exportado: "Excel descargado",
  impresion: "Impresión",
  soporte_autorizado: "Soporte autorizado", soporte_revocado: "Soporte revocado",
  soporte_ingreso: "Ingreso de soporte", soporte_insert: "Creado por soporte",
  soporte_update: "Modificado por soporte", soporte_delete: "Eliminado por soporte",
};

export function SecurityCenter({ restaurantId, exportOnly = false }: { restaurantId: string; exportOnly?: boolean }) {
  const { language, t } = useAppPreferences();
  const memberVersion = useDataRefresh(restaurantId, "v2_members");
  const trashVersion = useDataRefresh(restaurantId, "v2_clients,v2_quotes,v2_reservations");
  const auditVersion = useDataRefresh(restaurantId, "v2_audit_log");
  const [manualVersion, setManualVersion] = useState(0);
  const [deleted, setDeleted] = useState<DeletedRow[]>([]),
    [audit, setAudit] = useState<AuditRow[]>([]),
    [notice, setNotice] = useState(""), [busy, setBusy] = useState(false),
    [deletedPage, setDeletedPage] = useState(1), [deletedTotal, setDeletedTotal] = useState(0),
    [deletedSearch, setDeletedSearch] = useState(""),
    [accessLoading, setAccessLoading] = useState(true), [trashLoading, setTrashLoading] = useState(false), [auditLoading, setAuditLoading] = useState(false);
  const [access, setAccess] = useState<{restaurant: string; admin: boolean; identities: Record<string, {name: string; role: string}>} | null>(null);
  const isAdmin = access?.restaurant === restaurantId && access.admin;
  const identities = access?.restaurant === restaurantId ? access.identities : {};
  const [purgeTarget, setPurgeTarget] = useState<{ row: DeletedRow; restaurant: string } | null>(null);
  const [purgeError, setPurgeError] = useState("");
  const purgeLock = useRef(false);
  const querySearch = useListSearch(deletedSearch, () => setDeletedPage(1));
  const en=language==="en",say=(es:string,eng:string)=>en?eng:es;
  const [auditSearch,setAuditSearch]=useState("");
  const [auditResultKey,setAuditResultKey]=useState(""),[auditError,setAuditError]=useState("");
  const auditTerm=useListSearch(auditSearch,()=>{},s=>s.trim());
  const auditPager=useNumberedPagination(JSON.stringify([restaurantId,auditTerm]));
  const auditKey=JSON.stringify([restaurantId,auditTerm,auditPager.page]);
  useEffect(() => { setDeleted([]); setAudit([]); setDeletedPage(1); setDeletedTotal(0); setNotice(""); }, [restaurantId]);
  const load = useCallback(() => { setManualVersion(value => value + 1); }, []);
  // Membership is read independently, so turning an audit/trash page does not reload all security panels.
  useListQuery({
    queryKey: JSON.stringify([restaurantId, 'security-access', exportOnly]), version: String(memberVersion),
    read: async signal => {
      const {data, error} = await supabase.auth.getUser();
      signal.throwIfAborted();
      if (error || !data.user) throw error || new Error('No se pudo verificar el acceso.');
      const [member, members] = await Promise.all([
        supabase.from('v2_members').select('role').eq('restaurant_id',restaurantId).eq('user_id',data.user.id).abortSignal(signal).maybeSingle(),
        exportOnly ? Promise.resolve({data:[],error:null}) : supabase.from('v2_members').select('user_id,name,email,role').eq('restaurant_id',restaurantId).abortSignal(signal),
      ]);
      signal.throwIfAborted();
      if (member.error || members.error) throw member.error || members.error;
      return {restaurant:restaurantId,admin:['administrador','admin'].includes(member.data?.role || ''),
        identities:Object.fromEntries(((members.data || []) as MemberIdentity[]).map(x=>[x.user_id,{name:x.name||x.email||x.user_id,role:x.role}]))};
    },
    onData: setAccess,
    onError: error => {setAccess(null);setNotice(userMessage(error));}, onLoading: setAccessLoading,
  });
  useListQuery({
    queryKey: isAdmin && !exportOnly ? JSON.stringify([restaurantId, 'trash', querySearch, deletedPage]) : undefined,
    version: `${trashVersion}:${manualVersion}`,
    read: signal => readTrashPage<DeletedRow>(supabase,restaurantId,querySearch,deletedPage,signal),
    onData: result => {setDeleted(result.rows);setDeletedTotal(result.total);if (!result.rows.length && deletedPage>1)setDeletedPage(deletedPage-1);},
    onError: error => setNotice(userMessage(error)), onLoading: setTrashLoading,
  });
  useListQuery({
    queryKey: isAdmin && !exportOnly ? auditKey : undefined,
    version: `${auditVersion}:${manualVersion}`,
    read: signal => readSecurityHistory(supabase,restaurantId,auditTerm,auditPager.page,signal),
    onData: result => {setAudit(result.rows);setAuditError("");setAuditResultKey(JSON.stringify([restaurantId,auditTerm,result.page]));auditPager.accept(result);},
    onError: error => {setAudit([]);setAuditResultKey(auditKey);setAuditError(userMessage(error,say("No se pudo consultar el historial.","Could not load history.")));}, onLoading: setAuditLoading,
  });

  async function restore(row: DeletedRow) {
    setBusy(true);
    const { error } = await supabase.rpc("v2_restore_record", {
      entity: row.entity,
      target_id: row.id,
    });
    setBusy(false);
    setNotice(error ? userMessage(error) : `${row.label} fue restaurado.`);
    if (!error) { if(row.entity==='reservaciones'||row.entity==='cotizaciones')notifyFloorChange(restaurantId);void load(); }
  }

  async function confirmReservationPurge(details: DeletionDetails) {
    if (!purgeTarget || purgeTarget.restaurant !== restaurantId || purgeLock.current) return;
    purgeLock.current = true;
    setBusy(true);
    setPurgeError("");
    try {
      await deleteReservations(supabase, restaurantId, [purgeTarget.row.id], details, true, en);
      setPurgeTarget(null);
      setNotice(say("Reservación eliminada definitivamente.", "Reservation permanently deleted."));
      notifyFloorChange(restaurantId);
      load();
    } catch (error) {
      setPurgeError(t(userMessage(error)));
    } finally {
      purgeLock.current = false;
      setBusy(false);
    }
  }

  async function purge(row: DeletedRow) {
    if (row.entity === "reservaciones") {
      setPurgeError("");
      setPurgeTarget({ row, restaurant: restaurantId });
      return;
    }
    if (
      !confirmApp(
        `¿Eliminar definitivamente ${row.label}? Esta acción no se puede deshacer.`,
      )
    )
      return;
    setBusy(true);
    const { error } = await supabase.rpc("v2_purge_record", {
      entity: row.entity,
      target_id: row.id,
    });
    setBusy(false);
    setNotice(
      error ? userMessage(error) : `${row.label} fue eliminado definitivamente.`,
    );
    if (!error) { if(row.entity==='cotizaciones')notifyFloorChange(restaurantId);void load(); }
  }

  async function fetchAll(
    table: string,
    filterField: string | null = "restaurant_id",
    quoteIds: string[] = [],
    budget = exportBudget(),
  ) {
    const all: unknown[] = [];
    for (let from = 0; ; from += 1000) {
      let query = supabase
        .from(table)
        .select("*")
        .range(from, from + 999);
      if (filterField) query = query.eq(filterField, restaurantId);
      else query = query.in("quote_id", quoteIds);
      query = query.order(table === "v2_members" ? "user_id" : "id");
      const { data, error } = await query;
      if (error) throw error;
      budget.add(data || []);
      all.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    return all;
  }

  async function exportBackup(format: "xlsx" | "json") {
    setBusy(true);
    setNotice("Preparando respaldo completo…");
    try {
      await requirePermission(supabase, restaurantId, "isAdmin");
      const tables: Array<[string, string | null]> = [
        ["v2_restaurants", "id"],
        ["v2_members", "restaurant_id"],
        ["v2_clients", "restaurant_id"],
        ["v2_quotes", "restaurant_id"],
        ["v2_reservations", "restaurant_id"],
        ["v2_areas", "restaurant_id"],
        ["v2_reservation_areas", "restaurant_id"],
        ["v2_employees", "restaurant_id"],
        ["v2_shifts", "restaurant_id"],
        ["v2_schedules", "restaurant_id"],
        ["v2_quote_products", "restaurant_id"],
        ["v2_audit_log", "restaurant_id"],
      ];
      const budget = exportBudget();
      const data: Record<string, unknown[]> = {};
      for (const [table, filterField] of tables) {
        data[table] = await fetchAll(table, filterField, [], budget);
      }
      const quoteIds = (data.v2_quotes as { id: string }[]).map(row => row.id);
      data.v2_quote_items = [];
      for (let index = 0; index < quoteIds.length; index += 200) {
        data.v2_quote_items.push(...await fetchAll("v2_quote_items", null, quoteIds.slice(index, index + 200), budget));
      }
      if (format === "xlsx") {
        const { downloadBackupExcel } = await import("@/lib/backup-excel");
        await requirePermission(supabase, restaurantId, "isAdmin");
        downloadBackupExcel(data, currentAppLanguage() === "en");
        await recordAuditActivity(restaurantId, "excel_exportado", "respaldo", { label: "Respaldo completo", format: "xlsx" });
        setNotice("Respaldo descargado. Guárdelo también fuera de esta computadora.");
        load();
        return;
      }
      await requirePermission(supabase, restaurantId, "isAdmin");
      const
        payload = JSON.stringify(data),
        digest = await crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(payload),
        ),
        checksum = Array.from(new Uint8Array(digest))
          .map((x) => x.toString(16).padStart(2, "0"))
          .join(""),
        backup = JSON.stringify(
          {
            manifest: {
              product: "MRMAA",
              format_version: 1,
              restaurant_id: restaurantId,
              exported_at: new Date().toISOString(),
              payload_sha256: checksum,
            },
            data,
          },
          null,
          2,
        ),
        url = URL.createObjectURL(
          new Blob([backup], { type: "application/json" }),
        ),
        link = document.createElement("a"),
        date = new Date().toISOString().slice(0, 10);
      link.href = url;
      link.download = `UnoMesa-respaldo-${date}.json`;
      link.click();
      URL.revokeObjectURL(url);
      setNotice(
        "Respaldo descargado. Guárdelo también fuera de esta computadora.",
      );
    } catch (error: any) {
      setNotice(userMessage(error, "No se pudo generar el respaldo."));
    } finally { setBusy(false); }
  }

  const auditRows=auditResultKey===auditKey ? audit : [];
  if (accessLoading && access?.restaurant !== restaurantId) return <section className="moduleCard" role="status">{language === "en" ? "Loading security…" : "Cargando seguridad…"}</section>;
  if (!isAdmin)
    return (
      <section className="moduleCard securityEmpty">
        <ShieldCheck />
        <h2>Centro de seguridad</h2>
        <p>
          Solo el administrador puede consultar respaldos, papelera e historial.
        </p>
        {notice && <p className="moduleNotice">{userMessage(notice)}</p>}
      </section>
    );

  return (
    <div className="moduleStack securityCenter">
      {purgeTarget && purgeTarget.restaurant === restaurantId && <ReservationDeletionDialog
        key={restaurantId + purgeTarget.row.id} restaurantId={restaurantId} ids={[purgeTarget.row.id]} en={en} permanent busy={busy} error={purgeError}
        description={say(`¿Eliminar definitivamente la reservación de ${purgeTarget.row.label}?`, `Permanently delete the reservation for ${purgeTarget.row.label}?`)}
        onClose={() => { if (!purgeLock.current) setPurgeTarget(null); }}
        onConfirm={details => void confirmReservationPurge(details)}
      />}
      <SessionManager restaurantId={restaurantId} />
      <section className="moduleCard securityHero">
        <div>
          <span className="eyebrow">Protección de información</span>
          <h2>Centro de seguridad</h2>
          <p>Respalde la información y recupere eliminaciones accidentales.</p>
        </div>
        <div className="rowActions">
          <button className="primary" disabled={busy} onClick={() => exportBackup("xlsx")}>
            <Download /> Descargar respaldo Excel
          </button>
          <button className="secondary" disabled={busy} onClick={() => exportBackup("json")}>
            <Download /> Respaldo técnico JSON
          </button>
        </div>
      </section>
      {notice && <p className="moduleNotice">{userMessage(notice)}</p>}
      {exportOnly && (
        <section className="moduleCard securityEmpty">
          <p>El acceso operativo está restringido. La descarga del respaldo continúa disponible durante el periodo de exportación.</p>
        </section>
      )}
      {!exportOnly && <>
      <ReservationPinSettings key={restaurantId} restaurantId={restaurantId} en={en} />
      <section className="moduleCard">
        <div className="moduleTitle">
          <div>
            <h2>Papelera</h2>
            <p>
              Los registros permanecen restaurables durante 365 días. Después
              de ese plazo, solo un administrador puede eliminarlos definitivamente.
            </p>
          </div>
          <span className="securityCount">{deletedTotal}</span>
        </div>
        <input type="search" aria-label="Buscar en la papelera" placeholder="Buscar por cliente, número, fecha o tipo…" value={deletedSearch} onChange={event => { setDeletedSearch(event.target.value); setDeletedPage(1); }} />
        <div className="compactList">
          {deleted.length ? (
            deleted.map((row) => {
              const days = Math.floor(
                  (Date.now() - new Date(row.deleted_at).getTime()) / 86400000,
                ),
                canPurge = days >= 365;
              return (
                <article key={`${row.entity}-${row.id}`}>
                  <div>
                    <b>{row.label}</b>
                    <small>
                      {row.detail} · En papelera hace {days} día(s)
                    </small>
                    {(row.deletion_name || row.deletion_actor) && <small>{row.deletion_pin_verified ? say("Autorizó con PIN", "Authorized with PIN") : say("Eliminada por", "Deleted by")} · {row.deletion_name || row.deletion_actor}</small>}
                    {row.deletion_reason && <small>{say("Motivo", "Reason")} · {row.deletion_reason}</small>}
                    {row.entity === "reservaciones" && <small>{say("Dispositivo", "Device")} · {row.deletion_device || say("Sin registrar", "Not recorded")}</small>}
                  </div>
                  <div className="rowActions">
                    <button disabled={busy} onClick={() => restore(row)}>
                      <RotateCcw /> Restaurar
                    </button>
                    <button
                      disabled={busy || !canPurge}
                      title={
                        canPurge
                          ? "Eliminar definitivamente"
                          : "Disponible después de 365 días"
                      }
                      onClick={() => purge(row)}
                    >
                      <Trash2 /> Eliminar
                    </button>
                  </div>
                </article>
              );
            })
          ) : (
            <div className="empty">{deletedSearch ? "No hay resultados para esta búsqueda." : "La papelera está vacía."}</div>
          )}
        </div>
        <Pagination pageSize={SECURITY_PAGE_SIZE} total={deletedTotal} page={deletedPage} onPage={setDeletedPage} loading={trashLoading} language={language} />
      </section>
      <section className="moduleCard">
        <div className="moduleTitle">
          <div>
            <h2>{say("Historial de cambios","Change history")}</h2>
            <p>{say("Busca en todo el historial de esta sucursal. El nombre anterior y el actual llevan a los movimientos de la misma reserva.","Search this location’s entire history. Both former and current names show the same reservation’s history.")}</p>
          </div>
          <History />
        </div>
        <label className="auditSearch">{say("Buscar en el historial","Search history")}
          <input type="search" maxLength={150} placeholder={say("Nombre anterior o actual, ID, usuario o acción…","Former or current name, ID, user or action…")} value={auditSearch} onChange={e=>setAuditSearch(e.target.value)}/></label>
        {auditError&&auditResultKey===auditKey&&<p className="moduleNotice moduleError" role="alert">{auditError} <button type="button" className="secondary" onClick={load}>{say("Reintentar","Retry")}</button></p>}
        <div className="auditTable" aria-busy={auditLoading}>
          {auditRows.map((row) => (
            <article key={row.id}>
              <div>
                <b>{tableLabels[row.table_name] || row.table_name}</b>
                <span>{historyLabel(row)}</span>
              </div>
              <span className="status">{actionLabels[row.action] || row.action.replaceAll("_", " ")}</span>
              <small>
                {row.changed_by || row.actor_name
                  ? `${roleLabel(row.actor_role || (row.changed_by&&identities[row.changed_by]?.role))} — ${row.actor_name || (row.changed_by&&identities[row.changed_by]?.name) || "Usuario anterior"}`
                  : "Sistema"} · {new Date(row.changed_at).toLocaleString(appLocale())}
              </small>
              {row.deletion_name && <small>{row.deletion_pin_verified ? say("Autorizó con PIN", "Authorized with PIN") : say("Nombre registrado", "Name provided")} · {row.deletion_name}</small>}
              {row.deletion_reason && <small>{say("Motivo", "Reason")} · {row.deletion_reason}</small>}
              {row.rename_authorizer_name && <small>{say("Autorizó el cambio de nombre con PIN", "Name change authorized with PIN")} · {row.rename_authorizer_name}</small>}
              <details className="auditMovement"><summary>{say("Ver detalle del movimiento","View change details")}</summary>
                {row.table_name === "v2_reservations" && (row.action === "enviado_papelera" || row.action === "eliminado_definitivamente") &&
                  <p><b>{say("Dispositivo", "Device")}</b> · {row.deletion_device || say("Sin registrar", "Not recorded")}</p>}
                {row.entity_id&&<p><b>ID:</b> <code>{row.entity_id}</code> <button type="button" className="secondary" onClick={()=>setAuditSearch(row.entity_id!)}>{say("Ver solo este registro","Show only this record")}</button></p>}
                {row.current_location&&<p><b>{say("Situación actual de la reserva:","Reservation now:")} </b>
                  {row.current_location==='trash'?say("En papelera","In trash"):row.current_location==='present'?say("Existe en esta sucursal","Present at this location"):say("Sin fila visible en esta sucursal","No visible record at this location")}
                  {[row.current_name,row.current_date_of_event&&auditValue('event_date',row.current_date_of_event,appLocale()),row.current_time_of_event&&auditValue('event_time',row.current_time_of_event,appLocale()),row.current_status].filter(Boolean).map((v,i)=><span key={i}> · {v}</span>)}</p>}
                {historyFields(row,en).length ? <table><thead><tr><th>{say("Campo","Field")}</th><th>{say("Antes","Before")}</th><th>{say("Después","After")}</th></tr></thead><tbody>{historyFields(row,en).map(f=><tr key={f.key}><th scope="row">{f.label}</th><td>{auditValue(f.key,f.before,appLocale())}</td><td>{auditValue(f.key,f.after,appLocale())}</td></tr>)}</tbody></table>:<p>{say("No se registraron diferencias en los campos mostrados.","No differences were recorded in the displayed fields.")}</p>}
              </details>
            </article>
          ))}
          {!auditRows.length && !(auditError&&auditResultKey===auditKey) && (
            <div className="empty">
              {auditLoading||auditResultKey!==auditKey?say("Consultando historial…","Loading history…"):say("No hay movimientos que coincidan.","No matching changes.")}
            </div>
          )}
        </div>
        <Pagination pageSize={SECURITY_PAGE_SIZE} total={auditPager.total} page={auditPager.page} onPage={auditPager.setPage} shown={auditRows.length} loading={auditLoading} language={language} />
      </section>
      </>}
    </div>
  );
}

// Independently available to every role. Database RPCs enforce ownership.
type ActiveSession = { id:string; user_id:string; name:string; email:string; device:string; created_at:string; last_seen_at:string; current:boolean };
export function SessionManager({restaurantId}:{restaurantId?:string}) {
 const {language}=useAppPreferences(),en=language==='en';
 const [team,setTeam]=useState(false),[owner,setOwner]=useState(false),[search,setSearch]=useState('');
 const [rows,setRows]=useState<ActiveSession[]>([]),[more,setMore]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const generation=useRef(0),lock=useRef(false);
 const [after,setAfter]=useState<string|null>(null),[back,setBack]=useState<(string|null)[]>([]);
 const term=useListSearch(search,()=>{setAfter(null);setBack([]);});
 const reset=()=>{setAfter(null);setBack([]);};
 useEffect(()=>{let alive=true;setOwner(false);setTeam(false);reset();
  if(restaurantId)void supabase.rpc('v2_session_list',{p_restaurant:restaurantId}).then(r=>{if(alive)setOwner(!r.error);});
  return()=>{alive=false;};
 },[restaurantId]);
 const load=useCallback(async(silent=false)=>{const g=++generation.current;setBusy(true);if(!silent){setNotice('');setRows([]);}
  const r=await supabase.rpc('v2_session_list',{p_restaurant:team?restaurantId:null,p_after:after,p_search:term});
  if(g!==generation.current)return;
  setBusy(false);
  if(r.error){setRows([]);setNotice(en?'Could not load sessions. Retry.':'No se pudieron cargar las sesiones. Reintente.');return;}
  const data=(r.data||[]) as ActiveSession[];setNotice('');setRows(data.slice(0,50));setMore(data.length>50);
 },[team,restaurantId,after,term,en]);
 useEffect(()=>{
  void load();
  const refresh=()=>{if(document.visibilityState==='visible'&&!lock.current)void load(true);};
  const timer=setInterval(refresh,60000);
  window.addEventListener('focus',refresh);document.addEventListener('visibilitychange',refresh);
  return()=>{clearInterval(timer);window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh);generation.current++;};
 },[load]);
 async function revoke(row?:ActiveSession){
  if(lock.current)return;
  if(!confirmApp(row?(en?'End this session? This browser must sign in again to UnoMesa, including any other restaurant accessed with the same session.':'¿Cerrar esta sesión? Ese navegador deberá ingresar nuevamente a UnoMesa, incluso a otros restaurantes abiertos con la misma sesión.'):(en?'End all your other sessions? This session will stay open.':'¿Cerrar todas sus demás sesiones? Esta permanecerá abierta.')))return;
  lock.current=true;setBusy(true);setNotice('');
  try{
   const r=await supabase.rpc('v2_session_revoke',{p_session:row?.id||null,p_restaurant:row&&team?restaurantId:null,p_others:!row});
   if(r.error)throw r.error;
   if(row?.current){await signOutCurrentSession();return;}
   await load();setNotice(en?'Session access ended. Signing in again is allowed.':'Acceso de sesión cerrado. Puede volver a iniciar sesión.');
  }catch{setNotice(en?'Could not end the session. Retry.':'No se pudo cerrar la sesión. Reintente.');}
  finally{lock.current=false;setBusy(false);}
 }
 return <section className="moduleCard sessionManager" translate="no">
  <h2>{en?'Active sessions':'Sesiones activas'}</h2>
  <p>{en?'View browsers signed in to UnoMesa. Ending a session does not permanently block the device.':'Consulte los navegadores con acceso a UnoMesa. Cerrar una sesión no bloquea el dispositivo permanentemente.'}</p>
  <details className="sessionExplanation"><summary>{en?'How session access works':'Cómo funciona el acceso'}</summary><p className="muted">{en?'Only sessions with access are shown. Browser sessions expire after two hours without activity. The app remembers access for up to 30 days; signing out or revoking access still ends it. The list refreshes every minute; an active session does not mean someone is online right now. Device names are approximate.':'Solo se muestran sesiones con acceso. En navegador caducan tras dos horas sin actividad. La app recuerda el acceso hasta 30 días; cerrar sesión o revocar el acceso lo termina. La lista se actualiza cada minuto; una sesión activa no significa que alguien esté conectado en ese momento. Los nombres de dispositivos son aproximados.'}</p></details>
  <div className="rowActions">
   {owner&&<label>{en?'Show':'Mostrar'}<select value={team?'team':'self'} disabled={busy} onChange={e=>{setTeam(e.target.value==='team');reset();}}><option value="self">{en?'My sessions':'Mis sesiones'}</option><option value="team">{en?'Restaurant team':'Equipo del restaurante'}</option></select></label>}
   <button type="button" disabled={busy} onClick={()=>void load()}>{en?'Refresh':'Actualizar'}</button>
   <button type="button" disabled={busy} onClick={()=>void revoke()}>{en?'End my other sessions':'Cerrar mis demás sesiones'}</button>
  </div>
  <input type="search" aria-label={en?'Search sessions':'Buscar sesiones'} placeholder={en?'Name, email or device…':'Nombre, correo o dispositivo…'} value={search} onChange={e=>{setSearch(e.target.value);reset();}} />
  {notice&&<p role="status">{notice}</p>}
  {busy&&<p role="status">{en?'Loading…':'Cargando…'}</p>}
  <div className="sessionList">{rows.map(row=><article key={row.id}>
   <div><strong>{row.device}</strong>{row.current&&<span className="status">{en?'This session':'Esta sesión'}</span>}
    <div>{row.name} {row.name!==row.email&&<span>· {row.email}</span>}</div>
    <small>{en?'Last activity':'Última actividad'}: {new Date(row.last_seen_at).toLocaleString(en?'en-US':'es-GT')}</small>
   </div>
   <button type="button" className="secondary" disabled={busy} onClick={()=>void revoke(row)}>{en?'End session':'Cerrar sesión'}</button>
  </article>)}</div>
  {!busy&&!rows.length&&!notice&&<p>{en?'No sessions match this search.':'No hay sesiones para esta búsqueda.'}</p>}
  <div className="rowActions"><button type="button" disabled={busy||!back.length} onClick={()=>{setAfter(back[back.length-1]);setBack(back.slice(0,-1));}}>{en?'Previous':'Anterior'}</button><button type="button" disabled={busy||!more} onClick={()=>{setBack([...back,after]);setAfter(rows[rows.length-1].id);}}>{en?'Next':'Siguiente'}</button></div>
 </section>;
}
