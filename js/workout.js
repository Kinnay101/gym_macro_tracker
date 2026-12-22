// Training: laufendes Training starten/beenden, frühere Sätze, Bestwerte (PRs), Volumen.
import { uid, today, e1rm, num, nameKey, sameName } from './util.js';
import { exCfg, loadOf, hasLoadRule, weightOn, allExercises } from './exercises.js';

// ---- Einseitige Ausführung (links/rechts) ----
// Eine Übung kann einseitig gemacht werden (Knopf „L/R“ im Training, Standard im Trainings-Editor). Dann gibt es pro Satz
// ein Gewicht und Wiederholungen links (`reps`) und rechts (`repsR`). Einseitig wird als eigene „Spur“ geführt
// (Fortschritt, Bestwerte, „Zuletzt“, Freunde) – ohne Umrechnung auf beidseitig, weil der Faktor je Übung stark schwankt.
// Seit v111 gilt einseitig pro Satz (z. B. 2 Sätze einseitig, 1 beidseitig): `set.uni` am Satz, sonst gilt `ex.uni` der
// Übung (ältere Daten, Sätze ohne eigene Angabe). Gespeichert: `ex.uni` nur, wenn alle Sätze einseitig sind; bei gemischten
// Übungen tragen die einseitigen Sätze `uni: true`. Eine gemischte Übung liefert Werte für beide Spuren.
// Dropsätze (`set.drops` = [{kg, reps, repsR?, load?}]) hängen an einem Arbeitssatz und zählen nur ins Volumen –
// nicht als Satz, nicht für 1RM, Bestwerte, PRs oder Rangliste (Wunsch Nutzer 2.12.2026).
export const UNI = '|uni';
export const trackOf = (ex) => (ex.uni ? ex.name + UNI : ex.name);
export const isUniTrack = (key) => typeof key === 'string' && key.endsWith(UNI);
export const trackBase = (key) => (isUniTrack(key) ? key.slice(0, -UNI.length) : key);
/** Vergleichsschlüssel einer Spur (Gross-/Kleinschreibung egal, siehe `nameKey`). */
export const trackKey = (key) => nameKey(trackBase(key)) + (isUniTrack(key) ? UNI : '');
/**
 * Spuren mit einheitlicher Schreibweise: `namer(spur)` liefert für „bench press“ und „Bench Press“ denselben Namen (aus
 * Übungsliste/Training, sonst die zuerst gesehene) – so lassen sich die Werte zusammenfassen und trotzdem schön anzeigen.
 */
export function trackNamer(state) {
  const names = new Map(allExercises(state).map((x) => [nameKey(x.name), x.name]));
  return (key) => {
    const base = trackBase(key);
    const k = nameKey(base);
    if (!names.has(k)) names.set(k, base.trim());
    return names.get(k) + (isUniTrack(key) ? UNI : '');
  };
}
/** Einseitig für diesen Satz? Eigene Angabe am Satz, sonst die der Übung. */
export const isUniSet = (ex, s) => (s?.uni != null ? !!s.uni : !!ex?.uni);
/** Spur eines Satzes (Übungsname, einseitig mit „|uni“). */
export const setTrack = (ex, s, name = ex.name) => (isUniSet(ex, s) ? name + UNI : name);
/** Alle Spuren einer gespeicherten Übung (beidseitig und/oder einseitig). */
export function tracksOf(ex) {
  const out = new Set((ex.sets || []).filter((s) => s.done).map((s) => setTrack(ex, s)));
  return out.size ? [...out] : [trackOf(ex)];
}
/** Einseitig-Zustand einer Satz-Liste: 'all' | 'mixed' | 'none'. */
export function uniState(ex, sets) {
  const n = sets.filter((s) => isUniSet(ex, s)).length;
  return n && n === sets.length ? 'all' : n ? 'mixed' : 'none';
}
/** Bewegtes Gewicht eines Satzes: `load` (kg pro Seite ×2 bzw. + Stange, siehe js/exercises.js), sonst kg. */
export const setLoad = (s) => s.load ?? s.kg;
/** Geschätztes 1RM eines Satzes; einseitig: die schwächere Seite. Dropsätze zählen nicht. */
export function setE1rm(s) {
  const kg = setLoad(s);
  return s.repsR != null ? Math.min(e1rm(kg, s.reps), e1rm(kg, s.repsR)) : e1rm(kg, s.reps);
}
const oneVolume = (s) => (setLoad(s) || 0) * ((s.reps || 0) + (s.repsR || 0));
/** Volumen eines Satzes (einseitig: beide Seiten zusammen), Dropsätze inklusive. */
export const setVolume = (s) => oneVolume(s) + (s.drops || []).reduce((a, d) => a + oneVolume(d), 0);
/** Satz im laufenden Training mit bewegtem Gewicht (für den PR-Vergleich). */
export const liveSet = (ex, s) => {
  const r = ruleOf(ex);
  if (!hasLoadRule(r)) return s;
  const kg = kgOrZero(r, s.kg);
  return { ...s, kg, load: loadOf(r, kg) };
};
/** Übung mit Körpergewicht: leeres kg-Feld = ohne Zusatzgewicht (0) – Wdh eintragen hakt den Satz ja schon ab. */
const kgOrZero = (r, kg) => kg ?? ('bw' in r ? 0 : null);

