// Übungen: alle bekannten Übungen (aus Trainings, Verlauf und eigener Liste) und ihre Einstellungen.
//
// Eigene Liste `state.exLib`: [{ id, name, muscle, x2, base, uni, target? }] – Sync-Dokument `exlib:<id>`.
//   target = Ziel (z. B. „obere Brust“) für Übungen, die im Training hinzugefügt werden (Plan-Übungen haben ihr eigenes)
//   x2   = Gewicht wird pro Seite eingegeben (z. B. Maschine mit zwei Armen, zwei Kabelzüge) → bewegt = kg × 2
//   base = festes Grundgewicht, das dazukommt (z. B. Langhantelstange 20 kg) → bewegt = kg + base
//   uni  = Standard „einseitig (L/R)“, wenn die Übung im Training hinzugefügt wird
//   bw   = Körpergewicht zählt dazu (Klimmzüge, Dips …): eingetragen wird nur das Zusatzgewicht (0 = ohne) → bewegt =
//          Körpergewicht + kg. Das Körpergewicht (letzte Messung bis zum Trainingstag) steht als Zahl `bw` an der Übung
//          im Training bzw. am gespeicherten Training – spätere Messungen ändern alte Trainings nicht (Wunsch Nutzer 5.12.).
// Eingetippt und als „Zuletzt“ angezeigt wird immer der Wert wie an der Maschine (pro Seite / ohne Stange).
// Volumen, 1RM, Bestwerte und Rangliste rechnen mit dem bewegten Gewicht: am gespeicherten Satz steht dafür `load`.
import { uid, today, nameKey, sameName as same } from './util.js';
import { livePlans, splitFor, defaultPlans } from './plan.js';

export function libEntry(state, name) {
  return (state.exLib || []).find((x) => same(x.name, name)) || null;
}

/** Einstellungen einer Übung (Standard: Gesamtgewicht, kein Grundgewicht). */
export function exCfg(state, name) {
  const e = libEntry(state, name);
  return { x2: !!e?.x2, base: e?.base > 0 ? e.base : null, bw: !!e?.bw, uni: !!e?.uni, muscle: e?.muscle || null, target: e?.target || '' };
}

/** Bewegtes Gewicht aus dem eingetippten Wert. `ex` = Übung mit x2/base/bw (laufend oder gespeichert). */
export function loadOf(ex, kg) {
  if (kg == null) return null;
  const v = kg * (ex?.x2 ? 2 : 1) + (ex?.base > 0 ? ex.base : 0) + (ex?.bw > 0 ? ex.bw : 0);
  return Math.round(v * 100) / 100;
}
export const hasLoadRule = (ex) => !!ex?.x2 || ex?.base > 0 || ex?.bw > 0;

/** Körpergewicht an einem Tag: letzte Messung bis zu diesem Tag, sonst die erste danach; ohne Messung null. */
export function weightOn(state, date) {
  let before = null; let after = null;
  for (const w of state.weights || []) {
    if (!(w.kg > 0)) continue;
    if (w.date <= date) { if (!before || w.date > before.date) before = w; } else if (!after || w.date < after.date) after = w;
  }
  return (before || after)?.kg ?? null;
}

/** Einstellungen einer Übung setzen (legt den Eintrag an, wenn nötig). */
export function setLib(state, name, patch) {
  state.exLib ||= [];
  let e = libEntry(state, name);
  if (!e) { e = { id: 'x' + uid(), name: name.trim(), muscle: null, x2: false, base: null, uni: false }; state.exLib.push(e); }
  // Wieder benutzt/bearbeitet → gelöschte Übung erscheint wieder
  if (e.hidden && !('hidden' in patch)) delete e.hidden;
  Object.assign(e, patch);
  if (!(e.base > 0)) e.base = null;
  return e;
}

/**
 * Übung löschen: aus allen aktuellen Trainings entfernen (als Variante: Variante weg) und in der Übungsliste
 * ausblenden (`hidden`). Gespeicherte Trainings, Verlauf und Bestwerte bleiben – deshalb nur ausblenden statt löschen.
 */
