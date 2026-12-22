// Freunde & Rangliste: geteilte Zusammenfassung berechnen/veröffentlichen, Gruppen laden, anlegen, beitreten.
// Freunde sehen nur shared_stats (und nur freigegebene Bereiche) – nie die eigentlichen Daten.
import { today, addDays, weekStart, e1rm, round } from './util.js';
import { currentWeight } from './nutrition.js';
import { workingSets, setTrack, setE1rm, setVolume, trackNamer } from './workout.js';
import { plannedPerWeek } from './plan.js';
import { fingerprint } from './docs.js';
import * as sync from './sync.js';
import * as store from './store.js';
import { planShare, cleanPlan } from './together.js';

export const CATEGORIES = ['strength', 'consistency', 'volume', 'prs']; // Ranglisten
export const SHARE_KEYS = [...CATEGORIES, 'plan']; // Teilen-Schalter (Trainingsplan für „Gemeinsame Trainings“, 6.12.)
const PUB_KEY = 'gmt-shared-fp';
const sortByDate = (a, b) => (a.date + (a.finishedAt || '')).localeCompare(b.date + (b.finishedAt || ''));

/** Teilen-Einstellungen mit Standardwerten. */
export function shareSettings(state) {
  return { strength: true, consistency: true, volume: true, prs: true, plan: true, ...(state.profile.share || {}) };
}

/** Wochenziel aus dem aktiven Split: Krafttrainings pro Woche (Volle Woche 6, Locker ≈ 5,25). */
function weeklyTarget(state) { return plannedPerWeek(state).strength || 1; }

/** Die Zusammenfassung, die Freunde sehen dürfen (nur freigegebene Bereiche). */
export function computeStats(state, now = today()) {
  const share = shareSettings(state);
  const out = {};
  const ws = [...state.workouts].sort(sortByDate);
  const nameOf = trackNamer(state); // verschiedene Schreibweisen derselben Übung zählen zusammen

  if (share.strength) {
    const kg = currentWeight(state);
    if (kg) {
      const from = addDays(now, -180);
      const best = {};
      for (const w of ws) {
        if (w.date < from) continue;
        for (const ex of w.exercises) for (const s of workingSets(ex)) { const k = nameOf(setTrack(ex, s)); best[k] = Math.max(best[k] || 0, setE1rm(s)); }
      }
      const strength = {};
      // nur das Verhältnis zum Körpergewicht – keine absoluten Kilos, kein Körpergewicht
      for (const [name, v] of Object.entries(best).sort((a, b) => b[1] - a[1]).slice(0, 40)) strength[name] = round(v / kg, 2);
      if (Object.keys(strength).length) out.strength = strength;
    }
  }

  if (share.consistency) {
    const days = new Set(ws.map((w) => w.date));
    const from28 = addDays(now, -27);
    const n28 = [...days].filter((d) => d >= from28 && d <= now).length;
    const target = weeklyTarget(state);
    // Wochen am Stück mit mindestens 3 Trainings (aktuelle Woche zählt, sobald sie es geschafft hat)
    const countWeek = (ws0) => [...days].filter((d) => d >= ws0 && d <= addDays(ws0, 6)).length;
    let wk = weekStart(now);
    let streak = 0;
    if (countWeek(wk) >= 3) streak++;
    wk = addDays(wk, -7);
    while (countWeek(wk) >= 3) { streak++; wk = addDays(wk, -7); }
    out.consistency = { workouts28: n28, pct: Math.min(100, Math.round((n28 / (target * 4)) * 100)), weekStreak: streak };
  }

  if (share.volume) {
    const from7 = addDays(now, -6);
    let kg7 = 0; let sets7 = 0;
    for (const w of ws) {
      if (w.date < from7 || w.date > now) continue;
      for (const ex of w.exercises) for (const s of workingSets(ex)) { kg7 += setVolume(s); sets7++; }
    }
    out.volume = { kg7: Math.round(kg7), sets7 };
  }

  if (share.prs) {
    const best = {};
    const prs = [];
    for (const w of ws) {
      for (const ex of w.exercises) {
        // pro Spur (einseitig/beidseitig – auch innerhalb einer Übung gemischt) der beste Satz
        const top = {};
        for (const s of workingSets(ex)) { const k = nameOf(setTrack(ex, s)); top[k] = Math.max(top[k] || 0, setE1rm(s)); }
        for (const [k, v] of Object.entries(top)) {
          if (!v) continue;
          if (best[k] && v > best[k]) prs.push({ name: k, date: w.date });
          best[k] = Math.max(best[k] || 0, v);
        }
      }
    }
    const from30 = addDays(now, -29);
    const recent = prs.filter((p) => p.date >= from30);
    // Neueste zuerst; bis 40 (ausklappbar in der Rangliste, 6.12.). Ältere App-Versionen lesen davon nur die ersten 3.
    out.prs = { prs30: recent.length, recent: recent.slice(-40).reverse() };
  }

  // Trainingstage der nächsten 3 Wochen mit Name und Muskelgruppen der Trainings – keine Übungen, keine Gewichte
  if (share.plan) { const p = planShare(state, now); if (p) out.plan = p; }
  return out;
}

// ---------- Veröffentlichen ----------
let pubTimer = null;
export function schedulePublish(ms = 2000) {
  clearTimeout(pubTimer);
  pubTimer = setTimeout(() => publish().catch((e) => console.warn('Teilen fehlgeschlagen', e)), ms);
}

