// Karte „Gemeinsame Trainings“ auf Heute (ersetzt „Diese Woche“, sobald man in einer Gruppe ist) und Fenster zum Festlegen,
// welche Trainings der Freunde zu den eigenen passen (nur selbst festgelegt, gespeichert erst mit „Speichern“). Logik in js/together.js, Gruppen-Daten aus friends.js (gleiche Ladung
// wie die Rangliste).
import { esc, today, addDays, icon, I } from '../util.js';
import { t, weekdayShort, dayMonth, shortDate } from '../i18n.js';
import * as sync from '../sync.js';
import { sheetHead } from '../ui.js';
import * as friendsView from './friends.js';
import * as tg from '../together.js';

// Nur 7 Tage ab heute, mit Pfeilen eine Woche weiter (Wunsch Nutzer 6.12.: zwei Wochen untereinander war unübersichtlich,
// Liste „Nächste gemeinsame“ entfernt). Geteilt werden 3 Wochen → höchstens 2 Wochen vorblättern.
const WEEKS_AHEAD = 2;
const FRIENDS_SHOWN = 3; // grössere Gruppen: Rest über „n weitere anzeigen“ (Wunsch Nutzer 6.12.)
let weekOff = 0;
let showAll = false;
let pick = null; // Person im Fenster „Festlegen“
let draft = null; // { links, initial } – erst „Speichern“ übernimmt die Änderungen (Wunsch Nutzer 6.12.)
let lastCtx = null;

// Beim Start ist die Anmeldung oft noch nicht bekannt → sobald der Sync angemeldet ist, Gruppen laden (zeichnet neu)
// (gemerkte Gruppen-Daten werden dann auch neu geladen). Stellt sich heraus, dass niemand angemeldet ist, die Karte
// wieder durch „Diese Woche“ ersetzen.
let shown = false;
sync.onStatus((st) => {
  if (!lastCtx) return;
  if (!st.user) { if (st.state === 'loggedOut' && shown) { shown = false; lastCtx.render(); } return; }
  const { data, stale, loading, error } = friendsView.friendsData();
  if ((!data || stale) && !loading && !error) friendsView.load(lastCtx, { quiet: true });
});

// Gewählte Gruppe nur hier (nicht die der Rangliste): beim Öffnen der App immer die Gruppe ganz links, die
// Reihenfolge legt man selbst per Lang-Drücken und Ziehen fest (Wunsch Nutzer 8.12.)
let tgGroup = null;

/** Gewählte Gruppe und deren Mitglieder (ohne mich) mit geteiltem Plan, oder null (nicht angemeldet, keine Gruppe …). */
function groupInfo(state) {
  const me = sync.expectedUserId();
  if (!sync.isConfigured() || !me || !state.profile.displayName || !state.training) return null;
  const { data } = friendsView.friendsData();
  if (!data?.groups.length) return null;
  const groups = friendsView.orderGroups(state, data.groups);
  const g = groups.find((x) => x.id === tgGroup) || groups[0];
  const friends = data.members.filter((m) => m.group_id === g.id && m.user_id !== me)
    .sort((a, b) => String(a.joined_at).localeCompare(String(b.joined_at)))
    .map((m) => ({ uid: m.user_id, name: m.display_name, plan: data.stats[m.user_id]?.stats?.plan || null }));
  return { g, groups, friends, sharing: friends.filter((f) => f.plan?.plans.length) };
}

