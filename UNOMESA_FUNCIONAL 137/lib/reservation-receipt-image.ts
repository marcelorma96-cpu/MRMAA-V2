import { reservationReceiptTheme, type ReservationReceiptTheme } from './reservation-receipt-theme';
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
  depositLabel?: string | null;
  address?: string | null;
  logo?: HTMLImageElement | null;
  theme?: ReservationReceiptTheme;
};

const width = 1080;
const margin = 64;
const inside = width - 2 * margin;
const paper = '#ffffff';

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
function logoThumbnail(image: HTMLImageElement | null | undefined, header: string) {
  if (!image?.naturalWidth || !image.naturalHeight) return null;
  const canvas = document.createElement('canvas');
  const scale = Math.min(300 / image.naturalWidth, 205 / image.naturalHeight);
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  try {
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    // A transparent white wordmark needs a dark backing. Opaque artwork
    // already carries its own background and can be placed directly.
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const brightnessOf = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const rgb = parseInt(header.slice(1), 16);
    const headerBrightness = brightnessOf(rgb >> 16, (rgb >> 8) & 255, rgb & 255);
    let light = 0, dark = 0, visibleOnHeader = 0, transparent = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const alpha = pixels[i + 3] / 255;
      if (alpha < 0.1) { transparent++; continue; }
      const brightness = brightnessOf(pixels[i], pixels[i + 1], pixels[i + 2]);
      if (Math.abs(brightness - headerBrightness) >= 115) visibleOnHeader += alpha;
      if (brightness > 158) light += alpha;
      else dark += alpha;
    }
    if (!light && !dark) return null;
    const needsBacking = transparent > 0 && visibleOnHeader < (light + dark) * 0.85;
    const backing = needsBacking ? (light > dark ? '#212121' : paper) : null;
    return { canvas, backing };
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

function placeSetting(ctx: CanvasRenderingContext2D, x: number, y: number, color: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = color;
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
  const theme = receipt.theme ?? reservationReceiptTheme();
  const logo = logoThumbnail(receipt.logo, theme.header);
  const status = receiptStatus(receipt.status, en);
  const classic = theme.style === 'clasica', basic = theme.style === 'basica';
  const modern = theme.style === 'moderna';
  const family = theme.fontFamily;
  const brandFont = 'bold 42px ' + family, referenceFont = 'bold 33px ' + family;
  const titleSize = basic ? 68 : classic ? 82 : 94;
  const titleFont = 'bold ' + titleSize + 'px ' + family, guestFont = '44px ' + family;
  const labelFont = '30px ' + family;
  const valueFont = 'bold 52px ' + family, smallFont = '31px ' + family;
  const venue = textLines(ctx, receipt.restaurantName, brandFont, inside * 0.52, 3);
  const reference = textLines(ctx, receipt.reference, referenceFont, inside * 0.45, 3);
  const headline = textLines(ctx, reservationReceiptTitle(receipt.status, receipt.language), titleFont, inside, 3);
  const guest = textLines(ctx, receipt.guestName ? (en ? 'Reserved for ' : 'A nombre de ') + receipt.guestName : '', guestFont, inside, 12);
  const otherStatus = !status && receipt.status?.trim()
    ? textLines(ctx, (en ? 'Status · ' : 'Estado · ') + receipt.status, smallFont, inside, 3) : [];
  // Keep natural long day/month names together. In particular, avoid dropping
  // only the year to a second line in otherwise standard localized dates.
  const dateValue = receipt.dateLabel || '—';
  const dateWidth = modern ? inside - 150 : inside - 68;
  ctx.font = 'bold 56px ' + family;
  const dateSize = Math.max(43, Math.min(56, Math.floor(56 * dateWidth / Math.max(1, ctx.measureText(dateValue).width))));
  const dateFont = 'bold ' + dateSize + 'px ' + family;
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
  const depositTitle = en ? 'Deposit received' : 'Anticipo recibido';
  ctx.font = labelFont;
  const depositWidth = inside - ctx.measureText(depositTitle).width - 36;
  const depositFont = 'bold 38px ' + family;
  const deposit = textLines(ctx, receipt.depositLabel ?? '', depositFont, depositWidth, 12);
  const address = textLines(ctx, receipt.address || '', smallFont, inside, 6);
  const venueAtFoot = logo ? textLines(ctx, receipt.restaurantName, brandFont, inside, 3) : [];

  const headerHeight = Math.max(basic ? 164 : 202, 60 + Math.max(logo?.canvas.height || venue.length * 48, reference.length * 39 + 40));
  const titleY = headerHeight + (basic ? 44 : 68);
  const titleLine = titleSize + 10;
  const titleEnd = titleY + headline.length * titleLine;
  const guestY = titleEnd + (basic ? 22 : 54);
  const statusY = guestY + guest.length * 54;
  const dateY = statusY + otherStatus.length * 42 + 50;
  const dateHeight = Math.max(basic ? 112 : 144, (basic ? 40 : 60) + dates.length * 66);
  const factsY = dateY + dateHeight + 58;
  const firstRowBottom = factsY + 62 + Math.max(time.length, people.length, wideArea ? 0 : area.length) * 60;
  const areaY = firstRowBottom + 26;
  const depositY = (wideArea ? areaY + 62 + area.length * 60 : firstRowBottom) + 40;
  const dividerY = deposit.length ? depositY + deposit.length * 48 + 28 : depositY;
  const venueY = dividerY + 40;
  const addressY = venueY + venueAtFoot.length * 51;
  const footerY = Math.max(basic ? 960 : 1140, addressY + address.length * 40 + 56);
  canvas.height = footerY + 86;
  ctx.textBaseline = 'top';
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, width, canvas.height);
  ctx.fillStyle = theme.header;
  ctx.fillRect(0, 0, width, headerHeight);
  if (classic) {
    ctx.strokeStyle = theme.headerText;
    ctx.lineWidth = 1;
    ctx.strokeRect(20.5, 20.5, width - 41, headerHeight - 41);
  }
  if (logo) {
    const logoY = (headerHeight - logo.canvas.height) / 2;
    if (logo.backing && logo.backing.toLowerCase() !== theme.header.toLowerCase()) {
      ctx.fillStyle = logo.backing;
      ctx.fillRect(margin - 10, logoY - 10, logo.canvas.width + 20, logo.canvas.height + 20);
    }
    ctx.drawImage(logo.canvas, margin, logoY);
  } else {
    drawText(ctx, venue, brandFont, theme.headerText, margin, (headerHeight - venue.length * 48) / 2, 48);
  }
  if (reference.length) {
    ctx.textAlign = 'right';
    const referenceY = (headerHeight - 38 - reference.length * 39) / 2 + 5;
    drawText(ctx, [en ? 'Reservation reference' : 'Referencia de reserva'], '26px ' + family, theme.headerText, width - margin, referenceY, 32);
    drawText(ctx, reference, referenceFont, theme.headerText, width - margin, referenceY + 40, 39);
    ctx.textAlign = 'left';
  }
  const titleX = classic ? width / 2 : margin;
  ctx.textAlign = classic ? 'center' : 'left';
  drawText(ctx, headline, titleFont, theme.text, titleX, titleY, titleLine);
  ctx.fillStyle = theme.accent;
  if (basic) ctx.fillRect(0, headerHeight, width, 4);
  else ctx.fillRect(classic ? (width - 124) / 2 : margin, titleEnd + 16, classic ? 124 : 103, classic ? 2 : 6);
  drawText(ctx, guest, guestFont, theme.text, titleX, guestY, 54);
  drawText(ctx, otherStatus, smallFont, theme.text, titleX, statusY, 42);
  ctx.fillStyle = theme.middle;
  ctx.fillRect(modern ? 0 : margin, dateY, modern ? width : inside, dateHeight);
  if (classic) {
    ctx.strokeStyle = theme.decoration;
    ctx.lineWidth = 1;
    ctx.strokeRect(margin + 10.5, dateY + 10.5, inside - 21, dateHeight - 21);
  } else if (basic) {
    ctx.fillStyle = theme.decoration;
    ctx.fillRect(margin, dateY, 5, dateHeight);
  }
  const dateX = classic ? width / 2 : basic ? margin + 32 : margin;
  drawText(ctx, dates, dateFont, theme.middleText, dateX, dateY + (dateHeight - dates.length * 66) / 2 + 5, 66);
  if (modern) placeSetting(ctx, width - margin - 103, dateY + dateHeight / 2 - 49, theme.decoration);
  ctx.textAlign = 'left';

  const fields = [
    { label: en ? 'Time' : 'Hora', lines: time, x: margin, y: factsY },
    { label: en ? 'Guests' : 'Personas', lines: people, x: margin + 338, y: factsY },
    { label: en ? 'Area' : 'Área', lines: area, x: wideArea ? margin : margin + 570, y: wideArea ? areaY : factsY },
  ];
  for (const field of fields) {
    drawText(ctx, [field.label], labelFont, theme.text, field.x, field.y, 38);
    drawText(ctx, field.lines, valueFont, theme.text, field.x, field.y + 53, 60);
  }
  if (deposit.length) {
    drawText(ctx, [depositTitle], labelFont, theme.text, margin, depositY + 5, 38);
    ctx.textAlign = 'right';
    drawText(ctx, deposit, depositFont, theme.text, width - margin, depositY, 48);
    ctx.textAlign = 'left';
  }
  ctx.save();
  ctx.fillStyle = theme.text;
  ctx.globalAlpha = 0.24;
  if (!basic) {
    ctx.fillRect(margin + 310, factsY, 2, firstRowBottom - factsY - 5);
    if (!wideArea) ctx.fillRect(margin + 542, factsY, 2, firstRowBottom - factsY - 5);
  }
  ctx.fillRect(margin, dividerY, inside, 2);
  ctx.restore();
  ctx.textAlign = classic ? 'center' : 'left';
  drawText(ctx, venueAtFoot, brandFont, theme.text, titleX, venueY, 51);
  drawText(ctx, address, smallFont, theme.text, titleX, addressY, 40);
  drawText(ctx, [en ? 'Generated with UnoMesa' : 'Generado con UnoMesa'], '25px ' + family, theme.text, titleX, footerY, 32);

  try {
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => {
      if (blob?.type === 'image/png' && blob.size) resolve(blob);
      else reject(new Error('RECEIPT_PNG'));
    }, 'image/png'));
  } finally {
    canvas.width = canvas.height = 1;
  }
}
