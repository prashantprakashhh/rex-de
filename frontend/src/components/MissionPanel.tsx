import type { Proposal, Sector } from "../types";

type Props = {
  sector: Sector;
  proposal: Proposal;
  onChange: (proposal: Proposal) => void;
  onPreset: (proposal: Proposal) => void;
  technical: boolean;
};

export function MissionPanel({ sector, proposal, onChange, onPreset, technical }: Props) {
  const waypoint = sector.waypoints.find((item) => item.id === proposal.waypoint_id);
  const profile = sector.profiles.find((item) => item.id === proposal.profile_id);
  const maxBuffer = Math.max(...sector.profiles.map((item) => item.buffer), 1);
  const extra = proposal.extra_buffer ? sector.extra_margin : 0;
  const same = (candidate: Proposal) =>
    candidate.waypoint_id === proposal.waypoint_id &&
    candidate.profile_id === proposal.profile_id &&
    candidate.sensitive_sites === proposal.sensitive_sites &&
    candidate.extra_buffer === proposal.extra_buffer;
  const choices = sector.waypoints.filter((item) => item.id !== sector.launch.id && item.id !== sector.destination.id);
  const approved = choices.filter((item) => item.approved_alternative);
  const training = choices.filter((item) => !item.approved_alternative);
  const tag = (text: string) => technical ? <span>{text}</span> : null;

  return (
    <aside className="side-panel mission" aria-labelledby="mission-heading">
      <div className="pane-heading">
        <div><p className="eyebrow">STEP 1</p><h1 id="mission-heading">Plan the flight</h1></div>
        {technical && <span className="small-tag">rex:FlightProposal</span>}
      </div>
      <div className="pane-body">
        <section className="group-block" aria-labelledby="presets-heading">
          <h2 className="section-title" id="presets-heading">Choose a scenario {tag("rex:ScenarioPreset")}</h2>
          <div className="preset-list">
            {sector.scenarios.map((scenario, index) => (
              <button type="button" className="preset" key={scenario.id}
                aria-pressed={same(scenario.proposal)} onClick={() => onPreset(scenario.proposal)}>
                <span className="preset-number">{index + 1}</span>
                <span className="preset-text">
                  <strong>{scenario.label}</strong>
                  <small>{scenario.description}</small>
                </span>
                <span className={`preset-verdict ${scenario.expected === "VETO" ? "is-veto" : "is-clear"}`}>
                  {scenario.expected === "VETO" ? "Blocked" : "Cleared"}
                </span>
              </button>
            ))}
          </div>
        </section>

        <details className="adjust" open={technical || undefined}>
          <summary>Adjust the flight yourself</summary>

          <section className="group-block" aria-labelledby="waypoint-heading">
            <h2 className="section-title" id="waypoint-heading">Route goes via {tag("rex:via")}</h2>
            <label className="sr-only" htmlFor="waypoint">Waypoint the route passes through</label>
            <select id="waypoint" className="selector" value={proposal.waypoint_id}
              onChange={(event) => onChange({ ...proposal, waypoint_id: event.target.value })}>
              <optgroup label="Training waypoints">
                {training.map((item) => <option value={item.id} key={item.id}>{item.label}</option>)}
              </optgroup>
              <optgroup label="Pre-approved waypoints">
                {approved.map((item) => <option value={item.id} key={item.id}>{item.label}</option>)}
              </optgroup>
            </select>
            <p className="muted-copy">
              {waypoint?.approved_alternative ? "Pre-approved waypoint. " : "Training waypoint. "}
              You can also click a dot on the map, or drag the gold crosshair.
              {technical && waypoint && <> Grid X {waypoint.x} / Y {waypoint.y}.</>}
            </p>
          </section>

          <fieldset className="group-block">
            <legend className="section-title">Aircraft {tag("rex:usesProfile")}</legend>
            <p className="muted-copy fieldset-hint">Bigger aircraft need a wider safety buffer around the route.</p>
            <div className="profile-list">
              {sector.profiles.map((item) => (
                <label className="profile" key={item.id}>
                  <input type="radio" name="profile" value={item.id} checked={item.id === proposal.profile_id}
                    onChange={() => onChange({ ...proposal, profile_id: item.id })} />
                  <span><strong>{item.label.split(" / ")[0]}</strong>
                    <small>{technical ? `${item.label} · ${item.altitude_band}` : item.altitude_band}</small></span>
                  <span className="profile-buffer">{item.buffer} m</span>
                  <span className="profile-meter" aria-hidden="true"><i style={{ width: `${(item.buffer / maxBuffer) * 100}%` }} /></span>
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="group-block">
            <legend className="section-title">Safety rules {tag("rex:PolicyClause")}</legend>
            <label className="toggle">
              <span><strong>Extra protection for sensitive sites</strong>
                <small>Rule CP-02 · power and water sites need more distance</small></span>
              <input type="checkbox" role="switch" checked={proposal.sensitive_sites}
                onChange={(event) => onChange({ ...proposal, sensitive_sites: event.target.checked })} />
            </label>
            <label className="toggle">
              <span><strong>Add extra safety buffer</strong><small>Rule CP-01 · +{sector.extra_margin} m around the route</small></span>
              <input type="checkbox" role="switch" checked={proposal.extra_buffer}
                onChange={(event) => onChange({ ...proposal, extra_buffer: event.target.checked })} />
            </label>
          </fieldset>
        </details>

        {profile && (
          <div className="buffer-summary" aria-label="Safety buffer applied to the route">
            <span>Aircraft <b>{profile.buffer} m</b></span>
            {extra > 0 && <span>+ extra <b>{extra} m</b></span>}
            <span className="buffer-total">Safety buffer <b>{profile.buffer + extra} m</b></span>
          </div>
        )}
      </div>
    </aside>
  );
}
