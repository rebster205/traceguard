// Audit snapshots: point-in-time records of traceability, so teams can show progress and what changed.

export const MAX_SNAPSHOTS = 30;

const RANK = { UNTESTED: 0, UNMITIGATED: 0, PARTIAL: 1, MITIGATION_UNVERIFIED: 1, VERIFIED: 2, CONTROLLED: 2 };

export function makeSnapshot(trace, summary, { at = new Date().toISOString(), by = null, note = '' } = {}) {
  const statuses = {};
  for (const r of trace.requirements) statuses[r.key] = r.status;
  for (const r of trace.risks) statuses[r.key] = r.status;
  return {
    at,
    by,
    note: String(note || '').slice(0, 200),
    readiness: summary.readiness,
    readinessLabel: summary.readinessLabel,
    verifiedCoverage: summary.verifiedCoverage,
    testCoverage: summary.testCoverage,
    riskControl: summary.riskControl,
    gapCount: summary.gapCount,
    criticalGaps: summary.criticalGaps,
    statuses,
  };
}

const byKey = (a, b) => {
  const [pa, na] = a.split(/-(?=\d+$)/);
  const [pb, nb] = b.split(/-(?=\d+$)/);
  return pa === pb ? Number(na) - Number(nb) : pa.localeCompare(pb);
};

export function diffSnapshots(prev, cur) {
  if (!prev || !cur) return null;
  const improved = [];
  const regressed = [];
  const added = [];
  for (const key of Object.keys(cur.statuses).sort(byKey)) {
    const from = prev.statuses[key];
    const to = cur.statuses[key];
    if (from === undefined) added.push(key);
    else if (RANK[to] > RANK[from]) improved.push({ key, from, to });
    else if (RANK[to] < RANK[from]) regressed.push({ key, from, to });
  }
  const removed = Object.keys(prev.statuses).filter((k) => !(k in cur.statuses)).sort(byKey);
  return {
    from: prev.at,
    to: cur.at,
    readinessDelta: cur.readiness - prev.readiness,
    gapDelta: cur.gapCount - prev.gapCount,
    improved,
    regressed,
    added,
    removed,
  };
}

export function appendSnapshot(list, snap) {
  return [...(list || []), snap].slice(-MAX_SNAPSHOTS);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function trendPoints(list) {
  return (list || []).map((s) => {
    const d = new Date(s.at);
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const mm = String(d.getUTCMinutes()).padStart(2, '0');
    return { label: `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()} ${hh}:${mm}`, readiness: s.readiness };
  });
}
