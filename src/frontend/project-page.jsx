import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Stack,
  Inline,
  Heading,
  Text,
  Strong,
  Button,
  Spinner,
  SectionMessage,
  DynamicTable,
  ProgressBar,
  Select,
  Link,
  LineChart,
  useProductContext,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { StatusLozenge, readinessAppearance, IssueLink, IssueLinks } from './common';

const metricStyle = xcss({ borderRadius: 'border.radius', minWidth: '150px' });
const selectStyle = xcss({ width: '300px' });

const Metric = ({ title, value, of }) => (
  <Box padding="space.150" backgroundColor="color.background.neutral" xcss={metricStyle}>
    <Stack space="space.050">
      <Text>{title}</Text>
      <Heading size="medium">{value}%</Heading>
      <ProgressBar value={value / 100} appearance={value >= 90 ? 'success' : 'default'} />
      {of && <Text>{of}</Text>}
    </Stack>
  </Box>
);

const IssueCell = ({ baseUrl, item }) => (
  <Text>
    <IssueLink baseUrl={baseUrl} issueKey={item.key} /> {item.summary}
  </Text>
);

const App = () => {
  const context = useProductContext();
  const projectKey = context?.extension?.project?.key;
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [spaces, setSpaces] = useState([]);
  const [space, setSpace] = useState(null);
  const [page, setPage] = useState(null);

  const load = useCallback(() => {
    if (!projectKey) return;
    setError(null);
    invoke('projectTrace', { projectKey }).then(setData).catch((e) => setError(String(e.message || e)));
  }, [projectKey]);

  useEffect(load, [load]);
  useEffect(() => {
    invoke('listSpaces').then(setSpaces).catch(() => setSpaces([]));
  }, []);

  const run = async (name, payload, after) => {
    setBusy(true);
    setError(null);
    try {
      const res = await invoke(name, { projectKey, ...payload });
      after && after(res);
      load();
    } catch (e) {
      setError(String(e.message || e));
    } finally {
      setBusy(false);
    }
  };

  if (!data && !error) return <Spinner label="Building traceability matrix" />;

  const s = data?.summary;
  const baseUrl = data?.baseUrl || '';
  const empty = s && s.requirements + s.risks + s.tests === 0;

  return (
    <Stack space="space.300">
      <Inline spread="space-between" alignBlock="center">
        <Text>
          Design controls traceability for <Strong>{projectKey}</Strong>: requirements, verification tests and risk controls.
        </Text>
        <Inline space="space.100">
          <Button onClick={load} isDisabled={busy}>Refresh</Button>
        </Inline>
      </Inline>

      {error && <SectionMessage appearance="error" title="Something went wrong"><Text>{error}</Text></SectionMessage>}

      {empty && (
        <SectionMessage appearance="information" title="No requirements, tests or risks found yet">
          <Text>
            Label issues requirement, test or risk and link them, or load a fictional infusion pump project to try TraceGuard.
          </Text>
          <Button appearance="primary" onClick={() => run('seedDemo', {})} isDisabled={busy}>
            {busy ? 'Adding demo data...' : 'Load demo data'}
          </Button>
        </SectionMessage>
      )}

      {s && !empty && (
        <>
          <SectionMessage appearance={readinessAppearance(s)} title={`Readiness ${s.readiness}/100: ${s.readinessLabel}`}>
            <Text>
              {s.gapCount} open gaps ({s.criticalGaps} critical, {s.highGaps} high). Ask the TraceGuard agent in Rovo to draft
              missing tests or close risk gaps.
            </Text>
          </SectionMessage>

          <Inline space="space.200" shouldWrap>
            <Metric title="Requirements verified" value={s.verifiedCoverage} of={`${s.verified} of ${s.requirements}`} />
            <Metric title="Requirements with tests" value={s.testCoverage} of={`${s.tested} of ${s.requirements}`} />
            <Metric title="Risks controlled" value={s.riskControl} of={`${s.controlled} of ${s.risks}`} />
          </Inline>

          <Heading size="medium">Audit trail</Heading>
          <Inline space="space.100" alignBlock="center">
            <Button onClick={() => run('snapshot', { note: data.trend.snapshots.length ? 'Progress check' : 'Baseline' })} isDisabled={busy}>
              {data.trend.snapshots.length ? 'Save audit snapshot' : 'Save baseline snapshot'}
            </Button>
            <Text>
              {data.trend.snapshots.length
                ? `${data.trend.snapshots.length} snapshot${data.trend.snapshots.length > 1 ? 's' : ''} saved in Atlassian app storage.`
                : 'Save a baseline to track progress toward audit readiness.'}
            </Text>
          </Inline>
          {data.trend.sinceFirstSnapshot && (
            <SectionMessage
              appearance={data.trend.sinceFirstSnapshot.readinessDelta >= 0 ? 'success' : 'warning'}
              title={`Readiness ${data.trend.sinceFirstSnapshot.readinessDelta >= 0 ? '+' : ''}${data.trend.sinceFirstSnapshot.readinessDelta} since the baseline`}
            >
              <Text>
                Improved: {data.trend.sinceFirstSnapshot.improved.length ? data.trend.sinceFirstSnapshot.improved.map((x) => x.key).join(', ') : 'none'}.
                Regressed: {data.trend.sinceFirstSnapshot.regressed.length ? data.trend.sinceFirstSnapshot.regressed.map((x) => x.key).join(', ') : 'none'}.
                New items: {data.trend.sinceFirstSnapshot.added.length ? data.trend.sinceFirstSnapshot.added.join(', ') : 'none'}.
              </Text>
            </SectionMessage>
          )}
          {data.trend.points.length > 1 && (
            <LineChart title="Readiness over time" data={data.trend.points} xAccessor="label" yAccessor="readiness" height={240} />
          )}

          <Heading size="medium">Open gaps</Heading>
          <DynamicTable
            head={{ cells: [{ key: 'sev', content: 'Severity' }, { key: 'issue', content: 'Issue' }, { key: 'gap', content: 'Gap' }, { key: 'fix', content: 'Suggested fix' }] }}
            rows={data.gaps.map((g) => ({
              key: `${g.kind}-${g.key}`,
              cells: [
                { key: 'sev', content: <StatusLozenge status={g.severity} /> },
                { key: 'issue', content: <IssueCell baseUrl={baseUrl} item={g} /> },
                { key: 'gap', content: g.message },
                { key: 'fix', content: g.fix },
              ],
            }))}
            emptyView="No gaps. Every requirement is verified and every risk is controlled."
          />

          <Heading size="medium">Traceability matrix</Heading>
          <DynamicTable
            head={{ cells: [{ key: 'r', content: 'Requirement' }, { key: 's', content: 'Status' }, { key: 't', content: 'Tests' }, { key: 'k', content: 'Risks' }] }}
            rows={data.trace.requirements.map((r) => ({
              key: r.key,
              cells: [
                { key: 'r', content: <IssueCell baseUrl={baseUrl} item={r} /> },
                { key: 's', content: <StatusLozenge status={r.status} /> },
                { key: 't', content: <IssueLinks baseUrl={baseUrl} items={r.tests} mark={(t) => (t.done ? '✓' : '…')} /> },
                { key: 'k', content: <IssueLinks baseUrl={baseUrl} items={r.risks} /> },
              ],
            }))}
          />

          <Heading size="medium">Risk control</Heading>
          <DynamicTable
            head={{ cells: [{ key: 'r', content: 'Risk' }, { key: 'v', content: 'Severity' }, { key: 's', content: 'Status' }, { key: 'm', content: 'Mitigations' }] }}
            rows={data.trace.risks.map((r) => ({
              key: r.key,
              cells: [
                { key: 'r', content: <IssueCell baseUrl={baseUrl} item={r} /> },
                { key: 'v', content: <StatusLozenge status={r.severity} /> },
                { key: 's', content: <StatusLozenge status={r.status} /> },
                { key: 'm', content: <IssueLinks baseUrl={baseUrl} items={r.mitigations} /> },
              ],
            }))}
          />

          <Heading size="medium">Publish to Confluence</Heading>
          <Inline space="space.100" alignBlock="center">
            <Box xcss={selectStyle}>
              <Select
                placeholder="Choose a Confluence space"
                options={spaces.map((sp) => ({ label: `${sp.name} (${sp.key})`, value: sp.key }))}
                onChange={(o) => setSpace(o?.value)}
              />
            </Box>
            <Button appearance="primary" isDisabled={!space || busy} onClick={() => run('publish', { spaceKey: space }, setPage)}>
              Publish matrix
            </Button>
          </Inline>
          {page && (
            <SectionMessage appearance="success" title="Matrix published">
              <Link href={page.url} openNewTab>
                {page.title}
              </Link>
            </SectionMessage>
          )}
        </>
      )}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
