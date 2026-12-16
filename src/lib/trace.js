// TraceGuard core: pure traceability logic with no Forge dependencies, so it is unit tested.

const ROLE_WORDS = {
  requirement: ['requirement', 'req', 'requirements', 'user-need', 'spec'],
  test: ['test', 'test-case', 'testcase', 'test case', 'verification', 'validation'],
  risk: ['risk', 'hazard', 'harm', 'failure-mode', 'fmea'],
};

const PRIORITY_SEVERITY = {
  highest: 'critical',
  blocker: 'critical',
  critical: 'critical',
  high: 'high',
  major: 'high',
  medium: 'medium',
  low: 'low',
  lowest: 'low',
  minor: 'low',
  trivial: 'low',
};

export const SEVERITY_RANK = { critical: 0, high: 1, medium: 2, low: 3 };

const GAP_ORDER = [
  'UNMITIGATED_RISK',
  'UNTESTED_REQUIREMENT',
  'MITIGATION_UNVERIFIED',
  'TESTS_NOT_PASSED',
  'ORPHAN_TEST',
];

export function classify({ type, labels = [] }) {
  const lower = labels.map((l) => String(l).toLowerCase());
  for (const [role, words] of Object.entries(ROLE_WORDS)) {
    if (lower.some((l) => words.includes(l))) return role;
  }
  const t = String(type || '').toLowerCase();
  for (const [role, words] of Object.entries(ROLE_WORDS)) {
    if (words.includes(t)) return role;
  }
  return null;
}

function severityOf(labels, priority) {
  for (const l of labels) {
    const m = /^sev(?:erity)?[-_:](critical|high|medium|low)$/i.exec(l);
    if (m) return m[1].toLowerCase();
  }
  return PRIORITY_SEVERITY[String(priority || '').toLowerCase()] || 'medium';
}

export function normalizeIssue(issue) {
  const f = issue.fields || {};
  const labels = f.labels || [];
  const type = f.issuetype?.name || '';
  const links = [];
  for (const l of f.issuelinks || []) {
    const other = l.outwardIssue?.key || l.inwardIssue?.key;
    if (other && !links.includes(other)) links.push(other);
  }
  return {
    key: issue.key,
    summary: f.summary || '',
    type,
    labels,
    status: f.status?.name || '',
    done: f.status?.statusCategory?.key === 'done',
    priority: f.priority?.name || '',
    severity: severityOf(labels, f.priority?.name),
    role: classify({ type, labels }),
    links,
  };
}

const keyNum = (k) => Number(String(k).split('-').pop()) || 0;
const byKey = (a, b) => (a.key.split('-')[0] === b.key.split('-')[0] ? keyNum(a.key) - keyNum(b.key) : a.key.localeCompare(b.key));
const ref = (i) => ({ key: i.key, summary: i.summary, status: i.status, done: i.done });

export function buildTrace(rawIssues) {
  const issues = rawIssues.map((i) => (i.fields ? normalizeIssue(i) : i));
  const index = new Map(issues.map((i) => [i.key, i]));
  // Links are symmetric for tracing purposes: merge both sides so a link recorded on either issue counts.
  for (const i of issues) {
    for (const k of i.links) {
      const other = index.get(k);
      if (other && !other.links.includes(i.key)) other.links.push(i.key);
    }
  }
  const linked = (i, role) => i.links.map((k) => index.get(k)).filter((o) => o && o.role === role).sort(byKey);

  const requirements = issues
    .filter((i) => i.role === 'requirement')
    .map((i) => {
      const tests = linked(i, 'test');
      const passed = tests.filter((t) => t.done).length;
      const status = tests.length === 0 ? 'UNTESTED' : passed === tests.length ? 'VERIFIED' : 'PARTIAL';
      return { ...ref(i), severity: i.severity, status, tests: tests.map(ref), passed, risks: linked(i, 'risk').map(ref) };
    })
    .sort(byKey);
  const reqStatus = new Map(requirements.map((r) => [r.key, r.status]));

  const risks = issues
    .filter((i) => i.role === 'risk')
    .map((i) => {
      const mitigations = linked(i, 'requirement');
      const allVerified = mitigations.length > 0 && mitigations.every((m) => reqStatus.get(m.key) === 'VERIFIED');
      const status = mitigations.length === 0 ? 'UNMITIGATED' : allVerified ? 'CONTROLLED' : 'MITIGATION_UNVERIFIED';
      return {
        ...ref(i),
        severity: i.severity,
        status,
        mitigations: mitigations.map((m) => ({ ...ref(m), status: reqStatus.get(m.key) })),
      };
    })
    .sort(byKey);

  const tests = issues
    .filter((i) => i.role === 'test')
    .map((i) => {
      const reqs = linked(i, 'requirement');
      return { ...ref(i), requirements: reqs.map(ref), orphan: reqs.length === 0 };
    })
    .sort(byKey);

  return { requirements, risks, tests, ignored: issues.filter((i) => !i.role).length };
}

