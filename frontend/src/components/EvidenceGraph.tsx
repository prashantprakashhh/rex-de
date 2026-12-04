import type { Evaluation, Proposal, Sector } from "../types";

type Props = {
  sector: Sector;
  proposal: Proposal;
  evaluation: Evaluation | null;
  stale: boolean;
  focusZone: string | null;
  onFocusZone: (id: string | null) => void;
  technical: boolean;
};

const W = 880;
const ROW = 34;
const TOP = 58;
const NODE_H = 26;
const COL = {
  proposal: { x: 8, w: 186 },
  clearance: { x: 250, w: 150 },
  zone: { x: 456, w: 200 },
  policy: { x: 712, w: 160 },
};
const COLOR = { veto: "#DD0000", clear: "#16A34A", line: "#343943", gold: "#D4AF37", focus: "#FFCE00" };

const curve = (x1: number, y1: number, x2: number, y2: number) => {
  const mid = (x1 + x2) / 2;
  return `M${x1} ${y1}C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`;
};
const trim = (label: string, limit: number) => label.length > limit ? `${label.slice(0, limit - 1)}…` : label;

export function EvidenceGraph({ sector, proposal, evaluation, stale, focusZone, onFocusZone, technical }: Props) {
  if (!evaluation) {
    return <div className="tab-state"><div className="pending-box">Checking the route…</div></div>;
  }
  const audit = evaluation.audit;
  const zones = new Map(sector.zones.map((zone) => [zone.id, zone]));
  const rows = evaluation.clearances;
  const height = TOP + Math.max(rows.length, 6) * ROW + 12;
  const rowY = (index: number) => TOP + index * ROW + NODE_H / 2;
  const centerY = rowY((rows.length - 1) / 2);

  const policies = [...new Set(sector.zones.flatMap((zone) => zone.policies))].sort();
  const policyY = (index: number) => TOP + ((index + 1) * rows.length * ROW) / (policies.length + 1) - NODE_H / 2;
  const violatedEdges = new Set(audit.violations.map((item) => `${item.zone_id}|${item.policy_label}`));

  const via = sector.waypoints.find((item) => item.id === audit.proposal.waypoint_id);
  const profile = sector.profiles.find((item) => item.id === audit.proposal.profile_id);
  const attributes = [
    { predicate: "rex:via", label: via?.label ?? audit.proposal.waypoint_id, iri: `wp:${audit.proposal.waypoint_id}` },
    { predicate: "rex:usesProfile", label: profile?.label ?? audit.proposal.profile_id, iri: `profile:${audit.proposal.profile_id}` },
    { predicate: "rex:launch", label: sector.launch.label, iri: `wp:${sector.launch.id}` },
    { predicate: "rex:destination", label: sector.destination.label, iri: `wp:${sector.destination.id}` },
  ];
  const headers = technical
    ? ["rex:FlightProposal", "rex:ZoneClearance", "rex:ProtectedZone", "rex:PolicyClause"]
    : ["YOUR FLIGHT", "MEASURED DISTANCE", "PROTECTED ZONE", "SAFETY RULE"];
  const predicates = technical ? ["hasClearance →", "checksZone →", "protectedBy →"] : ["measured →", "for zone →", "protected by →"];
  const above = attributes.slice(0, 2);
  const below = attributes.slice(2);
  const mismatch = audit.proposal.waypoint_id !== proposal.waypoint_id || audit.proposal.profile_id !== proposal.profile_id
    || audit.proposal.sensitive_sites !== proposal.sensitive_sites || audit.proposal.extra_buffer !== proposal.extra_buffer;

  return (
    <div className={`graph-view${stale || mismatch ? " is-stale" : ""}`}>
      <div className="graph-intro">
        {technical ? (
          <div>
            <p className="eyebrow">EVALUATION GRAPH / run:proposal</p>
            <p className="muted-copy">
              The proposal is projected into RDF with one <code>rex:ZoneClearance</code> per protected zone; each clearance is a
              SHACL focus node. Rows are sorted by margin. Hover a row to trace it on the map and ledger.
            </p>
          </div>
        ) : (
          <div className="explainer">
            <strong>How the decision was made</strong>
            <p>
              Your route is turned into a small <em>knowledge graph</em>: a set of connected facts. Read it from left to right.
              Your flight → the distance measured to each zone → the zone → the safety rule that protects it.
              The rules check every distance. A <span className="text-veto">red</span> line means a rule was broken.
              Hover a row to highlight that zone on the map.
            </p>
          </div>
        )}
        <dl className="graph-stats">
          <div><dt>{technical ? "Triples" : "Facts"}</dt><dd>{evaluation.stats.graph_triples.toLocaleString()}</dd></div>
          <div><dt>{technical ? "Candidates" : "Options tried"}</dt><dd>1 + {evaluation.stats.candidates}</dd></div>
          <div><dt>{technical ? "Focus nodes" : "Checks run"}</dt><dd>{rows.length * (1 + evaluation.stats.candidates)}</dd></div>
          <div><dt>{technical ? "Violations" : "Problems"}</dt><dd className={audit.violations.length ? "text-veto" : "text-cleared"}>{audit.violations.length}</dd></div>
        </dl>
      </div>
      <div className="graph-canvas">
        <svg viewBox={`0 0 ${W} ${height}`} role="img" className="evidence-svg"
          aria-label={`Evidence graph: flight proposal with ${rows.length} zone clearances, ${audit.violations.length} violated`}>
          <g className="graph-headers">
            <text x={COL.proposal.x} y={18}>{headers[0]}</text>
            <text x={COL.clearance.x} y={18}>{headers[1]}</text>
            <text x={COL.zone.x} y={18}>{headers[2]}</text>
            <text x={COL.policy.x} y={18}>{headers[3]}</text>
            <text className="graph-predicate" x={COL.proposal.x + COL.proposal.w + 8} y={36}>{predicates[0]}</text>
            <text className="graph-predicate" x={COL.clearance.x + COL.clearance.w + 8} y={36}>{predicates[1]}</text>
            <text className="graph-predicate" x={COL.zone.x + COL.zone.w + 8} y={36}>{predicates[2]}</text>
          </g>

          {rows.map((row, index) => {
            const focused = focusZone === row.zone_id;
            const stroke = focused ? COLOR.focus : row.violated ? COLOR.veto : COLOR.line;
            return (
              <path key={`p-${row.zone_id}`} d={curve(COL.proposal.x + COL.proposal.w, centerY, COL.clearance.x, rowY(index))}
                fill="none" stroke={stroke} strokeWidth={focused || row.violated ? 1.5 : 1} opacity={focused || row.violated ? 1 : 0.7} />
            );
          })}
          {rows.map((row, index) => {
            const zone = zones.get(row.zone_id);
            const focused = focusZone === row.zone_id;
            return zone?.policies.map((policy) => {
              const target = policies.indexOf(policy);
              const violated = violatedEdges.has(`${row.zone_id}|${policy}`);
              return (
                <path key={`z-${row.zone_id}-${policy}`}
                  d={curve(COL.zone.x + COL.zone.w, rowY(index), COL.policy.x, policyY(target) + NODE_H / 2)}
                  fill="none" stroke={focused ? COLOR.focus : violated ? COLOR.veto : COLOR.line}
                  strokeWidth={focused || violated ? 1.5 : 1} opacity={focused || violated ? 1 : 0.6} />
              );
            });
          })}

          {above.map((item, index) => {
            const y = centerY - NODE_H / 2 - (above.length - index) * (NODE_H + 22);
            return <AttributeNode key={item.predicate} {...item} y={y} toward={centerY - NODE_H / 2} technical={technical} />;
          })}
          {below.map((item, index) => {
            const y = centerY + NODE_H / 2 + 22 + index * (NODE_H + 22);
            return <AttributeNode key={item.predicate} {...item} y={y} toward={centerY + NODE_H / 2} technical={technical} />;
          })}
          <g transform={`translate(${COL.proposal.x} ${centerY - NODE_H / 2})`}>
            <title>https://rex-de.invalid/evaluation/proposal</title>
            <rect width={COL.proposal.w} height={NODE_H} className="graph-node"
              stroke={audit.conforms ? COLOR.clear : COLOR.veto} strokeWidth={1.5} />
            <text className="graph-node-label" x={9} y={17}>{technical ? "run:proposal" : "Your flight"}</text>
            <text className={`graph-node-meta ${audit.conforms ? "fill-clear" : "fill-veto"}`} x={COL.proposal.w - 8} y={17} textAnchor="end">
              {technical ? (audit.conforms ? "CONFORMS" : "VIOLATES") : (audit.conforms ? "CLEARED" : "BLOCKED")}
            </text>
          </g>

          {rows.map((row, index) => {
            const zone = zones.get(row.zone_id);
            const focused = focusZone === row.zone_id;
            const y = rowY(index) - NODE_H / 2;
            const governing = row.sensitive_required ?? row.required;
            return (
              <g key={`n-${row.zone_id}`} className="graph-row" onMouseEnter={() => onFocusZone(row.zone_id)}
                onMouseLeave={() => onFocusZone(null)}>
                <rect x={0} y={y - 4} width={W} height={NODE_H + 8} fill="transparent" />
                <path d={`M${COL.clearance.x + COL.clearance.w} ${rowY(index)}H${COL.zone.x}`}
                  stroke={focused ? COLOR.focus : row.violated ? COLOR.veto : COLOR.line} strokeWidth={focused ? 1.5 : 1} />
                <g transform={`translate(${COL.clearance.x} ${y})`}>
                  <title>{`run:proposal/clearance/${row.zone_id}\nrex:distance ${row.distance}\nrex:requiredClearance ${row.required}${row.sensitive_required !== null ? `\nrex:sensitiveRequiredClearance ${row.sensitive_required}` : ""}`}</title>
                  <rect width={COL.clearance.w} height={NODE_H} className="graph-node"
                    stroke={focused ? COLOR.focus : row.violated ? COLOR.veto : COLOR.line} />
                  <rect width={2} height={NODE_H} fill={row.violated ? COLOR.veto : COLOR.clear} />
                  <text className="graph-node-label mono" x={9} y={17}>
                    {row.distance.toFixed(1)} {row.violated ? "≤" : ">"} {governing}
                  </text>
                  <text className={`graph-node-meta ${row.violated ? "fill-veto" : "fill-clear"}`} x={COL.clearance.w - 7} y={17} textAnchor="end">
                    {row.margin > 0 ? "+" : ""}{row.margin.toFixed(1)}
                  </text>
                </g>
                <g transform={`translate(${COL.zone.x} ${y})`}>
                  <title>{zone ? `zone:${zone.id} — ${zone.label}` : row.zone_id}</title>
                  <rect width={COL.zone.w} height={NODE_H} className="graph-node"
                    stroke={focused ? COLOR.focus : row.violated ? COLOR.veto : COLOR.line} />
                  <text className="graph-node-label" x={9} y={17}>{trim(zone?.label ?? row.zone_id, 24)}</text>
                  <text className="graph-node-meta" x={COL.zone.w - 7} y={17} textAnchor="end">{zone?.kind.slice(0, 5)}</text>
                </g>
              </g>
            );
          })}

          {policies.map((policy, index) => {
            const [codePart, ...rest] = policy.split(" / ");
            const hit = audit.violations.some((item) => item.policy_label === policy);
            return (
              <g key={policy} transform={`translate(${COL.policy.x} ${policyY(index)})`}>
                <title>{policy}</title>
                <rect width={COL.policy.w} height={NODE_H + 14} className="graph-node"
                  stroke={hit ? COLOR.veto : COLOR.gold} strokeWidth={hit ? 1.5 : 1} />
                <text className="graph-node-label mono" x={9} y={16}>{codePart}</text>
                <text className="graph-node-meta" x={9} y={31}>{trim(rest.join(" / "), 26)}</text>
              </g>
            );
          })}
        </svg>
      </div>
      <p className="graph-footnote">
        {technical ? (
          <>Edge colour: <span className="text-veto">red</span> = SHACL result path for the active proposal,
            <span className="text-gold"> gold</span> = focused zone. Distances are grid metres; the comparison is
            <code> sh:lessThan</code>, so equality is a violation.</>
        ) : (
          <>Each middle box shows <b>measured distance</b> against <b>minimum allowed</b>, and the room to spare on the right.
            Touching the limit exactly also counts as too close.</>
        )}
      </p>
    </div>
  );
}

const PLAIN_PREDICATES: Record<string, string> = {
  "rex:via": "via", "rex:usesProfile": "aircraft", "rex:launch": "from", "rex:destination": "to",
};

function AttributeNode({ predicate, label, iri, y, toward, technical }: {
  predicate: string; label: string; iri: string; y: number; toward: number; technical: boolean;
}) {
  const stem = COL.proposal.x + 12;
  const nodeX = COL.proposal.x + 92;
  const mid = y + NODE_H / 2;
  return (
    <g>
      <path d={`M${stem} ${toward}V${mid}H${nodeX}`} fill="none" stroke={COLOR.gold} strokeWidth={1} opacity={0.75} />
      <text className="graph-predicate" x={stem + 6} y={mid - 4}>{technical ? predicate.replace("rex:", "") : PLAIN_PREDICATES[predicate] ?? predicate}</text>
      <g transform={`translate(${nodeX} ${y})`}>
        <title>{iri}</title>
        <rect width={COL.proposal.x + COL.proposal.w - nodeX} height={NODE_H} className="graph-node" stroke={COLOR.line} />
        <text className="graph-node-label" x={7} y={17}>{trim(label, 14)}</text>
      </g>
    </g>
  );
}
