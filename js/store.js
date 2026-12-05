// Datenspeicher. Vorerst nur lokal im Browser (localStorage).
// Später kommt hier der Sync mit Supabase dazu – der Rest der App spricht nur mit diesem Modul.
import { uid } from './util.js';
import { defaultPlans, ensureTraining, refFor, cyclePos } from './plan.js';
import { fixVariantRules } from './exercises.js';

/**
 * Ab diesem Tag zählen Daten (Wunsch Nutzer 2.12.2026: erster echter Eintrag am 22.11.2026). Alles mit Datum davor –
 * Test-Einträge, alte Health-Importe, Plan-Stand – wird bei jedem Laden und jeder Änderung entfernt; der Sync löscht es
 * dann auch im Konto. Der Plan beginnt frühestens an diesem Tag (gleiche Position im Split wie vorher).
 */
export const DATA_START = '2026-11-22';
// Demo-Daten der lokalen Vorschau (js/devDemo.js, 12 Wochen Verlauf) bleiben – nur auf localhost mit aktivem Demo-Modus
const demoMode = () => { try { return /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && !!localStorage.getItem('gmt-demo'); } catch { return false; } };
function purgeOld(d) {
  if (demoMode()) return false;
  const old =(k) => typeof k === 'string' && /^\d{4}-\d\d-\d\d/.test(k) && k.slice(0, 10) < DATA_START;
  let n = 0;
  for (const k of ['diary', 'dayChoice', 'plannedCardio', 'sickDays', 'healthDays', 'healthSleep']) {
    for (const date of Object.keys(d[k] || {})) if (old(date)) { delete d[k][date]; n++; }
  }
  for (const k of ['weights', 'measures', 'workouts', 'cardio']) {
    const list = d[k] || [];
    const keep = list.filter((x) => !old(x?.date));
    if (keep.length !== list.length) { n += list.length - keep.length; d[k] = keep; }
  }
  for (const [id, w] of Object.entries(d.healthWorkouts || {})) if (old(w?.date)) { delete d.healthWorkouts[id]; n++; }
  const tr = d.training;
  if (tr) {
    // Anker auf den Starttag legen – mit der Position und dem Split, die an diesem Tag galten (vor dem Entfernen berechnen)
    if (tr.anchor?.date && old(tr.anchor.date)) {
      const ref = refFor(d, DATA_START);
      tr.anchor = { ...tr.anchor, date: DATA_START, index: cyclePos(d, DATA_START), splitId: ref.splitId || tr.anchor.splitId || tr.activeSplit };
      n++;
    }
    const restarts = (tr.restarts || []).filter((r) => !old(r.date));
    if (restarts.length !== (tr.restarts || []).length) { tr.restarts = restarts; n++; }
    const shifts = (tr.shifts || []).filter((s) => !old(s));
    if (shifts.length !== (tr.shifts || []).length) { tr.shifts = shifts; n++; }
    const weekly = (tr.weeklyCardio || []).filter((w) => !(w.until && w.until <= DATA_START));
    if (weekly.length !== (tr.weeklyCardio || []).length) { tr.weeklyCardio = weekly; n++; }
  }
  return n > 0;
}
export { purgeOld as _purgeOld }; // für Tests

const KEY = 'gmt-data-v1';
const listeners = new Set();
let fixedOnLoad = false; // Korrektur beim Laden → gleich speichern (sonst wäre sie nach einem Neuladen weg, Merker aber gesetzt)
let data = load();

