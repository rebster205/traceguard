// Thin wrappers around the Jira and Confluence REST APIs used by TraceGuard.
import api, { route } from '@forge/api';

const FIELDS = ['summary', 'status', 'issuetype', 'labels', 'issuelinks', 'priority'];

// Run as the signed-in user so TraceGuard only sees what that user may see.
const client = () => api.asUser();

async function ok(res, what) {
  if (res.ok) {
    // Some Jira endpoints (POST /issueLink returns 201) send an empty body.
    if (res.status === 204) return null;
    const text = await res.text();
    return text.trim() ? JSON.parse(text) : null;
  }
  const body = await res.text();
  throw new Error(`${what} failed (${res.status}): ${body.slice(0, 300)}`);
}

export function validProjectKey(key) {
  const k = String(key || '').trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9_]{0,19}$/.test(k)) throw new Error(`"${key}" is not a valid Jira project key.`);
  return k;
}

export function validIssueKey(key) {
  const k = String(key || '').trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9_]*-\d+$/.test(k)) throw new Error(`"${key}" is not a valid Jira issue key.`);
  return k;
}

export async function fetchProjectIssues(projectKey, max = 1000) {
  const jql = `project = "${validProjectKey(projectKey)}" ORDER BY key ASC`;
  const issues = [];
  let nextPageToken;
  do {
    const res = await client().requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ jql, fields: FIELDS, maxResults: 100, ...(nextPageToken ? { nextPageToken } : {}) }),
    });
    const data = await ok(res, 'Jira search');
    issues.push(...(data.issues || []));
    nextPageToken = data.nextPageToken;
  } while (nextPageToken && issues.length < max);
  return issues;
}

export async function siteBaseUrl() {
  try {
    const data = await ok(await client().requestJira(route`/rest/api/3/serverInfo`), 'Server info');
    return data.baseUrl || '';
  } catch {
    return '';
  }
}

const adf = (text) => ({
  type: 'doc',
  version: 1,
  content: String(text || '')
    .split(/\n+/)
    .filter(Boolean)
    .map((line) => ({ type: 'paragraph', content: [{ type: 'text', text: line }] })),
});

export async function pickIssueType(projectKey) {
  const data = await ok(
    await client().requestJira(route`/rest/api/3/issue/createmeta/${validProjectKey(projectKey)}/issuetypes`),
    'Issue types',
  );
  const types = (data.issueTypes || data.values || []).filter((t) => !t.subtask);
  const prefer = ['task', 'story', 'bug'];
  for (const name of prefer) {
    const t = types.find((x) => x.name.toLowerCase() === name);
    if (t) return t.id;
  }
  const t = types.find((x) => x.name.toLowerCase() !== 'epic') || types[0];
  if (!t) throw new Error(`No usable issue type in project ${projectKey}.`);
  return t.id;
}

export async function createIssues(projectKey, issueTypeId, items) {
  // items: [{ summary, description, labels }]; bulk endpoint takes up to 50 at a time.
  const keys = [];
  for (let i = 0; i < items.length; i += 50) {
    const chunk = items.slice(i, i + 50);
    const data = await ok(
      await client().requestJira(route`/rest/api/3/issue/bulk`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          issueUpdates: chunk.map((it) => ({
            fields: {
              project: { key: validProjectKey(projectKey) },
              issuetype: { id: issueTypeId },
              summary: it.summary.slice(0, 250),
              description: adf(it.description),
              labels: it.labels,
            },
          })),
        }),
      }),
      'Create issues',
    );
    if (data.errors?.length) throw new Error(`Create issues failed: ${JSON.stringify(data.errors).slice(0, 300)}`);
    keys.push(...data.issues.map((x) => x.key));
  }
  return keys;
}

export async function linkIssues(fromKey, toKey, typeName = 'Relates') {
  await ok(
    await client().requestJira(route`/rest/api/3/issueLink`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: { name: typeName },
        outwardIssue: { key: validIssueKey(fromKey) },
        inwardIssue: { key: validIssueKey(toKey) },
      }),
    }),
    `Link ${fromKey} to ${toKey}`,
  );
}

export async function transitionToDone(issueKey) {
  const key = validIssueKey(issueKey);
  const data = await ok(await client().requestJira(route`/rest/api/3/issue/${key}/transitions`), 'Transitions');
  const t = (data.transitions || []).find((x) => x.to?.statusCategory?.key === 'done');
  if (!t) return false;
  await ok(
    await client().requestJira(route`/rest/api/3/issue/${key}/transitions`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ transition: { id: t.id } }),
    }),
    `Transition ${key}`,
  );
  return true;
}

export async function listSpaces() {
  const data = await ok(
    await client().requestConfluence(route`/wiki/api/v2/spaces?limit=50&sort=name`),
    'List Confluence spaces',
  );
  return (data.results || []).map((s) => ({ id: s.id, key: s.key, name: s.name }));
}

export async function publishPage({ spaceKey, title, html }) {
  const spaces = await ok(
    await client().requestConfluence(route`/wiki/api/v2/spaces?keys=${String(spaceKey || '').trim()}`),
    'Find Confluence space',
  );
  const space = spaces.results?.[0];
  if (!space) throw new Error(`Confluence space "${spaceKey}" was not found or you cannot see it.`);
  const page = await ok(
    await client().requestConfluence(route`/wiki/api/v2/pages`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        spaceId: space.id,
        status: 'current',
        title,
        body: { representation: 'storage', value: html },
      }),
    }),
    'Create Confluence page',
  );
  const base = page._links?.base || '';
  return { id: page.id, title: page.title, url: base + (page._links?.webui || '') };
}
