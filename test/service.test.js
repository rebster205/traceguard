// End-to-end test of the service layer against an in-memory fake of the Jira and Confluence REST APIs.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

const db = { issues: [], seq: 0, pages: [] };
const json = (status, body) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
const calls = [];

function jira(path, opts = {}) {
  const body = opts.body ? JSON.parse(opts.body) : null;
  calls.push(`${opts.method || 'GET'} ${path}`);
  if (path === '/rest/api/3/search/jql') {
    const project = /project = "(\w+)"/.exec(body.jql)[1];
    return json(200, { issues: db.issues.filter((i) => i.key.startsWith(project + '-')) });
  }
  if (path === '/rest/api/3/serverInfo') return json(200, { baseUrl: 'https://demo.atlassian.net' });
  if (/\/issue\/createmeta\/\w+\/issuetypes$/.test(path))
    return json(200, { issueTypes: [{ id: '1', name: 'Epic' }, { id: '2', name: 'Task' }, { id: '3', name: 'Sub-task', subtask: true }] });
  if (path === '/rest/api/3/issue/bulk') {
    const issues = body.issueUpdates.map(({ fields }) => {
      assert.equal(fields.issuetype.id, '2');
      const key = `${fields.project.key}-${++db.seq}`;
      db.issues.push({
        key,
        fields: { summary: fields.summary, labels: fields.labels, issuetype: { name: 'Task' }, status: { name: 'To Do', statusCategory: { key: 'new' } }, issuelinks: [] },
      });
      return { key };
    });
    return json(201, { issues, errors: [] });
  }
  if (path === '/rest/api/3/issueLink') {
    const from = db.issues.find((i) => i.key === body.outwardIssue.key);
    from.fields.issuelinks.push({ type: { name: body.type.name }, outwardIssue: { key: body.inwardIssue.key } });
    // Real Jira answers 201 with an empty body here.
    return { ok: true, status: 201, json: async () => JSON.parse(''), text: async () => '' };
  }
  const t = /\/issue\/([\w-]+)\/transitions$/.exec(path);
  if (t && (opts.method || 'GET') === 'GET') return json(200, { transitions: [{ id: '31', to: { statusCategory: { key: 'done' } } }] });
  if (t) {
    db.issues.find((i) => i.key === t[1]).fields.status = { name: 'Done', statusCategory: { key: 'done' } };
    return json(204, null);
  }
  return json(404, { error: `no fake for ${path}` });
}

function confluence(path, opts = {}) {
  calls.push(`${opts.method || 'GET'} ${path}`);
  if (path.startsWith('/wiki/api/v2/spaces?keys=')) {
    const key = path.split('=')[1];
    return json(200, { results: key === 'QA' ? [{ id: '77', key: 'QA', name: 'Quality' }] : [] });
  }
  if (path.startsWith('/wiki/api/v2/spaces')) return json(200, { results: [{ id: '77', key: 'QA', name: 'Quality' }] });
  if (path === '/wiki/api/v2/pages') {
    const body = JSON.parse(opts.body);
    db.pages.push(body);
    return json(200, { id: '900', title: body.title, _links: { base: 'https://demo.atlassian.net/wiki', webui: '/spaces/QA/pages/900' } });
  }
  return json(404, {});
}

const route = (strings, ...vals) => strings.reduce((s, str, i) => s + str + (i < vals.length ? encodeURIComponent(vals[i]).replace(/%2F/g, '/') : ''), '');
const client = { requestJira: async (p, o) => jira(p, o), requestConfluence: async (p, o) => confluence(p, o) };
mock.module('@forge/api', { defaultExport: { asUser: () => client, asApp: () => client }, namedExports: { route } });
mock.module('@forge/resolver', {
  defaultExport: class {
    constructor() { this.defs = {}; }
    define(name, fn) { this.defs[name] = fn; }
    getDefinitions() { return this.defs; }
  },
});

const store = new Map();
mock.module('@forge/kvs', {
  namedExports: {
    kvs: {
      get: async (k) => (store.has(k) ? structuredClone(store.get(k)) : undefined),
      set: async (k, v) => void store.set(k, structuredClone(v)),
    },
  },
});

const idx = await import('../src/index.js');

test('demo seeding builds the intended story and refuses to seed twice', async () => {
  const resolver = idx.handler;
  const res = await resolver.seedDemo({ payload: { projectKey: 'PUMP' }, context: {} });
  assert.equal(res.seeded, true);
  assert.equal(res.created, 24);
  const again = await resolver.seedDemo({ payload: { projectKey: 'PUMP' }, context: {} });
  assert.equal(again.seeded, false);

  // A seed cut off after the issues were created (no links, nothing done) resumes instead of refusing.
  const saved = db.issues.map((i) => ({ key: i.key, links: i.fields.issuelinks, status: i.fields.status }));
  for (const i of db.issues) {
    i.fields.issuelinks = [];
    i.fields.status = { name: 'To Do', statusCategory: { key: 'new' } };
  }
  const resumed = await resolver.seedDemo({ payload: { projectKey: 'PUMP' }, context: {} });
  assert.equal(resumed.seeded, true);
  assert.equal(resumed.created, 0);
  assert.equal(db.issues.length, 24);
  for (const s of saved) {
    const i = db.issues.find((x) => x.key === s.key);
    assert.equal(i.fields.issuelinks.length, s.links.length, s.key);
    assert.equal(i.fields.status.statusCategory.key, s.status.statusCategory.key, s.key);
  }

  const view = await resolver.projectTrace({ payload: {}, context: { extension: { project: { key: 'PUMP' } } } });
  assert.equal(view.summary.requirements, 8);
  assert.equal(view.baseUrl, 'https://demo.atlassian.net');
  assert.equal(view.summary.readinessLabel, 'Not ready');
  assert.equal(view.gaps[0].kind, 'UNMITIGATED_RISK');
});

