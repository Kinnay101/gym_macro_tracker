// Aktives Training: Sätze eintragen (Wiederholungen eingeben = Satz gemacht), Varianten tauschen, überspringen,
// Übungen verschieben (nur für dieses Training), Aufwärmsätze, PRs, Cardio anhängen
import { esc, num, icon, I, parseNum, e1rm } from '../util.js';
import { t, targetText, shortDate } from '../i18n.js';
import { current, blankSet, blankDrop, lastSetsFor, bestFor, finishWorkout, finishEdit, workingSets, setE1rm, refillFor, UNI, liveSet, ruleOf, extraExercise, isUniSet, uniState, setUni } from '../workout.js';
import { sheetHead, seg } from '../ui.js';
import { CARDIO_TYPES } from './training.js';
import * as exLib from './exLib.js';
import * as sync from '../sync.js';

export const immersive = true; // ohne untere Navigation

let timer = null;
let menu = null; // { ex, set } für das Satz-Menü
// Derselbe Bildschirm bearbeitet auch gespeicherte Trainings (#/active?edit=1 → state.editing statt state.active)
let mode = 'live';
const KEY = () => (mode === 'edit' ? 'editing' : 'active');
const sess = (state) => state[KEY()];
/** Vergleichswerte („Zuletzt“, Bestwert): beim Bearbeiten ohne das Training selbst und nur bis zu seinem Datum. */
const histOpt = (state) => (mode === 'edit' && state.editing ? { exclude: state.editing.id, before: state.editing.date } : {});

export function render(state, params) {
  mode = params?.edit ? 'edit' : 'live';
  const a = sess(state);
  if (a && mode === 'edit') return renderEdit(state, a);
  if (!a) {
    return `<header class="head"><div class="row"><a class="icon-btn" href="#/training" aria-label="${esc(t('common.back'))}">${icon(I.back)}</a><h1>${esc(t('active.none'))}</h1></div></header>
      <a class="btn primary" href="#/training">${esc(t('nav.training'))}</a>`;
  }
  const plan = state.plans.find((p) => p.id === a.planId);
  return `
    <header class="head"><div class="row grow"><a class="icon-btn" href="#/training" aria-label="${esc(t('common.back'))}">${icon(I.back)}</a>
      <div class="grow"><div class="tiny muted timer" id="timer">${elapsed(a.startedAt)}</div><h1 class="ellipsis" style="font-size:1.412rem">${esc(plan?.name || '')}</h1></div></div>
      <button class="btn primary" data-act="finish">${esc(t('active.finish'))}</button></header>
    ${a.exercises.map((ex, i) => exCard(state, ex, i, a.exercises.length)).join('')}
    ${a.cardio ? `${cardioCard(a)}<button class="btn ghost" data-act="add-ex">${icon(I.plus)} ${esc(t('active.addEx'))}</button>`
      : `<div class="grid2"><button class="btn ghost" data-act="add-ex">${icon(I.plus)} ${esc(t('active.addEx'))}</button>${cardioCard(a)}</div>`}
    <label class="field">${esc(t('active.note'))}<textarea class="input" style="min-height:70px;padding:10px 12px" data-in="note">${esc(a.note || '')}</textarea></label>
    <button class="btn primary block" data-act="finish">${esc(t('active.finish'))}</button>
  `;
}

// Bearbeiten: kein Timer und kein Cardio, oben Datum; Speichern übernimmt alles direkt (ohne Zusammenfassung)
function renderEdit(state, a) {
  const plan = state.plans.find((p) => p.id === a.planId);
  return `
    <header class="head"><div class="row grow"><button class="icon-btn" data-act="edit-cancel" aria-label="${esc(t('common.cancel'))}">${icon(I.back)}</button>
      <div class="grow"><div class="tiny muted">${esc(t('wedit.open'))} · ${esc(shortDate(a.date))}</div><h1 class="ellipsis" style="font-size:1.412rem">${esc(plan?.name || t('training.workout'))}</h1></div></div>
      <button class="btn primary" data-act="edit-save">${esc(t('common.save'))}</button></header>
    <div class="tiny muted">${esc(t('wedit.liveHint'))}</div>
    ${a.exercises.map((ex, i) => exCard(state, ex, i, a.exercises.length)).join('')}
    <button class="btn ghost" data-act="add-ex">${icon(I.plus)} ${esc(t('active.addEx'))}</button>
    <label class="field">${esc(t('active.note'))}<textarea class="input" style="min-height:70px;padding:10px 12px" data-in="note">${esc(a.note || '')}</textarea></label>
    <button class="btn primary block" data-act="edit-save">${esc(t('common.save'))}</button>
  `;
}