export function findGaps(trace) {
  const gaps = [];
  for (const r of trace.risks) {
    if (r.status === 'UNMITIGATED') {
      gaps.push({
        kind: 'UNMITIGATED_RISK',
        key: r.key,
        summary: r.summary,
        severity: r.severity === 'critical' || r.severity === 'high' ? 'critical' : 'high',
        message: `Risk ${r.key} (${r.severity}) has no mitigating requirement.`,
        fix: `Add or link a requirement that controls this risk, then link a test that verifies it.`,
      });
    } else if (r.status === 'MITIGATION_UNVERIFIED') {
      const open = r.mitigations.filter((m) => m.status !== 'VERIFIED').map((m) => m.key);
      gaps.push({
        kind: 'MITIGATION_UNVERIFIED',
        key: r.key,
        summary: r.summary,
        severity: 'medium',
        message: `Risk ${r.key} is mitigated by ${open.join(', ')}, which ${open.length > 1 ? 'are' : 'is'} not yet verified.`,
        fix: `Complete and pass the tests linked to ${open.join(', ')}.`,
      });
    }
  }
  for (const q of trace.requirements) {
    if (q.status === 'UNTESTED') {
      gaps.push({
        kind: 'UNTESTED_REQUIREMENT',
        key: q.key,
        summary: q.summary,
        severity: 'high',
        message: `Requirement ${q.key} has no linked test.`,
        fix: `Create a test case for ${q.key} and link it (TraceGuard can draft one).`,
      });
    } else if (q.status === 'PARTIAL') {
      const open = q.tests.filter((t) => !t.done).map((t) => t.key);
      gaps.push({
        kind: 'TESTS_NOT_PASSED',
        key: q.key,
        summary: q.summary,
        severity: 'medium',
        message: `Requirement ${q.key} has ${q.passed} of ${q.tests.length} tests passed; open: ${open.join(', ')}.`,
        fix: `Execute and pass ${open.join(', ')}.`,
      });
    }
  }
  for (const t of trace.tests) {
    if (t.orphan) {
      gaps.push({
        kind: 'ORPHAN_TEST',
        key: t.key,
        summary: t.summary,
        severity: 'low',
        message: `Test ${t.key} is not linked to any requirement.`,
        fix: `Link ${t.key} to the requirement it verifies, or retire it.`,
      });
    }
  }
  return gaps.sort(
    (a, b) =>
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
      GAP_ORDER.indexOf(a.kind) - GAP_ORDER.indexOf(b.kind) ||
      byKey(a, b),
  );
}

const pct = (n, d) => (d === 0 ? 0 : Math.round((100 * n) / d));

export function summarize(trace, gaps = findGaps(trace)) {
  const reqs = trace.requirements;
  const verified = reqs.filter((r) => r.status === 'VERIFIED').length;
  const tested = reqs.filter((r) => r.tests.length > 0).length;
  const controlled = trace.risks.filter((r) => r.status === 'CONTROLLED').length;
  const testCoverage = pct(tested, reqs.length);
  const verifiedCoverage = pct(verified, reqs.length);
  const riskControl = trace.risks.length ? pct(controlled, trace.risks.length) : reqs.length ? 100 : 0;
  const criticalGaps = gaps.filter((g) => g.severity === 'critical').length;
  const highGaps = gaps.filter((g) => g.severity === 'high').length;
  let readiness = reqs.length ? Math.round(0.4 * verifiedCoverage + 0.2 * testCoverage + 0.4 * riskControl) : 0;
  if (criticalGaps > 0) readiness = Math.min(readiness, 49);
  const readinessLabel =
    readiness >= 90 && criticalGaps === 0 && highGaps === 0 ? 'Audit ready' : readiness >= 60 ? 'Needs work' : 'Not ready';
  return {
    requirements: reqs.length,
    verified,
    tested,
    tests: trace.tests.length,
    risks: trace.risks.length,
    controlled,
    testCoverage,
    verifiedCoverage,
    riskControl,
    gapCount: gaps.length,
    criticalGaps,
    highGaps,
    readiness,
    readinessLabel,
  };
}