function blank() {
  return ensureTraining(blankRaw());
}
function blankRaw() {
  return {
    version: 1,
    profile: {
      lang: 'de',
      energyUnit: 'kcal', // oder 'kj'
      sex: null, // 'm' | 'f'
      birthYear: null,
      heightCm: null,
      goal: 'maintain', // 'cut' | 'maintain' | 'bulk'
      goalOverride: null, // { kcal, p, c, f } wenn manuell gesetzt
      displayName: null, // Name, den Freunde sehen
      share: { strength: true, consistency: true, volume: true, prs: true }, // was Freunde sehen dürfen
    },
    plans: defaultPlans(),
    foods: [], // eigene Lebensmittel: { id, name, brand, barcode, per100: { kcal, p, c, f, fiber, sugar, salt }, portion }
    offCache: {}, // benutzte Produkte aus Open Food Facts (für "zuletzt benutzt" und offline)
    recipes: [], // { id, name, servings, cookedWeight?, items: [{ id, foodId, name, grams, per100 }], updatedAt } – siehe js/recipes.js
    diary: {}, // { 'JJJJ-MM-TT': [ { id, meal, foodId, name, grams, n: {…} } ] }
    weights: [], // { date, kg }
    measures: [], // { date, status?, bf?, shoulders, chest, waist, hips, bicepsR/L, bicepsR/LFlex, forearmR/LFlex, thighR/L, calfR/L … } in cm, siehe js/measures.js
    workouts: [], // abgeschlossene Trainings
    exLib: [], // eigene Übungsliste mit Einstellungen: { id, name, muscle, x2, base, uni } – siehe js/exercises.js
    cardio: [], // { id, date, type, minutes, km, after }
    dayChoice: {}, // { 'JJJJ-MM-TT': 'rest' | planId } – Tag im Plan geändert
    // Splits & Kalender-Planung (siehe js/plan.js): { splits (auch archivierte Fassungen), activeSplit, anchor: { date, index, splitId }, shifts: [Datum], restarts, weeklyCardio: [{ id, weekday, type, minutes, from?, until? }] }
    training: null,
    plannedCardio: {}, // { 'JJJJ-MM-TT': [{ id, type, minutes }] } – Cardio für einen bestimmten Tag geplant
    sickDays: {}, // { 'JJJJ-MM-TT': 'shift' | 'skip' } – krank (Plan rückt nach bzw. Training fällt weg)
    active: null, // laufendes Training
    // Apple Health (über Kurzbefehl, siehe js/health.js)
    healthDays: {}, // { 'JJJJ-MM-TT': { steps, activeKcal, bodyFat } }
    healthWorkouts: {}, // { id: { id, date, start, minutes, name, kind, kcal, km, avgHr } }
    healthSleep: {}, // { 'JJJJ-MM-TT' (Aufwachtag): { minutes, deep, rem, core, awake, bed, wake } }
    healthInbox: {}, // noch nicht verarbeitete Daten vom Kurzbefehl
    healthLastImport: null,
  };
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return migrate(JSON.parse(raw));
  } catch (e) {
    console.warn('Daten konnten nicht geladen werden', e);
  }
  return blank();
}

/** Ergänzt fehlende Felder, wenn eine ältere Version gespeichert war. */
function migrate(d) {
  const b = blankRaw();
  const out = { ...b, ...d, profile: { ...b.profile, ...(d.profile || {}) } };
  if (!Array.isArray(out.plans) || !out.plans.length) out.plans = b.plans;
  // Vor den Splits: Rhythmus „Volle Woche“/„Locker“ → Split, beginnt heute beim bisherigen Vorschlag
  ensureTraining(out);
  // Felder aus der Zeit vor den Splits bzw. vor der Aktivität aus den Trainings – nach der Umstellung unbenutzt (Prüfbericht B8)
  for (const k of ['activity', 'rhythm', 'rhythmNames']) delete out.profile[k];
  // Alte Masse (vor 22.11.): 'arm' hiess jetzt 'biceps'
  out.measures = (out.measures || []).map((m) => {
    if (m.arm == null) return m;
    const { arm, ...rest } = m;
    return { biceps: arm, ...rest };
  });
  if (fixVariantRules(out)) fixedOnLoad = true; // Varianten mit dem Grundgewicht der Hauptübung (bis v111), einmal pro Gerät
  purgeOld(out);
  return out;
}

const saveListeners = new Set();
if (fixedOnLoad) try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* egal */ }
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch (e) {
    console.warn('Speichern fehlgeschlagen', e);
  }
  saveListeners.forEach((l) => l());
}

/** Wird nach jedem Speichern aufgerufen (auch bei stillen Änderungen) – für den Sync. */
export function onSave(fn) { saveListeners.add(fn); return () => saveListeners.delete(fn); }

export function get() { return data; }

/**
 * Ändert Daten, speichert und meldet allen Ansichten die Änderung. `raw`: Daten vor DATA_START nicht gleich entfernen
 * (nur der Sync beim Übernehmen: er merkt sich die Dokumente als abgeglichen, purgeNow() löscht sie danach – so geht
 * die Löschung auch ins Konto).
 */
export function update(fn, { silent = false, raw = false } = {}) {
  fn(data);
  if (!raw) purgeOld(data);
  save();
  if (!silent) listeners.forEach((l) => l());
}

/** Daten vor DATA_START entfernen (nach dem Herunterladen); speichert nur, wenn sich etwas geändert hat. */
export function purgeNow() {
  if (!purgeOld(data)) return false;
  save();
  listeners.forEach((l) => l());
  return true;
}

export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

export function exportJSON() {
  return JSON.stringify({ app: 'gym-macro-tracker', exported: new Date().toISOString(), data }, null, 2);
}

export function importJSON(text) {
  const parsed = JSON.parse(text);
  const d = parsed.data ?? parsed;
  if (!d || typeof d !== 'object' || !d.profile) throw new Error('invalid');
  data = migrate(d);
  save();
  listeners.forEach((l) => l());
}

export function resetAll() {
  data = blank();
  save();
  listeners.forEach((l) => l());
}

export { uid };