function elapsed(iso) {
  const s = Math.max(0, Math.floor((Date.now() - new Date(iso)) / 1000));
  const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const sec = s % 60;
  const p = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(sec)}` : `${p(m)}:${p(sec)}`;
}

// ↑/↓: Reihenfolge nur für dieses Training (z. B. Maschine besetzt); gespeichert wird, wie es gemacht wurde
function moveBtns(i, count) {
  return `<div class="row" style="gap:2px">
    <button class="icon-btn sm" data-act="ex-move" data-ex="${i}" data-v="-1" ${i === 0 ? 'disabled' : ''} aria-label="${esc(t('active.moveUp'))}">${icon(I.up)}</button>
    <button class="icon-btn sm" data-act="ex-move" data-ex="${i}" data-v="1" ${i === count - 1 ? 'disabled' : ''} aria-label="${esc(t('active.moveDown'))}">${icon(I.down)}</button></div>`;
}

/** Eingabefelder kg + Wdh (einseitig L und R) eines Satzes oder Dropsatzes; beidseitig in einer L/R-Tabelle über beide Spalten. */
function setInputs(i, s, { uni, wide, ex, drop = null }) {
  const ids = `data-ex="${i}" data-set="${esc(s.id)}"${drop ? ` data-drop="${esc(drop.id)}"` : ''}`;
  const v = drop || s;
  const f = (name) => (drop ? 'd' + name : name);
  const r = ruleOf(ex);
  const x2 = !!r.x2;
  // Körpergewicht: eingetragen wird nur das Zusatzgewicht → Feld „+kg“
  const kgPh = !drop && x2 ? t('ex.kgSide') : 'bw' in r ? '+kg' : 'kg';
  return `<input class="input num" inputmode="decimal" enterkeyhint="next" data-in="${f('kg')}" ${ids} value="${v.kg ?? ''}" placeholder="${esc(kgPh)}" aria-label="${esc(drop ? t('active.dropKg') : x2 ? t('ex.x2Toggle') : 'kg')}">
    ${uni
    ? `<input class="input num" inputmode="numeric" enterkeyhint="next" data-in="${f('reps')}" ${ids} value="${v.reps ?? ''}" placeholder="${esc(drop ? 'L' : s.ph?.reps ?? 'L')}" aria-label="${esc(t('active.repsLeft'))}">
    <input class="input num" inputmode="numeric" enterkeyhint="next" data-in="${f('repsR')}" ${ids} value="${v.repsR ?? ''}" placeholder="${esc(drop ? 'R' : s.ph?.repsR ?? 'R')}" aria-label="${esc(t('active.repsRight'))}">`
    : `<input class="input num${wide ? ' span2' : ''}" inputmode="numeric" enterkeyhint="next" data-in="${f('reps')}" ${ids} value="${v.reps ?? ''}" placeholder="${esc(drop ? t('active.reps') : s.ph?.reps ?? t('active.reps'))}" aria-label="${esc(t('active.reps'))}">`}`;
}

function exCard(state, ex, i, count) {
  const c = current(ex);
  const mixState = uniState(ex, c.sets); // 'all' | 'mixed' | 'none'
  const wide = mixState !== 'none'; // Tabelle mit Spalten L und R
  if (ex.skipped) {
    return `<section class="card tight ex-card skipped"><div class="row between"><div class="grow"><h3 class="ellipsis">${esc(c.name)}</h3><div class="meta small muted">${esc(ex.optional ? t('training.optional') : t('active.skipped'))}</div></div>
      ${moveBtns(i, count)}<button class="btn sm" data-act="skip" data-ex="${i}">${esc(t('active.doIt'))}</button></div></section>`;
  }
  // „Zuletzt“ und Bestwert getrennt nach einseitig/beidseitig (jeder Satz vergleicht mit seiner Ausführung)
  const memo = {};
  const forType = (u) => (memo[u] ||= {
    last: (lastSetsFor(state, c.name, u, histOpt(state))?.sets || []),
    best: bestFor(state, u ? c.name + UNI : c.name, histOpt(state)),
  });
  const workNo = { true: 0, false: 0 };
  let no = 0;
  const rows = c.sets.map((s) => {
    const uni = isUniSet(ex, s);
    const { last, best } = forType(uni);
    const label = s.warmup ? 'W' : String(++no);
    const prevSet = s.warmup ? last.filter((x) => x.warmup)[0] : last.filter((x) => !x.warmup)[workNo[uni]++];
    const isPr = s.done && !s.warmup && best && s.reps && (!uni || s.repsR) && setE1rm(liveSet(ex, s)) > best.e1rm;
    const prevTxt = prevSet ? (prevSet.repsR != null ? `${num(prevSet.kg, 2)}×${num(prevSet.reps)}/${num(prevSet.repsR)}` : `${num(prevSet.kg, 2)}×${num(prevSet.reps)}`) : '–';
    const tag = mixState === 'mixed' && uni ? `<i class="no-tag">L/R</i>` : '';
    const drops = (s.drops || []).map((d) => `<div class="set-row drop ${wide ? 'uni' : ''}">
      <span class="drop-mark" aria-hidden="true">↘</span><span class="prev">${esc(t('active.drop'))}</span>
      ${setInputs(i, s, { uni, wide, ex, drop: d })}
      <button class="icon-btn sm drop-x" data-act="drop-remove" data-ex="${i}" data-set="${esc(s.id)}" data-drop="${esc(d.id)}" aria-label="${esc(t('active.dropRemove'))}">${icon(I.x)}</button></div>`).join('');
    return `<div class="set-row ${wide ? 'uni' : ''} ${s.done ? 'done' : ''}">
      <button class="no ${s.warmup ? 'w' : ''}" data-act="set-menu" data-ex="${i}" data-set="${esc(s.id)}" aria-label="${esc(t('active.setMenu'))}">${label}${tag}</button>
      <span class="prev">${prevTxt}${isPr ? ' <span class="tag pr">PR</span>' : ''}</span>
      ${setInputs(i, s, { uni, wide, ex })}
      <button class="check" data-act="check" data-ex="${i}" data-set="${esc(s.id)}" aria-pressed="${!!s.done}" aria-label="${esc(t('active.check'))}">${icon(I.check)}</button></div>${drops}`;
  }).join('');
  const best = forType(mixState === 'all')?.best;
  const rule = ruleOf(ex); // Variante: eigene Einstellungen, nicht die der Hauptübung
  return `<section class="card tight ex-card">
    <div class="row between" style="align-items:flex-start"><div class="grow"><h3>${esc(c.name)}</h3>
      <div class="meta small muted">${ex.useVar && ex.variant ? `<span class="tag accent">${esc(t('training.variant'))}</span> ` : ''}${mixState === 'all' ? `<span class="tag accent">${esc(t('active.uniShort'))}</span> ` : mixState === 'mixed' ? `<span class="tag accent">${esc(t('active.uniMixed'))}</span> ` : ''}${ex.extra ? `<span class="tag">${esc(t('active.extra'))}</span> ` : ''}${c.target ? `${esc(targetText(c.target))} · ` : ''}${esc(t('m.' + ex.muscle))}${c.note ? ` · ${esc(c.note)}` : ''}</div>
      <div class="row" style="gap:6px;margin-top:4px;flex-wrap:wrap">
        <button class="mini-pill" data-act="x2" data-ex="${i}" aria-pressed="${!!rule.x2}" title="${esc(t('ex.x2Toggle'))}">${esc(rule.x2 ? t('ex.x2Tag') : '×2')}</button>
        ${'bw' in rule ? `<span class="tag ${rule.bw > 0 ? 'accent' : ''}" style="align-self:center">${esc(rule.bw > 0 ? t('active.bwTag', { kg: num(rule.bw, 1) }) : t('active.bwMissing'))}</span>` : ''}
        ${rule.base > 0 || rule.baseStd > 0 ? `<button class="mini-pill" data-act="base-open" data-ex="${i}" aria-pressed="${rule.baseStd != null && (rule.base || 0) !== rule.baseStd}" title="${esc(t('active.baseTitle'))}">${esc(t('ex.baseTag', { kg: num(rule.base || 0, 2) }))}</button>` : ''}</div>
      <div class="tiny muted" style="margin-top:2px">${best ? esc(t('active.best', { v: num(best.e1rm, 1) })) : esc(t('active.firstTime'))}</div></div>
      <div class="row" style="gap:6px">
        ${ex.variant ? `<button class="icon-btn" data-act="swap" data-ex="${i}" aria-label="${esc(t('active.swap', { name: ex.useVar ? ex.name : ex.variant.name }))}" title="${esc(ex.useVar ? ex.name : ex.variant.name)}">${icon(I.swap)}</button>` : ''}
        ${moveBtns(i, count)}
        <button class="icon-btn" data-act="skip" data-ex="${i}" aria-label="${esc(t('active.skip'))}" title="${esc(t('active.skip'))}">${icon(I.x)}</button>
      </div></div>
    <div class="set-head ${wide ? 'uni' : ''}"><span>${esc(t('active.set'))}</span><span style="text-align:center">${esc(t('active.last'))}</span><span style="text-align:center">kg</span>${wide
      ? `<span style="text-align:center">${esc(t('active.repsLeftShort'))}</span><span style="text-align:center">${esc(t('active.repsRightShort'))}</span>`
      : `<span style="text-align:center">${esc(t('active.reps'))}</span>`}<span class="uni-cell"><button class="uni-pill" data-act="uni" data-ex="${i}" aria-pressed="${mixState === 'all' ? 'true' : mixState === 'mixed' ? 'mixed' : 'false'}" aria-label="${esc(t('active.uni'))}" title="${esc(t('active.uni'))}">L/R</button></span></div>
    ${rows}
    <div class="grid2"><button class="btn sm ghost" data-act="add-warmup" data-ex="${i}">${icon(I.plus)} ${esc(t('active.addWarmup'))}</button><button class="btn sm ghost" data-act="add-set" data-ex="${i}">${icon(I.plus)} ${esc(t('active.addSet'))}</button></div>
  </section>`;
}

function cardioCard(a) {
  if (!a.cardio) return `<button class="btn ghost" data-act="cardio-on">${icon(I.run)} ${esc(t('active.addCardio'))}</button>`;
  const c = a.cardio;
  return `<section class="card tight"><div class="row between"><h3>${esc(t('active.cardioAfter'))}</h3><button class="link" data-act="cardio-off">${esc(t('common.remove'))}</button></div>
    <div class="chips">${CARDIO_TYPES.slice(0, 6).map((k) => `<button class="chip" data-act="cardio-type" data-v="${k}" aria-pressed="${c.type === k}">${esc(t('cardio.' + k))}</button>`).join('')}</div>
    <div class="grid2"><label class="field">${esc(t('cardio.minutes'))}<input class="input" inputmode="numeric" data-in="cardio-min" value="${c.minutes ?? ''}"></label>
    <label class="field">${esc(t('cardio.km'))}<input class="input" inputmode="decimal" data-in="cardio-km" value="${c.km ?? ''}"></label></div></section>`;
}

function menuSheet(state) {
  if (!menu || !sess(state)) return null;
  const ex = sess(state).exercises[menu.ex];
  const s = current(ex).sets.find((x) => x.id === menu.set);
  if (!s) return null;
  const uni = isUniSet(ex, s);
  return `${sheetHead(t('active.setMenu'))}
    ${seg('set-uni', [['0', t('active.bilateral')], ['1', t('active.unilateral')]], uni ? '1' : '0')}
    <div class="tiny muted">${esc(t('active.setUniHint'))}</div>
    ${s.warmup ? '' : `<button class="btn block" data-act="drop-add">${icon(I.plus)} ${esc(t('active.dropAdd'))}</button>
    <div class="tiny muted">${esc(t('active.dropHint'))}</div>`}
    <button class="btn block" data-act="toggle-warmup">${esc(s.warmup ? t('active.makeWork') : t('active.makeWarmup'))}</button>
    <div class="tiny muted">${esc(t('active.warmupHint'))}</div>
    <button class="btn block danger" data-act="remove-set">${icon(I.trash)} ${esc(t('active.removeSet'))}</button>`;
}

// Grundgewicht nur für dieses Training ändern (Wunsch Nutzer 5.12.: z. B. ausnahmsweise kleine statt grosse EZ-Stange).
// `baseStd` merkt sich den Wert aus der Übungsliste, damit man zurück kann.
let baseFor = null; // Index der Übung
const BASE_PRESETS = [['bar', 20], ['ezBig', 14], ['ezSmall', 7]];
/** Regel-Objekt, das geändert wird: Hauptübung selbst oder `varRule` der Variante. */
const ruleTarget = (ex) => (ex.useVar && ex.variant ? (ex.varRule ||= {}) : ex);

function baseSheet(state) {
  const ex = sess(state)?.exercises[baseFor];
  if (!ex) return null;
  const r = ruleOf(ex);
  const cur = r.base > 0 ? r.base : 0;
  const std = r.baseStd ?? cur;
  const chips = BASE_PRESETS.map(([k, v]) => [v, t('active.base.' + k, { kg: num(v) })]);
  if (std > 0 && !BASE_PRESETS.some(([, v]) => v === std)) chips.unshift([std, t('active.base.std', { kg: num(std, 2) })]);
  return `${sheetHead(t('active.baseTitle'))}
    <div class="tiny muted">${esc(t('active.baseHint', { kg: num(std, 2) }))}</div>
    <div class="chips">${chips.map(([v, label]) => `<button class="chip" data-act="base-set" data-v="${v}" aria-pressed="${cur === v}">${esc(label)}</button>`).join('')}</div>
    <label class="field">${esc(t('active.base.other'))}<input class="input" id="base-kg" inputmode="decimal" value="${cur ? num(cur, 2) : ''}" placeholder="0"></label>
    <button class="btn primary block" data-act="base-set">${esc(t('common.save'))}</button>`;
}

function finishSheet(state) {
  const a = state.active;
  if (!a) return null;
  const done = a.exercises.filter((e) => !e.skipped).reduce((n, e) => n + current(e).sets.filter((s) => s.done && !s.warmup).length, 0);
  const open = a.exercises.filter((e) => !e.skipped).reduce((n, e) => n + current(e).sets.filter((s) => !s.done).length, 0);
  return `${sheetHead(t('active.finishTitle'))}
    <div class="small">${esc(t('active.finishSummary', { done, open, sets: t(done === 1 ? 'active.setsWord1' : 'active.setsWordN') }))}</div>
    ${open ? `<div class="tiny muted">${esc(t('active.openNotSaved'))}</div>` : ''}
    <button class="btn primary block" data-act="save" ${done ? '' : 'disabled'}>${esc(t('active.save'))}</button>
    <button class="btn block danger" data-act="discard">${esc(t('active.discard'))}</button>`;
}

// Hilfen zum Ändern des laufenden Trainings
function withEx(ctx, i, fn, opts) {
  ctx.update((s) => { const ex = s[KEY()]?.exercises[i]; if (ex) fn(ex, s); }, opts);
}
function setsOf(ex) { return ex.useVar && ex.variant ? ex.varSets : ex.sets; }
/** Zeit des zuletzt abgehakten Satzes – Ende des Trainings, falls es erst Stunden später gespeichert wird (isStale). */
function touch(st) { if (mode === 'live' && st.active) st.active.lastAt = new Date().toISOString(); }

// „Weiter“ auf der Ziffern-Tastatur: ins nächste Satz-Feld springen (kg → Wdh → nächster Satz)
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || !e.target.matches?.('.set-row input')) return;
  const all = [...document.querySelectorAll('#view .set-row input')];
  const next = all[all.indexOf(e.target) + 1];
  e.preventDefault();
  if (next) { next.focus(); next.select?.(); } else e.target.blur();
});

// #/active?finish=1 (Knopf „Speichern“ im Hinweis „Training läuft noch“): Fenster „Training beenden?“ einmal öffnen
let finishShown = false;
export function enter() { finishShown = false; }

export function mounted(view, ctx) {
  clearInterval(timer);
  if (mode === 'edit') return;
  if (ctx?.params?.finish && !finishShown && ctx.state.active) { finishShown = true; ctx.openSheet(finishSheet); }
  timer = setInterval(() => {
    const el = document.getElementById('timer');
    const a = window.__gmt?.store.get().active;
    if (!el || !a) { clearInterval(timer); return; }
    el.textContent = elapsed(a.startedAt);
  }, 1000);
}

/** Vorgeschlagene Wdh als Platzhalter am Satz (ph), nicht als Wert. */
function withHint(s, reps, repsR) {
  if (reps != null || repsR != null) s.ph = { ...(reps != null ? { reps } : {}), ...(repsR != null ? { repsR } : {}) };
  if (repsR !== null && repsR !== undefined) s.repsR = null;
  return s;
}

export const actions = {
  check(el, ctx) {
    let blocked = false;
    withEx(ctx, +el.dataset.ex, (ex, st) => {
      const s = setsOf(ex).find((x) => x.id === el.dataset.set);
      if (!s) return;
      // Abhaken ohne eingetippte Werte = „gleich wie letztes Mal“: leere Felder mit dem Satz vom letzten Mal füllen
      const uni = isUniSet(ex, s);
      if (!s.done && (s.kg == null || !s.reps || (uni && !s.repsR))) {
        const row = el.closest('.set-row');
        const kg = parseNum(row.querySelector('[data-in="kg"]').value);
        const reps = parseNum(row.querySelector('[data-in="reps"]').value);
        const prev = prevSetFor(ctx.state, ex, s);
        s.kg = kg ?? s.kg ?? prev?.kg ?? ('bw' in ruleOf(ex) ? 0 : null); // Körpergewicht: leer = ohne Zusatzgewicht
        // Vorschlag als Platzhalter (+ Satz / + Aufwärmsatz) gilt beim Abhaken wie eingetippt
        s.reps = reps ?? s.reps ?? s.ph?.reps ?? prev?.reps ?? null;
        if (uni) {
          const repsR = parseNum(row.querySelector('[data-in="repsR"]')?.value);
          s.repsR = repsR ?? s.repsR ?? s.ph?.repsR ?? prev?.repsR ?? prev?.reps ?? null;
        }
      }
      // Ohne Wiederholungen (und ohne Vorwert) wäre der Satz leer → nicht abhaken, Feld zum Eintragen öffnen (K10)
      if (!s.done && (!s.reps || (uni && !s.repsR))) { blocked = true; return; }
      s.done = !s.done;
      if (s.done) touch(st);
    });
    if (blocked) {
      // Seite wurde neu gezeichnet → Feld im neuen Inhalt suchen (leeres Wdh-Feld zuerst)
      const q = (f) => document.querySelector(`#view [data-in="${f}"][data-set="${el.dataset.set}"]`);
      const reps = q('reps'); const repsR = q('repsR');
      ((reps && !reps.value) || !repsR ? reps : repsR)?.focus();
      ctx.toast(t('active.needReps'));
    }
  },
  'ex-move'(el, ctx) {
    const i = +el.dataset.ex; const j = i + Number(el.dataset.v);
    ctx.update((s) => {
      const list = s[KEY()]?.exercises;
      if (!list || j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
    });
  },
  swap(el, ctx) { withEx(ctx, +el.dataset.ex, (ex) => { ex.useVar = !ex.useVar; }); },
  // Einseitig an/aus für alle Sätze (gemischt → alle einseitig): offene Sätze bekommen die kg vom letzten Mal in dieser
  // Ausführung, erledigte bleiben
  uni(el, ctx) {
    withEx(ctx, +el.dataset.ex, (ex, s) => {
      ex.uni = uniState(ex, current(ex).sets) !== 'all';
      ex.sets = refillFor(s, ex.name, ex.uni, ex.sets);
      if (ex.variant && ex.varSets) ex.varSets = refillFor(s, ex.variant.name, ex.uni, ex.varSets);
    });
  },
  // Satz-Menü: nur dieser Satz einseitig/beidseitig (z. B. 2 Sätze einseitig, dann 1 beidseitig)
  'set-uni'(el, ctx) {
    const uni = el.dataset.v === '1';
    withEx(ctx, menu.ex, (ex, st) => {
      const sets = setsOf(ex);
      const s = sets.find((x) => x.id === menu.set);
      if (!s || isUniSet(ex, s) === uni) return;
      // offener Satz: kg vom letzten Mal in dieser Ausführung (n-ter Satz dieser Art), sonst bleibt das Gewicht
      const c = current(ex);
      const last = (lastSetsFor(st, c.name, uni, histOpt(st))?.sets || []).filter((x) => !x.warmup === !s.warmup);
      const n = sets.filter((x) => x !== s && !x.warmup === !s.warmup && isUniSet(ex, x) === uni && sets.indexOf(x) < sets.indexOf(s)).length;
      const prev = last[n] || last[last.length - 1];
      setUni(s, uni, prev ? prev.kg : undefined);
      if (!s.done) s.reps = null;
      delete s.ph;
    });
    ctx.closeSheet();
  },
  // Dropsatz an einen Arbeitssatz hängen: Gewicht ≈ 80 % (auf 2.5 kg gerundet) als Vorschlag, Wdh leer
  'drop-add'(el, ctx) {
    let id = null;
    withEx(ctx, menu.ex, (ex) => {
      const s = setsOf(ex).find((x) => x.id === menu.set);
      if (!s) return;
      const base = (s.drops || []).at(-1)?.kg ?? s.kg;
      const d = blankDrop(base > 0 ? Math.max(0, Math.round((base * 0.8) / 2.5) * 2.5) : null, isUniSet(ex, s));
      (s.drops ||= []).push(d);
      id = d.id;
    });
    ctx.closeSheet();
    setTimeout(() => document.querySelector(`#view [data-drop="${id}"][data-in="dreps"]`)?.focus(), 60);
  },
  'drop-remove'(el, ctx) {
    withEx(ctx, +el.dataset.ex, (ex) => {
      const s = setsOf(ex).find((x) => x.id === el.dataset.set);
      if (!s?.drops) return;
      s.drops = s.drops.filter((d) => d.id !== el.dataset.drop);
      if (!s.drops.length) delete s.drops;
    });
  },
  // Extra-Übung (im Training hinzugefügt): ✕ nimmt sie ganz weg, Plan-Übungen werden übersprungen
  skip(el, ctx) {
    const i = +el.dataset.ex;
    const ex = sess(ctx.state)?.exercises[i];
    if (ex?.extra && !current(ex).sets.some((s) => s.done)) { ctx.update((s) => { s[KEY()].exercises.splice(i, 1); }); return; }
    withEx(ctx, i, (x) => { x.skipped = !x.skipped; });
  },
  // Gewicht pro Seite (×2) für diese Übung in diesem Training an/aus – z. B. Kabelzug mal mit einer, mal mit zwei Rollen
  x2(el, ctx) {
    withEx(ctx, +el.dataset.ex, (ex) => {
      const r = ruleTarget(ex); // Variante hat eigene Einstellungen
      if (r.x2) delete r.x2; else r.x2 = true;
    });
  },
  'base-open'(el, ctx) { baseFor = +el.dataset.ex; ctx.openSheet(baseSheet); },
  // Chip (data-v) oder Feld „Anderes Gewicht“ → gilt nur für dieses Training
  'base-set'(el, ctx) {
    const v = el.dataset.v != null ? Number(el.dataset.v) : parseNum(document.getElementById('base-kg')?.value);
    if (v != null && (v < 0 || v > 100)) { ctx.toast(t('active.base.err')); return; }
    withEx(ctx, baseFor, (ex) => {
      const r = ruleTarget(ex);
      if (r.baseStd == null) r.baseStd = r.base > 0 ? r.base : 0;
      if (v > 0) r.base = v; else delete r.base;
    });
    ctx.closeSheet();
  },
  'add-ex'(el, ctx) {
    const editing = mode === 'edit';
    exLib.openPicker(ctx, (name, muscle) => {
      const st = ctx.state;
      const opt = editing && st.editing ? { exclude: st.editing.id, before: st.editing.date } : {};
      ctx.update((s) => { s[editing ? 'editing' : 'active']?.exercises.push(extraExercise(s, name, muscle, opt)); });
      ctx.toast(t('ex.added', { name }));
      setTimeout(() => document.querySelector('#view .ex-card:last-of-type')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 50);
    });
  },
  ...exLib.actions,
  'add-set'(el, ctx) {
    withEx(ctx, +el.dataset.ex, (ex) => {
      const sets = setsOf(ex);
      const lastWork = [...sets].reverse().find((s) => !s.warmup);
      // gleiche Ausführung wie der letzte Arbeitssatz (einseitig/beidseitig)
      const uni = lastWork ? isUniSet(ex, lastWork) : !!ex.uni;
      // Wdh nur als Platzhalter vorschlagen: eingetragene Wdh sähen aus wie ein gemachter Satz
      sets.push(withHint({ ...blankSet(false, lastWork?.kg ?? null), uni }, lastWork?.reps, uni ? (lastWork?.repsR ?? lastWork?.reps) : null));
    });
  },
  'add-warmup'(el, ctx) {
    withEx(ctx, +el.dataset.ex, (ex) => {
      const sets = setsOf(ex);
      const firstWork = sets.find((s) => !s.warmup);
      const uni = firstWork ? isUniSet(ex, firstWork) : !!ex.uni;
      const kg = firstWork?.kg ? Math.round(firstWork.kg / 2 / 2.5) * 2.5 : null;
      const lastW = sets.map((s) => s.warmup).lastIndexOf(true);
      sets.splice(lastW + 1, 0, withHint({ ...blankSet(true, kg), uni }, firstWork?.reps ?? 10, uni ? (firstWork?.repsR ?? firstWork?.reps ?? 10) : null));
    });
  },
  'set-menu'(el, ctx) { menu = { ex: +el.dataset.ex, set: el.dataset.set }; ctx.openSheet(menuSheet); },
  'toggle-warmup'(el, ctx) {
    withEx(ctx, menu.ex, (ex) => {
      const sets = setsOf(ex);
      const idx = sets.findIndex((x) => x.id === menu.set);
      const [s] = sets.splice(idx, 1);
      s.warmup = !s.warmup;
      // Aufwärmsätze stehen immer vor den Arbeitssätzen
      const lastW = sets.map((x) => x.warmup).lastIndexOf(true);
      sets.splice(lastW + 1, 0, s);
    });
    ctx.closeSheet();
  },
  'remove-set'(el, ctx) {
    const { ex: i, set } = menu;
    let removed; let idx;
    withEx(ctx, i, (ex) => { const sets = setsOf(ex); idx = sets.findIndex((x) => x.id === set); [removed] = sets.splice(idx, 1); });
    ctx.closeSheet();
    ctx.toast(t('active.setRemoved'), () => withEx(ctx, i, (ex) => setsOf(ex).splice(idx, 0, removed)));
  },
  'cardio-on'(el, ctx) { ctx.update((s) => { s.active.cardio = { type: 'treadmill', minutes: null, km: null }; }); },
  'cardio-off'(el, ctx) { ctx.update((s) => { s.active.cardio = null; }); },
  'cardio-type'(el, ctx) { ctx.update((s) => { s.active.cardio.type = el.dataset.v; }); },
  finish(el, ctx) { ctx.openSheet(finishSheet); },
  'edit-save'(el, ctx) {
    const back = ctx.state.editing?.back || 'training';
    ctx.update((s) => { finishEdit(s); }, { silent: true });
    ctx.go(back);
    ctx.toast(t('wedit.saved'));
  },
  async 'edit-cancel'(el, ctx) {
    const e = ctx.state.editing;
    const back = e?.back || 'training';
    if (e && JSON.stringify(e.exercises) !== e.initial && !(await ctx.confirm(t('common.discardChanges'), t('common.discard')))) return;
    ctx.update((s) => { s.editing = null; }, { silent: true });
    ctx.go(back);
  },
  save(el, ctx) {
    const before = ctx.state.active;
    // PRs vor dem Speichern bestimmen (Vergleich mit bisherigen Bestwerten)
    // pro Übung und Ausführung (einseitig/beidseitig) höchstens ein PR
    const prs = before.exercises.filter((e) => !e.skipped).reduce((n, e) => {
      const c = current(e);
      const live = { sets: c.sets, uni: e.uni };
      return n + [false, true].filter((u) => {
        const best = bestFor(ctx.state, u ? c.name + UNI : c.name);
        return best && workingSets(live, u).some((s) => setE1rm(liveSet(e, s)) > best.e1rm);
      }).length;
    }, 0);
    ctx.closeSheet();
    ctx.update((s) => { finishWorkout(s); }, { silent: true });
    sync.flush().catch(() => {}); // sofort ins Konto, nicht erst nach 3 s (App wird oft direkt danach geschlossen)
    ctx.go('training');
    ctx.toast(prs === 1 ? t('active.savedPr1') : prs ? t('active.savedPr', { n: prs }) : t('active.saved'));
  },
  async discard(el, ctx) {
    if (!(await ctx.confirm(t('active.discardConfirm'), t('active.discard')))) return;
    ctx.closeSheet();
    ctx.update((s) => { s.active = null; }, { silent: true });
    ctx.go('training');
  },
};

