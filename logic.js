// 4TTUDE core logic: pure functions (no DOM), shared by the app and test.js.
(function (root) {
  const L = {};
  const WORKING = st => st.type !== 'warmup' && st.reps > 0;
  L.WORKING = WORKING;
  L.GROUPS = ['chest', 'back', 'shoulders', 'arms', 'legs', 'core', 'cardio', 'other'];

  L.emptyState = () => ({
    app: '4ttude', v: 2, exercises: [], sessions: [], routines: [], body: {}, achievements: {},
    settings: { bar: 20, plates: [25, 20, 15, 10, 5, 2.5, 1.25], lastBackup: null }, legacyDaily: {},
  });

  // ── Scores, volume, PRs ──
  // Estimated one-rep max (Epley) for weighted sets; plain reps for bodyweight sets.
  L.score = st => (st.weight > 0 ? st.weight * (1 + st.reps / 30) : st.reps);
  L.volume = s => s.items.reduce((a, it) => a + it.sets.reduce((b, st) => b + (WORKING(st) ? st.reps * (st.weight || 0) : 0), 0), 0);
  L.countSets = s => s.items.reduce((a, it) => a + it.sets.filter(st => st.reps > 0).length, 0);

  // base = best score before this exercise today (null = never done, so nothing can be a PR).
  L.flagSets = (base, sets) => {
    let run = base;
    return sets.map(st => {
      if (!WORKING(st)) return false;
      const sc = L.score(st);
      if (run == null) { run = sc; return false; }
      if (sc > run + 1e-9) { run = sc; return base != null; }
      return false;
    });
  };

  // Recomputed from history every time, so deleting a session can never leave a stale PR behind.
  L.computePRs = sessions => {
    const best = {}, flags = new Set(), prSessions = new Set();
    [...sessions].sort((a, b) => (a.date < b.date ? -1 : 1)).forEach(s => {
      s.items.forEach((it, ii) => {
        const base = best[it.exId] ? best[it.exId].score : null;
        L.flagSets(base, it.sets).forEach((f, si) => { if (f) { flags.add(`${s.id}:${ii}:${si}`); prSessions.add(s.id); } });
        it.sets.forEach(st => {
          if (!WORKING(st)) return;
          const sc = L.score(st);
          if (!best[it.exId] || sc > best[it.exId].score) best[it.exId] = { score: sc, weight: st.weight, reps: st.reps, date: s.date };
        });
      });
    });
    return { best, flags, prSessions };
  };

  L.lastTime = (sessions, exId) => {
    let hit = null;
    sessions.forEach(s => {
      const it = s.items.find(x => x.exId === exId);
      if (it && (!hit || s.date > hit.date)) hit = { date: s.date, sets: it.sets.filter(st => st.reps > 0) };
    });
    return hit && hit.sets.length ? hit : null;
  };

  L.recentExIds = (sessions, n) => {
    const ids = [];
    [...sessions].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, n).forEach(s => s.items.forEach(it => { if (!ids.includes(it.exId)) ids.push(it.exId); }));
    return ids;
  };

  // ── Progression rules: add load at the rep ceiling; deload / swap when stuck ──
  const STALL_AFTER = 3, SWAP_AFTER = 6, STALL_WINDOW = 8;
  L.advice = (sessions, exId, rule = {}) => {
    const h = [];
    [...sessions].sort((a, b) => (a.date < b.date ? -1 : 1)).forEach(s => {
      const it = s.items.find(x => x.exId === exId);
      const sets = it ? it.sets.filter(WORKING) : [];
      if (!sets.length) return;
      const maxW = Math.max(...sets.map(x => x.weight || 0));
      const top = sets.filter(x => (x.weight || 0) === maxW);
      const score = maxW > 0 ? Math.max(...sets.map(L.score)) : sets.reduce((a, x) => a + x.reps, 0);
      h.push({ maxW, topN: top.length, minReps: Math.min(...top.map(x => x.reps)), score });
    });
    if (h.length < 3) return { status: null };
    const last = h[h.length - 1], ceil = rule.repMax || 12;
    if (last.topN >= 2 && last.minReps >= ceil) {
      const inc = rule.inc || (last.maxW >= 20 ? 2.5 : 1);
      const next = last.maxW > 0 ? last.maxW + inc : null;
      return { status: 'up', next, text: next ? `All ${last.topN} sets hit ${last.minReps}+ reps at ${last.maxW}kg. Go up to ${next}kg` : `${last.minReps}+ reps on every set. Add weight or slow the tempo` };
    }
    const win = h.slice(-STALL_WINDOW), best = Math.max(...win.map(x => x.score));
    const since = win.length - 1 - win.findIndex(x => x.score === best);
    if (since >= SWAP_AFTER) return { status: 'swap', text: `No progress in ${since} sessions. Swap for a variation (angle, grip or machine)` };
    if (since >= STALL_AFTER) return { status: 'deload', text: `No progress in ${since} sessions. Drop weight ~10% and rebuild reps, or change the rep range` };
    return { status: 'ok' };
  };

  // ── Plates ──
  L.plates = (target, bar, list) => {
    let side = (target - bar) / 2;
    if (!(side >= 0)) return null;
    const out = [];
    [...list].sort((a, b) => b - a).forEach(p => { while (side + 1e-9 >= p) { out.push(p); side -= p; } });
    return { perSide: out, left: Math.round(side * 1000) / 1000 };
  };

  // ── Streak, levels, trophies ──
  L.weekStart = date => { const d = new Date(date); const day = d.getDay(); d.setDate(d.getDate() - day + (day === 0 ? -6 : 1)); d.setHours(0, 0, 0, 0); return d; };
  L.streak = sessions => {
    const wk = new Set(sessions.map(s => L.weekStart(s.date).toISOString()));
    let n = 0; const c = L.weekStart(new Date());
    while (wk.has(c.toISOString())) { n++; c.setDate(c.getDate() - 7); }
    return n;
  };
  L.LEVELS = [
    { min: 0, name: 'Novice', color: '#8a92a3' }, { min: 500, name: 'Beginner', color: '#4ade80' },
    { min: 1500, name: 'Intermediate', color: '#7dd3fc' }, { min: 3500, name: 'Advanced', color: '#6ee7b7' },
    { min: 7000, name: 'Expert', color: '#fb923c' }, { min: 12000, name: 'Elite', color: '#fbbf24' },
    { min: 20000, name: 'Legend', color: '#a78bfa' },
  ];
  L.xp = (sessions, pr) => Math.round(sessions.reduce((a, s) => a + L.countSets(s) * 10 + L.volume(s) / 100 + (pr.prSessions.has(s.id) ? 50 : 0), 0));
  L.level = xp => { let l = 0; L.LEVELS.forEach((lv, i) => { if (xp >= lv.min) l = i; }); return l; };
  const totalVol = c => c.sessions.reduce((a, s) => a + L.volume(s), 0);
  L.ACH = [
    { id: 'first_session', icon: '🏋️', name: 'First Rep', desc: 'Log your first session', check: c => c.sessions.length >= 1 },
    { id: 'sessions_10', icon: '💪', name: '10 Sessions', desc: 'Complete 10 workouts', check: c => c.sessions.length >= 10 },
    { id: 'sessions_50', icon: '🔥', name: '50 Sessions', desc: 'Complete 50 workouts', check: c => c.sessions.length >= 50 },
    { id: 'sessions_100', icon: '🏅', name: '100 Sessions', desc: 'Complete 100 workouts', check: c => c.sessions.length >= 100 },
    { id: 'first_pr', icon: '🏆', name: 'First PR', desc: 'Set your first personal record', check: c => c.pr.flags.size >= 1 },
    { id: 'pr_5', icon: '⚡', name: 'PR Machine', desc: 'Set 5 personal records', check: c => c.pr.flags.size >= 5 },
    { id: 'streak_2', icon: '🗓️', name: 'Consistent', desc: 'Train 2 weeks in a row', check: c => L.streak(c.sessions) >= 2 },
    { id: 'streak_4', icon: '📅', name: 'Dedicated', desc: 'Train 4 weeks in a row', check: c => L.streak(c.sessions) >= 4 },
    { id: 'streak_8', icon: '🌟', name: 'Unstoppable', desc: 'Train 8 weeks in a row', check: c => L.streak(c.sessions) >= 8 },
    { id: 'vol_100k', icon: '🦾', name: '100K Club', desc: 'Lift 100,000 kg total', check: c => totalVol(c) >= 1e5 },
    { id: 'vol_1m', icon: '🚀', name: '1 Million kg', desc: 'Lift 1,000,000 kg total', check: c => totalVol(c) >= 1e6 },
    { id: 'balanced', icon: '⚖️', name: 'Balanced', desc: 'Train 4+ muscle groups', check: c => { const g = new Set(); c.sessions.slice(0, 20).forEach(s => s.items.forEach(it => g.add(c.groupOf(it.exId)))); return g.size >= 4; } },
    { id: 'sets_500', icon: '🎯', name: '500 Sets', desc: 'Log 500 total sets', check: c => c.sessions.reduce((a, s) => a + L.countSets(s), 0) >= 500 },
  ];

  // ── Body ──
  L.movingAvg = (pts, days = 7) => pts.map(p => {
    const t = new Date(p.date + 'T12:00:00').getTime();
    const w = pts.filter(q => { const u = new Date(q.date + 'T12:00:00').getTime(); return u <= t && t - u < days * 864e5; });
    return { date: p.date, v: w.reduce((a, q) => a + q.v, 0) / w.length };
  });

  // ── Exercise library ──
  const normEx = n => n.toLowerCase().replace(/dum?b?e?l+s?/g, 'dumbbell').replace(/[^a-z0-9]/g, '').replace(/s$/, '');
  const lev = (a, b) => {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
  };
  // Same exercise if names match after tidying, or differ by one typo (names of 6+ letters).
  L.sameEx = (a, b) => { const x = normEx(a), y = normEx(b); return x === y || (Math.min(x.length, y.length) >= 6 && lev(x, y) <= 1); };
  L.similar = (S, name) => S.exercises.filter(e => L.sameEx(e.name, name) || (e.aliases || []).some(a => L.sameEx(a, name)));
  L.findEx = (S, name) => { const k = name.toLowerCase().trim(); return S.exercises.find(e => e.name.toLowerCase() === k || (e.aliases || []).includes(k)); };
  L.nextId = (S, p) => p + (1 + Math.max(0, ...S.exercises.map(e => parseInt(String(e.id).slice(1)) || 0)));

  // Group guess: word-based so "Cable" never matches "ab".
  L.guessGroup = name => {
    const n = name.toLowerCase();
    const rules = [['core', /\b(crunch|plank|sit.?up|twist|roller|leg raise|ab|abs)\b/], ['shoulders', /(lateral|lat raise|front raise|rear delt|overhead press|shoulder|arnold|upright row|bent.?over seated|reverse fl|face pull)/],
      ['legs', /(squat|leg|lunge|calf|hamstring|glute|hip thrust|rdl)/], ['arms', /(curl|tricep|extension|skull|dip|pushdown|push down|kickback)/],
      ['back', /(row|pull|lat |shrug|deadlift|pullover|back ext)/], ['chest', /(bench|chest|fly|flye|pec|push.?up|cross)/]];
    const hit = rules.find(([, re]) => re.test(n));
    return hit ? hit[0] : 'other';
  };

  L.mergeEx = (S, from, to) => {
    if (from === to) return;
    const f = S.exercises.find(e => e.id === from), t = S.exercises.find(e => e.id === to);
    if (!f || !t) return;
    t.aliases = [...new Set([...(t.aliases || []), f.name.toLowerCase(), ...(f.aliases || [])])];
    S.sessions.forEach(s => {
      const out = [];
      s.items.forEach(it => { if (it.exId === from) it.exId = to; const m = out.find(x => x.exId === it.exId); if (m) m.sets.push(...it.sets); else out.push(it); });
      s.items = out;
    });
    S.routines.forEach(r => { r.items.forEach(it => { if (it.exId === from) it.exId = to; }); r.items = r.items.filter((it, i, a) => a.findIndex(x => x.exId === it.exId) === i); });
    S.exercises = S.exercises.filter(e => e.id !== from);
  };

  // ── Import from IronLog v1 (also used for the copy found on the same phone) ──
  L.importV1 = old => {
    const S = L.emptyState();
    const use = {};
    (old.sessions || []).forEach(s => s.exercises.forEach(e => { const n = e.name.trim(); use[n] = (use[n] || 0) + e.sets.length; }));
    (old.templates || []).forEach(t => t.exercises.forEach(n => { n = n.trim(); use[n] = use[n] || 0; }));
    const names = Object.keys(use).sort((a, b) => use[b] - use[a] || a.localeCompare(b));
    const groups = [];
    names.forEach(n => { const g = groups.find(g => g.some(m => L.sameEx(m, n))); if (g) g.push(n); else groups.push([n]); });
    const map = {}, mm = old.muscleMap || {};
    groups.forEach((g, i) => {
      const id = 'x' + (i + 1);
      const grp = g.map(n => mm[n.toLowerCase()]).find(Boolean) || L.guessGroup(g[0]);
      S.exercises.push({ id, name: g[0], group: L.GROUPS.includes(grp) ? grp : 'other', aliases: g.slice(1).map(n => n.toLowerCase()) });
      g.forEach(n => { map[n.toLowerCase()] = id; });
    });
    S.sessions = (old.sessions || []).map(s => {
      const items = [];
      s.exercises.forEach(e => {
        const exId = map[e.name.trim().toLowerCase()];
        const sets = e.sets.map(st => ({ weight: st.weight === 'BW' ? 0 : parseFloat(st.weight) || 0, reps: +st.reps || 0, type: 'normal' }));
        const m = items.find(x => x.exId === exId);
        if (m) m.sets.push(...sets); else items.push({ exId, sets });
      });
      return { id: s.id, date: s.date, name: s.name, duration: s.duration || null, note: [s.preNote, s.postNote].filter(Boolean).join(' · '), items };
    }).sort((a, b) => (a.date < b.date ? 1 : -1));
    S.routines = (old.templates || []).map((t, i) => ({
      id: 'r' + (i + 1), name: t.name,
      items: [...new Set(t.exercises.map(n => map[n.trim().toLowerCase()]))].map(exId => ({ exId, sets: 3, repMin: 8, repMax: 12, inc: null })),
    }));
    S.achievements = { ...(old.achievements || {}) };
    Object.entries(old.daily || {}).forEach(([d, e]) => { if (e && e.weight) S.body[d] = { weight: e.weight }; });
    S.legacyDaily = old.daily || {};
    return { state: S, report: { names: names.length, exercises: S.exercises.length, merged: groups.filter(g => g.length > 1).map(g => g.join(' = ')) } };
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = L; else root.L = L;
})(typeof window !== 'undefined' ? window : globalThis);
