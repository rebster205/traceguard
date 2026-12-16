// Demo data: a fictional infusion pump project with deliberate traceability gaps.
// Each item has a local id; links refer to those ids and are resolved to Jira keys after creation.

export const DEMO_ITEMS = [
  // Requirements
  { id: 'R1', role: 'requirement', summary: 'REQ-01: Deliver the programmed flow rate within ±5% from 0.1 to 999 mL/h' },
  { id: 'R2', role: 'requirement', summary: 'REQ-02: Stop infusion and alarm within 3 s of a downstream occlusion' },
  { id: 'R3', role: 'requirement', summary: 'REQ-03: Alarm and stop when air-in-line of 50 µL or more is detected' },
  { id: 'R4', role: 'requirement', summary: 'REQ-04: Reject any dose above the drug library hard limit' },
  { id: 'R5', role: 'requirement', summary: 'REQ-05: Run 4 h on battery and warn 30 min before depletion' },
  { id: 'R6', role: 'requirement', summary: 'REQ-06: Keep a timestamped alarm log for at least 30 days' },
  { id: 'R7', role: 'requirement', summary: 'REQ-07: Prevent free flow when the cassette is removed' },
  { id: 'R8', role: 'requirement', summary: 'REQ-08: Require clinician authentication to change the drug library' },
  // Tests
  { id: 'T1', role: 'test', done: true, summary: 'TC-01: Flow-rate accuracy at 0.1 mL/h', links: ['R1'] },
  { id: 'T2', role: 'test', done: true, summary: 'TC-02: Flow-rate accuracy at 999 mL/h', links: ['R1'] },
  { id: 'T3', role: 'test', done: true, summary: 'TC-03: Downstream occlusion alarm timing', links: ['R2'] },
  { id: 'T4', role: 'test', done: false, summary: 'TC-04: Occlusion alarm with battery below 10%', links: ['R2'] },
  { id: 'T5', role: 'test', done: true, summary: 'TC-05: Air-in-line detection with a 50 µL bolus', links: ['R3'] },
  { id: 'T6', role: 'test', done: true, summary: 'TC-06: Battery runtime and low-battery warning', links: ['R5'] },
  { id: 'T7', role: 'test', done: false, summary: 'TC-07: Cassette removal free-flow check', links: ['R7'] },
  { id: 'T8', role: 'test', done: true, summary: 'TC-08: Drug library access control', links: ['R8'] },
  { id: 'T9', role: 'test', done: true, summary: 'TC-09: Legacy keypad debounce timing' },
  // Risks (hazards)
  { id: 'H1', role: 'risk', sev: 'critical', summary: 'HAZ-01: Over-infusion from a dose programming error', links: ['R4'] },
  { id: 'H2', role: 'risk', sev: 'high', summary: 'HAZ-02: Under-infusion from an undetected occlusion', links: ['R2'] },
  { id: 'H3', role: 'risk', sev: 'critical', summary: 'HAZ-03: Air embolism', links: ['R3'] },
  { id: 'H4', role: 'risk', sev: 'medium', summary: 'HAZ-04: Therapy interruption from battery depletion', links: ['R5'] },
  { id: 'H5', role: 'risk', sev: 'critical', summary: 'HAZ-05: Free-flow when the cassette is removed' },
  { id: 'H6', role: 'risk', sev: 'high', summary: 'HAZ-06: Unauthorized change to the drug library', links: ['R8'] },
  { id: 'H7', role: 'risk', sev: 'low', summary: 'HAZ-07: Missing alarm history hinders incident review', links: ['R6'] },
];

export function demoIssuePayloads() {
  return DEMO_ITEMS.map((it) => ({
    summary: it.summary,
    labels: [it.role, 'traceguard-demo', ...(it.sev ? [`sev-${it.sev}`] : [])],
    description:
      it.role === 'requirement'
        ? 'Design input for the TraceGuard demo infusion pump (fictional).'
        : it.role === 'test'
          ? 'Verification test case for the TraceGuard demo infusion pump (fictional).'
          : 'Hazard from the TraceGuard demo risk analysis (fictional).',
  }));
}

export function demoLinks(keyById) {
  const out = [];
  for (const it of DEMO_ITEMS) for (const target of it.links || []) out.push([keyById[it.id], keyById[target]]);
  return out;
}

export function demoDoneKeys(keyById) {
  return DEMO_ITEMS.filter((it) => it.done).map((it) => keyById[it.id]);
}
