// Forge entry points: Rovo actions (also exposed as MCP tools) and the UI resolver.
import Resolver from '@forge/resolver';
import * as svc from './service.js';

// Rovo passes inputs as top-level keys and the page context under payload.context.
const projectFrom = (p) => p?.projectKey || p?.context?.jira?.projectKey || p?.context?.jira?.issueKey?.replace(/-\d+$/, '');
const issueFrom = (p) => p?.issueKey || p?.context?.jira?.issueKey;

// Actions return a plain object; on failure they return the error text so the agent can explain it.
const safe = (fn) => async (payload) => {
  try {
    return await fn(payload || {});
  } catch (e) {
    console.error(e);
    return { error: String(e.message || e) };
  }
};

const need = (v, what) => {
  if (!v) throw new Error(`Please tell me the ${what}.`);
  return v;
};

export const getTraceSummary = safe((p) => svc.getSummary(need(projectFrom(p), 'Jira project key')));
export const findTraceGaps = safe((p) => svc.getGaps(need(projectFrom(p), 'Jira project key'), p.minSeverity));
export const getIssueTrace = safe((p) => svc.getIssueTrace(need(issueFrom(p), 'Jira issue key')));
export const createLinkedTest = safe((p) =>
  svc.createLinkedTest({ requirementKey: need(p.requirementKey, 'requirement issue key'), summary: p.summary, steps: p.steps }),
);
export const linkMitigation = safe((p) =>
  svc.linkMitigation({ riskKey: need(p.riskKey, 'risk issue key'), requirementKey: need(p.requirementKey, 'requirement issue key') }),
);
export const publishTraceMatrix = safe((p) =>
  svc.publishMatrix({ projectKey: need(projectFrom(p), 'Jira project key'), spaceKey: need(p.spaceKey, 'Confluence space key') }),
);

export const recordAuditSnapshot = safe((p) =>
  svc.recordSnapshot({ projectKey: need(projectFrom(p), 'Jira project key'), note: p.note, accountId: p.context?.accountId }),
);
export const getReadinessTrend = safe((p) => svc.getTrend(need(projectFrom(p), 'Jira project key')));
export const createHazard = safe((p) =>
  svc.createHazard({
    projectKey: need(projectFrom(p), 'Jira project key'),
    summary: p.summary,
    severity: p.severity,
    cause: p.cause,
    harm: p.harm,
    control: p.control,
    requirementKey: p.requirementKey,
  }),
);

// ---------- UI resolver ----------
const resolver = new Resolver();
const ctxProject = (req) => req.payload?.projectKey || req.context?.extension?.project?.key;

resolver.define('projectTrace', async (req) => {
  const { projectKey, trace, gaps, summary } = await svc.loadTrace(ctxProject(req));
  const [trend, baseUrl] = await Promise.all([svc.getTrend(projectKey, { projectKey, trace, summary }), svc.getBaseUrl()]);
  return { projectKey, trace, gaps, summary, trend, baseUrl };
});
resolver.define('snapshot', async (req) =>
  svc.recordSnapshot({ projectKey: ctxProject(req), note: req.payload?.note, accountId: req.context?.accountId }),
);
resolver.define('issueTrace', async (req) => {
  const [trace, baseUrl] = await Promise.all([
    svc.getIssueTrace(req.payload?.issueKey || req.context?.extension?.issue?.key),
    svc.getBaseUrl(),
  ]);
  return { ...trace, baseUrl };
});
resolver.define('seedDemo', async (req) => svc.seedDemo(ctxProject(req)));
resolver.define('listSpaces', async () => svc.listSpaces());
resolver.define('publish', async (req) => svc.publishMatrix({ projectKey: ctxProject(req), spaceKey: req.payload?.spaceKey }));

export const handler = resolver.getDefinitions();
