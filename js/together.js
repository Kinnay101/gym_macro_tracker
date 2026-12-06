// Gemeinsame Trainings (Wunsch Nutzer 6.12.): Freunde teilen ihre geplanten Trainingstage, und jeder legt für sich fest,
// welche Trainings der anderen zu seinen passen – die Namen sind fast nie gleich („Push 2“ ↔ „Push A“).
// Nichts wird automatisch erkannt (Wunsch Nutzer 6.12.). Verknüpft wird über die ID der Trainings, Umbenennen ändert
// also nichts. Festgelegtes steht im Profil: profile.together[Freund-ID][eigene Plan-ID] = [ihre IDs].
import { today, addDays } from './util.js';
import { dayPlan, planMuscles, planShort, activeSplit, MUSCLES } from './plan.js';

export const DAYS_SHARED = 21; // 3 Wochen: wer die App ein paar Tage nicht öffnet, zeigt trotzdem noch 2 Wochen

const info = (p) => ({ id: p.id, n: String(p.name || '').slice(0, 40), s: planShort(p).slice(0, 5), m: planMuscles(p).filter((m) => MUSCLES.includes(m)) });

/** Eigene Trainings des aktuellen Splits in der Reihenfolge des Splits → [{ id, n, s, m }]. */
export function myPlans(state) {
  const byId = new Map((state.plans || []).map((p) => [p.id, p]));
  const out = new Map();
  for (const d of activeSplit(state)?.days || []) if (d.kind === 'train' && byId.has(d.planId) && !out.has(d.planId)) out.set(d.planId, info(byId.get(d.planId)));
  return [...out.values()];
}

/** Mein Training an einem Tag: gespeichertes Training (falls schon gemacht), sonst der Plan. */
export function myDay(state, d) {
  const w = (state.workouts || []).find((x) => x.date === d && x.planId);
  const id = w ? w.planId : (() => { const p = dayPlan(state, d); return p.kind === 'train' ? p.planId : null; })();
  const p = id && (state.plans || []).find((x) => x.id === id);
  return p ? info(p) : null;
}

/** Was Freunde vom Plan sehen: Trainings (Name, Kürzel, Muskelgruppen) und Trainingstage ab heute – keine Übungen. */
export function planShare(state, now = today()) {
  if (!state.training) return null;
  const plans = new Map(myPlans(state).map((p) => [p.id, p]));
  const days = [];
  for (let i = 0; i < DAYS_SHARED; i++) {
    const d = addDays(now, i);
    const p = myDay(state, d);
    if (!p) continue;
    if (!plans.has(p.id)) plans.set(p.id, p);
    days.push({ d, id: p.id });
  }
  return { from: now, plans: [...plans.values()].slice(0, 20), days };
}

/** Geteilten Plan anderer prüfen (Fremddaten): nur bekannte Felder, sonst null. */
export function cleanPlan(p) {
  const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
  const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  if (!p || typeof p !== 'object' || !isDate(p.from) || !Array.isArray(p.plans) || !Array.isArray(p.days)) return null;
  const plans = p.plans.slice(0, 30).filter((x) => x && typeof x.id === 'string' && x.id && x.id.length <= 60)
    .map((x) => ({ id: x.id, n: str(x.n, 40) || '?', s: str(x.s, 5), m: (Array.isArray(x.m) ? x.m : []).filter((m) => MUSCLES.includes(m)) }));
  const ids = new Set(plans.map((x) => x.id));
  const days = p.days.slice(0, 40).filter((x) => x && isDate(x.d) && ids.has(x.id)).map((x) => ({ d: x.d, id: x.id }));
  return { from: p.from, plans, days };
}

/** IDs ihrer Trainings, die als gleich wie mein Training gelten (nur selbst festgelegte, kein Vorschlag – Wunsch Nutzer 6.12.). */
export function linkedIds(links, uid, myId) {
  const x = links?.[uid]?.[myId];
  return Array.isArray(x) ? x : [];
}

/** Ihr Training an einem Tag (aus dem geteilten Plan) oder null. */
export function theirDay(plan, d) {
  const x = plan?.days.find((y) => y.d === d);
  return x ? plan.plans.find((p) => p.id === x.id) || null : null;
}