export const changes = { ...exLib.changes };

export const inputs = {
  ...exLib.inputs,
  kg(el, ctx) { patchSet(ctx, el, 'kg'); },
  reps(el, ctx) { patchSet(ctx, el, 'reps'); },
  repsR(el, ctx) { patchSet(ctx, el, 'repsR'); },
  // Dropsätze: still speichern (Tastatur bleibt offen); gespeichert wird ein Drop nur mit kg und Wdh
  dkg(el, ctx) { patchDrop(ctx, el, 'kg'); },
  dreps(el, ctx) { patchDrop(ctx, el, 'reps'); },
  drepsR(el, ctx) { patchDrop(ctx, el, 'repsR'); },
  note(el, ctx) { ctx.update((s) => { s[KEY()].note = el.value; }, { silent: true }); },
  'cardio-min'(el, ctx) { ctx.update((s) => { s.active.cardio.minutes = parseNum(el.value); }, { silent: true }); },
  'cardio-km'(el, ctx) { ctx.update((s) => { s.active.cardio.km = parseNum(el.value); }, { silent: true }); },
};

function patchSet(ctx, el, field) {
  // Still speichern: kein Neuzeichnen, damit die Tastatur offen bleibt
  let done = null;
  withEx(ctx, +el.dataset.ex, (ex, st) => {
    const s = setsOf(ex).find((x) => x.id === el.dataset.set);
    if (!s) return;
    s[field] = parseNum(el.value);
    // Wiederholungen eingetragen = Satz gemacht (einseitig: beide Seiten); gelöscht = wieder offen
    if (field === 'reps' || field === 'repsR') { s.done = s.reps > 0 && (!isUniSet(ex, s) || s.repsR > 0); done = s.done; if (done) touch(st); }
  }, { silent: true });
  if (done != null) {
    const row = el.closest('.set-row');
    row?.classList.toggle('done', done);
    row?.querySelector('.check')?.setAttribute('aria-pressed', String(done));
  }
}

function patchDrop(ctx, el, field) {
  withEx(ctx, +el.dataset.ex, (ex) => {
    const d = setsOf(ex).find((x) => x.id === el.dataset.set)?.drops?.find((x) => x.id === el.dataset.drop);
    if (d) d[field] = parseNum(el.value);
  }, { silent: true });
}

/** Satz vom letzten Mal an derselben Stelle (Aufwärmsatz ↔ Aufwärmsatz, n-ter Arbeitssatz ↔ n-ter derselben Ausführung). */
function prevSetFor(state, ex, s) {
  const c = current(ex);
  const uni = isUniSet(ex, s);
  const last = lastSetsFor(state, c.name, uni, histOpt(state));
  if (!last) return null;
  if (s.warmup) return last.sets.find((x) => x.warmup) || null;
  const n = c.sets.filter((x) => !x.warmup && isUniSet(ex, x) === uni).indexOf(s);
  const work = last.sets.filter((x) => !x.warmup);
  return work[n] || work[work.length - 1] || null;
}
