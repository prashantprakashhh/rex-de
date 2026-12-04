import type { Evaluation, Proposal, Sector } from "../types";
import { ClearanceLedger } from "./ClearanceLedger";
import { SubgraphView } from "./SubgraphView";

type Props = {
  evaluation: Evaluation | null;
  stale: boolean;
  error: string | null;
  sector: Sector;
  focusZone: string | null;
  onFocusZone: (id: string | null) => void;
  onApply: (proposal: Proposal) => void;
  onRetry: () => void;
  technical: boolean;
};

const metres = (value: number) => `${Number.isInteger(value) ? value : value.toFixed(1)} m`;
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

export function VerdictPanel({ evaluation, stale, error, sector, focusZone, onFocusZone, onApply, onRetry, technical }: Props) {
  const audit = evaluation?.audit;
  const options = audit?.alternatives;
  const profile = sector.profiles.find((item) => item.id === options?.profile?.profile_id);
  const waypoint = sector.waypoints.find((item) => item.id === options?.waypoint?.waypoint_id);
  const zones = new Map(sector.zones.map((zone) => [zone.id, zone]));
  const buffer = audit ? audit.profile.buffer + (audit.proposal.extra_buffer ? sector.extra_margin : 0) : 0;
  const closest = evaluation?.clearances[0];
  const closestZone = closest ? zones.get(closest.zone_id) : undefined;
  const blockedZones = audit ? [...new Set(audit.violations.map((item) => item.zone_label))] : [];

  const summary = !audit || !evaluation ? "" : audit.conforms
    ? `The route keeps a safe distance from all ${evaluation.clearances.length} protected zones.${closest && closestZone ? ` The closest is ${closestZone.label}, with ${metres(closest.margin)} to spare.` : ""}`
    : `The route comes too close to ${blockedZones[0]}${blockedZones.length > 1 ? ` and ${plural(blockedZones.length - 1, "other zone")}` : ""}.`;

  return (
    <aside className="side-panel verdict-panel" aria-labelledby="verdict-heading" aria-busy={stale}>
      <div className="pane-heading">
        <div><p className="eyebrow">STEP 2</p><h2 id="verdict-heading">Is the route safe?</h2></div>
        <span className={`small-tag${stale ? " is-busy" : ""}`}>{stale ? "Checking…" : technical ? "SHACL / RDFS" : "Checked"}</span>
      </div>
      <div className={`pane-body${stale && audit ? " is-stale" : ""}`}>
        <div role="status" aria-live="polite">
          {error ? (
            <div className="error-box"><strong>The check could not run</strong>
              <p>{error}</p><button className="control" type="button" onClick={onRetry}>Try again</button>
            </div>
          ) : !audit ? (
            <div className="pending-box">Checking the route against the safety rules…</div>
          ) : (
            <div className={`verdict ${audit.conforms ? "verdict-clear" : "verdict-veto"}`}>
              <span className="verdict-kicker"><i aria-hidden="true" />
                {technical ? (audit.conforms ? "SHACL CONFORMS" : "SHACL NONCONFORMANT") : "VERDICT"}</span>
              <strong>{audit.conforms ? "Route cleared" : "Route blocked"}</strong>
              <span className="verdict-summary">{summary}</span>
            </div>
          )}
        </div>
        {audit && evaluation && !error && (
          <>
            {technical && (
              <dl className="audit-meta">
                <div><dt>LATENCY</dt><dd>{evaluation.latency_ms.toFixed(1)} ms</dd></div>
                <div><dt>GRAPH</dt><dd>{evaluation.stats.graph_triples.toLocaleString()} triples</dd></div>
                <div><dt>CANDIDATES</dt><dd>1 + {evaluation.stats.candidates}</dd></div>
                <div title={audit.proof.sha256}><dt>SHA-256</dt><dd>{audit.proof.sha256.slice(0, 10)}…</dd></div>
              </dl>
            )}

            {!audit.conforms && (
              <section className="fixes group-block" aria-labelledby="fixes-heading">
                <h3 className="section-title" id="fixes-heading">How to fix it {technical && <span>counterfactuals</span>}</h3>
                <p className="muted-copy">
                  The checker tested every single change in the same run. These pass all the rules. Pick one:
                </p>
                {!profile && !waypoint && <p className="alternative-empty">No single change makes this route safe. Try another waypoint on the map.</p>}
                {profile && (
                  <div className="fix-card">
                    <span className="fix-type">Option A · smaller aircraft</span>
                    <strong>{profile.label.split(" / ")[0]}</strong>
                    <span>Needs a {metres(profile.buffer)} buffer instead of {metres(audit.profile.buffer)}. Same route.</span>
                    <button className="fix-apply" type="button" disabled={stale}
                      onClick={() => onApply({ ...audit.proposal, profile_id: profile.id })}>Use this aircraft</button>
                  </div>
                )}
                {waypoint && options?.waypoint && (
                  <div className="fix-card">
                    <span className="fix-type">Option B · different waypoint</span>
                    <strong>{waypoint.label}</strong>
                    <span>A pre-approved point {metres(options.waypoint.shift)} away (gold dashed line on the map). Same aircraft.</span>
                    <button className="fix-apply" type="button" disabled={stale}
                      onClick={() => onApply({ ...audit.proposal, waypoint_id: waypoint.id })}>Use this waypoint</button>
                  </div>
                )}
              </section>
            )}

            {!audit.conforms && (
              <section className="group-block" aria-labelledby="violations-heading">
                <h3 className="section-title" id="violations-heading">What's wrong <span>{audit.violations.length}</span></h3>
                {audit.violations.map((violation) => {
                  const zone = zones.get(violation.zone_id);
                  const extra = zone ? violation.required - zone.radius - buffer : 0;
                  return (
                    <article className={`violation${focusZone === violation.zone_id ? " is-focus" : ""}`}
                      key={`${violation.zone_id}:${violation.shape_iri}`}
                      onMouseEnter={() => onFocusZone(violation.zone_id)} onMouseLeave={() => onFocusZone(null)}>
                      <h4>{violation.zone_label}</h4>
                      <p className="violation-distance">
                        Route passes <span className="text-veto">{metres(violation.distance)}</span> away. It must stay more than{" "}
                        <b>{metres(violation.required)}</b> away.
                      </p>
                      {zone && (
                        <p className="violation-why">
                          {metres(violation.required)} = zone radius {metres(zone.radius)} + safety buffer {metres(buffer)}
                          {extra > 0 && <> + sensitive-site margin {metres(extra)}</>}
                        </p>
                      )}
                      <p className="policy-label">Rule {violation.policy_label}</p>
                      {technical && <p className="muted-copy">{violation.message}</p>}
                      {technical && <SubgraphView violation={violation} />}
                    </article>
                  );
                })}
              </section>
            )}

            <ClearanceLedger sector={sector} clearances={evaluation.clearances} focusZone={focusZone}
              onFocusZone={onFocusZone} technical={technical} />
            <p className="disclaimer">Training exercise only. This result is not a real flight authorization.</p>
          </>
        )}
      </div>
    </aside>
  );
}
