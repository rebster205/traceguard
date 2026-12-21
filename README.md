# TraceGuard

TraceGuard is a Rovo agent and Jira app for teams that build regulated products such as medical devices. It reads requirements, tests and risks in Jira and builds a live traceability matrix. It flags gaps before an auditor does: untested requirements, uncontrolled hazards, failing verification and orphan tests. The agent drafts the missing test cases, links mitigations, and publishes an audit-ready matrix to Confluence.

Built on Atlassian Forge for Codegeist 2026 (category: Apps for Specialized Industries).

## What it includes

| Part | Forge module | What it does |
| --- | --- | --- |
| TraceGuard agent | `rovo:agent` | Chat in Rovo: readiness review, gap hunt, explain an issue, draft and create tests, draft ISO 14971 hazards, link mitigations, audit snapshots and trend, publish matrix |
| 9 actions | `action` | `get-trace-summary`, `find-trace-gaps`, `get-issue-trace`, `create-linked-test`, `link-mitigation`, `publish-trace-matrix`, `record-audit-snapshot`, `get-readiness-trend`, `create-hazard` |
| TraceGuard MCP | `rovo:mcp` | Exposes the 4 read actions as MCP tools for other AI clients |
| Audit trail | Forge app storage (`@forge/kvs`) | Point-in-time snapshots of every requirement and risk status, kept on Atlassian, with readiness over time and what improved or regressed |
| Project page | `jira:projectPage` | Readiness score, coverage meters, audit trail chart, gaps table, matrix, risk control, publish to Confluence, one-click demo data |
| Issue panel | `jira:issuePanel` | Trace status of the open issue, its links and any gaps |

## How TraceGuard reads a project

- Requirement: label `requirement` (or issue type Requirement)
- Test: label `test` (or issue type Test). Passed when its status is in the Done category
- Risk: label `risk` or `hazard` (or issue type Risk or Hazard). Severity from a `sev-critical`, `sev-high`, `sev-medium` or `sev-low` label, or from priority
- Any Jira issue link between two of these is a trace link

Readiness score = 40% requirements verified + 20% requirements with tests + 40% risks controlled, capped at 49 while any critical gap is open.

## Deploy (developer)

Requires Node.js 22 or later and an Atlassian developer site (free at https://developer.atlassian.com/console/).

```bash
npm install -g @forge/cli
forge login                 # email + API token from https://id.atlassian.com/manage-profile/security/api-tokens
npm install
forge register              # replaces the placeholder app id in manifest.yml
forge deploy
forge install --product jira         # pick your site
forge install --product confluence   # same site, for publishing
```

Then in the Developer Console, open the app, go to Distribution, enable sharing, and copy the installation link for judges.

Run the tests with `npm test`.

## Testing instructions for judges

1. Open the installation link and install TraceGuard on your Jira site (and Confluence on the same site, to try publishing). Rovo must be enabled on the site to use the agent. Without Rovo, everything else still works: the TraceGuard project page (readiness, gaps, matrix, audit snapshots, Publish to Confluence) and the issue panel.
2. Create a new Jira project (any template, for example Scrum or Kanban). Open the **TraceGuard** tab in the project. If you don't see it, look under **More** in the project tabs, or click **+** at the end of the tabs, choose **TraceGuard** under Apps, then **Add to navigation**.
3. Click **Load demo data**. TraceGuard creates 24 issues for a fictional infusion pump: 8 requirements, 9 tests and 7 hazards, with deliberate gaps. Readiness shows 49/100, Not ready, with 9 open gaps. On a brand-new site the first load can take longer than Forge's 25-second limit and show "Task timed out". The issues are still created: click **Refresh** and the dashboard appears.
4. Click **Save baseline snapshot**.
5. Open Rovo chat, choose the **TraceGuard** agent and try:
   - "Are we audit ready? Find the traceability gaps in project IPX" (use your project key)
   - "Draft test cases for every untested requirement" (approve the drafts and it creates linked tests)
   - "Which hazards have no verified mitigation?" then "Link HAZ-05 to REQ-07"
   - "Draft an ISO 14971 hazard analysis for our requirements" (approve and it creates linked hazards)
   - "Show our readiness trend since the baseline"
   - "Publish the traceability matrix to Confluence space ENG" (use any space key you can see)
6. Refresh the TraceGuard project page, click **Save audit snapshot**, and see the readiness chart and the list of what improved. Open any demo issue to see the TraceGuard issue panel.

TraceGuard supports evidence for standards such as ISO 13485, IEC 62304, ISO 14971 and ISO 26262. It does not certify compliance. All demo data is fictional.

## Support, privacy and license

- **Support:** open an issue at https://github.com/rebster205/traceguard/issues
- **Privacy:** see [PRIVACY.md](PRIVACY.md). TraceGuard stores only audit snapshots in Forge app storage and sends nothing outside Atlassian.
- **License:** MIT, see [LICENSE](LICENSE).