/**
 * kg pro Seite / Grundgewicht, die gerade gelten: Hauptübung → am Eintrag selbst (x2/base), Variante → `varRule`
 * (aus der Übungsliste der Variante). Vor 4.12. galt für die Variante fälschlich die Regel der Hauptübung.
 */
export function ruleOf(ex) {
  return ex.useVar && ex.variant ? (ex.varRule || {}) : ex;
}
/** Satz als Text: „30 kg × 10“ bzw. einseitig „30 kg × 10 L · 9 R“, Dropsätze dahinter „↘ 20 kg × 8“. */
export function setText(s, { unit = ' kg', x = ' × ' } = {}) {
  const w = s.warmup ? 'W ' : '';
  const one = (v) => (v.repsR != null ? `${num(v.kg, 2)}${unit}${x}${num(v.reps)} L · ${num(v.repsR)} R` : `${num(v.kg, 2)}${unit}${x}${num(v.reps)}`);
  return w + one(s) + (s.drops || []).map((d) => ` ↘ ${one(d)}`).join('');
}

const sortByDate = (a, b) => (a.date + (a.finishedAt || '')).localeCompare(b.date + (b.finishedAt || ''));

/** Arbeitssätze (ohne Aufwärmsätze), die abgehakt wurden; mit `uni` (true/false) nur einseitige bzw. beidseitige. */
export function workingSets(ex, uni = null) {
  return (ex.sets || []).filter((s) => {
    const u = isUniSet(ex, s);
    return s.done && !s.warmup && s.kg != null && s.reps && (!u || s.repsR) && (uni == null || u === uni);
  });
}
/** Arbeitssätze einer Spur in einer gespeicherten Übung. */
const trackSets = (ex, key) => (sameName(ex.name, trackBase(key)) ? workingSets(ex, isUniTrack(key)) : []);

/**
 * Trainings, die als „vorher“ gelten. Beim Bearbeiten eines gespeicherten Trainings (`opt.exclude` = seine ID,
 * `opt.before` = sein Datum) zählen nur andere Trainings bis zu diesem Tag – sonst wäre „Zuletzt“ das Training selbst.
 */
function earlier(state, opt = {}) {
  return state.workouts.filter((w) => w.id !== opt.exclude && (!opt.before || w.date <= opt.before));
}

/** Sätze der Übung aus dem letzten Training, in dem sie vorkam (einseitige und beidseitige Sätze getrennt). */
export function lastSetsFor(state, name, uni = false, opt = {}) {
  const ws = earlier(state, opt).sort(sortByDate).reverse();
  for (const w of ws) {
    for (const ex of w.exercises) {
      if (!sameName(ex.name, name)) continue;
      const sets = ex.sets.filter((s) => s.done && isUniSet(ex, s) === !!uni);
      if (sets.length) return { date: w.date, sets };
    }
  }
  return null;
}

