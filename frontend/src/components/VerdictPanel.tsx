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
};

export function VerdictPanel({ evaluation, stale, error, sector, focusZone, onFocusZone, onApply, onRetry }: Props) {
  const audit = evaluation?.audit;
  const options = audit?.alternatives;
  const profile = sector.profiles.find((item) => item.id === options?.profile?.profile_id);
  const waypoint = sector.waypoints.find((item) => item.id === options?.waypoint?.waypoint_id);

  return (
    <aside className="side-panel verdict-panel" aria-labelledby="verdict-heading" aria-busy={stale}>
      <div className="pane-heading">
        <div><p className="eyebrow">03 / POLICY OUTPUT</p><h2 id="verdict-heading">SHACL verdict</h2></div>
        <span className={`small-tag${stale ? " is-busy" : ""}`}>{stale ? "VALIDATING…" : "RDF / RDFS"}</span>
      </div>
      <div className={`pane-body${stale && audit ? " is-stale" : ""}`}>
        <div role="status" aria-live="polite">
          {error ? (
            <div className="error-box"><strong>VALIDATION UNAVAILABLE</strong>
              <p>{error}</p><button className="control" type="button" onClick={onRetry}>RETRY</button>
            </div>
          ) : !audit ? (
            <div className="pending-box">RUNNING LOCAL SHACL VALIDATION…</div>
          ) : (
            <div className={`verdict ${audit.conforms ? "verdict-clear" : "verdict-veto"}`}>
              <span className="verdict-kicker"><i aria-hidden="true" /> {audit.conforms ? "SHACL CONFORMS" : "SHACL NONCONFORMANT"}</span>
              <strong>{audit.conforms ? "CLEARED" : "VETO"}</strong>
              <span className="verdict-description">
                {audit.conforms ? "TRAINING POLICY COMPLIANT" : `${audit.violations.length} VIOLATION${audit.violations.length === 1 ? "" : "S"} · CORRIDOR PROHIBITED`}
              </span>
            </div>
          )}
        </div>
        {audit && evaluation && !error && (
          <>
            <dl className="audit-meta">
              <div><dt>LATENCY</dt><dd>{evaluation.latency_ms.toFixed(1)} ms</dd></div>
              <div><dt>GRAPH</dt><dd>{evaluation.stats.graph_triples.toLocaleString()} triples</dd></div>
              <div><dt>CANDIDATES</dt><dd>1 + {evaluation.stats.candidates}</dd></div>
              <div title={audit.proof.sha256}><dt>SHA-256</dt><dd>{audit.proof.sha256.slice(0, 10)}…</dd></div>
            </dl>
            {!audit.conforms && (
              <section className="counterfactuals group-block" aria-labelledby="alternatives-heading">
                <h3 className="section-title" id="alternatives-heading">Counterfactual alternatives</h3>
                <p className="muted-copy">Each alternative passed the same SHACL rules in the same graph. Apply one change to re-evaluate.</p>
                {!profile && !waypoint && <p className="alternative-empty">No compliant single-change alternative in the approved catalog.</p>}
                {profile && (
                  <div className="alternative">
                    <span className="alternative-type">A / PROFILE</span>
                    <strong>{profile.label}</strong>
                    <span>{profile.altitude_band} · +{profile.buffer} grid m</span>
                    <button className="control" type="button" disabled={stale}
                      onClick={() => onApply({ ...audit.proposal, profile_id: profile.id })}>APPLY PROFILE</button>
                  </div>
                )}
                {waypoint && options?.waypoint && (
                  <div className="alternative">
                    <span className="alternative-type">B / APPROVED WAYPOINT</span>
                    <strong>{waypoint.label}</strong>
                    <span>X {waypoint.x} / Y {waypoint.y} · shift {options.waypoint.shift} grid m</span>
                    <button className="control" type="button" disabled={stale}
                      onClick={() => onApply({ ...audit.proposal, waypoint_id: waypoint.id })}>APPLY WAYPOINT</button>
                  </div>
                )}
              </section>
            )}
            <section className="group-block" aria-labelledby="violations-heading">
              <h3 className="section-title" id="violations-heading">Policy violations <span>{audit.violations.length}</span></h3>
              {audit.conforms ? (
                <p className="muted-copy positive-copy">No violations in the active training rules. This verdict is not flight authorization.</p>
              ) : audit.violations.map((violation) => (
                <article className={`violation${focusZone === violation.zone_id ? " is-focus" : ""}`}
                  key={`${violation.zone_id}:${violation.shape_iri}`}
                  onMouseEnter={() => onFocusZone(violation.zone_id)} onMouseLeave={() => onFocusZone(null)}>
                  <h4>{violation.zone_label}</h4>
                  <p className="violation-distance">
                    <span className="text-veto">{violation.distance.toFixed(2)}</span> / {violation.required} grid m required
                    <span className="violation-shortfall"> · short {(violation.required - violation.distance).toFixed(1)}</span>
                  </p>
                  <p className="policy-label">{violation.policy_label}</p>
                  <p className="muted-copy">{violation.message}</p>
                  <SubgraphView violation={violation} />
                </article>
              ))}
            </section>
            <ClearanceLedger sector={sector} clearances={evaluation.clearances} focusZone={focusZone} onFocusZone={onFocusZone} />
          </>
        )}
      </div>
    </aside>
  );
}
