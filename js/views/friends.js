// Freunde & Rangliste (Teil des Fortschritt-Tabs, Umschalter "Freunde")
import { esc, num, icon, I } from '../util.js';
import { t, shortDate } from '../i18n.js';
import * as sync from '../sync.js';
import * as social from '../social.js';
import { seg, sheetHead, trackLabel } from '../ui.js';
import { MUSCLES } from '../plan.js';
import { muscleLookup } from '../exercises.js';
import { trackBase } from '../workout.js';

let data = null; // { groups, members, stats }
let loading = false;
let error = null;
let groupId = null;
let cat = 'strength';
let liftName = null; // gewählte Übung als Vergleichsschlüssel (liftKey)
let liftList = []; // Übungen der Gruppe für das Auswahlfenster: { key, name, who }
let liftQuery = '';
const prOpen = new Set(); // Mitglieder, deren PR-Liste ausgeklappt ist
let showJoin = false;
let msg = null; // { key, error }
let busy = false;
let loadedAt = 0;
let dataUid = null; // Konto, zu dem `data` gehört
let stale = false; // `data` stammt aus dem Zwischenspeicher dieses Geräts, noch nicht neu geladen

// Gruppen-Daten auf dem Gerät merken: beim Öffnen der App zeigt Heute sofort „Gemeinsame Trainings“, statt eine Sekunde
// „Diese Woche“, bis Anmeldung und Gruppen geladen sind (Wunsch Nutzer 6.12.). Danach wird still neu geladen.
const CACHE_KEY = 'gmt-friends-v1';
try {
  const c = JSON.parse(localStorage.getItem(CACHE_KEY));
  if (c?.uid && c.data?.groups) { data = c.data; dataUid = c.uid; groupId = c.groupId || null; stale = true; }
} catch { /* kein Zwischenspeicher */ }
function saveCache() {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify({ uid: dataUid, groupId, data })); } catch { /* voll – egal */ }
}
// Abgemeldet oder anderes Konto → gemerkte Gruppen weg (gehören dem vorherigen Konto)
sync.onStatus((st) => {
  if (data && (st.state === 'loggedOut' || (st.user && st.user.id !== dataUid))) {
    data = null; dataUid = null; stale = false; groupId = null;
    try { localStorage.removeItem(CACHE_KEY); } catch { /* egal */ }
  }
});

export async function load(ctx, { quiet = false } = {}) {
  if (!sync.getUser() || loading) return;
  loading = true; error = null; loadedAt = Date.now();
  if (!quiet) ctx.render();
  try {
    await social.publish().catch(() => {});
    data = await social.loadGroups();
    dataUid = sync.getUser()?.id || null; stale = false;
    if (!data.groups.some((g) => g.id === groupId)) groupId = data.groups[0]?.id || null;
    saveCache();
  } catch (e) {
    error = social.errorKey(e);
  }
  loading = false;
  ctx.render();
}

/** Für die Karte „Gemeinsame Trainings“ auf Heute (gleiche Gruppen-Daten und gewählte Gruppe wie die Rangliste). */
export const friendsData = () => {
  const ok = data && dataUid === sync.expectedUserId();
  return { data: ok ? data : null, stale: ok && stale, loading, error, groupId };
};
export function chooseGroup(id) { groupId = id; if (data) saveCache(); }
/**
 * Gruppen in der selbst gewählten Reihenfolge (`profile.groupOrder`, auf „Gemeinsame Trainings“ per Lang-Drücken und
 * Ziehen, Wunsch Nutzer 8.12.); neue Gruppen hinten in der Reihenfolge vom Server.
 */
export function orderGroups(state, groups) {
  const order = state.profile.groupOrder || [];
  const pos = (g) => { const i = order.indexOf(g.id); return i < 0 ? order.length : i; };
  return groups.map((g, i) => ({ g, i })).sort((a, b) => pos(a.g) - pos(b.g) || a.i - b.i).map((x) => x.g);
}
/** Daten älter als 5 Minuten (oder nur gemerkt) → still neu laden (Pläne der Freunde ändern sich). */
export function refreshIfOld(ctx) {
  if (data && !loading && sync.getUser() && (stale || Date.now() - loadedAt > 5 * 60e3)) setTimeout(() => load(ctx, { quiet: true }), 0);
}