/** Alle Sätze der Übung aus dem letzten Training (einseitig und beidseitig in der gemachten Reihenfolge) – für „Zuletzt“ in der Vorschau. */
export function lastSessionFor(state, name, opt = {}) {
  const ws = earlier(state, opt).sort(sortByDate).reverse();
  for (const w of ws) {
    const sets = w.exercises.filter((e) => sameName(e.name, name)).flatMap((e) => e.sets.filter((s) => s.done));
    if (sets.length) return { date: w.date, sets };
  }
  return null;
}

/** Einseitig/beidseitig der Arbeitssätze beim letzten Mal – nur wenn gemischt (dann gleiche Reihenfolge wieder). */
function lastMix(state, name, opt = {}) {
  const ws = earlier(state, opt).sort(sortByDate).reverse();
  for (const w of ws) {
    const ex = w.exercises.find((e) => sameName(e.name, name) && e.sets.some((s) => s.done && !s.warmup));
    if (!ex) continue;
    const pat = ex.sets.filter((s) => s.done && !s.warmup).map((s) => isUniSet(ex, s));
    return pat.some(Boolean) && !pat.every(Boolean) ? pat : null;
  }
  return null;
}

/** Bestes geschätztes 1RM einer Spur (Übungsname, einseitig mit „|uni“) über alle gespeicherten Trainings. */
export function bestFor(state, key, opt = {}) {
  let best = null;
  for (const w of opt.exclude ? earlier(state, { exclude: opt.exclude }) : state.workouts) {
    for (const ex of w.exercises) {
      for (const s of trackSets(ex, key)) {
        const v = setE1rm(s);
        if (!best || v > best.e1rm) best = { e1rm: v, kg: s.kg, reps: s.reps, repsR: s.repsR ?? null, date: w.date };
      }
    }
  }
  return best;
}

/** Verlauf: bestes 1RM pro Trainingstag. Einseitig zusätzlich je Seite (`l`, `r`); `e1rm` = schwächere Seite. */
export function historyFor(state, key) {
  const out = [];
  for (const w of [...state.workouts].sort(sortByDate)) {
    const sets = w.exercises.flatMap((e) => trackSets(e, key));
    if (!sets.length) continue;
    const row = { date: w.date, e1rm: Math.max(...sets.map(setE1rm)) };
    if (isUniTrack(key)) {
      row.l = Math.max(...sets.map((s) => e1rm(setLoad(s), s.reps)));
      row.r = Math.max(...sets.map((s) => e1rm(setLoad(s), s.repsR)));
    }
    out.push(row);
  }
  return out;
}

export function volume(w) {
  let v = 0;
  for (const ex of w.exercises) for (const s of workingSets(ex)) v += setVolume(s);
  return v;
}

/**
 * Sätze beim Start: so viele Arbeitssätze, wie im Trainings-Editor bei der Übung steht (`sets`, Standard 3). Gab es die
 * Übung schon, steht nur das Gewicht (kg) der Arbeitssätze vom letzten Mal drin (hatte man weniger, wird der letzte
 * wiederholt). Wiederholungen bleiben leer und werden selbst eingetragen – damit gilt der Satz als gemacht (siehe
 * views/active.js). „Zuletzt“ zeigt kg×Wdh.
 */
