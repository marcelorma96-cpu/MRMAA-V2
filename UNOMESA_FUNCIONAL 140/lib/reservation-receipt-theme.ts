export type ReceiptStyleSettings = {
  quote_style?: unknown;
  quote_font?: unknown;
  quote_color?: unknown;
  quote_text_color?: unknown;
  quote_header_color?: unknown;
  quote_middle_color?: unknown;
  quote_accent?: unknown;
};

function hexColor(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const hex = value.trim().toLowerCase();
  if (/^#[a-f0-9]{6}$/.test(hex)) return hex;
  if (/^#[a-f0-9]{3}$/.test(hex)) return '#' + [...hex.slice(1)].map(digit => digit + digit).join('');
  return undefined;
}

const white = '#ffffff';
const black = '#000000';
const defaultInk = '#18181b';
const defaultFont = 'Georgia, "Times New Roman", serif';
const fontFamilies = new Map([
  ['Georgia', defaultFont],
  ['Times New Roman', '"Times New Roman", Times, serif'],
  ['Arial', 'Arial, Helvetica, sans-serif'],
  ['Helvetica', 'Helvetica, Arial, sans-serif'],
]);

function channels(color: string) {
  return [1, 3, 5].map(offset => parseInt(color.slice(offset, offset + 2), 16));
}

function luminance(color: string) {
  const [r, g, b] = channels(color).map(channel => {
    const v = channel / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(foreground: string, background: string) {
  const a = luminance(foreground), b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function onBackground(background: string) {
  return contrast(black, background) > contrast(white, background) ? black : white;
}

/** Use the document identity already saved in Settings > Quotes. Resolve colors
 * for the actual PNG surfaces without changing the saved restaurant settings. */
export function reservationReceiptTheme(settings: ReceiptStyleSettings = {}) {
  const style = settings.quote_style === 'clasica' || settings.quote_style === 'basica'
    ? settings.quote_style : 'moderna';
  const base = hexColor(settings.quote_color) ?? defaultInk;
  const text = hexColor(settings.quote_text_color) ?? base;
  const header = hexColor(settings.quote_header_color) ?? base;
  const middle = hexColor(settings.quote_middle_color) ?? text;
  const accent = hexColor(settings.quote_accent) ?? '#ea580c';
  // Darken too-light body lettering while retaining its hue on the white page.
  const readableText = contrast(text, white) >= 4.5 ? text : '#' + channels(text)
    .map(channel => Math.floor(channel * 0.45).toString(16).padStart(2, '0')).join('');
  const middleText = onBackground(middle);
  return {
    style,
    fontFamily: typeof settings.quote_font === 'string' ? fontFamilies.get(settings.quote_font) ?? defaultFont : defaultFont,
    text: readableText, header, headerText: onBackground(header), middle, middleText, accent,
    decoration: contrast(accent, middle) >= 3 ? accent : middleText,
  } as const;
}

export type ReservationReceiptTheme = ReturnType<typeof reservationReceiptTheme>;
