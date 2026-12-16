import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeSnapshot, diffSnapshots, appendSnapshot, trendPoints } from '../src/lib/snapshots.js';

const trace = (reqStatus, riskStatus) => ({
  requirements: Object.entries(reqStatus).map(([key, status]) => ({ key, status, summary: key })),
  risks: Object.entries(riskStatus).map(([key, status]) => ({ key, status, summary: key })),
  tests: [],
});
const sum = (readiness) => ({ readiness, readinessLabel: 'x', verifiedCoverage: 1, testCoverage: 2, riskControl: 3, gapCount: 4, criticalGaps: 0 });

test('makeSnapshot stores metrics and per-item statuses', () => {
  const s = makeSnapshot(trace({ 'P-1': 'UNTESTED' }, { 'P-9': 'UNMITIGATED' }), sum(40), { at: '2026-12-14T10:00:00Z', by: 'acc1', note: 'Baseline' });
  assert.equal(s.readiness, 40);
  assert.equal(s.at, '2026-12-14T10:00:00Z');
  assert.deepEqual(s.statuses, { 'P-1': 'UNTESTED', 'P-9': 'UNMITIGATED' });
  assert.equal(s.note, 'Baseline');
});

test('diffSnapshots lists improvements, regressions, added and removed items', () => {
  const a = makeSnapshot(trace({ 'P-1': 'UNTESTED', 'P-2': 'VERIFIED', 'P-3': 'PARTIAL' }, { 'P-9': 'UNMITIGATED' }), sum(40), { at: 't1' });
  const b = makeSnapshot(trace({ 'P-1': 'PARTIAL', 'P-2': 'PARTIAL', 'P-4': 'UNTESTED' }, { 'P-9': 'CONTROLLED' }), sum(70), { at: 't2' });
  const d = diffSnapshots(a, b);
  assert.equal(d.readinessDelta, 30);
  assert.deepEqual(d.improved.map((x) => `${x.key}:${x.from}>${x.to}`), ['P-1:UNTESTED>PARTIAL', 'P-9:UNMITIGATED>CONTROLLED']);
  assert.deepEqual(d.regressed.map((x) => x.key), ['P-2']);
  assert.deepEqual(d.added, ['P-4']);
  assert.deepEqual(d.removed, ['P-3']);
  assert.equal(diffSnapshots(null, b), null);
});

test('appendSnapshot keeps the newest 30', () => {
  let list = [];
  for (let i = 0; i < 35; i++) list = appendSnapshot(list, { at: `t${i}`, readiness: i });
  assert.equal(list.length, 30);
  assert.equal(list[0].at, 't5');
  assert.equal(list[29].at, 't34');
});

test('trendPoints gives chart rows with short labels', () => {
  const pts = trendPoints([{ at: '2026-12-14T10:00:00.000Z', readiness: 49 }, { at: '2026-12-15T09:30:00.000Z', readiness: 88 }]);
  assert.deepEqual(pts, [
    { label: 'Dec 14 10:00', readiness: 49 },
    { label: 'Dec 15 09:30', readiness: 88 },
  ]);
});