export const DEFAULT_SETS = 3;
/** Geplante Arbeitssätze einer Plan-Übung (1–20, sonst 3). */
export const setCount = (e) => (e?.sets >= 1 ? Math.min(20, Math.round(e.sets)) : DEFAULT_SETS);
export function prefill(state, name, uni = false, opt = {}, n = DEFAULT_SETS) {
  // Beim letzten Mal gemischt (z. B. 2 einseitig, 1 beidseitig) → gleiche Reihenfolge, sonst wie im Plan
  const mix = lastMix(state, name, opt);
  const work = { true: lastWork(state, name, true, opt), false: lastWork(state, name, false, opt) };
  const used = { true: 0, false: 0 };
  return Array.from({ length: n }, (_, i) => {
    const u = mix ? mix[Math.min(i, mix.length - 1)] : !!uni;
    const list = work[u];
    const same = list[used[u]++]; // derselbe Satz vom letzten Mal (gab es weniger, gilt das Gewicht des letzten)
    const s = same || list[list.length - 1];
    const b = blankSet(false, s?.kg ?? null, null);
    b.uni = u;
    if (u) b.repsR = null;
    // Dropsätze vom letzten Mal (nur am selben Satz): Gewicht vorbelegt, Wdh leer – ohne Wdh wird der Drop nicht gespeichert
    if (same?.drops?.length) b.drops = same.drops.map((d) => blankDrop(d.kg, u));
    return b;
  });
}
const lastWork = (state, name, uni, opt) => (lastSetsFor(state, name, uni, opt)?.sets || []).filter((s) => !s.warmup);
export function blankSet(warmup = false, kg = null, reps = null, repsR = null) {
  const s = { id: uid(), kg, reps, warmup, done: false };
  if (repsR != null) s.repsR = repsR;
  return s;
}
/** Leerer Dropsatz (Gewicht vorbelegt, Wiederholungen leer). */
export function blankDrop(kg = null, uni = false) {
  return { id: uid(), kg, reps: null, ...(uni ? { repsR: null } : {}) };
}
/** Satz auf einseitig/beidseitig umstellen (Wdh rechts dazu bzw. weg, auch bei den Dropsätzen). */
export function setUni(s, uni, kg) {
  s.uni = uni;
  if (uni) s.repsR = s.done ? (s.repsR ?? s.reps ?? null) : null;
  else delete s.repsR;
  if (!s.done && kg !== undefined) s.kg = kg;
  for (const d of s.drops || []) { if (uni) d.repsR = d.repsR ?? d.reps ?? null; else delete d.repsR; }
  return s;
}
/** Sätze für einseitig/beidseitig neu vorbelegen (Knopf „L/R“): erledigte Sätze bleiben, offene bekommen die kg vom letzten Mal. */
export function refillFor(state, name, uni, sets) {
  // kg vom letzten Mal in dieser Ausführung; gab es sie noch nie, bleibt das Feld leer (einseitig geht meist weniger)
  const work = lastWork(state, name, uni, {});
  let n = 0;
  return sets.map((s) => {
    if (s.done || s.warmup) return setUni({ ...s }, uni);
    const f = work[Math.min(n++, work.length - 1)];
    return setUni({ ...s, reps: null }, uni, f ? f.kg : null);
  });
}

/**
 * Einseitig als Standard für eine Plan-Übung: Häkchen im Trainings-Editor (`e.uni`) oder in der Übungsliste
 * („Einseitig (L/R)“ in exLib). Vor v120 galt die Übungsliste nur für im Training hinzugefügte Übungen – geplante
 * einseitige Übungen starteten beidseitig (Wunsch Nutzer 9.12.). `name` = Variante statt Hauptübung.
 */
const planUni = (state, e, name = e.name) => !!e.uni || exCfg(state, name).uni;

export function startWorkout(state, planId) {
  const plan = state.plans.find((p) => p.id === planId);
  if (!plan) return;
  state.active = {
    id: uid(),
    planId,
    date: today(),
    startedAt: new Date().toISOString(),
    note: '',
    cardio: null,
    exercises: plan.ex.map((e) => ({
      key: e.id,
      name: e.name,
      target: e.target,
      muscle: e.muscle,
      variant: e.variant,
      optional: e.optional,
      uni: planUni(state, e), // im Trainings-Editor oder in der Übungsliste als „einseitig“ vorgemerkt
      ...loadRule(state, e.name, today()),
      varRule: e.variant ? loadRule(state, e.variant.name, today()) : null,
      useVar: false,
      skipped: e.optional, // optionale Übungen sind erst mal übersprungen
      sets: prefill(state, e.name, planUni(state, e), {}, setCount(e)),
      varSets: e.variant ? prefill(state, e.variant.name, planUni(state, e, e.variant.name), {}, setCount(e)) : null,
    })),
  };
}

