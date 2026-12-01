"use client";

import { useEffect, useRef, useState } from "react";
import { Download, Share2 } from "lucide-react";
import { nativeStore } from "@/lib/store-native";
import {
  renderReservationReceiptImage,
  reservationReceiptTitle,
  type ReservationReceiptImage,
} from "@/lib/reservation-receipt-image";
import { Modal } from "./dashboard-ui";
import "./reservation-receipt-dialog.css";

type Prepare = (signal: AbortSignal) => Promise<ReservationReceiptImage>;
type Language = ReservationReceiptImage["language"];
type Preview = {
  url: string;
  filename: string;
  fileToShare: File | null;
  description: string;
};
type Result = {
  prepare: Prepare;
  language: Language;
  signal: AbortSignal;
  preview: Preview | null;
};

function shareableFile(blob: Blob, filename: string) {
  if (typeof File !== "function" || !navigator.share || !navigator.canShare) return null;
  try {
    const file = new File([blob], filename, { type: "image/png" });
    return navigator.canShare({ files: [file] }) ? file : null;
  } catch {
    return null;
  }
}

function describeReceipt(receipt: ReservationReceiptImage) {
  const en = receipt.language === "en";
  const guests = receipt.guests == null ? "" : en
    ? `${receipt.guests} ${receipt.guests === 1 ? "guest" : "guests"}`
    : `${receipt.guests} ${receipt.guests === 1 ? "persona" : "personas"}`;
  return [reservationReceiptTitle(receipt.status, receipt.language), receipt.restaurantName,
    receipt.reference, receipt.guestName, receipt.dateLabel, receipt.timeLabel, guests,
    receipt.areaLabel, receipt.address].filter(Boolean).join(" · ");
}

export function ReservationReceiptDialog({ language, prepare, close }: {
  language: Language;
  prepare: Prepare;
  close: () => void;
}) {
  const en = language === "en";
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [sharing, setSharing] = useState(false);
  const [shareFailed, setShareFailed] = useState(false);
  const shareLock = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let url = "";
    shareLock.current = false;
    setSharing(false);
    setShareFailed(false);
    setResult(null);
    async function generate() {
      try {
        const receipt = await prepare(signal);
        if (signal.aborted) return;
        const png = await renderReservationReceiptImage(receipt);
        if (signal.aborted) return;
        const reference = receipt.reference.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 100);
        const filename = [en ? "Reservation" : "Reserva", reference].filter(Boolean).join("-") + ".png";
        url = URL.createObjectURL(png);
        const preview = { url, filename, fileToShare: shareableFile(png, filename), description: describeReceipt(receipt) };
        setResult({ prepare, language, signal, preview });
      } catch {
        if (!signal.aborted) setResult({ prepare, language, signal, preview: null });
      }
    }
    void generate();
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [prepare, language, attempt, en]);

  const current = result?.prepare === prepare && result.language === language && !result.signal.aborted ? result : null;
  const preview = current?.preview;
  const nativeFileMenu = !!preview && !preview.fileToShare && !!nativeStore();
  async function share() {
    if (!preview?.fileToShare || !current || shareLock.current) return;
    shareLock.current = true;
    setSharing(true);
    setShareFailed(false);
    try {
      // Invoke in this tap, with the already generated file, to retain user activation.
      await navigator.share({ files: [preview.fileToShare] });
    } catch (error) {
      if (!current.signal.aborted && (error as { name?: string } | null)?.name !== "AbortError") {
        setShareFailed(true);
      }
    } finally {
      if (!current.signal.aborted) {
        shareLock.current = false;
        setSharing(false);
      }
    }
  }

  return <Modal title={en ? "Reservation receipt" : "Comprobante de reservación"} close={close}>
    <div className="reservationReceiptDialog" translate="no">
      {!current ? <p className="receiptProgress" role="status">{en ? "Preparing your image…" : "Preparando la imagen…"}</p>
        : !preview ? <>
          <p className="receiptFeedback" role="alert">{en ? "Couldn’t prepare the receipt." : "No se pudo preparar el comprobante."}</p>
          <button className="secondary" type="button" onClick={() => setAttempt(n => n + 1)}>{en ? "Try again" : "Reintentar"}</button>
        </> : <>
          <div className="receiptPreview"><img src={preview.url} alt={preview.description} /></div>
          <div className="receiptButtons">
            {preview.fileToShare && <button type="button" className="primary" disabled={sharing} onClick={share}>
              <Share2 aria-hidden="true" />{en ? "Share image" : "Compartir imagen"}
            </button>}
            <a className={preview.fileToShare ? "secondary" : "primary"} href={preview.url} download={preview.filename}>
              {nativeFileMenu ? <Share2 aria-hidden="true" /> : <Download aria-hidden="true" />}
              {nativeFileMenu ? (en ? "Share or save PNG" : "Compartir o guardar PNG") : (en ? "Download PNG" : "Descargar PNG")}
            </a>
          </div>
          {shareFailed ? <p className="receiptFeedback" role="alert">
            {en ? "Couldn’t open sharing. Download the image to attach it." : "No se pudo abrir el menú para compartir. Descarga la imagen para adjuntarla."}
          </p> : !preview.fileToShare && !nativeFileMenu && <p className="receiptFeedback">
            {en ? "Download the image to send it in WhatsApp or another app." : "Descarga la imagen para enviarla por WhatsApp u otra aplicación."}
          </p>}
        </>}
    </div>
  </Modal>;
}

export default ReservationReceiptDialog;