export function render(state, ctx) {
  if (!sync.isConfigured() || !sync.getUser()) {
    return card(`<div class="row">${icon(I.users)}<h2>${esc(t('friends.title'))}</h2></div>
      <div class="small muted">${esc(t('friends.needAccount'))}</div><a class="btn primary" href="#/profile">${esc(t('friends.toAccount'))}</a>`);
  }
  const name = state.profile.displayName;
  if (!name) {
    return card(`<h2>${esc(t('friends.nameTitle'))}</h2><div class="small muted">${esc(t('friends.nameHint'))}</div>
      <input class="input" id="fr-name" maxlength="30" placeholder="${esc(t('friends.namePh'))}" autocomplete="nickname">
      ${message()}<button class="btn primary" data-act="fr-save-name" ${busy ? 'disabled' : ''}>${esc(t('common.save'))}</button>`);
  }
  if (!data && !error) { if (!loading) setTimeout(() => load(ctx), 0); return card(`<div class="empty"><span class="spinner"></span></div>`); }
  if (stale && !loading) setTimeout(() => load(ctx, { quiet: true }), 0); // gemerkte Daten zeigen, still neu laden
  if (error && !data) return card(`<div class="small">${esc(t(error))}</div><button class="btn" data-act="fr-reload">${esc(t('food.retry'))}</button>`);

  const groups = orderGroups(state, data.groups); // gleiche Reihenfolge wie auf Heute
  if (!groups.length || showJoin) return joinOrCreate(groups.length > 0);
  const g = groups.find((x) => x.id === groupId) || groups[0];
  const members = data.members.filter((m) => m.group_id === g.id);
  return `
    ${`<div class="chips">${groups.map((x) => `<button class="chip" data-act="fr-group" data-v="${esc(x.id)}" aria-pressed="${x.id === g.id}">${esc(x.name)}</button>`).join('')}
      <button class="chip" data-act="fr-show-join">${icon(I.plus, 'icon tag-icon')} ${esc(t('friends.addGroup'))}</button></div>`}
    <section class="card tight">
      <div class="row between" style="align-items:flex-start"><div class="grow" style="min-width:0"><div class="row" style="gap:6px"><h2 class="ellipsis">${esc(g.name)}</h2>
          <button class="icon-btn" data-act="fr-rename" data-v="${esc(g.id)}" aria-label="${esc(t('friends.rename'))}">${icon(I.edit)}</button></div>
        <div class="tiny muted" style="margin-top:6px">${esc(t('friends.members', { n: members.length }))}</div>
        ${memberTags(members)}</div>
        ${loading ? '<span class="spinner"></span>' : `<button class="icon-btn" data-act="fr-reload" aria-label="${esc(t('friends.refresh'))}">${icon('<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>')}</button>`}</div>
      <div class="row between" style="background:var(--bg);border:1px solid var(--line);border-radius:12px;padding:10px 12px">
        <div><div class="tiny muted">${esc(t('friends.inviteCode'))}</div><div style="font-family:var(--font-display);font-weight:700;letter-spacing:.06em">${esc(g.invite_code)}</div></div>
        <button class="btn sm" data-act="fr-share" data-code="${esc(g.invite_code)}" data-name="${esc(g.name)}">${esc(t('friends.invite'))}</button></div>
    </section>
    ${seg('fr-cat', social.CATEGORIES.map((c) => [c, t('friends.cat.' + c)]), cat)}
    ${board(state, members)}
    <div class="small muted" style="padding:0 4px">${esc(t('friends.youShare', { list: sharedList(state) }))} <a href="#/profile">${esc(t('friends.change'))}</a></div>
    <button class="link danger" data-act="fr-leave" data-v="${esc(g.id)}" style="align-self:flex-start;color:var(--bad)">${esc(t('friends.leave'))}</button>`;
}