/**
 * kg pro Seite (×2), Grundgewicht und Körpergewicht aus der Übungsliste – nur gesetzte Felder. Körpergewicht: `bw` =
 * letzte Messung bis `date` (0 = Übung mit Körpergewicht, aber noch nie gewogen → zählt nicht, Hinweis im Training).
 */
function loadRule(state, name, date) {
  const c = exCfg(state, name);
  return { ...(c.x2 ? { x2: true } : {}), ...(c.base ? { base: c.base } : {}), ...(c.bw ? { bw: weightOn(state, date) || 0 } : {}) };
}

/** Übung im laufenden (oder bearbeiteten) Training anhängen – z. B. eine Extra-Übung, die nicht im Plan ist. */
export function extraExercise(state, name, muscle, opt = {}) {
  const c = exCfg(state, name);
  return {
    key: uid(), name, target: c.target, muscle: muscle || c.muscle || 'core', variant: null, optional: false,
    uni: c.uni, ...loadRule(state, name, opt.before || today()), useVar: false, skipped: false, extra: true,
    sets: prefill(state, name, c.uni, opt), varSets: null,
  };
}

/** Name und Sätze, die gerade gelten (Standard oder Variante). */
export function current(ex) {
  return ex.useVar && ex.variant
    ? { name: ex.variant.name, target: ex.variant.target, note: ex.variant.note, sets: ex.varSets }
    : { name: ex.name, target: ex.target, note: null, sets: ex.sets };
}

/** Training abschließen: nur gemachte Übungen und abgehakte Sätze werden gespeichert. */
/** Dauer in Minuten: aus Start/Ende (App) oder gespeichert (Uhr). */
export function workoutMinutes(w) {
  if (w.startedAt && w.finishedAt) return Math.round((new Date(w.finishedAt) - new Date(w.startedAt)) / 60000);
  return w.minutes ?? null;
}

/**
 * Laufendes Training seit mindestens 4 Std. offen → wohl vergessen zu beenden. Auf Heute/Training erscheint dann ein
 * Hinweis mit „Speichern“ (Wunsch Nutzer 8.12.: Trainings gingen verloren, weil sie nie gespeichert wurden).
 */
export const STALE_MS = 4 * 3600000;
export function isStale(a, now = Date.now()) {
  return !!a?.startedAt && now - new Date(a.startedAt).getTime() >= STALE_MS;
}

export function finishWorkout(state) {
  const a = state.active;
  if (!a) return null;
  // Erst Stunden später gespeichert → Ende = zuletzt abgehakter Satz (`lastAt`), sonst unbekannt; sonst stünde
  // eine Dauer von z. B. 20 Std. am Training
  const finishedAt = isStale(a) ? (a.lastAt || null) : new Date().toISOString();
  // Am selben Tag schon „ohne Details“ eingetragen oder von der Uhr übernommen → das echte Training ersetzt es
  state.workouts = state.workouts.filter((x) => !(x.date === a.date && !x.exercises.length && (x.quick || x.source === 'watch')));
  const exercises = collectExercises(a);
  const w = { id: a.id, planId: a.planId, date: a.date, startedAt: a.startedAt, finishedAt, note: a.note, exercises };
  state.workouts.push(w);
  if (a.cardio && a.cardio.minutes > 0 && a.cardio.minutes <= 600) { // negative/unsinnige Minuten nicht speichern
    state.cardio.push({ id: uid(), workoutId: a.id, date: a.date, type: a.cardio.type, minutes: a.cardio.minutes, km: a.cardio.km > 0 && a.cardio.km <= 300 ? a.cardio.km : null, after: true });
  }
  state.active = null;
  return w;
}

