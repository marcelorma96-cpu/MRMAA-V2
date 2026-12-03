import type { SupabaseClient } from '@supabase/supabase-js';
import { appCurrency, formatAppMoney } from '../components/app-preferences';
import { formatEventTime } from './local-date';
import { publicLogoSource } from './public-logo';
import type { ReservationReceiptImage } from './reservation-receipt-image';
import { reservationReceiptTheme } from './reservation-receipt-theme';

type Language = ReservationReceiptImage['language'];
type ReceiptRow = {
  id: string;
  restaurant_id: string;
  client_name: string | null;
  event_date: string | null;
  event_time: string | null;
  guests: number | null;
  deposit: number | string | null;
  area: string | null;
  area_id: string | null;
  area_ids?: string[] | null;
  status: string | null;
};

const bookingColumns = 'id,restaurant_id,client_name,event_date,event_time,guests,area,area_id,status,deposit';
const brandColumns = `id,name,currency,logo:settings->>logo_data_url,address:settings->>business_address,time_format:settings->>time_format,
  quote_font:settings->>quote_font,quote_style:settings->>quote_style,quote_color:settings->>quote_color,
  quote_text_color:settings->>quote_text_color,quote_header_color:settings->>quote_header_color,
  quote_middle_color:settings->>quote_middle_color,quote_accent:settings->>quote_accent`;

function dateLabel(value: string | null, language: Language) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return '';
  const date = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) return '';
  const label = new Intl.DateTimeFormat(language === 'es' ? 'es-GT' : 'en-US', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  }).format(date);
  return language === 'es' ? label.charAt(0).toUpperCase() + label.slice(1).replace(',', '') : label;
}

function timeLabel(value: string | null, format: string | null, language: Language) {
  const label = formatEventTime(value, format, '');
  if (format !== '12h') return label;
  const clock = label.replace(/^0/, '');
  return language === 'es' ? clock.replace('AM', 'a. m.').replace('PM', 'p. m.') : clock;
}

function recordedDepositLabel(raw: ReceiptRow['deposit'], currency: unknown, language: Language) {
  const amount = typeof raw === 'string' && /^\d+(?:\.\d+)?$/.test(raw.trim()) ? Number(raw) : raw;
  // Stored amounts sometimes arrive as numeric strings. Show only a positive amount at currency precision.
  if (typeof amount !== 'number' || !Number.isFinite(amount) || Math.round(amount * 100) <= 0) return null;
  return formatAppMoney(amount, appCurrency(currency), language);
}

function bookingReference(id: string) {
  const suffix = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})$/i.exec(id);
  return suffix ? suffix.slice(1).join('-').toUpperCase() : id;
}

async function readBooking(client: SupabaseClient, restaurantId: string, id: string, signal: AbortSignal) {
  const query = (columns: string) => client.from('v2_reservations').select(columns)
    .eq('restaurant_id', restaurantId).eq('id', id).is('deleted_at', null).abortSignal(signal).maybeSingle();
  let result = await query(bookingColumns + ',area_ids');
  if (result.error && ['42703', 'PGRST204'].includes(result.error.code) && /\barea_ids\b/.test(result.error.message)) {
    result = await query(bookingColumns);
  }
  signal.throwIfAborted();
  if (result.error) throw result.error;
  return result.data as unknown as ReceiptRow | null;
}

async function readArea(client: SupabaseClient, booking: ReceiptRow, signal: AbortSignal) {
  const saved = booking.area?.trim() || '';
  const ids = [...new Set(booking.area_ids?.length ? booking.area_ids : booking.area_id ? [booking.area_id] : [])];
  if (!ids.length || (ids.length === 1 && saved)) return saved;
  const { data, error } = await client.from('v2_reservation_areas').select('id,name')
    .eq('restaurant_id', booking.restaurant_id).in('id', ids).abortSignal(signal);
  signal.throwIfAborted();
  // The saved name survives an archived area or an older catalog installation.
  if (error) {
    if (saved) return saved;
    throw error;
  }
  const byId = new Map((data ?? []).map(area => [area.id, area.name as string]));
  const names = ids.map(id => byId.get(id)?.trim());
  return names.every(Boolean) ? names.join(' + ') : saved || names.filter(Boolean).join(' + ');
}

/** A logo is optional. Keep the receipt usable if its image has been removed or cannot be decoded. */
function loadLogo(source: string, signal: AbortSignal): Promise<HTMLImageElement | null> {
  signal.throwIfAborted();
  if (!source) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.referrerPolicy = 'no-referrer';
    const finish = (loaded: boolean) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      image.onload = image.onerror = null;
      if (!loaded) image.removeAttribute('src');
      if (signal.aborted) reject(signal.reason);
      else resolve(loaded ? image : null);
    };
    const cancel = () => finish(false);
    const timer = setTimeout(cancel, 4500);
    signal.addEventListener('abort', cancel, { once: true });
    image.onload = () => finish(image.naturalWidth > 0 && image.naturalHeight > 0);
    image.onerror = cancel;
    image.src = source;
  });
}

/** Fresh, read-only projection for the customer. Never pass the full booking or account settings to the renderer. */
export async function prepareReservationReceipt(
  client: SupabaseClient, restaurantId: string, reservationId: string, language: Language, signal: AbortSignal,
): Promise<ReservationReceiptImage> {
  signal.throwIfAborted();
  const [booking, brand] = await Promise.all([
    readBooking(client, restaurantId, reservationId, signal),
    client.from('v2_restaurants').select(brandColumns).eq('id', restaurantId).abortSignal(signal).maybeSingle(),
  ]);
  signal.throwIfAborted();
  if (brand.error) throw brand.error;
  if (!booking || booking.id !== reservationId || booking.restaurant_id !== restaurantId || brand.data?.id !== restaurantId) {
    throw new Error(language === 'es' ? 'La reservación ya no está disponible.' : 'The reservation is no longer available.');
  }
  const business = brand.data;
  const source = publicLogoSource({ logo_data_url: business.logo }, '', restaurantId, process.env.NEXT_PUBLIC_SUPABASE_URL || '');
  const [areaLabel, logo] = await Promise.all([readArea(client, booking, signal), loadLogo(source, signal)]);
  signal.throwIfAborted();
  return {
    language,
    restaurantName: business.name?.trim() || '',
    reference: bookingReference(booking.id),
    guestName: booking.client_name?.trim() || '',
    dateLabel: dateLabel(booking.event_date, language),
    timeLabel: timeLabel(booking.event_time, business.time_format, language),
    guests: booking.guests !== null && Number.isSafeInteger(booking.guests) && booking.guests >= 0 ? booking.guests : null,
    status: booking.status?.trim() || null,
    depositLabel: recordedDepositLabel(booking.deposit, business.currency, language),
    areaLabel,
    address: business.address?.trim() || '',
    logo,
    theme: reservationReceiptTheme(business),
  };
}