/** Karte auf Heute; ohne Gruppe die bisherige Karte (`fallback`). */
export function card(state, ctx, fallback) {
  lastCtx = ctx;
  shown = false;
  if (!sync.isConfigured() || !sync.expectedUserId() || !state.profile.displayName) return fallback();
  const st = friendsView.friendsData();
  if (!st.data && !st.loading && !st.error) setTimeout(() => friendsView.load(ctx, { quiet: true }), 0);
  else friendsView.refreshIfOld(ctx);
  const gi = groupInfo(state);
  if (!gi) return fallback();
  shown = true;
  const { g, groups, friends, sharing } = gi;
  const now = today();

  // Zuerst die Freunde mit den meisten gemeinsamen Trainings in den nächsten 2 Wochen, dann nach Beitritt
  const together = (f) => Array.from({ length: 14 }, (_, i) => addDays(now, i))
    .filter((k) => { const m = tg.myDay(state, k); const x = tg.theirDay(f.plan, k); return m && x && tg.linkedIds(state.profile.together, f.uid, m.id).includes(x.id); }).length;
  const ranked = sharing.map((f, i) => ({ f, i, n: together(f) })).sort((a, b) => b.n - a.n || a.i - b.i).map((x) => x.f);
  const hidden = showAll ? 0 : Math.max(0, ranked.length - FRIENDS_SHOWN);
  const people = [{ me: true, name: t('friends.you') }, ...ranked.slice(0, ranked.length - hidden)];
  const start = addDays(now, 7 * weekOff);
  const keys = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const head = `<span></span>${keys.map((k) => `<span class="h${k === now ? ' now' : ''}">${esc(weekdayShort(k))}<br>${esc(dayMonth(k).replace(/\.$/, ''))}</span>`).join('')}`;
  const rows = people.map((p) => `<span class="nm${p.me ? ' me' : ''}">${esc(p.name)}</span>${keys.map((k) => {
    const mine = tg.myDay(state, k);
    if (p.me) {
      const match = mine && sharing.some((f) => { const x = tg.theirDay(f.plan, k); return x && tg.linkedIds(state.profile.together, f.uid, mine.id).includes(x.id); });
      return `<span class="tg-c${mine ? ' on' : ''}${match ? ' match' : ''}">${esc(mine?.s || '·')}</span>`;
    }
    // Nach dem geteilten Zeitraum (3 Wochen ab ihrem letzten Öffnen der App) ist nichts bekannt → leer statt Ruhetag
    if (k > addDays(p.plan.from, tg.DAYS_SHARED - 1)) return '<span class="tg-c unk"></span>';
    const x = tg.theirDay(p.plan, k);
    const match = x && mine && tg.linkedIds(state.profile.together, p.uid, mine.id).includes(x.id);
    return `<span class="tg-c${x ? ' on' : ''}${match ? ' match' : ''}" ${x ? `title="${esc(x.n)}"` : ''}>${esc(x ? x.s || x.n.slice(0, 3) : '·')}</span>`;
  }).join('')}`).join('');
  // Pfeile eng um den Zeitraum statt am Kartenrand (sonst steht der Pfeil über „Sa“), „Zu heute“ rechts daneben
  const nav = `<div class="tg-nav">
      <span></span>
      <div class="tg-nav-mid"><button class="icon-btn sm" data-act="tg-week" data-v="-1" ${weekOff <= 0 ? 'disabled' : ''} aria-label="${esc(t('common.prev'))}">${icon(I.back)}</button>
        <span>${esc(`${dayMonth(keys[0])} – ${dayMonth(keys[6])}`)}</span>
        <button class="icon-btn sm" data-act="tg-week" data-v="1" ${weekOff >= WEEKS_AHEAD ? 'disabled' : ''} aria-label="${esc(t('common.next'))}">${icon(I.chevron)}</button></div>
      <span style="text-align:right">${weekOff ? `<button type="button" class="link tiny" data-act="tg-week" data-v="0">${esc(t('common.toToday'))}</button>` : ''}</span></div>`;
  const more = ranked.length > FRIENDS_SHOWN
    ? `<button type="button" class="link tiny" style="align-self:flex-start" data-act="tg-more">${esc(showAll ? t('friends.prLess') : t('tog.showMore', { n: hidden }))}</button>` : '';
  // Noch nichts festgelegt → kurzer Hinweis, wo man es tut
  const noLinks = sharing.length && !sharing.some((f) => Object.values(state.profile.together?.[f.uid] || {}).some((x) => x.length));
  const notSharing = friends.filter((f) => !f.plan?.plans.length).map((f) => f.name);
  const next = noLinks ? '' : nextLine(state, sharing, now);

  return `<section class="card tight">
    <div class="card-head"><h3>${esc(t('tog.title'))}</h3>${sharing.length ? `<button class="link tiny" data-act="tg-open">${esc(t('tog.edit'))}</button>` : ''}</div>
    ${groups.length > 1 ? `<div class="chips">${groups.map((x) => `<button class="chip" data-act="tg-group" data-tg-chip data-v="${esc(x.id)}" aria-pressed="${x.id === g.id}">${esc(x.name)}</button>`).join('')}</div>` : ''}
    ${sharing.length ? `${nav}<div class="tg-grid">${head}${rows}</div>${more}
      <div class="tiny muted">${esc(t(noLinks ? 'tog.noLinks' : 'tog.legend'))}</div>${next}`
    : `<div class="small muted">${esc(t('tog.noShare', { group: g.name }))}</div>`}
    ${notSharing.length && sharing.length ? `<div class="tiny muted">${esc(t('tog.notSharing', { names: notSharing.join(', ') }))}</div>` : ''}
  </section>`;
}