/** Eigene Zusammenfassung hochladen (nur wenn angemeldet, Name gesetzt und etwas geändert). */
export async function publish({ force = false } = {}) {
  const c = sync.getClient();
  const user = sync.getUser();
  const state = store.get();
  const name = state.profile.displayName;
  if (!c || !user || !name) return;
  const row = { user_id: user.id, display_name: name, stats: computeStats(state), updated_at: new Date().toISOString() };
  const fp = user.id + fingerprint({ n: row.display_name, s: row.stats });
  if (!force && localStorage.getItem(PUB_KEY) === fp) return;
  const { error } = await c.from('shared_stats').upsert(row, { onConflict: 'user_id' });
  if (error) throw error;
  localStorage.setItem(PUB_KEY, fp);
}

// ---------- Gruppen ----------
function check({ data, error }) { if (error) throw error; return data; }

/** Alle eigenen Gruppen mit Mitgliedern und deren geteilten Werten. */
export async function loadGroups() {
  const c = sync.getClient();
  const groups = check(await c.from('groups').select('id,name,invite_code,created_at').order('created_at', { ascending: true }));
  if (!groups.length) return { groups: [], members: [], stats: {} };
  const members = check(await c.from('group_members').select('group_id,user_id,display_name,joined_at').in('group_id', groups.map((g) => g.id)));
  const ids = [...new Set(members.map((m) => m.user_id))];
  const rows = check(await c.from('shared_stats').select('user_id,display_name,stats,updated_at').in('user_id', ids));
  const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  return {
    groups: groups.map((g) => ({ ...g, name: str(g.name, 60) })),
    members: members.map((m) => ({ ...m, display_name: str(m.display_name, 40) || '?' })),
    stats: Object.fromEntries(rows.map((r) => [r.user_id, { ...r, display_name: str(r.display_name, 40), stats: cleanStats(r.stats) }])),
  };
}

/**
 * Geteilte Werte anderer prüfen (Fremddaten, evtl. von einer anderen App-Version): nur bekannte Felder mit Zahlen,
 * sonst fällt der Bereich weg (Rangliste zeigt dann „keine Daten“) statt dass die Seite abstürzt.
 */
export function cleanStats(s) {
  const n = (v, max = 1e7) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : null);
  const out = {};
  if (!s || typeof s !== 'object') return out;
  if (s.strength && typeof s.strength === 'object') {
    const st = {};
    for (const [k, v] of Object.entries(s.strength).slice(0, 60)) if (typeof k === 'string' && k.length <= 120 && n(v, 20) != null) st[k] = v;
    if (Object.keys(st).length) out.strength = st;
  }
  const c = s.consistency;
  if (c && n(c.pct, 100) != null && n(c.workouts28, 28) != null) out.consistency = { pct: c.pct, workouts28: c.workouts28, weekStreak: n(c.weekStreak, 10000) ?? 0 };
  const v = s.volume;
  if (v && n(v.kg7) != null) out.volume = { kg7: v.kg7, sets7: n(v.sets7, 10000) ?? 0 };
  const p = s.prs;
  if (p && n(p.prs30, 10000) != null) {
    const recent = (Array.isArray(p.recent) ? p.recent : []).slice(0, 40)
      .filter((x) => x && typeof x.name === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x.date || '')).map((x) => ({ name: x.name.slice(0, 120), date: x.date }));
    out.prs = { prs30: p.prs30, recent };
  }
  const pl = cleanPlan(s.plan);
  if (pl) out.plan = pl;
  return out;
}

export async function createGroup(groupName) {
  const name = store.get().profile.displayName;
  const g = check(await sync.getClient().rpc('create_group', { group_name: groupName, member_name: name }));
  await publish({ force: true });
  return g;
}

export async function joinGroup(code) {
  const name = store.get().profile.displayName;
  const g = check(await sync.getClient().rpc('join_group', { code, member_name: name }));
  await publish({ force: true });
  return g;
}

export async function renameGroup(gid, groupName) {
  return check(await sync.getClient().rpc('rename_group', { gid, group_name: groupName }));
}

export async function leaveGroup(gid) {
  check(await sync.getClient().rpc('leave_group', { gid }));
}

export async function setDisplayName(name) {
  store.update((s) => { s.profile.displayName = name; });
  const c = sync.getClient();
  if (c && sync.getUser()) {
    check(await c.rpc('set_display_name', { member_name: name }));
    await publish({ force: true });
  }
}

/** Fehler in einen Text-Schlüssel übersetzen. */
export function errorKey(e) {
  const msg = (e?.message || '').toLowerCase();
  if (msg.includes('invalid code')) return 'friends.errCode';
  if (msg.includes('group full')) return 'friends.errFull';
  if (msg.includes('too many groups')) return 'friends.errTooMany';
  if (msg.includes('invalid name')) return 'friends.errGroupName';
  if (msg.includes('could not find the function') || msg.includes('rename_group')) return 'friends.errSqlMissing';
  if (msg.includes('fetch') || msg.includes('network') || navigator.onLine === false) return 'auth.errNetwork';
  return 'auth.errUnknown';
}

// Nach jedem erfolgreichen Sync die Zusammenfassung aktualisieren
sync.onStatus((st) => { if (st.state === 'idle' && st.user) schedulePublish(1500); });
