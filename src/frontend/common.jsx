import React from 'react';
import { Lozenge, Link, Inline, Text } from '@forge/react';

const APPEARANCE = {
  VERIFIED: 'success',
  CONTROLLED: 'success',
  PARTIAL: 'moved',
  MITIGATION_UNVERIFIED: 'moved',
  UNTESTED: 'removed',
  UNMITIGATED: 'removed',
  critical: 'removed',
  high: 'removed',
  medium: 'moved',
  low: 'default',
};

export const label = (s) => String(s || '').replace(/_/g, ' ').toLowerCase();

export const StatusLozenge = ({ status }) => (
  <Lozenge appearance={APPEARANCE[status] || 'default'} isBold={status === 'UNMITIGATED' || status === 'critical'}>
    {label(status)}
  </Lozenge>
);

export const readinessAppearance = (s) =>
  s.readinessLabel === 'Audit ready' ? 'success' : s.readinessLabel === 'Needs work' ? 'warning' : 'error';

// Issue keys link to the issue in Jira. baseUrl comes from the resolver; without it the link is site-relative.
export const IssueLink = ({ baseUrl = '', issueKey }) => <Link href={`${baseUrl}/browse/${issueKey}`}>{issueKey}</Link>;

export const IssueLinks = ({ baseUrl, items, mark, empty = 'none' }) =>
  items && items.length ? (
    <Inline space="space.075" shouldWrap>
      {items.map((i) => (
        <Inline key={i.key} space="space.025" alignBlock="center">
          <IssueLink baseUrl={baseUrl} issueKey={i.key} />
          {mark && <Text>{mark(i)}</Text>}
        </Inline>
      ))}
    </Inline>
  ) : (
    <Text>{empty}</Text>
  );
