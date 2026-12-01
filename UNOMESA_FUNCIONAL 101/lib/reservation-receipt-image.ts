import { isCancelledReservation } from './reservation-totals';

export type ReservationReceiptImage = {
  language: 'es' | 'en';
  restaurantName: string;
  reference: string;
  status: string | null;
  guestName: string;
  dateLabel: string;
  timeLabel: string;
  guests: number | null;
  areaLabel: string;
  address?: string | null;
  logo?: HTMLImageElement | null;
};

const width = 1080;
const margin = 64;
const inside = width - 2 * margin;
const ink = '#201e1b', secondary = '#58534f', accent = '#ab500e';
const paper = '#fffdf9', rule = '#d8d3ca';
const sans = 'Arial, Helvetica, sans-serif', serif = 'Georgia, "Times New Roman", serif';

function receiptStatus(raw: string | null, en: boolean) {
  const status = (raw ?? '').trim().toLowerCase();
  if (isCancelledReservation(status)) return en ? 'Reservation cancelled' : 'Reservación cancelada';
  if (['confirmed', 'confirmada', 'confirmado'].includes(status)) return en ? 'Reservation confirmed' : 'Reservación confirmada';
  if (['pending', 'pendiente'].includes(status)) return en ? 'Reservation pending' : 'Reservación pendiente';
  if (['completed', 'completada', 'completado'].includes(status)) return en ? 'Reservation completed' : 'Reservación completada';
  return '';
}

export function reservationReceiptTitle(status: string | null, language: 'es' | 'en') {
  return receiptStatus(status, language === 'en') || (language === 'en' ? 'Reservation details' : 'Comprobante de reservación');
}

// Draw only an already loaded, origin-clean logo. An inaccessible image must
// never taint the customer's PNG or prevent a text-only receipt.
function logoThumbnail(image: HTMLImageElement | null | undefined) {
  if (!image?.naturalWidth || !image.naturalHeight) return null;
  const canvas = document.createElement('canvas');
  const scale = Math.min(300 / image.naturalWidth, 205 / image.naturalHeight);
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  try {
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    ctx.getImageData(0, 0, 1, 1);
    return canvas;
  } catch {
    return null;
  }
}

function textLines(ctx: CanvasRenderingContext2D, value: string, font: string, maxWidth: number, limit: number) {
  ctx.font = font;
  const rows: string[] = [];
  let line = '', overflow = false;
  const push = () => { rows.push(line); line = ''; };
  // Limit work for a pasted note or an unbroken string. Split long tokens
  // by code point so CJK names and words wider than a column stay in bounds.
  const clean = value.trim().replace(/\s+/gu, ' ');
  for (const word of clean.slice(0, 4096).split(' ')) {
    if (!word) continue;
    const joined = line ? line + ' ' + word : word;
    if (ctx.measureText(joined).width <= maxWidth) { line = joined; continue; }
    if (line) push();
    if (rows.length >= limit) { overflow = true; break; }
    for (const letter of Array.from(word)) {
      if (line && ctx.measureText(line + letter).width > maxWidth) push();
      if (rows.length >= limit) { overflow = true; break; }
      line += letter;
    }
    if (overflow) break;
  }
  if (line) push();
  if ((overflow || clean.length > 4096) && rows.length) {
    const last = Array.from(rows[rows.length - 1]);
    while (last.length && ctx.measureText(last.join('') + '…').width > maxWidth) last.pop();
    rows[rows.length - 1] = last.join('') + '…';
  }
  return rows;
}

function drawText(ctx: CanvasRenderingContext2D, rows: string[], font: string, color: string, x: number, y: number, lineHeight: number) {
  ctx.font = font;
  ctx.fillStyle = color;
  for (const row of rows) {
    ctx.fillText(row, x, y);
    y += lineHeight;
  }
}

function placeSetting(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = '#e3a16b';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.ellipse(51, 53, 36, 26, 0, 0, Math.PI * 2);
  ctx.moveTo(79, 53);
  ctx.ellipse(51, 53, 28, 19, 0, 0, Math.PI * 2);
  ctx.moveTo(1, 19); ctx.lineTo(1, 35); ctx.quadraticCurveTo(1, 44, 7, 44);
  ctx.quadraticCurveTo(13, 44, 13, 35); ctx.lineTo(13, 19);
  ctx.moveTo(7, 19); ctx.lineTo(7, 82);
  ctx.moveTo(102, 82); ctx.lineTo(102, 19);
  ctx.quadraticCurveTo(90, 29, 94, 51); ctx.lineTo(102, 51);
  ctx.stroke();
  ctx.restore();
}