export function deleteExercise(state, name) {
  for (const p of livePlans(state)) {
    p.ex = (p.ex || []).filter((e) => !same(e.name, name));
    for (const e of p.ex) if (e.variant && same(e.variant.name, name)) e.variant = null;
  }
  setLib(state, name, { hidden: true });
}

/**
 * Muskelgruppe je Übungsname (`nameKey`) → Map. Reihenfolge = Vorrang: Vorlage, gespeicherte Trainings (das
 * neueste gewinnt), eigene Übungsliste. Die Vorlage hilft bei Übungen, die nur Freunde machen (Rangliste).
 */
export function muscleLookup(state) {
  const m = new Map();
  for (const p of defaultPlans()) for (const e of p.ex) for (const n of [e.name, e.variant?.name]) if (n) m.set(nameKey(n), e.muscle);
  for (const w of [...(state.workouts || [])].sort((a, b) => a.date.localeCompare(b.date))) for (const e of w.exercises || []) if (e.muscle && e.name) m.set(nameKey(e.name), e.muscle);
  for (const x of allExercises(state)) if (x.muscle) m.set(nameKey(x.name), x.muscle);
  return m;
}

/**
 * Alle bekannten Übungen, alphabetisch: { name, muscle, lib, plans: [Trainingsnamen], last: Datum, count }.
 * Quelle: eigene Liste, aktuelle Trainings (auch Varianten) und gespeicherte Trainings.
 */