/**
 * Eine Zeile unter der Legende: das nächste gemeinsame Training ab heute, über alle Freunde der Gruppe (auch ausgeblendete)
 * und den ganzen geteilten Zeitraum, nicht nur die angezeigte Woche (Wunsch Nutzer 6.12.).
 */
function nextLine(state, sharing, now) {
  for (let i = 0; i < tg.DAYS_SHARED; i++) {
    const k = addDays(now, i);
    const mine = tg.myDay(state, k);
    if (!mine) continue;
    const who = sharing.filter((f) => { const x = tg.theirDay(f.plan, k); return x && tg.linkedIds(state.profile.together, f.uid, mine.id).includes(x.id); });
    if (!who.length) continue;
    const when = i === 0 ? t('common.today') : i === 1 ? t('tog.tomorrow') : shortDate(k);
    return `<div class="small tg-next"><span class="muted">${esc(t('tog.next'))}</span> <b>${esc(when)}</b> · ${esc(t('tog.nextWith', { name: mine.n, names: who.map((f) => f.name).join(', ') }))}</div>`;
  }
  return `<div class="small muted tg-next">${esc(t('tog.nextNone'))}</div>`;
}

/** Fenster „Festlegen“: für eine Person pro eigenem Training ihre passenden Trainings antippen. */
function sheet(state) {
  const gi = groupInfo(state);
  if (!gi?.sharing.length) return null;
  const f = gi.sharing.find((x) => x.uid === pick) || gi.sharing[0];
  pick = f.uid;
  const mine = tg.myPlans(state);
  const mus = (m) => m.map((x) => t('m.' + x)).join(', ');
  return `${sheetHead(t('tog.title'))}
    ${gi.sharing.length > 1 ? `<div class="chips">${gi.sharing.map((x) => `<button class="chip" data-act="tg-pick" data-v="${esc(x.uid)}" aria-pressed="${x.uid === f.uid}">${esc(x.name)}</button>`).join('')}</div>` : ''}
    <div class="small muted">${esc(t('tog.sheetHint', { name: f.name }))}</div>
    ${mine.length ? `<div class="list">${mine.map((p) => {
      const ids = tg.linkedIds(draft?.links, f.uid, p.id);
      return `<div class="item" style="display:block">
        <div class="row between" style="gap:8px"><b class="ellipsis">${esc(p.n)}</b><span class="tiny muted ellipsis">${esc(mus(p.m))}</span></div>
        <div class="chips" style="margin-top:6px">${f.plan.plans.map((q) => `<button class="chip" data-act="tg-link" data-p="${esc(p.id)}" data-v="${esc(q.id)}" aria-pressed="${ids.includes(q.id)}" title="${esc(mus(q.m))}">${esc(q.n)}</button>`).join('')}</div>
      </div>`;
    }).join('')}</div>` : `<div class="small muted">${esc(t('tog.noPlans'))}</div>`}
    <div class="tiny muted">${esc(t('tog.theirPlans', { name: f.name }))} ${esc(f.plan.plans.map((q) => `${q.n} (${mus(q.m)})`).join(' · '))}</div>
    <button class="btn primary" data-act="tg-save">${esc(t('common.save'))}</button>`;
}

/**
 * Gruppen umsortieren (Wunsch Nutzer 8.12.): Gruppe 0,4 s lang drücken, dann nach links/rechts ziehen. Die Gruppe ganz
 * links wird beim Öffnen gezeigt. Gespeichert in `profile.groupOrder` (wird mitsynchronisiert). Bewegt sich der Finger
 * vor Ablauf der Zeit, ist es ein normales Scrollen; ein kurzer Tipp wählt die Gruppe wie bisher.
 */
const HOLD_MS = 400;
let drag = null; // { chip, box, id, x0, y0, x, y, active, gx, gy, timer }
let swallowClick = false;

function dragStart(d) {
  if (!d.chip.isConnected) { drag = null; return; }
  d.active = true;
  const r = d.chip.getBoundingClientRect();
  d.gx = d.x - r.left; d.gy = d.y - r.top; // Griffpunkt im Chip
  d.chip.classList.add('dragging');
  try { d.chip.setPointerCapture(d.id); } catch { /* egal */ }
  navigator.vibrate?.(15);
}