/** Wer in der Gruppe ist (Wunsch Nutzer 6.12.): Namen als kleine Marken, du zuerst, dann nach Beitritt. */
function memberTags(members) {
  const me = sync.getUser()?.id;
  const list = [...members].sort((a, b) => (b.user_id === me) - (a.user_id === me) || String(a.joined_at || '').localeCompare(String(b.joined_at || '')));
  return `<div class="row" style="gap:4px;flex-wrap:wrap;margin-top:6px">${list.map((m) => `<span class="tag${m.user_id === me ? ' accent' : ''}">${esc(m.user_id === me ? t('friends.you') : m.display_name)}</span>`).join('')}</div>`;
}

// Gruppe umbenennen (kleines Fenster)
let renameId = null;
function renameSheet() {
  const g = data?.groups.find((x) => x.id === renameId);
  if (!g) return null;
  return `${sheetHead(t('friends.rename'))}
    <label class="field">${esc(t('friends.groupName'))}<input class="input" id="fr-rename-in" maxlength="40" value="${esc(g.name)}" autofocus></label>
    <div class="tiny muted">${esc(t('friends.renameHint'))}</div>
    <div class="small" id="fr-rename-err" style="color:var(--bad)"></div>
    <button class="btn primary block" data-act="fr-rename-save">${esc(t('common.save'))}</button>`;
}

function card(inner) { return `<section class="card">${inner}</section>`; }
function message() { return msg ? `<div class="small" style="color:${msg.error ? 'var(--bad)' : 'var(--good)'}">${esc(t(msg.key))}</div>` : ''; }

function sharedList(state) {
  const sh = social.shareSettings(state);
  const on = social.SHARE_KEYS.filter((c) => sh[c]).map((c) => t('friends.cat.' + c));
  return on.length ? on.join(', ') : t('friends.nothing');
}

function joinOrCreate(canCancel) {
  return `<section class="card"><h2>${esc(t('friends.joinTitle'))}</h2><div class="small muted">${esc(t('friends.joinHint'))}</div>
      <input class="input" id="fr-code" placeholder="GYM-XXXXXX" autocapitalize="characters" autocomplete="off" style="text-transform:uppercase;letter-spacing:.06em">
      <button class="btn primary" data-act="fr-join" ${busy ? 'disabled' : ''}>${esc(t('friends.join'))}</button></section>
    <section class="card"><h2>${esc(t('friends.createTitle'))}</h2><div class="small muted">${esc(t('friends.createHint'))}</div>
      <input class="input" id="fr-group-name" maxlength="40" placeholder="${esc(t('friends.groupPh'))}">
      <button class="btn" data-act="fr-create" ${busy ? 'disabled' : ''}>${esc(t('friends.create'))}</button></section>
    ${message()}
    ${canCancel ? `<button class="btn ghost" data-act="fr-hide-join">${esc(t('common.back'))}</button>` : ''}`;
}

// ---------- Rangliste ----------
/**
 * Gleiche Übung = gleicher Name, aber Gross-/Kleinschreibung und doppelte Leerzeichen egal („bench press“ = „Bench Press“).
 * Übungen aus der Vorlage heissen bei allen gleich (Englisch, unabhängig von der App-Sprache). (Frage Nutzer 6.12.)
 */
const liftKey = (n) => n.toLowerCase().replace(/\s+/g, ' ').trim();