export function allExercises(state) {
  const map = new Map();
  const get = (name) => {
    const k = nameKey(name);
    if (!map.has(k)) map.set(k, { name: name.trim(), muscle: null, lib: null, plans: [], last: null, count: 0 });
    return map.get(k);
  };
  for (const w of state.workouts || []) {
    for (const ex of w.exercises || []) {
      if (!ex.name) continue;
      const x = get(ex.name);
      x.count++;
      if (!x.last || w.date > x.last) { x.last = w.date; x.muscle = ex.muscle || x.muscle; }
    }
  }
  for (const p of livePlans(state)) {
    for (const e of p.ex || []) {
      for (const n of [e.name, e.variant?.name]) {
        if (!n?.trim()) continue;
        const x = get(n);
        if (!x.plans.length) x.name = n.trim(); // Schreibweise: Übungsliste vor Training vor Verlauf
        x.muscle = e.muscle || x.muscle;
        if (!x.plans.includes(p.name)) x.plans.push(p.name);
      }
    }
  }
  for (const e of state.exLib || []) {
    if (!e.name?.trim()) continue;
    const x = get(e.name);
    x.lib = e;
    x.name = e.name.trim();
    if (e.muscle) x.muscle = e.muscle;
  }
  // Gelöschte Übungen (nur noch im Verlauf) nicht mehr anzeigen – ausser sie steht wieder in einem Training
  return [...map.values()].filter((x) => !x.lib?.hidden || x.plans.length).sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

/** Bekannte Schreibweise eines Übungsnamens („bench press“ → „Bench Press“); unbekannte Namen bleiben, wie sie sind. */
export function knownName(state, name) {
  return allExercises(state).find((x) => same(x.name, name))?.name || name;
}

/** Ziel einer Übung (z. B. „obere Brust“): aus der Übungsliste, sonst das erste aus den Trainings (auch als Variante). */
export function targetOf(state, name) {
  const lib = libEntry(state, name)?.target;
  if (lib) return lib;
  for (const p of livePlans(state)) {
    for (const e of p.ex || []) {
      if (e.target && same(e.name, name)) return e.target;
      if (e.variant?.target && same(e.variant.name, name)) return e.variant.target;
    }
  }
  return '';
}

/** Trainings des heute gültigen Splits, in denen die Übung vorkommt (auch als Variante) – in der Reihenfolge des Splits.
 *  Für „In: …“ im Fenster „Übung bearbeiten“ (Wunsch Nutzer 5.12.: nur der aktuelle Split, keine alten Trainings). */
export function splitPlansOf(state, name) {
  const sp = splitFor(state, today());
  const out = [];
  for (const d of sp?.days || []) {
    if (d.kind !== 'train') continue;
    const p = (state.plans || []).find((x) => x.id === d.planId);
    if (p && !out.includes(p.name) && (p.ex || []).some((e) => same(e.name, name) || same(e.variant?.name, name))) out.push(p.name);
  }
  return out;
}

/** Alle schon benutzten Ziele (z. B. „obere Brust“) für die Auswahlliste – aus Trainings, Varianten und Übungsliste. */
export function allTargets(state, extra = []) {
  const set = new Map();
  const add = (v) => { const s = String(v || '').trim(); if (s && !set.has(s.toLowerCase())) set.set(s.toLowerCase(), s); };
  extra.forEach(add);
  for (const p of state.plans || []) for (const e of p.ex || []) { add(e.target); add(e.variant?.target); }
  for (const e of state.exLib || []) add(e.target);
  return [...set.values()].sort((a, b) => a.localeCompare(b, 'de'));
}
export const targetList = (state, extra = [], id = 'ex-targets') => `<datalist id="${id}">${allTargets(state, extra).map((v) => `<option value="${v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')}">`).join('')}</datalist>`;

/** Wie oft die Übung in gespeicherten Trainings vorkommt. */
export function historyCount(state, name) {
  let n = 0;
  for (const w of state.workouts || []) for (const ex of w.exercises || []) if (same(ex.name, name)) n++;
  return n;
}

/**
 * Neue Regel (kg pro Seite / Grundgewicht) auch auf frühere Trainings anwenden – wenn man dort schon pro Seite bzw.
 * ohne Stange eingetragen hatte. Sonst würde das bewegte Gewicht ab jetzt plötzlich doppelt so hoch (lauter „PRs“).
 */
export function reapplyHistory(state, name, rule) {
  for (const w of state.workouts || []) {
    for (const ex of w.exercises || []) {
      if (!same(ex.name, name)) continue;
      if (rule.x2) ex.x2 = true; else delete ex.x2;
      if (rule.base > 0) ex.base = rule.base; else delete ex.base;
      const bw = rule.bw ? weightOn(state, w.date) : null; // Körpergewicht von damals
      if (bw > 0) ex.bw = bw; else delete ex.bw;
      relLoad(ex);
    }
  }
}

/** Bewegtes Gewicht (`load`) der Sätze und Dropsätze nach der Regel der gespeicherten Übung neu setzen. */
function relLoad(ex) {
  const one = (s) => { if (hasLoadRule(ex) && s.kg != null) s.load = loadOf(ex, s.kg); else delete s.load; };
  for (const s of ex.sets || []) { one(s); (s.drops || []).forEach(one); }
}

/**
 * Bis v111 bekam eine Variante im Training ×2/Grundgewicht der Hauptübung (Meldung Nutzer 4.12.: Variante hatte
 * plötzlich ein Grundgewicht). Gespeicherte Varianten einmal pro Gerät nach ihrer eigenen Übungsliste rechnen.
 */
const VAR_FIX_KEY = 'gmt-fix-varrule';
export function fixVariantRules(state) {
  try { if (localStorage.getItem(VAR_FIX_KEY)) return 0; } catch { return 0; }
  let n = 0;
  for (const w of state.workouts || []) {
    for (const ex of w.exercises || []) {
      if (!ex.variant || !ex.name) continue;
      const c = exCfg(state, ex.name);
      if (!!ex.x2 === c.x2 && (ex.base > 0 ? ex.base : null) === c.base) continue;
      if (c.x2) ex.x2 = true; else delete ex.x2;
      if (c.base) ex.base = c.base; else delete ex.base;
      relLoad(ex);
      n++;
    }
  }
  try { localStorage.setItem(VAR_FIX_KEY, '1'); } catch { /* egal */ }
  return n;
}

/** Übung überall umbenennen (Trainings, Varianten, Verlauf, laufendes Training, eigene Liste). */
export function renameExercise(state, from, to) {
  const fix = (o, f = 'name') => { if (o && same(o[f], from)) o[f] = to; };
  for (const p of state.plans || []) for (const e of p.ex || []) { fix(e); fix(e.variant); }
  for (const w of state.workouts || []) for (const ex of w.exercises || []) fix(ex);
  for (const k of ['active', 'editing']) for (const ex of state[k]?.exercises || []) { fix(ex); fix(ex.variant); }
  const e = libEntry(state, from);
  if (e) e.name = to;
}