export async function renderReservationReceiptImage(receipt: ReservationReceiptImage): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('RECEIPT_PNG');
  const en = receipt.language === 'en';
  const logo = logoThumbnail(receipt.logo);
  const status = receiptStatus(receipt.status, en);
  const brandFont = 'bold 42px ' + serif, referenceFont = 'bold 33px ' + sans;
  const titleFont = 'bold 102px ' + serif, guestFont = '44px ' + sans;
  const labelFont = '30px ' + sans;
  const valueFont = 'bold 52px ' + sans, smallFont = '31px ' + sans;
  const venue = textLines(ctx, receipt.restaurantName, brandFont, inside * 0.52, 3);
  const reference = textLines(ctx, receipt.reference, referenceFont, inside * 0.45, 3);
  const headline = textLines(ctx, reservationReceiptTitle(receipt.status, receipt.language), titleFont, inside, 3);
  const guest = textLines(ctx, receipt.guestName ? (en ? 'Reserved for ' : 'A nombre de ') + receipt.guestName : '', guestFont, inside, 12);
  const otherStatus = !status && receipt.status?.trim()
    ? textLines(ctx, (en ? 'Status · ' : 'Estado · ') + receipt.status, smallFont, inside, 3) : [];
  // Keep natural long day/month names together. In particular, avoid dropping
  // only the year to a second line in otherwise standard localized dates.
  const dateValue = receipt.dateLabel || '—';
  const dateWidth = inside - 150;
  ctx.font = 'bold 56px ' + serif;
  const dateSize = Math.max(43, Math.min(56, Math.floor(56 * dateWidth / Math.max(1, ctx.measureText(dateValue).width))));
  const dateFont = 'bold ' + dateSize + 'px ' + serif;
  const dates = textLines(ctx, dateValue, dateFont, dateWidth, 3);
  if (dates.length === 2 && /^\d{4}$/.test(dates[1])) {
    const words = dates[0].split(' ');
    while (words.length > 1 && ctx.measureText(words.join(' ')).width > ctx.measureText(dates[1]).width) {
      const tail = words[words.length - 1] + ' ' + dates[1];
      if (ctx.measureText(tail).width > dateWidth) break;
      dates[1] = tail;
      words.pop();
    }
    dates[0] = words.join(' ');
  }
  const time = textLines(ctx, receipt.timeLabel || '—', valueFont, 300, 3);
  const people = textLines(ctx, receipt.guests != null && Number.isFinite(receipt.guests) ? String(receipt.guests) : '—', valueFont, 193, 3);
  let area = textLines(ctx, receipt.areaLabel || '—', valueFont, inside - 570, 4);
  const wideArea = area.length > 2;
  if (wideArea) area = textLines(ctx, receipt.areaLabel, valueFont, inside, 32);
  const address = textLines(ctx, receipt.address || '', smallFont, inside, 6);
  const venueAtFoot = logo ? textLines(ctx, receipt.restaurantName, brandFont, inside, 3) : [];

  const headerHeight = Math.max(206, 58 + Math.max(logo?.height || venue.length * 48, reference.length * 39 + 40));
  const titleY = headerHeight + 54;
  const titleEnd = titleY + headline.length * 108;
  const guestY = titleEnd + 54;
  const statusY = guestY + guest.length * 54;
  const dateY = statusY + otherStatus.length * 42 + 50;
  const dateHeight = Math.max(150, 65 + dates.length * 66);
  const factsY = dateY + dateHeight + 58;
  const firstRowBottom = factsY + 62 + Math.max(time.length, people.length, wideArea ? 0 : area.length) * 60;
  const areaY = firstRowBottom + 26;
  const dividerY = (wideArea ? areaY + 62 + area.length * 60 : firstRowBottom) + 40;
  const venueY = dividerY + 40;
  const addressY = venueY + venueAtFoot.length * 51;
  const footerY = Math.max(1180, addressY + address.length * 40 + 56);
  canvas.height = footerY + 86;
  ctx.textBaseline = 'top';
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, width, canvas.height);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, headerHeight + 11);
  if (logo) ctx.drawImage(logo, margin, 36 + (headerHeight - 56 - logo.height) / 2);
  else drawText(ctx, venue, brandFont, ink, margin, Math.max(48, (headerHeight - venue.length * 48) / 2), 48);
  if (reference.length) {
    ctx.textAlign = 'right';
    const referenceY = (headerHeight - 38 - reference.length * 39) / 2 + 5;
    drawText(ctx, [en ? 'Reservation reference' : 'Referencia de reserva'], '26px ' + sans, secondary, width - margin, referenceY, 32);
    drawText(ctx, reference, referenceFont, ink, width - margin, referenceY + 40, 39);
    ctx.textAlign = 'left';
  }
  drawText(ctx, headline, titleFont, ink, margin, titleY, 108);
  ctx.fillStyle = accent;
  ctx.fillRect(margin, titleEnd + 18, 103, 6);
  drawText(ctx, guest, guestFont, ink, margin, guestY, 54);
  drawText(ctx, otherStatus, smallFont, secondary, margin, statusY, 42);
  ctx.fillStyle = '#262321';
  ctx.fillRect(0, dateY, width, dateHeight);
  drawText(ctx, dates, dateFont, '#fffaf4', margin, dateY + (dateHeight - dates.length * 66) / 2 + 5, 66);
  placeSetting(ctx, width - margin - 103, dateY + dateHeight / 2 - 49);

  const fields = [
    { label: en ? 'Time' : 'Hora', lines: time, x: margin, y: factsY },
    { label: en ? 'Guests' : 'Personas', lines: people, x: margin + 338, y: factsY },
    { label: en ? 'Area' : 'Área', lines: area, x: wideArea ? margin : margin + 570, y: wideArea ? areaY : factsY },
  ];
  for (const field of fields) {
    drawText(ctx, [field.label], labelFont, secondary, field.x, field.y, 38);
    drawText(ctx, field.lines, valueFont, ink, field.x, field.y + 53, 60);
  }
  ctx.fillStyle = rule;
  ctx.fillRect(margin + 310, factsY, 2, firstRowBottom - factsY - 5);
  if (!wideArea) ctx.fillRect(margin + 542, factsY, 2, firstRowBottom - factsY - 5);
  ctx.fillRect(margin, dividerY, inside, 2);
  drawText(ctx, venueAtFoot, brandFont, ink, margin, venueY, 51);
  drawText(ctx, address, smallFont, secondary, margin, addressY, 40);
  drawText(ctx, [en ? 'Generated with UnoMesa' : 'Generado con UnoMesa'], '25px ' + sans, secondary, margin, footerY, 32);

  try {
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => {
      if (blob?.type === 'image/png' && blob.size) resolve(blob);
      else reject(new Error('RECEIPT_PNG'));
    }, 'image/png'));
  } finally {
    canvas.width = canvas.height = 1;
  }
}