function board(state, members) {
  const me = sync.getUser().id;
  const rows = members.map((m) => ({ m, s: data.stats[m.user_id]?.stats || {}, me: m.user_id === me }));
  let ranked = [];
  let extra = '';
  if (cat === 'strength') {
    // Statt bis zu 12 Chips ein Auswahlknopf wie beim 1RM-Diagramm; im Fenster zuerst die Übungen, die mehrere
    // gemeinsam haben, mit Namen (Wunsch Nutzer 6.12.: Chips mit „· 2“ waren unübersichtlich)
    const map = new Map();
    const vals = rows.map((r) => {
      const v = {};
      for (const [n, x] of Object.entries(r.s.strength || {})) {
        const k = liftKey(n);
        v[k] = Math.max(v[k] || 0, x);
        const e = map.get(k) || { key: k, name: n, who: [], mine: false };
        if (r.me && !e.mine) { e.name = n; e.mine = true; } // eigene Schreibweise anzeigen
        const who = r.me ? t('friends.you') : r.m.display_name;
        if (!e.who.includes(who)) e.who.push(who);
        map.set(k, e);
      }
      return v;
    });
    // Nur Übungen, die mindestens zwei machen – allein gibt es nichts zu vergleichen (Wunsch Nutzer 8.12.)
    liftList = [...map.values()].filter((x) => x.who.length >= 2)
      .sort((a, b) => b.who.length - a.who.length || b.mine - a.mine || a.name.localeCompare(b.name, 'de'));
    if (!liftList.some((x) => x.key === liftName)) liftName = liftList[0]?.key || null;
    const cur = map.get(liftName);
    extra = cur ? `<button type="button" class="input pick-btn" data-act="fr-lift-pick" aria-label="${esc(t('progress.exercise'))}">
        <span class="grow ellipsis">${esc(trackLabel(cur.name))}</span><span class="tiny muted" style="flex:none">${esc(t('friends.liftWhoN', { n: cur.who.length }))}</span>${icon(I.down)}</button>` : '';
    if (!cur) return `<section class="card tight"><div class="empty">${esc(t('friends.noCommonLift'))}</div></section>`;
    ranked = rows.map((r, i) => ({ ...r, v: liftName ? vals[i][liftName] ?? null : null }))
      .map((r) => ({ ...r, label: r.v != null ? `×${num(r.v, 2)}` : null, sub: r.v != null ? t('friends.ratioSub') : null }));
  } else if (cat === 'consistency') {
    ranked = rows.map((r) => {
      const c = r.s.consistency;
      return { ...r, v: c ? c.pct * 1000 + c.workouts28 : null, label: c ? `${c.pct}%` : null, sub: c ? t('friends.consSub', { n: c.workouts28, w: c.weekStreak }) : null };
    });
  } else if (cat === 'volume') {
    ranked = rows.map((r) => {
      const c = r.s.volume;
      return { ...r, v: c ? c.kg7 : null, label: c ? `${num(c.kg7)} kg` : null, sub: c ? t('friends.volSub', { n: c.sets7 }) : null };
    });
  } else {
    // Anzahl als „7 PRs“, darunter die neuesten (geteilt werden höchstens 3) je auf einer Zeile mit Datum, Rest als
    // „+ 4 weitere“ – vorher eine abgeschnittene Komma-Liste (Meldung Nutzer 6.12.)
    ranked = rows.map((r) => {
      const c = r.s.prs;
      return { ...r, v: c ? c.prs30 : null, label: c ? t(c.prs30 === 1 ? 'friends.prCount1' : 'friends.prCountN', { n: c.prs30 }) : null, html: c ? prLines(c, r.m.user_id) : null };
    });
  }
  const withVal = ranked.filter((r) => r.v != null).sort((a, b) => b.v - a.v);
  const without = ranked.filter((r) => r.v == null);
  const max = Math.max(...withVal.map((r) => r.v), 0) || 1;
  const medal = (i) => ['🥇', '🥈', '🥉'][i] || String(i + 1);
  const list = withVal.map((r, i) => `<div class="item" style="${r.me ? 'background:color-mix(in srgb, var(--accent) 8%, transparent);margin:0 -8px;padding:12px 8px;border-radius:12px' : ''}">
      <span style="width:28px;text-align:center;font-weight:700">${medal(i)}</span>
      <div class="grow"><div class="row between"><span class="ellipsis" style="font-weight:600">${esc(r.me ? t('friends.you') : r.m.display_name)}</span><b>${esc(r.label)}</b></div>
        <div class="bar" style="margin:6px 0 4px"><i style="width:${Math.max(4, (r.v / max) * 100).toFixed(1)}%;background:${r.me ? 'var(--accent)' : 'var(--muted-2)'}"></i></div>
        ${r.html ?? `<div class="tiny muted ellipsis">${esc(r.sub || '')}</div>`}</div></div>`).join('');
  const none = without.length ? `<div class="tiny muted" style="padding-top:8px">${esc(t('friends.noData'))}: ${without.map((r) => esc(r.me ? t('friends.you') : r.m.display_name)).join(', ')}</div>` : '';
  return `<section class="card tight">${extra}<div class="tiny muted">${esc(t('friends.explain.' + cat))}</div>
    ${list ? `<div class="list">${list}</div>` : `<div class="empty">${esc(t('friends.emptyBoard'))}</div>`}${none}</section>`;
}