/** Gemachte Übungen mit abgehakten Sätzen aus einem laufenden bzw. bearbeiteten Training. */
function collectExercises(a) {
  return a.exercises
    .filter((ex) => !ex.skipped)
    .map((ex) => {
      const c = current(ex);
      // kg pro Seite / Grundgewicht: eingetippter Wert bleibt kg, bewegtes Gewicht steht als load daneben
      const r = ruleOf(ex);
      const rule = hasLoadRule(r);
      const done = c.sets.filter((s) => s.done);
      // Übung „einseitig“ nur, wenn alle Sätze einseitig sind; sonst tragen die einseitigen Sätze selbst `uni: true`
      const allUni = done.length > 0 && done.every((s) => isUniSet(ex, s));
      const one = (v, u) => {
        const kg = kgOrZero(r, v.kg);
        return { kg, reps: v.reps, ...(u ? { repsR: v.repsR ?? v.reps } : {}), ...(rule && kg != null ? { load: loadOf(r, kg) } : {}) };
      };
      const sets = done.map((s) => {
        const u = isUniSet(ex, s);
        const drops = s.warmup ? [] : (s.drops || []).filter((d) => d.kg != null && d.reps > 0).map((d) => one(d, u));
        const { load, ...base } = one(s, u);
        return { ...base, warmup: s.warmup, done: true, ...(load != null ? { load } : {}), ...(u && !allUni ? { uni: true } : {}), ...(drops.length ? { drops } : {}) };
      });
      return { name: c.name, muscle: ex.muscle, ...(String(c.target || '').trim() ? { target: String(c.target).trim() } : {}), variant: !!ex.useVar, ...(allUni ? { uni: true } : {}), ...(r.x2 ? { x2: true } : {}), ...(r.base > 0 ? { base: r.base } : {}), ...(r.bw > 0 ? { bw: r.bw } : {}), sets };
    })
    .filter((ex) => ex.sets.length);
}

/**
 * Gespeichertes Training im Trainings-Bildschirm bearbeiten (state.editing, nur auf diesem Gerät).
 * Gespeicherte Übungen mit ihren Sätzen (abgehakt), dazu die übrigen Übungen des Plans – bei einem Training ohne
 * Details (oder von der Uhr) wie beim Start vorbelegt, sonst als übersprungen. `back` = Seite, zu der es danach zurückgeht.
 */
export function startEdit(state, id, back = 'training') {
  const w = state.workouts.find((x) => x.id === id);
  if (!w) return false;
  const plan = state.plans.find((p) => p.id === w.planId);
  const opt = { exclude: w.id, before: w.date };
  const bare = !w.exercises.length;
  const fromPlan = (e) => ({
    key: e.id, name: e.name, target: e.target, muscle: e.muscle, variant: e.variant, optional: e.optional, uni: planUni(state, e), ...loadRule(state, e.name, w.date),
    varRule: e.variant ? loadRule(state, e.variant.name, w.date) : null, useVar: false,
    skipped: bare ? e.optional : true,
    sets: prefill(state, e.name, planUni(state, e), opt, setCount(e)),
    varSets: e.variant ? prefill(state, e.variant.name, planUni(state, e, e.variant.name), opt, setCount(e)) : null,
  });
  const saved = w.exercises.map((ex) => {
    const pe = plan?.ex.find((e) => sameName(e.name, ex.name) || (e.variant && sameName(e.variant.name, ex.name)));
    const sets = ex.sets.map(({ load, drops, ...s }) => ({
      ...s, id: uid(), done: true, uni: isUniSet(ex, s),
      ...(drops?.length ? { drops: drops.map(({ load: _l, ...d }) => ({ ...d, id: uid() })) } : {}),
    }));
    const isVar = !!pe?.variant && sameName(pe.variant.name, ex.name) && !sameName(pe.name, ex.name);
    // Regel wie gespeichert für die gemachte Übung; die jeweils andere (Haupt-/Variante) aus der Übungsliste
    const savedRule = { ...(ex.x2 ? { x2: true } : {}), ...(ex.base > 0 ? { base: ex.base } : {}), ...(ex.bw > 0 ? { bw: ex.bw } : {}) };
    return {
      key: pe?.id || uid(), name: isVar ? pe.name : ex.name, target: pe?.target || '', muscle: ex.muscle, variant: pe?.variant || null,
      optional: false, uni: !!ex.uni, ...(isVar ? loadRule(state, pe.name, w.date) : savedRule),
      varRule: isVar ? savedRule : (pe?.variant ? loadRule(state, pe.variant.name, w.date) : null), useVar: isVar, skipped: false,
      sets: isVar ? prefill(state, pe.name, !!ex.uni, opt, setCount(pe)) : sets,
      varSets: isVar ? sets : (pe?.variant ? prefill(state, pe.variant.name, !!ex.uni, opt, setCount(pe)) : null),
    };
  });
  const have = new Set(w.exercises.map((e) => nameKey(e.name)));
  const rest = (plan?.ex || []).filter((e) => !have.has(nameKey(e.name)) && !(e.variant && have.has(nameKey(e.variant.name)))).map(fromPlan);
  state.editing = { id: w.id, planId: w.planId, date: w.date, note: w.note || '', back, exercises: [...saved, ...rest], initial: null };
  state.editing.initial = JSON.stringify(state.editing.exercises);
  return true;
}