function dragMove(d) {
  // Liegt der Finger über einer anderen Gruppe, rückt die gezogene an deren Stelle
  const over = [...d.box.querySelectorAll('[data-tg-chip]')].find((c) => {
    if (c === d.chip) return false;
    const r = c.getBoundingClientRect();
    return d.x >= r.left && d.x <= r.right && d.y >= r.top - 6 && d.y <= r.bottom + 6;
  });
  if (over) {
    const after = d.chip.compareDocumentPosition(over) & Node.DOCUMENT_POSITION_FOLLOWING;
    d.box.insertBefore(d.chip, after ? over.nextSibling : over);
  }
  d.chip.style.transform = '';
  const r = d.chip.getBoundingClientRect();
  d.chip.style.transform = `translate(${d.x - d.gx - r.left}px, ${d.y - d.gy - r.top}px)`;
}

function dragEnd(save) {
  const d = drag;
  drag = null;
  if (!d) return;
  clearTimeout(d.timer);
  if (!d.active) return;
  swallowClick = true; // der Klick nach dem Loslassen soll die Gruppe nicht wählen
  setTimeout(() => { swallowClick = false; }, 350);
  d.chip.classList.remove('dragging');
  d.chip.style.transform = '';
  if (!lastCtx || !d.chip.isConnected) return;
  const ids = [...d.box.querySelectorAll('[data-tg-chip]')].map((c) => c.dataset.v);
  const old = friendsView.orderGroups(lastCtx.state, friendsView.friendsData().data?.groups || []).map((g) => g.id);
  if (!save || ids.join() === old.join()) { lastCtx.render(); return; }
  tgGroup = null; // gezeigt wird jetzt die Gruppe ganz links
  lastCtx.update((s) => { s.profile.groupOrder = ids; });
}

if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', (e) => {
    const chip = e.target.closest?.('[data-tg-chip]');
    if (!chip || e.button > 0 || drag) return;
    const d = { chip, box: chip.parentElement, id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, active: false };
    d.timer = setTimeout(() => dragStart(d), HOLD_MS);
    drag = d;
  });
  document.addEventListener('pointermove', (e) => {
    const d = drag;
    if (!d || e.pointerId !== d.id) return;
    d.x = e.clientX; d.y = e.clientY;
    if (!d.active) { if (Math.hypot(d.x - d.x0, d.y - d.y0) > 8) dragEnd(false); return; }
    e.preventDefault();
    dragMove(d);
  });
  document.addEventListener('pointerup', (e) => { if (drag && e.pointerId === drag.id) dragEnd(true); });
  document.addEventListener('pointercancel', (e) => { if (drag && e.pointerId === drag.id) dragEnd(false); });
  // Während des Ziehens nicht scrollen (passive: false, sonst wirkt preventDefault nicht)
  document.addEventListener('touchmove', (e) => { if (drag?.active) e.preventDefault(); }, { passive: false });
  // Lang drücken soll kein Kontextmenü / keine Textauswahl öffnen
  document.addEventListener('contextmenu', (e) => { if (e.target.closest?.('[data-tg-chip]')) e.preventDefault(); });
  window.addEventListener('click', (e) => { if (swallowClick) { e.stopPropagation(); e.preventDefault(); swallowClick = false; } }, true);
}

export const actions = {
  'tg-open'(el, ctx) {
    pick = null;
    const links = structuredClone(ctx.state.profile.together || {});
    draft = { links, initial: JSON.stringify(links) };
    ctx.openSheet(sheet, { modal: true, guard: () => !draft || JSON.stringify(draft.links) === draft.initial || ctx.confirm(t('common.discardChanges'), t('common.discard')) });
  },
  'tg-pick'(el, ctx) { pick = el.dataset.v; ctx.refreshSheet(); },
  'tg-more'(el, ctx) { showAll = !showAll; ctx.render(); },
  'tg-week'(el, ctx) { const v = Number(el.dataset.v); weekOff = v ? Math.max(0, Math.min(WEEKS_AHEAD, weekOff + v)) : 0; ctx.render(); },
  'tg-group'(el, ctx) { tgGroup = el.dataset.v; ctx.render(); },
  'tg-link'(el, ctx) {
    if (!draft || !pick) return;
    const { p, v } = el.dataset;
    const per = (draft.links[pick] ||= {});
    const cur = new Set(per[p] || []);
    if (cur.has(v)) cur.delete(v); else cur.add(v);
    per[p] = [...cur];
    ctx.refreshSheet();
  },
  'tg-save'(el, ctx) {
    const links = draft?.links;
    draft = null;
    ctx.closeSheet();
    if (links) ctx.update((s) => { s.profile.together = links; });
  },
};
