TraceGuard is for quality and engineering teams at small medical device companies who keep requirements, tests and hazards in Jira and only find out at audit time that the links between them have holes.

## Inspiration

Design controls are one of the most cited problems in FDA warning letters to device makers. In a count of 236 device-focused warning letters from 2017 to 2021, the design controls section (21 CFR 820.30) was cited 131 times, more than any other section, ahead of CAPA at 99 ([Epstein Becker Green](https://www.ebglaw.com/health-law-advisor/unpacking-averages-violations-found-in-medical-device-warning-letters)). An [ECA Academy review](https://gmp-compliance.org/gmp-news/medical-devices-warning-letter-statistics-for-fiscal-year-2023) of fiscal 2023 letters still had design controls tied for first with CAPA, on a small sample of about 20 letters.

Since February 2, 2026, FDA's [Quality Management System Regulation](https://www.fda.gov/medical-devices/postmarket-requirements-devices/quality-system-qs-regulationmedical-device-good-manufacturing-practices) incorporates ISO 13485:2016 by reference, including clause 7.3 on design and development. The section numbers changed. The job did not: a team still has to show that each design input is verified and each hazard has a control that works.

Most small teams already track that work in Jira. The traceability matrix that proves it is usually a spreadsheet someone rebuilds by hand before an audit, and that is when the gaps show up: a requirement nobody tested, a hazard with no control, a test that passed against nothing. We wanted Jira to tell the team about those gaps every day instead.

## What it does

TraceGuard reads the requirements, tests and hazards in a Jira project and the issue links between them, and builds a live traceability matrix. It works on an existing project: label issues `requirement`, `test` or `risk` (or use issue types with those names) and link them the way you already do.

It finds five kinds of gaps, most severe first, each with a suggested fix:

- a hazard with no mitigating requirement
- a requirement with no test
- a hazard whose mitigating requirement is not yet verified
- a requirement whose tests have not all passed
- a test not linked to any requirement

It turns that into a readiness score from 0 to 100: 40% requirements verified, 20% requirements with tests and 40% risks controlled. While any critical gap is open, the score is capped at 49. A hazard only counts as controlled when every requirement that mitigates it has passing tests. Linking a control is progress, but it is not verification.

You can use it in three places:

- **Jira project page:** readiness, three coverage meters, open gaps, the matrix, the risk control table, an audit trail chart and a publish button.
- **Jira issue panel:** whether this issue is traced, what it links to and what is missing.
- **TraceGuard agent in Rovo:** ask "Are we audit ready?" in plain language. The agent reads the gaps, drafts test cases with numbered steps and a measurable pass criterion taken from the requirement text, suggests which requirement should mitigate an uncontrolled hazard, or drafts new hazards in ISO 14971 style (cause, harm, severity, proposed control). It shows every draft first and writes nothing to Jira until you confirm in the chat.

It also keeps an audit trail. Each snapshot records readiness and the status of every requirement and hazard, stored in Forge app storage on your Atlassian site. The page and the agent show the trend and list what improved or regressed since the baseline. When you are ready, it publishes the matrix, the risk control table and the open gaps to a Confluence page.

### A real run

On the bundled demo project (a fictional infusion pump: 8 requirements, 9 tests, 7 hazards), TraceGuard starts at **49/100, Not ready**, with 9 gaps: 1 critical, 2 high. Test coverage is 75% and 3 of 7 hazards are controlled.

In Rovo, the agent found the two untested requirements and drafted a test for each. After we approved them, it created both tests and linked them. We then asked it to link REQ-07 (prevent free flow when the cassette is removed) as the control for the uncontrolled critical hazard HAZ-05. It showed the link for review and created it after we confirmed.

Readiness went from **49 to 57**, critical gaps from **1 to 0**, high gaps from **2 to 0** and test coverage from **75% to 100%**. The project still says Not ready, which is correct. The new tests are open until someone runs them, so TraceGuard now lists them as tests not yet passed. The snapshot diff shows exactly which items moved.

### How it differs

There are good Jira tools near this space. What TraceGuard adds is the combination, inside Atlassian:

- **Ketryx** is a full lifecycle platform for regulated software with traceability, ISO 14971 risk work and AI assistance. Its own Jira guide says it configures 11 pre-built issue types. TraceGuard is a single Forge app that works on the labels and links a team already has, with no new issue types and no service outside Atlassian.
- **Xray** and the **Zephyr agent for Rovo** draft test cases from requirements and report test coverage. Neither describes hazard analysis or risk controls. TraceGuard treats a hazard as controlled only when its mitigating requirement is verified, and scores readiness on that.
- **Links Explorer**, **Requira** and **easeRequirements (R4J)** give strong matrices, baselines and coverage views. Their listings describe no hazard control status and no agent that drafts and creates the missing items.
- **SoftComply Risk Manager Plus** and **MatrixALM** handle risk well. SoftComply's listing describes traceability between assets, risks and security controls rather than requirements and tests, and MatrixALM needs a paid Matrix subscription, with Jira as a connected tool.

We have not used these products hands-on, so this comparison comes only from their public listings and docs.

## Why it matters

- **Impact:** design controls (21 CFR 820.30) were the most-cited section in FDA device warning letters from 2017 to 2021. In the demo, two approved agent actions took critical gaps from 1 to 0, test coverage from 75% to 100% and readiness from 49 to 57.
- **Agents:** the Rovo agent drafts tests and hazard links from live Jira data, and writes nothing until a person confirms.
- **Tech:** one Forge app with no outside network calls, a unit-tested trace engine, and audit snapshots in Forge app storage.
- **Design:** one project page with readiness, ranked gaps with suggested fixes, and a one-click Confluence matrix. Without Rovo, the page and issue panel still work.

## How we built it

TraceGuard is built entirely on Atlassian Forge, on the Node.js 24 runtime.

- **Trace engine:** pure JavaScript with no Forge dependencies. It classifies issues by label or issue type, treats links as symmetric so a link counts from either side, computes requirement and hazard status, ranks gaps and scores readiness. Because it is pure, it is unit tested directly.
- **Rovo agent:** a `rovo:agent` with a prompt that defines eight jobs, from readiness review to hazard drafting, and nine actions. The four read actions are also exposed as MCP tools through `rovo:mcp`.
- **UI:** UI Kit for the project page and issue panel, using `DynamicTable`, `ProgressBar` and `LineChart`.
- **Storage:** audit snapshots in Forge KVS, keyed by project, keeping the newest 30.
- **APIs:** Jira REST for paginated search, bulk issue creation, links and transitions, and Confluence REST v2 to publish the matrix in storage format with status lozenges. All calls run as the signed-in user, so TraceGuard only sees what that person can see.
- **Tests:** 17 tests, including service tests that run the full demo seed, the agent's fix loop and Confluence publishing against an in-memory fake of the Jira and Confluence APIs.

## Challenges we ran into

- **Empty responses.** Jira's issue link endpoint returns 201 with no body, which broke JSON parsing until we read the text first and parsed only when there was something to parse.
- **An honest score.** A plain weighted average let a project with an uncontrolled critical hazard look fairly healthy. Capping the score at 49 while any critical gap is open fixed that.
- **Keeping the agent careful.** The prompt tells the agent never to invent issues, links or test results, and never to create or link anything without confirmation in the conversation. Created tests start open, because a drafted test is not evidence until it passes.
- **A demo that can be interrupted.** Seeding 24 issues with links and transitions can stop halfway. The seeder detects partial demo data and finishes it, and refuses to touch projects that already have real traceability data.

## Accomplishments that we're proud of

- The full loop works on a real Jira site: find a gap, draft a fix, approve it, see the score change, record a snapshot, publish to Confluence.
- The score is hard to game. A link alone does not make a hazard controlled, and a new test raises coverage but does not verify its requirement until it passes.
- Nothing leaves Atlassian. The app declares no external network access, and its only stored data is snapshots in Forge app storage.
- A judge can try it in a few minutes with one click on Load demo data, without building a project by hand.

## What we learned

- Traceability is a graph problem, and Jira issue links already hold most of the graph. The useful work is reading it correctly.
- An agent is most useful here when it closes a specific gap and a person approves the write. Free-form answers about compliance are less useful than "REQ-04 has no test, here is a draft."
- Regulated teams care about change over time as much as the current state. The snapshot diff answers the question an auditor asks: what changed since last time?

## What's next for TraceGuard

- Standard templates that map gap rules to IEC 62304 software safety classes and ISO 26262.
- Reading test results from CI so a passed run can mark a test as passed.
- Electronic signatures on approvals, toward 21 CFR Part 11.
- Configurable weights and link types per project.
- A Marketplace listing, after testing with a few device teams on their own projects.

TraceGuard helps collect evidence for standards such as ISO 13485, IEC 62304 and ISO 14971. It does not certify compliance. All demo data is fictional.