export function issueTrace(trace, key) {
  const gaps = findGaps(trace).filter((g) => g.key === key);
  const req = trace.requirements.find((r) => r.key === key);
  if (req) return { role: 'requirement', ...req, gaps };
  const risk = trace.risks.find((r) => r.key === key);
  if (risk) return { role: 'risk', ...risk, gaps };
  const test = trace.tests.find((r) => r.key === key);
  if (test) return { role: 'test', ...test, gaps };
  return { role: null, key, gaps: [] };
}

// ---------- Confluence storage-format rendering ----------

export const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const COLOUR = {
  VERIFIED: 'Green',
  CONTROLLED: 'Green',
  PARTIAL: 'Yellow',
  MITIGATION_UNVERIFIED: 'Yellow',
  UNTESTED: 'Red',
  UNMITIGATED: 'Red',
};

const lozenge = (status) =>
  `<ac:structured-macro ac:name="status"><ac:parameter ac:name="colour">${COLOUR[status] || 'Grey'}</ac:parameter>` +
  `<ac:parameter ac:name="title">${esc(status.replace(/_/g, ' '))}</ac:parameter></ac:structured-macro>`;

export function renderConfluenceMatrix(trace, { projectKey, baseUrl = '', generatedAt }) {
  const gaps = findGaps(trace);
  const s = summarize(trace, gaps);
  const link = (i) => `<a href="${esc(`${baseUrl}/browse/${i.key}`)}">${esc(i.key)}</a>`;
  const list = (items) => (items.length ? items.map((i) => `${link(i)} ${esc(i.summary)}`).join('<br/>') : '<em>none</em>');
  const testList = (tests) =>
    tests.length ? tests.map((t) => `${link(t)} ${t.done ? '(passed)' : '(open)'}`).join('<br/>') : '<em>none</em>';

  const panel = s.criticalGaps || s.highGaps ? 'warning' : 'info';
  let html = '';
  html += `<p>Generated by TraceGuard for Jira project <strong>${esc(projectKey)}</strong> on ${esc(generatedAt)}.</p>`;
  html += `<ac:structured-macro ac:name="${panel}"><ac:rich-text-body><p><strong>Readiness: ${s.readiness}/100 (${esc(
    s.readinessLabel,
  )})</strong></p><p>Requirements verified: ${s.verified}/${s.requirements} (${s.verifiedCoverage}%). Requirements with tests: ${
    s.tested
  }/${s.requirements} (${s.testCoverage}%). Risks controlled: ${s.controlled}/${s.risks} (${s.riskControl}%). Open gaps: ${
    s.gapCount
  } (${s.criticalGaps} critical, ${s.highGaps} high).</p></ac:rich-text-body></ac:structured-macro>`;

  html += '<h2>Requirements traceability matrix</h2>';
  html += '<table><tbody><tr><th>Requirement</th><th>Status</th><th>Verifying tests</th><th>Related risks</th></tr>';
  for (const r of trace.requirements) {
    html += `<tr><td>${link(r)} ${esc(r.summary)}</td><td>${lozenge(r.status)}</td><td>${testList(r.tests)}</td><td>${list(
      r.risks,
    )}</td></tr>`;
  }
  html += '</tbody></table>';

  html += '<h2>Risk control</h2>';
  html += '<table><tbody><tr><th>Risk</th><th>Severity</th><th>Status</th><th>Mitigating requirements</th></tr>';
  for (const r of trace.risks) {
    html += `<tr><td>${link(r)} ${esc(r.summary)}</td><td>${esc(r.severity)}</td><td>${lozenge(r.status)}</td><td>${list(
      r.mitigations,
    )}</td></tr>`;
  }
  html += '</tbody></table>';

  html += '<h2>Open gaps</h2>';
  if (!gaps.length) html += '<p>No gaps found.</p>';
  else {
    html += '<table><tbody><tr><th>Severity</th><th>Issue</th><th>Gap</th><th>Suggested fix</th></tr>';
    for (const g of gaps) {
      html += `<tr><td>${esc(g.severity)}</td><td>${link(g)}</td><td>${esc(g.message)}</td><td>${esc(g.fix)}</td></tr>`;
    }
    html += '</tbody></table>';
  }
  return html;
}
