// Run: node test.js [path-to-ironlog-backup.json]
const fs = require('fs'), assert = require('assert');
const L = require('./logic.js');
const cands = [process.argv[2], 'testdata/ironlog-backup.json', process.env.USERPROFILE + '/Downloads/ironlog-backup-2026-10-28.json'].filter(Boolean);
const file = cands.find(f => fs.existsSync(f));
// No real backup on this PC: use a small made-up one with the same quirks (typos, BW sets, routines).
const mk = (id, d, ex) => ({ id, name: 'W', date: d, exercises: ex, volume: 0, preNote: '', postNote: '', duration: 600 });
const sets = (w, r, n = 3) => Array.from({ length: n }, () => ({ reps: r, weight: w, isPR: false }));
const fake = {
  sessions: [1, 2, 3, 4].map(i => mk(i, '2026-10-0' + i + 'T10:00:00Z', [
    { name: 'Leg Raise', sets: sets(10, 11 + (i > 2 ? 1 : 0)) }, { name: i % 2 ? 'Dumbell Curls' : 'Dumbbell Curls', sets: sets(12, 10) },
    { name: 'Pull ups', sets: [{ reps: 8, weight: 'BW', isPR: false }] }])),
  templates: [{ name: 'A', exercises: ['Leg Raise', 'Dumbell Curls'] }], muscleMap: { 'leg raise': 'core' }, achievements: { first_session: 1 }, daily: { '2026-04-14': { weight: 93.4 } },
};
fake.sessions.forEach(s => { s.volume = s.exercises.reduce((a, e) => a + e.sets.reduce((b, x) => b + (x.weight === 'BW' ? 0 : x.reps * x.weight), 0), 0); });
const old = file ? JSON.parse(fs.readFileSync(file, 'utf8')) : fake;
const real = !!file;
const { state: S, report } = L.importV1(old);

// Nothing lost in the import
assert.strictEqual(S.sessions.length, old.sessions.length, 'session count');
const setsOld = old.sessions.reduce((a, s) => a + s.exercises.reduce((b, e) => b + e.sets.length, 0), 0);
assert.strictEqual(S.sessions.reduce((a, s) => a + s.items.reduce((b, it) => b + it.sets.length, 0), 0), setsOld, 'set count');
old.sessions.forEach(o => { const n = S.sessions.find(s => s.id === o.id); assert(Math.abs(L.volume(n) - o.volume) < 1, 'volume ' + o.id); });
assert.strictEqual(S.routines.length, old.templates.length, 'routines');
S.sessions.forEach(s => s.items.forEach(it => assert(S.exercises.some(e => e.id === it.exId), 'dangling exId')));
assert(S.exercises.length < report.names, 'duplicates merged: ' + S.exercises.length);
if (real) assert(S.exercises.length >= 70, 'too many merged');

// PRs: far fewer than v1's 207 flagged sets, none for first-ever sets
const pr = L.computePRs(S.sessions);
if (real) assert(pr.flags.size < 207 && pr.flags.size > 0, 'PR count ' + pr.flags.size);

// Pure helpers
assert.deepStrictEqual(L.plates(100, 20, [25, 20, 15, 10, 5, 2.5, 1.25]).perSide, [25, 15]);
assert.deepStrictEqual(L.plates(82.5, 20, [25, 20, 15, 10, 5, 2.5, 1.25]).perSide, [25, 5, 1.25]);
assert.strictEqual(L.plates(10, 20, [5]), null);
assert.deepStrictEqual(L.flagSets(100, [{ weight: 60, reps: 10 }, { weight: 80, reps: 10 }]), [false, true]);
assert.deepStrictEqual(L.flagSets(null, [{ weight: 60, reps: 10 }, { weight: 80, reps: 10 }]), [false, false]);
assert.deepStrictEqual(L.flagSets(50, [{ weight: 80, reps: 10, type: 'warmup' }]), [false]);
const leg = S.exercises.find(e => e.name === 'Leg Raise');
assert.strictEqual(L.advice(S.sessions, leg.id).status, 'up');

// Merge keeps every set
const a = S.exercises[0], b = S.exercises[1];
const before = S.sessions.reduce((n, s) => n + L.countSets(s), 0);
L.mergeEx(S, b.id, a.id);
assert.strictEqual(S.sessions.reduce((n, s) => n + L.countSets(s), 0), before, 'merge loses sets');

console.log(real ? 'REAL backup: ' + file : 'FAKE backup (real one not found)');
console.log(`OK  ${S.sessions.length} sessions, ${report.names} names -> ${report.exercises} exercises, ${pr.flags.size} PR sets (v1 flagged 207)`);
console.log('Merged:\n  ' + report.merged.join('\n  '));
