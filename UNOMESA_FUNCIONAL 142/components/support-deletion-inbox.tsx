'use client';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

type Ticket = { id: string; user_id: string; requested_at: string; notified_at: string | null; language: 'es' | 'en' };

// This read-only list is never passed into the temporary restaurant access flow.
export function SupportDeletionInbox({ en }: { en: boolean }) {
  const [open, setOpen] = useState(false);
  return <section className="supportRequest">
    <div className="supportListHeading">
      <h2>{en ? 'Account deletion requests' : 'Solicitudes de eliminación de cuenta'}</h2>
      <button type="button" className="secondary" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? (en ? 'Close' : 'Cerrar') : (en ? 'View requests' : 'Ver solicitudes')}
      </button>
    </div>
    <p>{en ? 'These personal requests do not grant access to a restaurant. Verify the account holder before processing.' : 'Estas solicitudes personales no autorizan el acceso al restaurante. Verificá la identidad del titular antes de procesarlas.'}</p>
    {open && <OpenRequests en={en} />}
  </section>;
}

function OpenRequests({ en }: { en: boolean }) {
  const [rows, setRows] = useState<Ticket[]>([]);
  const [after, setAfter] = useState('');
  const [revision, setRevision] = useState(0);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [more, setMore] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    async function load() {
      setStatus('loading');
      try {
        const { data, error } = await supabase.auth.getSession();
        if (error || !data.session) throw Error();
        const url = '/api/account/deletion-request' + (after ? '?after=' + encodeURIComponent(after) : '');
        const response = await fetch(url, { signal, cache: 'no-store',
          headers: { Authorization: 'Bearer ' + data.session.access_token } });
        if (!response.ok) throw Error();
        const body = await response.json();
        if (!body.ok || !Array.isArray(body.items)) throw Error();
        if (signal.aborted) return;
        setRows(previous => after ? previous.concat(body.items) : body.items);
        setMore(body.hasMore === true);
        setStatus('ready');
      } catch {
        if (!signal.aborted) { setRows([]); setMore(false); setStatus('error'); }
      }
    }
    void load();
    return () => controller.abort();
  }, [revision, after]);

  return <div className="supportRequestList">
    <div className="supportActions">
      <button type="button" className="secondary" disabled={status === 'loading'} onClick={() => {
        setAfter(''); setRevision(n => n + 1);
      }}>{en ? 'Refresh list' : 'Actualizar lista'}</button>
    </div>
    {status === 'loading' && <p role="status">{en ? 'Loading…' : 'Cargando…'}</p>}
    {status === 'error' && <p role="alert">{en ? 'Unable to load requests. Verify your session and try again.' : 'No se pudieron cargar las solicitudes. Verificá tu sesión y volvé a intentar.'}</p>}
    {status === 'ready' && rows.length === 0 && <p>{en ? 'No pending requests.' : 'Sin solicitudes pendientes.'}</p>}
    {rows.map(row => <article className="supportRequest" key={row.id} style={{overflowWrap:'anywhere'}}>
      <strong>{en ? 'Reference ' : 'Referencia '}{row.id}</strong>
      <span>{new Date(row.requested_at).toLocaleString(en ? 'en-US' : 'es-GT')} · {row.language.toUpperCase()}</span>
      <span>{en ? 'Account ID ' : 'ID de cuenta '}{row.user_id}</span>
      <span>{row.notified_at ? (en ? 'Support email accepted' : 'Correo aceptado por el servidor') : (en ? 'Support email pending' : 'Aviso por correo pendiente')}</span>
    </article>)}
    {more && status === 'ready' && rows.length > 0 && <button type="button" className="secondary" onClick={() => setAfter(rows[rows.length - 1].id)}>{en ? 'Load more' : 'Cargar más'}</button>}
  </div>;
}
