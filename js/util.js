// Kleine Hilfsfunktionen: Text absichern, IDs, Datum, Zahlenformat

/** Macht Text sicher für HTML (verhindert, dass Eingaben als Code laufen). */
export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// ---- Übungsnamen ----
// Gleiche Übung = gleicher Name; Gross-/Kleinschreibung und doppelte Leerzeichen egal („bench press“ = „Bench Press“).
// Bis v120 verglichen „Zuletzt“, 1RM, Bestwerte und Verlauf zeichengenau (Meldung Nutzer 22.12.).
const nameKeys = new Map(); // gemerkt, weil 1RM/Bestwerte sehr viele Namen vergleichen
/** Vergleichsschlüssel eines Übungsnamens – nie anzeigen oder speichern. */
export function nameKey(name) {
  const s = String(name ?? '');
  let k = nameKeys.get(s);
  if (k == null) { k = s.trim().replace(/\s+/g, ' ').toLowerCase(); nameKeys.set(s, k); }
  return k;
}
export const sameName = (a, b) => a === b || nameKey(a) === nameKey(b);

// ---- Datum: Tage werden als "JJJJ-MM-TT" in lokaler Zeit gespeichert ----
export function dayKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export function parseKey(k) {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d);
}
export function addDays(k, n) {
  const d = parseKey(k);
  d.setDate(d.getDate() + n);
  return dayKey(d);
}
export function today() { return dayKey(); }
/** Montag der Woche, in der der Tag liegt. */
export function weekStart(k) {
  const d = parseKey(k);
  const wd = (d.getDay() + 6) % 7; // Mo = 0
  return addDays(k, -wd);
}
export function daysBetween(a, b) {
  return Math.round((parseKey(b) - parseKey(a)) / 86400000);
}

// ---- Zahlen im Schweizer Format: 2’750 ----
const fmtCache = {};
export function num(n, dec = 0) {
  if (n == null || Number.isNaN(n)) return '–';
  const key = dec;
  fmtCache[key] ??= new Intl.NumberFormat('de-CH', { minimumFractionDigits: 0, maximumFractionDigits: dec });
  return fmtCache[key].format(n);
}
export function round(n, dec = 0) {
  const f = 10 ** dec;
  return Math.round(n * f) / f;
}
/** Liest Zahlen tolerant: "52,5" und "52.5" funktionieren beide. */
export function parseNum(v) {
  if (v == null || v === '') return null;
  const n = parseFloat(String(v).replace(',', '.').replace(/[’' ]/g, ''));
  return Number.isFinite(n) ? n : null;
}
export function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }

/** Geschätztes 1RM nach Epley: kg × (1 + Wdh / 30). */
export function e1rm(kg, reps) {
  if (!kg || !reps) return 0;
  return reps === 1 ? kg : kg * (1 + reps / 30);
}

/** SVG-Symbol aus einem Pfad-String (gleicher Stil wie die Navigation). */
export function icon(paths, cls = 'icon') {
  return `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
}
export const I = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  up: '<path d="M6 15l6-6 6 6"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  swap: '<path d="M7 7h11l-3-3M17 17H6l3 3"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',
  barcode: '<path d="M4 6v12M7 6v12M11 6v12M14 6v12M17 6v12M20 6v12"/>',
  run: '<circle cx="15" cy="4.5" r="2"/><path d="M8 21l3-6 3 2v4M6 12l3-4h5l2 4 3 1"/>',
  bike: '<circle cx="5.5" cy="17" r="3.5"/><circle cx="18.5" cy="17" r="3.5"/><path d="M5.5 17l4-8h6l3 8M9.5 9L12 17h-2M14 6h2.5"/>',
  swim: '<circle cx="17" cy="6" r="2"/><path d="M3 18c2 0 2-1.5 4-1.5s2 1.5 4 1.5 2-1.5 4-1.5 2 1.5 4 1.5 2-1.5 2-1.5M6 14l4-4 3 3 3-2"/>',
  row: '<path d="M3 19h18M6 15l5-3 4 3M15 15l4-8M5 9h4"/><circle cx="11" cy="7" r="2"/>',
  stairs: '<path d="M3 20h5v-5h5v-5h5V5h3"/>',
  pulse: '<path d="M3 12h4l2-6 4 12 2-6h6"/>',
  flame: '<path d="M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-3 2-4 2-7 1.5 1 2.5 2 3 4 .5-3 0-5 0-7z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.5 3-5.5 6.5-5.5s6.5 2 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5c2.2.6 3.5 2.5 3.5 5.5"/>',
  dots: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
  thermo: '<path d="M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0z"/><path d="M12 17.5V11"/>',
};