/**
 * Auswahlfenster Übung: Suche, nach Muskelgruppe gegliedert wie beim 1RM (Wunsch Nutzer 6.12.), nur Übungen, die
 * mindestens zwei machen (8.12.), die mit den meisten zuerst; darunter jeweils, wer sie macht. Muskel aus der eigenen Übungsliste bzw. der Vorlage,
 * sonst „Andere“ (Muskeln der Freunde werden nicht geteilt).
 */
function liftSheet(state) {
  const q = liftQuery.trim().toLowerCase();
  const xs = liftList.filter((x) => !q || trackLabel(x.name).toLowerCase().includes(q));
  const row = (x) => `<button type="button" class="item item-btn" data-act="fr-lift" data-v="${esc(x.key)}" aria-pressed="${x.key === liftName}">
      <div class="grow" style="min-width:0"><div class="ellipsis" style="${x.key === liftName ? 'color:var(--accent);font-weight:700' : 'font-weight:600'}">${esc(trackLabel(x.name))}</div>
        <div class="tiny muted ellipsis">${esc(x.who.join(', '))}</div></div>${x.key === liftName ? icon(I.check) : ''}</button>`;
  const group = (title, list) => (list.length ? `<div class="tiny muted pick-head">${esc(title)}</div><div class="list">${list.map(row).join('')}</div>` : '');
  const muscleOf = muscleLookup(state);
  const groups = new Map([...MUSCLES, 'other'].map((m) => [m, []]));
  for (const x of xs) (groups.get(muscleOf.get(trackBase(x.name).toLowerCase())) || groups.get('other')).push(x); // liftList ist schon sortiert
  return `${sheetHead(t('progress.exercise'))}
    <input class="input" data-in="fr-lift-q" value="${esc(liftQuery)}" placeholder="${esc(t('ex.searchOnly'))}" autocomplete="off">
    ${[...groups].map(([m, list]) => group(m === 'other' ? t('progress.otherMuscle') : t('m.' + m), list)).join('')}
    ${xs.length ? '' : `<div class="small muted">${esc(t('ex.noMatchShort'))}</div>`}
    <div class="tiny muted" style="padding-top:12px">${esc(t('friends.liftHint'))}</div>`;
}

/**
 * Neueste PRs untereinander: Übung links (gekürzt), Datum rechts. Zuerst 3, „+ n weitere“ klappt die übrigen geteilten
 * aus (Wunsch Nutzer 6.12.). Ältere App-Versionen teilen nur 3 – dann bleibt der Rest als Text ohne Knopf.
 */
function prLines(c, uid) {
  if (!c.recent?.length) return `<div class="tiny muted">${esc(t('friends.noPrs'))}</div>`;
  const open = prOpen.has(uid);
  const shown = open ? c.recent : c.recent.slice(0, 3);
  const rows = shown.map((p) => `<div class="row between tiny" style="gap:8px"><span class="ellipsis">${esc(trackLabel(p.name))}</span>
    <span class="muted" style="flex:none">${esc(shortDate(p.date))}</span></div>`).join('');
  const hidden = c.recent.length - shown.length; // geteilt, aber eingeklappt
  const rest = c.prs30 - shown.length; // insgesamt nicht angezeigt
  const btn = (label) => `<button class="link tiny" data-act="fr-pr-more" data-v="${esc(uid)}" style="align-self:flex-start">${esc(label)}</button>`;
  const foot = hidden > 0 ? btn(t('friends.prMore', { n: rest }))
    : open && c.recent.length > 3 ? btn(t('friends.prLess'))
      : rest > 0 ? `<div class="tiny muted">${esc(t('friends.prMore', { n: rest }))}</div>` : '';
  return `<div class="stack" style="gap:2px">${rows}${foot}</div>`;
}

// ---------- Aktionen ----------
async function run(ctx, fn) {
  busy = true; msg = null; ctx.render();
  try { await fn(); } catch (e) { msg = { key: social.errorKey(e), error: true }; }
  busy = false; ctx.render();
}

