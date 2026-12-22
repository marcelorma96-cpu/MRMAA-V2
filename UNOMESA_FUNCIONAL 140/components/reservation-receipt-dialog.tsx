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
type LoadedReceipt = {
  prepare: Prepare;
  language: Language;
  attempt: number;
  receipt: ReservationReceiptImage | null;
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
    receipt.areaLabel, receipt.depositLabel && `${en ? "Deposit received" : "Anticipo recibido"} ${receipt.depositLabel}`,
    receipt.address].filter(Boolean).join(" · ");
}

export function ReservationReceiptDialog({ language, prepare, close }: {
  language: Language;
  prepare: Prepare;
  close: () => void;
}) {
  const en = language === "en";
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<LoadedReceipt | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const receipt = await prepare(controller.signal);
        if (!controller.signal.aborted) setLoaded({ prepare, language, attempt, receipt });
      } catch {
        if (!controller.signal.aborted) setLoaded({ prepare, language, attempt, receipt: null });
      }
    }
    void load();
    return () => controller.abort();
  }, [prepare, language, attempt]);

  const current = loaded?.prepare === prepare && loaded.language === language && loaded.attempt === attempt ? loaded : null;
  const retry = () => setAttempt(n => n + 1);
  return <Modal title={en ? "Reservation receipt" : "Comprobante de reservación"} close={close}>
    <div className="reservationReceiptDialog" translate="no">
      {!current ? <ReceiptProgress en={en} /> : current.receipt
        ? <ReceiptPreview receipt={current.receipt} retry={retry} />
        : <ReceiptError en={en} retry={retry} />}
    </div>
  </Modal>;
}

function ReceiptProgress({ en }: { en: boolean }) {
  return <p className="receiptProgress" role="status">{en ? "Preparing your image…" : "Preparando la imagen…"}</p>;
}

function ReceiptError({ en, retry }: { en: boolean; retry: () => void }) {
  return <>
    <p className="receiptFeedback" role="alert">{en ? "Couldn’t prepare the receipt." : "No se pudo preparar el comprobante."}</p>
    <button className="secondary" type="button" onClick={retry}>{en ? "Try again" : "Reintentar"}</button>
  </>;
}

function ReceiptPreview({ receipt, retry }: { receipt: ReservationReceiptImage; retry: () => void }) {
  const en = receipt.language === "en";
  const [includeDeposit, setIncludeDeposit] = useState(false);
  const [result, setResult] = useState<{
    receipt: ReservationReceiptImage;
    includeDeposit: boolean;
    signal: AbortSignal;
    preview: Preview | null;
  } | null>(null);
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
    async function generate() {
      try {
        const image = { ...receipt, depositLabel: includeDeposit ? receipt.depositLabel : null };
        const png = await renderReservationReceiptImage(image);
        if (signal.aborted) return;
        const reference = receipt.reference.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 100);
        const filename = [en ? "Reservation" : "Reserva", reference].filter(Boolean).join("-") + ".png";
        url = URL.createObjectURL(png);
        const preview = { url, filename, fileToShare: shareableFile(png, filename), description: describeReceipt(image) };
        setResult({ receipt, includeDeposit, signal, preview });
      } catch {
        if (!signal.aborted) setResult({ receipt, includeDeposit, signal, preview: null });
      }
    }
    void generate();
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [receipt, includeDeposit, en]);

  const current = result?.receipt === receipt && result.includeDeposit === includeDeposit && !result.signal.aborted ? result : null;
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

  return <>
    {receipt.depositLabel && <label className="receiptDepositOption">
      <input type="checkbox" checked={includeDeposit} disabled={sharing}
        onChange={event => setIncludeDeposit(event.target.checked)} />
      <span>{en ? "Include deposit" : "Incluir anticipo"} · {receipt.depositLabel}</span>
    </label>}
    {!current ? <ReceiptProgress en={en} />
      : !preview ? <ReceiptError en={en} retry={retry} /> : <>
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
  </>;
}

export default ReservationReceiptDialog;
