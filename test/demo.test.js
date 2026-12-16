import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEMO_ITEMS, demoIssuePayloads, demoLinks, demoDoneKeys } from '../src/lib/demo.js';
import { buildTrace, findGaps, summarize } from '../src/lib/trace.js';

// Simulate what Jira will hold after seeding, then check the demo tells the intended story.
function simulate() {
  const keyById = Object.fromEntries(DEMO_ITEMS.map((it, i) => [it.id, `PUMP-${i + 1}`]));
  const payloads = demoIssuePayloads();
  const links = demoLinks(keyById);
  const done = new Set(demoDoneKeys(keyById));
  return DEMO_ITEMS.map((it, i) => {
    const key = keyById[it.id];
    return {
      key,
      fields: {
        summary: payloads[i].summary,
        labels: payloads[i].labels,
        issuetype: { name: 'Task' },
        status: { name: done.has(key) ? 'Done' : 'To Do', statusCategory: { key: done.has(key) ? 'done' : 'new' } },
        issuelinks: links.filter(([a]) => a === key).map(([, b]) => ({ type: { name: 'Relates' }, outwardIssue: { key: b } })),
      },
    };
  });
}

test('demo project starts not ready, with one gap of each kind', () => {
  const trace = buildTrace(simulate());
  const gaps = findGaps(trace);
  const s = summarize(trace, gaps);
  assert.equal(s.requirements, 8);
  assert.equal(s.risks, 7);
  assert.equal(s.tests, 9);
  assert.equal(s.readinessLabel, 'Not ready');
  const kinds = new Set(gaps.map((g) => g.kind));
  for (const k of ['UNMITIGATED_RISK', 'UNTESTED_REQUIREMENT', 'MITIGATION_UNVERIFIED', 'TESTS_NOT_PASSED', 'ORPHAN_TEST']) {
    assert.ok(kinds.has(k), `missing ${k}`);
  }
  assert.equal(gaps[0].kind, 'UNMITIGATED_RISK');
  assert.match(gaps[0].summary, /Free-flow/);
});
