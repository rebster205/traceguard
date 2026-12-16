// Shared operations used by the Rovo actions, the MCP tools and the UI resolver.
import { buildTrace, findGaps, summarize, issueTrace, renderConfluenceMatrix, normalizeIssue } from './lib/trace.js';
import {
  fetchProjectIssues,
  siteBaseUrl,
  pickIssueType,
  createIssues,
  linkIssues,
  transitionToDone,
  listSpaces,
  publishPage,
  validIssueKey,
  validProjectKey,
} from './lib/atlassian.js';
import { kvs } from '@forge/kvs';
import { makeSnapshot, diffSnapshots, appendSnapshot, trendPoints } from './lib/snapshots.js';
import { demoIssuePayloads, demoLinks, demoDoneKeys, DEMO_ITEMS } from './lib/demo.js';

export async function loadTrace(projectKey) {
  const key = validProjectKey(projectKey);
  const trace = buildTrace(await fetchProjectIssues(key));
  const gaps = findGaps(trace);
  return { projectKey: key, trace, gaps, summary: summarize(trace, gaps) };
}

export async function getSummary(projectKey) {
  const { projectKey: key, trace, gaps, summary } = await loadTrace(projectKey);
  return {
    projectKey: key,
    summary,
    requirements: trace.requirements.map((r) => ({
      key: r.key,
      summary: r.summary,
      status: r.status,
      tests: r.tests.map((t) => `${t.key}${t.done ? ' (passed)' : ' (open)'}`),
      risks: r.risks.map((x) => x.key),
    })),
    risks: trace.risks.map((r) => ({
      key: r.key,
      summary: r.summary,
      severity: r.severity,
      status: r.status,
      mitigations: r.mitigations.map((m) => m.key),
    })),
    topGaps: gaps.slice(0, 10),
  };
}

export async function getGaps(projectKey, minSeverity) {
  const { projectKey: key, gaps, summary } = await loadTrace(projectKey);
  const order = ['critical', 'high', 'medium', 'low'];
  const cut = order.indexOf(String(minSeverity || 'low').toLowerCase());
  const filtered = cut >= 0 ? gaps.filter((g) => order.indexOf(g.severity) <= cut) : gaps;
  return { projectKey: key, readiness: summary.readiness, readinessLabel: summary.readinessLabel, gaps: filtered };
}

export async function getBaseUrl() {
  try {
    return await siteBaseUrl();
  } catch {
    return '';
  }
}

export async function getIssueTrace(issueKey) {
  const key = validIssueKey(issueKey);
  const projectKey = key.replace(/-\d+$/, '');
  const { trace } = await loadTrace(projectKey);
  return issueTrace(trace, key);
}

export async function createLinkedTest({ requirementKey, summary, steps }) {
  const reqKey = validIssueKey(requirementKey);
  const projectKey = reqKey.replace(/-\d+$/, '');
  if (!summary || !String(summary).trim()) throw new Error('A test summary is required.');
  const typeId = await pickIssueType(projectKey);
  const [testKey] = await createIssues(projectKey, typeId, [
    {
      summary: String(summary).trim(),
      description: `Verifies ${reqKey}.\n${steps || ''}`.trim(),
      labels: ['test', 'traceguard-drafted'],
    },
  ]);
  await linkIssues(testKey, reqKey);
  return { created: testKey, linkedTo: reqKey, note: 'The test is open. Mark it Done once it passes to verify the requirement.' };
}

export async function linkMitigation({ riskKey, requirementKey }) {
  const risk = validIssueKey(riskKey);
  const req = validIssueKey(requirementKey);
  await linkIssues(risk, req);
  return { linked: `${risk} -> ${req}` };
}

export async function publishMatrix({ projectKey, spaceKey }) {
  const { projectKey: key, trace, summary } = await loadTrace(projectKey);
  const now = new Date();
  const stamp = now.toISOString().slice(0, 16).replace('T', ' ');
  const html = renderConfluenceMatrix(trace, {
    projectKey: key,
    baseUrl: await siteBaseUrl(),
    generatedAt: `${stamp} UTC`,
  });
  const page = await publishPage({ spaceKey, title: `${key} Traceability Matrix (${stamp} UTC)`, html });
  return { ...page, readiness: summary.readiness, readinessLabel: summary.readinessLabel };
}

