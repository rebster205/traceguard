import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Stack, Inline, Text, Strong, Spinner, SectionMessage, useProductContext } from '@forge/react';
import { invoke } from '@forge/bridge';
import { StatusLozenge, IssueLink } from './common';

const Item = ({ i, baseUrl }) => (
  <Inline space="space.100" alignBlock="center">
    <Text>
      <IssueLink baseUrl={baseUrl} issueKey={i.key} /> {i.summary}
    </Text>
    {i.status && typeof i.done === 'boolean' && <StatusLozenge status={i.done ? 'VERIFIED' : 'PARTIAL'} />}
  </Inline>
);

const List = ({ title, items, empty, baseUrl }) => (
  <Stack space="space.050">
    <Text>
      <Strong>{title}</Strong>
    </Text>
    {items && items.length ? items.map((i) => <Item key={i.key} i={i} baseUrl={baseUrl} />) : <Text>{empty}</Text>}
  </Stack>
);

const App = () => {
  const context = useProductContext();
  const issueKey = context?.extension?.issue?.key;
  const [trace, setTrace] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!issueKey) return;
    invoke('issueTrace', { issueKey }).then(setTrace).catch((e) => setError(String(e.message || e)));
  }, [issueKey]);

  if (error) return <SectionMessage appearance="error" title="TraceGuard could not load"><Text>{error}</Text></SectionMessage>;
  if (!trace) return <Spinner label="Checking traceability" />;
  if (!trace.role)
    return (
      <Text>
        This issue is not part of the trace. Add the label requirement, test or risk to include it.
      </Text>
    );

  return (
    <Stack space="space.200">
      <Inline space="space.100" alignBlock="center">
        <Text>
          <Strong>{trace.role}</Strong>
        </Text>
        {trace.status && <StatusLozenge status={trace.status} />}
        {trace.orphan && <StatusLozenge status="UNTESTED" />}
        {trace.severity && <StatusLozenge status={trace.severity} />}
      </Inline>

      {trace.role === 'requirement' && (
        <>
          <List title={`Verifying tests (${trace.passed || 0}/${trace.tests.length} passed)`} items={trace.tests} baseUrl={trace.baseUrl} empty="No tests linked." />
          <List title="Related risks" items={trace.risks} baseUrl={trace.baseUrl} empty="No risks linked." />
        </>
      )}
      {trace.role === 'risk' && (
        <List title="Mitigating requirements" items={trace.mitigations} baseUrl={trace.baseUrl} empty="No mitigating requirement linked." />
      )}
      {trace.role === 'test' && <List title="Verifies" items={trace.requirements} baseUrl={trace.baseUrl} empty="Not linked to any requirement." />}

      {trace.gaps.map((g) => (
        <SectionMessage key={g.kind} appearance={g.severity === 'critical' || g.severity === 'high' ? 'error' : 'warning'}>
          <Text>{g.message}</Text>
          <Text>Fix: {g.fix}</Text>
        </SectionMessage>
      ))}
      {!trace.gaps.length && <SectionMessage appearance="success"><Text>No traceability gaps on this issue.</Text></SectionMessage>}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
