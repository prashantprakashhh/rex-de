import type { Proposal, Sector } from "../types";

type Props = { sector: Sector; proposal: Proposal; onChange: (proposal: Proposal) => void };

export function MissionPanel({ sector, proposal, onChange }: Props) {
  const waypoint = sector.waypoints.find((item) => item.id === proposal.waypoint_id);
  const profile = sector.profiles.find((item) => item.id === proposal.profile_id);
  const maxBuffer = Math.max(...sector.profiles.map((item) => item.buffer), 1);
  const extra = proposal.extra_buffer ? sector.extra_margin : 0;
  const matchingPreset = (candidate: Proposal) =>
    candidate.waypoint_id === proposal.waypoint_id &&
    candidate.profile_id === proposal.profile_id &&
    candidate.sensitive_sites === proposal.sensitive_sites &&
    candidate.extra_buffer === proposal.extra_buffer;
  const approved = sector.waypoints.filter((item) => item.approved_alternative);
  const training = sector.waypoints.filter((item) => !item.approved_alternative);

  return (
    <aside className="side-panel mission" aria-labelledby="mission-heading">
      <div className="pane-heading">
        <div><p className="eyebrow">01 / FLIGHT INPUT</p><h1 id="mission-heading">Flight proposal</h1></div>
        <span className="small-tag">rex:FlightProposal</span>
      </div>
      <div className="pane-body">
        <section className="group-block" aria-labelledby="presets-heading">
          <h2 className="section-title" id="presets-heading">01 / Scenario presets <span>rex:ScenarioPreset</span></h2>
          <div className="preset-list">
            {sector.scenarios.map((scenario, index) => (
              <button type="button" className="preset" key={scenario.id}
                aria-pressed={matchingPreset(scenario.proposal)} onClick={() => onChange(scenario.proposal)}>
                <span className="preset-number">0{index + 1}</span><span>{scenario.label}</span>
                <span className={`preset-verdict ${scenario.expected === "VETO" ? "is-veto" : "is-clear"}`}>{scenario.expected}</span>
              </button>
            ))}
          </div>
        </section>
        <section className="group-block" aria-labelledby="waypoint-heading">
          <h2 className="section-title" id="waypoint-heading">02 / Training waypoint <span>rex:via</span></h2>
          <label className="sr-only" htmlFor="waypoint">Intermediate waypoint</label>
          <select id="waypoint" className="selector"
            value={proposal.waypoint_id}
            onChange={(event) => onChange({ ...proposal, waypoint_id: event.target.value })}>
            <optgroup label="Training waypoints">
              {training.map((item) => <option value={item.id} key={item.id}>{item.label}</option>)}
            </optgroup>
            <optgroup label="Approved alternates">
              {approved.map((item) => <option value={item.id} key={item.id}>{item.label}</option>)}
            </optgroup>
          </select>
          <div className="coord-readout font-mono">
            <span>X <b>{waypoint?.x ?? "—"}</b></span><span>Y <b>{waypoint?.y ?? "—"}</b></span>
            <span className={waypoint?.approved_alternative ? "text-gold" : "text-muted"}>
              {waypoint?.approved_alternative ? "APPROVED" : "TRAINING"}
            </span>
          </div>
          <p className="muted-copy">Pick a catalog waypoint, click one on the grid, or drag the gold crosshair to snap.</p>
        </section>
        <fieldset className="group-block">
          <legend className="section-title">03 / Flight profile <span>rex:usesProfile</span></legend>
          <div className="profile-list">
            {sector.profiles.map((item) => (
              <label className="profile" key={item.id}>
                <input type="radio" name="profile" value={item.id} checked={item.id === proposal.profile_id}
                  onChange={() => onChange({ ...proposal, profile_id: item.id })} />
                <span><strong>{item.label}</strong><small>{item.altitude_band}</small></span>
                <span className="profile-buffer">+{item.buffer} <small>grid m</small></span>
                <span className="profile-meter" aria-hidden="true"><i style={{ width: `${(item.buffer / maxBuffer) * 100}%` }} /></span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="group-block">
          <legend className="section-title">04 / Policy guardrails</legend>
          <label className="toggle">
            <span><strong>Sensitive-site separation</strong><small>CP-02 / rex:sensitiveSites</small></span>
            <input type="checkbox" role="switch" checked={proposal.sensitive_sites}
              onChange={(event) => onChange({ ...proposal, sensitive_sites: event.target.checked })} />
          </label>
          <label className="toggle">
            <span><strong>Extra corridor buffer</strong><small>CP-01 / +{sector.extra_margin} grid m</small></span>
            <input type="checkbox" role="switch" checked={proposal.extra_buffer}
              onChange={(event) => onChange({ ...proposal, extra_buffer: event.target.checked })} />
          </label>
        </fieldset>
        {profile && (
          <div className="buffer-summary" aria-label="Applied corridor buffer">
            <span>Profile <b>{profile.buffer}</b></span>
            <span>+ Extra <b>{extra}</b></span>
            <span className="buffer-total">= <b>{profile.buffer + extra}</b> grid m</span>
          </div>
        )}
      </div>
    </aside>
  );
}