test('Rovo actions read context, return gaps, and fix them', async () => {
  const sum = await idx.getTraceSummary({ context: { jira: { projectKey: 'PUMP' } } });
  assert.ok(!sum.error, sum.error);
  const before = sum.summary.readiness;

  const gaps = await idx.findTraceGaps({ projectKey: 'pump', minSeverity: 'high' });
  assert.ok(gaps.gaps.every((g) => g.severity === 'critical' || g.severity === 'high'));
  const untested = gaps.gaps.filter((g) => g.kind === 'UNTESTED_REQUIREMENT');
  assert.equal(untested.length, 2);

  const base = await idx.recordAuditSnapshot({ projectKey: 'PUMP', note: 'Baseline' });
  assert.ok(!base.error, base.error);
  assert.equal(base.changesSinceLast, null);

  const created = await idx.createLinkedTest({ requirementKey: untested[0].key, summary: 'TC-10: Dose above hard limit is rejected', steps: '1. Program 200 mL/h' });
  assert.match(created.created, /^PUMP-\d+$/);
  const unmitigated = gaps.gaps.find((g) => g.kind === 'UNMITIGATED_RISK');
  await idx.linkMitigation({ riskKey: unmitigated.key, requirementKey: 'PUMP-7' });

  const issue = await idx.getIssueTrace({ context: { jira: { issueKey: untested[0].key } } });
  assert.equal(issue.status, 'PARTIAL');
  const after = await idx.getTraceSummary({ projectKey: 'PUMP' });
  assert.equal(after.summary.criticalGaps, 0);
  assert.ok(after.summary.readiness > before, `${after.summary.readiness} > ${before}`);

  const trend = await idx.getReadinessTrend({ context: { jira: { projectKey: 'PUMP' } } });
  assert.equal(trend.snapshots.length, 1);
  assert.equal(trend.snapshots[0].note, 'Baseline');
  assert.ok(trend.sinceLastSnapshot.readinessDelta > 0);
  assert.ok(trend.sinceLastSnapshot.improved.some((x) => x.key === unmitigated.key && x.to !== 'UNMITIGATED'));

  const second = await idx.recordAuditSnapshot({ projectKey: 'PUMP', note: 'After fixes' });
  assert.ok(second.changesSinceLast.readinessDelta > 0);
  const view = await idx.handler.projectTrace({ payload: { projectKey: 'PUMP' }, context: {} });
  assert.equal(view.trend.points.length, 2);
});

test('hazards are created with severity labels and linked to their control', async () => {
  const h = await idx.createHazard({
    context: { jira: { projectKey: 'PUMP' } },
    summary: 'HAZ-08: Overdose from a corrupted drug library',
    severity: 'High',
    cause: 'Library file corrupted during update',
    harm: 'Overdose',
    control: 'Checksum verification',
    requirementKey: 'PUMP-8',
  });
  assert.ok(!h.error, h.error);
  const issue = db.issues.find((i) => i.key === h.created);
  assert.deepEqual(issue.fields.labels, ['risk', 'sev-high', 'traceguard-drafted']);
  const t = await idx.getIssueTrace({ issueKey: h.created });
  assert.equal(t.role, 'risk');
  assert.equal(t.severity, 'high');
  assert.deepEqual(t.mitigations.map((m) => m.key), ['PUMP-8']);
  const bad = await idx.createHazard({ projectKey: 'PUMP', summary: 'x', severity: 'extreme' });
  assert.match(bad.error, /Severity must be/);
});

test('publishing writes a Confluence page and errors are returned, not thrown', async () => {
  const page = await idx.publishTraceMatrix({ projectKey: 'PUMP', spaceKey: 'QA' });
  assert.equal(page.url, 'https://demo.atlassian.net/wiki/spaces/QA/pages/900');
  assert.equal(db.pages[0].spaceId, '77');
  assert.match(db.pages[0].body.value, /https:\/\/demo\.atlassian\.net\/browse\/PUMP-1/);

  const missing = await idx.publishTraceMatrix({ projectKey: 'PUMP', spaceKey: 'NOPE' });
  assert.match(missing.error, /not found/);
  const bad = await idx.getTraceSummary({ projectKey: 'x y"; DROP' });
  assert.match(bad.error, /not a valid Jira project key/);
  const none = await idx.getTraceSummary({});
  assert.match(none.error, /project key/);
});
