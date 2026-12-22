"use client";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useAppPreferences } from './app-preferences';
import { createPortal } from 'react-dom';

// A native modal blocks the entire document, including other portals and
// calendars in the top layer, without unmounting an already authorized form.
// Only transient failures over a verified surface use the transparent mode.
export function SessionConnectionDialog({ children, preserveScreen = false }: { children?: ReactNode; preserveScreen?: boolean }) {
  const { language } = useAppPreferences(), en = language === 'en';
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);
  useEffect(() => {
    if (!preserveScreen) return;
    const changed = () => setOnline(navigator.onLine !== false);
    changed();window.addEventListener('online', changed);window.addEventListener('offline', changed);
    return () => { window.removeEventListener('online', changed);window.removeEventListener('offline', changed); };
  }, [preserveScreen]);
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    element.showModal();
    return () => {
      element.close();
      if (before?.isConnected && !before.closest('[inert],[hidden]')) before.focus({ preventScroll: true });
    };
  }, []);
  return createPortal(<dialog ref={dialog} className={`sessionConnectionDialog${preserveScreen ? ' preserveScreen' : ''}`} aria-label="Conexión / Connection" tabIndex={-1}
    onCancel={event => event.preventDefault()} onKeyDown={event => {
      event.stopPropagation();
      // A loading-only dialog has no buttons to cycle through. Keep keyboard
      // focus in the blocking layer until the suspended surface is ready.
      if (event.key === 'Tab' && !event.currentTarget.querySelector('button:not([disabled]),input:not([disabled]),a[href],[tabindex="0"]')) {
        event.preventDefault(); event.currentTarget.focus({preventScroll:true});
      }
    }}>
    {preserveScreen ? <div className="sessionConnectionBanner" role="status" aria-live="polite"><strong>{online ? (en ? 'Reconnecting' : 'Reconectando') : (en ? 'No connection' : 'Sin conexión')}</strong><span>{en ? 'Showing the last loaded information. Changes are paused until connection is restored.' : 'Mostrando la última información cargada. Los cambios están pausados hasta recuperar la conexión.'}</span></div> : children}
  </dialog>, document.body);
}