export const actions = {
  'fr-save-name'(el, ctx) {
    const v = document.getElementById('fr-name').value.trim();
    if (!v) return;
    run(ctx, async () => { await social.setDisplayName(v); });
  },
  'fr-reload'(el, ctx) { load(ctx); },
  'fr-rename'(el, ctx) { renameId = el.dataset.v; ctx.openSheet(renameSheet); },
  async 'fr-rename-save'(el, ctx) {
    const name = document.getElementById('fr-rename-in').value.trim();
    const err = document.getElementById('fr-rename-err');
    if (!name) { err.textContent = t('friends.errGroupName'); return; }
    el.disabled = true;
    try {
      const g = await social.renameGroup(renameId, name);
      data.groups = data.groups.map((x) => (x.id === g.id ? { ...x, name: g.name } : x));
      ctx.closeSheet();
      ctx.render();
      ctx.toast(t('friends.renamed'));
    } catch (e) {
      el.disabled = false;
      err.textContent = t(social.errorKey(e));
    }
  },
  'fr-group'(el, ctx) { groupId = el.dataset.v; ctx.render(); },
  'fr-cat'(el, ctx) { cat = el.dataset.v; ctx.render(); },
  'fr-lift'(el, ctx) { liftName = el.dataset.v; ctx.closeSheet(); ctx.render(); },
  'fr-lift-pick'(el, ctx) {
    liftQuery = '';
    ctx.openSheet(liftSheet);
    setTimeout(() => document.querySelector('#sheet-root [data-act="fr-lift"][aria-pressed="true"]')?.scrollIntoView({ block: 'center' }), 60);
  },
  'fr-pr-more'(el, ctx) { const id = el.dataset.v; if (prOpen.has(id)) prOpen.delete(id); else prOpen.add(id); ctx.render(); },
  'fr-show-join'(el, ctx) { showJoin = true; msg = null; ctx.render(); },
  'fr-hide-join'(el, ctx) { showJoin = false; msg = null; ctx.render(); },
  'fr-join'(el, ctx) {
    const code = document.getElementById('fr-code').value.trim().toUpperCase();
    if (!/^GYM-[A-Z0-9]{6}$/.test(code)) { msg = { key: 'friends.errCode', error: true }; ctx.render(); return; }
    run(ctx, async () => {
      const g = await social.joinGroup(code);
      groupId = g.id; showJoin = false;
      data = await social.loadGroups();
      ctx.toast(t('friends.joined', { name: g.name }));
    });
  },
  'fr-create'(el, ctx) {
    const name = document.getElementById('fr-group-name').value.trim();
    if (!name) { msg = { key: 'friends.errGroupName', error: true }; ctx.render(); return; }
    run(ctx, async () => {
      const g = await social.createGroup(name);
      groupId = g.id; showJoin = false;
      data = await social.loadGroups();
      ctx.toast(t('friends.created'));
    });
  },
  async 'fr-share'(el, ctx) {
    const text = t('friends.shareText', { name: el.dataset.name, code: el.dataset.code, url: location.origin + location.pathname });
    try {
      if (navigator.share) { await navigator.share({ text }); return; }
      await navigator.clipboard.writeText(text);
      ctx.toast(t('friends.copied'));
    } catch { /* abgebrochen */ }
  },
  async 'fr-leave'(el, ctx) {
    // Letztes Mitglied → Gruppe wird aufgelöst (leave_group löscht leere Gruppen), dann kein „später wieder beitreten“
    const last = (data?.members || []).filter((m) => m.group_id === el.dataset.v).length <= 1;
    if (!(await ctx.confirm(t(last ? 'friends.leaveLast' : 'friends.leaveConfirm'), t('friends.leave')))) return;
    run(ctx, async () => {
      await social.leaveGroup(el.dataset.v);
      data = await social.loadGroups();
      groupId = data.groups[0]?.id || null;
    });
  },
};

/** Nach Abmelden/Anmelden neu laden. */
export function reset() { data = null; error = null; groupId = null; msg = null; showJoin = false; }

// Bei Konto-Wechsel nichts vom alten Konto anzeigen
let lastUid = null;
sync.onStatus((st) => {
  const uid = st.user?.id || null;
  if (uid !== lastUid) { lastUid = uid; reset(); }
});

export const inputs = { 'fr-lift-q'(el, ctx) { liftQuery = el.value; ctx.refreshSheet(); } };
