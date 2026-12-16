import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  classify,
  normalizeIssue,
  buildTrace,
  findGaps,
  summarize,
  issueTrace,
  renderConfluenceMatrix,
} from '../src/lib/trace.js';

const raw = (key, { type = 'Task', labels = [], done = false, links = [], priority = 'Medium', summary } = {}) => ({
  key,
  fields: {
    summary: summary || `${key} summary`,
    issuetype: { name: type },
    labels,
    priority: { name: priority },
    status: { name: done ? 'Done' : 'To Do', statusCategory: { key: done ? 'done' : 'new' } },
    issuelinks: links.map((l) => ({
      type: { name: 'Relates', inward: 'relates to', outward: 'relates to' },
      outwardIssue: { key: l },
    })),
  },
});

test('classify uses labels first, then issue type names', () => {
  assert.equal(classify({ type: 'Task', labels: ['requirement'] }), 'requirement');
  assert.equal(classify({ type: 'Task', labels: ['REQ'] }), 'requirement');
  assert.equal(classify({ type: 'Test', labels: [] }), 'test');
  assert.equal(classify({ type: 'Hazard', labels: [] }), 'risk');
  assert.equal(classify({ type: 'Story', labels: ['frontend'] }), null);
});

test('normalizeIssue collects links in both directions and severity', () => {
  const issue = normalizeIssue({
    key: 'P-1',
    fields: {
      summary: 's',
      issuetype: { name: 'Task' },
      labels: ['risk', 'sev-critical'],
      status: { name: 'Open', statusCategory: { key: 'new' } },
      issuelinks: [
        { type: { name: 'Relates' }, outwardIssue: { key: 'P-2' } },
        { type: { name: 'Blocks' }, inwardIssue: { key: 'P-3' } },
      ],
    },
  });
  assert.deepEqual(issue.links.sort(), ['P-2', 'P-3']);
  assert.equal(issue.role, 'risk');
  assert.equal(issue.severity, 'critical');
  assert.equal(issue.done, false);
});

function fixture() {
  return [
    raw('P-1', { labels: ['requirement'], links: ['P-10', 'P-11', 'P-20'] }), // tests: 10 done, 11 not -> PARTIAL
    raw('P-2', { labels: ['requirement'], links: ['P-12'] }), // test 12 done -> VERIFIED
    raw('P-3', { labels: ['requirement'], links: ['P-21'] }), // no tests -> UNTESTED
    raw('P-10', { labels: ['test'], done: true, links: ['P-1'] }),
    raw('P-11', { labels: ['test'], links: ['P-1'] }),
    raw('P-12', { labels: ['test'], done: true, links: ['P-2'] }),
    raw('P-13', { labels: ['test'], done: true }), // orphan
    raw('P-20', { labels: ['risk', 'sev-high'], links: ['P-1'] }), // mitigated by PARTIAL req
    raw('P-21', { labels: ['risk'], links: ['P-3'] }), // mitigated by UNTESTED req
    raw('P-22', { labels: ['risk'], priority: 'Highest' }), // unmitigated, critical
    raw('P-23', { labels: ['risk', 'sev-low'], links: ['P-2'] }), // controlled
    raw('P-99', { type: 'Story' }), // ignored
  ];
}

test('buildTrace computes requirement, risk and test status', () => {
  const t = buildTrace(fixture());
  const req = Object.fromEntries(t.requirements.map((r) => [r.key, r]));
  assert.equal(req['P-1'].status, 'PARTIAL');
  assert.deepEqual(req['P-1'].tests.map((x) => x.key), ['P-10', 'P-11']);
  assert.deepEqual(req['P-1'].risks.map((x) => x.key), ['P-20']);
  assert.equal(req['P-2'].status, 'VERIFIED');
  assert.equal(req['P-3'].status, 'UNTESTED');

  const risk = Object.fromEntries(t.risks.map((r) => [r.key, r]));
  assert.equal(risk['P-20'].status, 'MITIGATION_UNVERIFIED');
  assert.equal(risk['P-21'].status, 'MITIGATION_UNVERIFIED');
  assert.equal(risk['P-22'].status, 'UNMITIGATED');
  assert.equal(risk['P-22'].severity, 'critical');
  assert.equal(risk['P-23'].status, 'CONTROLLED');

  const tests = Object.fromEntries(t.tests.map((r) => [r.key, r]));
  assert.equal(tests['P-13'].orphan, true);
  assert.equal(tests['P-10'].orphan, false);
  assert.equal(t.ignored, 1);
});

test('findGaps orders by severity and explains each gap', () => {
  const gaps = findGaps(buildTrace(fixture()));
  const kinds = gaps.map((g) => `${g.kind}:${g.key}`);
  assert.deepEqual(kinds, [
    'UNMITIGATED_RISK:P-22',
    'UNTESTED_REQUIREMENT:P-3',
    'MITIGATION_UNVERIFIED:P-20',
    'MITIGATION_UNVERIFIED:P-21',
    'TESTS_NOT_PASSED:P-1',
    'ORPHAN_TEST:P-13',
  ]);
  assert.equal(gaps[0].severity, 'critical');
  assert.match(gaps[1].fix, /test/i);
});

test('summarize computes coverage percentages and readiness', () => {
  const s = summarize(buildTrace(fixture()));
  assert.equal(s.requirements, 3);
  assert.equal(s.verified, 1);
  assert.equal(s.testCoverage, 67); // 2 of 3 have tests
  assert.equal(s.verifiedCoverage, 33);
  assert.equal(s.risks, 4);
  assert.equal(s.riskControl, 25); // 1 of 4 controlled
  assert.equal(s.gapCount, 6);
  assert.equal(s.criticalGaps, 1);
  assert.ok(s.readiness >= 0 && s.readiness <= 100);
  assert.equal(s.readinessLabel, 'Not ready');
});

test('empty project gives a helpful zero summary', () => {
  const s = summarize(buildTrace([]));
  assert.equal(s.requirements, 0);
  assert.equal(s.testCoverage, 0);
  assert.equal(s.readiness, 0);
});

test('issueTrace explains one issue from any role', () => {
  const t = buildTrace(fixture());
  const r = issueTrace(t, 'P-3');
  assert.equal(r.role, 'requirement');
  assert.equal(r.status, 'UNTESTED');
  assert.equal(r.gaps.length, 1);
  const tt = issueTrace(t, 'P-11');
  assert.equal(tt.role, 'test');
  assert.deepEqual(tt.requirements.map((x) => x.key), ['P-1']);
  assert.equal(issueTrace(t, 'P-99').role, null);
});

test('renderConfluenceMatrix escapes text and links issues', () => {
  const issues = fixture();
  issues[0].fields.summary = 'Dose <limit> & alarm';
  const html = renderConfluenceMatrix(buildTrace(issues), {
    projectKey: 'P',
    baseUrl: 'https://x.atlassian.net',
    generatedAt: '2026-12-14',
  });
  assert.match(html, /Dose &lt;limit&gt; &amp; alarm/);
  assert.match(html, /href="https:\/\/x\.atlassian\.net\/browse\/P-1"/);
  assert.match(html, /ac:name="status"/);
  assert.doesNotMatch(html, /<limit>/);
});
