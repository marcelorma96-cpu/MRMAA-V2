"use client";

import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { Share2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAppPreferences } from "./app-preferences";
import { ReservationReceiptDialog } from "./reservation-receipt-dialog";
import styles from "./reservation-receipt-action.module.css";

const OpenReceipt = createContext<((reservationId: string) => void) | null>(null);

export function ReservationReceiptProvider({ restaurantId, children }: { restaurantId: string; children: ReactNode }) {
  const [reservationId, setReservationId] = useState("");
  const { language } = useAppPreferences();
  const prepare = useCallback(async (signal: AbortSignal) => {
    const { prepareReservationReceipt } = await import("@/lib/reservation-receipt-data");
    signal.throwIfAborted();
    return prepareReservationReceipt(supabase, restaurantId, reservationId, language, signal);
  }, [restaurantId, reservationId, language]);

  return (
    <OpenReceipt.Provider value={setReservationId}>
      {children}
      {reservationId && <ReservationReceiptDialog key={restaurantId + ":" + reservationId} language={language} prepare={prepare} close={() => setReservationId("")} />}
    </OpenReceipt.Provider>
  );
}

export function ReservationReceiptButton({ reservationId, compact = false }: { reservationId: string; compact?: boolean }) {
  const openReceipt = useContext(OpenReceipt);
  const { language } = useAppPreferences();
  if (!openReceipt || !reservationId) return null;
  const label = language === "en" ? "Share reservation receipt" : "Compartir comprobante";
  return (
    <button type="button" className={styles.action} aria-label={label} title={label} aria-haspopup="dialog"
      translate="no" onClick={() => openReceipt(reservationId)}>
      <Share2 size={16} aria-hidden="true" />
      <span>{compact ? (language === "en" ? "Receipt" : "Comprobante") : label}</span>
    </button>
  );
}