export async function seedDemo(projectKey) {
  const key = validProjectKey(projectKey);
  const existing = await loadTrace(key);
  const tracked = existing.summary.requirements + existing.summary.risks + existing.summary.tests;
  const items = tracked > 0 ? (await fetchProjectIssues(key)).map(normalizeIssue).filter((i) => i.role) : [];
  let keyById;
  let created = 0;
  if (items.length > 0) {
    // Resume a demo seed that was interrupted after the issues were created.
    const bySummary = Object.fromEntries(items.map((i) => [i.summary, i]));
    const demoOnly = items.every((i) => (i.labels || []).includes('traceguard-demo'));
    if (!demoOnly || !DEMO_ITEMS.every((it) => bySummary[it.summary])) {
      return { seeded: false, message: `Project ${key} already has traceability items, so no demo data was added.` };
    }
    keyById = Object.fromEntries(DEMO_ITEMS.map((it) => [it.id, bySummary[it.summary].key]));
    const linksOf = Object.fromEntries(items.map((i) => [i.key, i.links || []]));
    const doneOf = Object.fromEntries(items.map((i) => [i.key, i.done]));
    const missingLinks = demoLinks(keyById).filter(([a, b]) => !linksOf[a]?.includes(b) && !linksOf[b]?.includes(a));
    const missingDone = demoDoneKeys(keyById).filter((k) => !doneOf[k]);
    if (!missingLinks.length && !missingDone.length) {
      return { seeded: false, message: `Project ${key} already has the demo data.` };
    }
    for (const [a, b] of missingLinks) await linkIssues(a, b);
    for (const k of missingDone) await transitionToDone(k);
    return { seeded: true, created: 0, message: `Finished setting up the demo data in ${key}.` };
  }
  const typeId = await pickIssueType(key);
  const keys = await createIssues(key, typeId, demoIssuePayloads());
  created = keys.length;
  keyById = Object.fromEntries(DEMO_ITEMS.map((it, i) => [it.id, keys[i]]));
  for (const [a, b] of demoLinks(keyById)) await linkIssues(a, b);
  for (const k of demoDoneKeys(keyById)) await transitionToDone(k);
  return { seeded: true, created, message: `Added ${created} demo issues to ${key}.` };
}

// ---------- Audit snapshots (stored in Forge app storage, so data stays on Atlassian) ----------
const snapKey = (projectKey) => `snapshots-${projectKey}`;

export async function getHistory(projectKey) {
  return (await kvs.get(snapKey(validProjectKey(projectKey)))) || [];
}

export async function recordSnapshot({ projectKey, note, accountId }) {
  const { projectKey: key, trace, summary } = await loadTrace(projectKey);
  const history = await getHistory(key);
  const snap = makeSnapshot(trace, summary, { by: accountId || null, note });
  const next = appendSnapshot(history, snap);
  await kvs.set(snapKey(key), next);
  const prev = history[history.length - 1] || null;
  return { projectKey: key, saved: snap.at, readiness: snap.readiness, readinessLabel: snap.readinessLabel, changesSinceLast: diffSnapshots(prev, snap) };
}

export async function getTrend(projectKey, loaded) {
  const { projectKey: key, trace, summary } = loaded || (await loadTrace(projectKey));
  const history = await getHistory(key);
  const now = makeSnapshot(trace, summary);
  const first = history[0] || null;
  const last = history[history.length - 1] || null;
  return {
    projectKey: key,
    current: { readiness: summary.readiness, readinessLabel: summary.readinessLabel, gapCount: summary.gapCount },
    snapshots: history.map(({ statuses, ...rest }) => rest),
    points: trendPoints(history),
    sinceLastSnapshot: diffSnapshots(last, now),
    sinceFirstSnapshot: diffSnapshots(first, now),
  };
}

// ---------- Drafted hazards ----------
const SEVERITIES = ['critical', 'high', 'medium', 'low'];

export async function createHazard({ projectKey, summary, severity, cause, harm, control, requirementKey }) {
  const key = validProjectKey(projectKey);
  if (!summary || !String(summary).trim()) throw new Error('A hazard summary is required.');
  const sev = String(severity || 'medium').toLowerCase();
  if (!SEVERITIES.includes(sev)) throw new Error(`Severity must be one of ${SEVERITIES.join(', ')}.`);
  const description = [
    cause && `Cause / sequence of events: ${cause}`,
    harm && `Harm: ${harm}`,
    control && `Proposed risk control: ${control}`,
    'Drafted by TraceGuard and approved in Rovo. Review per your ISO 14971 risk management process.',
  ]
    .filter(Boolean)
    .join('\n');
  const typeId = await pickIssueType(key);
  const [riskKey] = await createIssues(key, typeId, [
    { summary: String(summary).trim(), description, labels: ['risk', `sev-${sev}`, 'traceguard-drafted'] },
  ]);
  let linked = null;
  if (requirementKey) {
    linked = validIssueKey(requirementKey);
    await linkIssues(riskKey, linked);
  }
  return { created: riskKey, severity: sev, mitigatedBy: linked };
}

export { listSpaces };