/** Bearbeitetes Training übernehmen: Übungen ersetzen (nur abgehakte Sätze), Notiz übernehmen. */
export function finishEdit(state) {
  const e = state.editing;
  if (!e) return null;
  const w = state.workouts.find((x) => x.id === e.id);
  if (w) {
    w.exercises = collectExercises(e);
    w.note = e.note;
    if (w.exercises.length) delete w.quick;
  }
  state.editing = null;
  return w;
}

/** Sätze pro Muskelgruppe in einem Zeitraum (nur Arbeitssätze). */
export function setsPerMuscle(state, fromKey, toKey) {
  const out = {};
  for (const w of state.workouts) {
    if (w.date < fromKey || w.date > toKey) continue;
    for (const ex of w.exercises) out[ex.muscle] = (out[ex.muscle] || 0) + workingSets(ex).length;
  }
  return out;
}

// ---- Sätze pro Muskel und Ziel (z. B. Brust → „obere Brust“) ----
// Ergebnis: { [muskel]: { n, t: Map(ziel klein → { label, n }) } }; Übungen ohne Ziel stehen unter '' („ohne Ziel“).
function addSets(out, muscle, target, n) {
  if (!muscle || !n) return;
  const m = (out[muscle] ||= { n: 0, t: new Map() });
  m.n += n;
  const label = String(target || '').trim();
  const k = label.toLowerCase();
  const x = m.t.get(k) || { label, n: 0 };
  x.n += n;
  m.t.set(k, x);
}

/** Ziel je Übungsname (`nameKey`): aus den aktuellen (nicht archivierten) Trainings, auch Varianten, sonst aus der Übungsliste. */
function targetIndex(state) {
  const m = new Map();
  const add = (name, target) => {
    const k = nameKey(name);
    if (k && String(target || '').trim() && !m.has(k)) m.set(k, String(target).trim());
  };
  for (const p of state.plans || []) if (!p.archived) for (const e of p.ex || []) { add(e.name, e.target); add(e.variant?.name, e.variant?.target); }
  for (const e of state.exLib || []) add(e.name, e.target);
  return m;
}

/** Gemachte Arbeitssätze pro Muskel und Ziel zwischen zwei Tagen (Ziel: am Training gespeichert, sonst aus Plan/Übungsliste). */
export function setsByTarget(state, fromKey, toKey) {
  const idx = targetIndex(state);
  const out = {};
  for (const w of state.workouts) {
    if (w.date < fromKey || w.date > toKey) continue;
    // aktuelles Ziel aus Plan/Übungsliste zuerst (umbenannte Ziele zählen zusammen), sonst das beim Training gespeicherte
    for (const ex of w.exercises) addSets(out, ex.muscle, idx.get(nameKey(ex.name)) || ex.target || '', workingSets(ex).length);
  }
  return out;
}

/** Geplante Arbeitssätze pro Muskel und Ziel für einen Durchgang des Splits (ohne optionale Übungen). */
export function splitSets(state, split) {
  const plans = new Map((state.plans || []).map((p) => [p.id, p]));
  const out = {};
  for (const d of split?.days || []) {
    if (d.kind !== 'train') continue;
    for (const e of plans.get(d.planId)?.ex || []) if (!e.optional) addSets(out, e.muscle, e.target, setCount(e));
  }
  return out;
}
