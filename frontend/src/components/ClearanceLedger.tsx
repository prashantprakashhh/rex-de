import type { Clearance, Sector } from "../types";

type Props = {
  sector: Sector;
  clearances: Clearance[];
  focusZone: string | null;
  onFocusZone: (id: string | null) => void;
  technical?: boolean;
};

export function ClearanceLedger({ sector, clearances, focusZone, onFocusZone, technical = false }: Props) {
  const zones = new Map(sector.zones.map((zone) => [zone.id, zone]));
  const scale = Math.max(...clearances.map((row) => Math.max(row.distance, row.sensitive_required ?? row.required)), 1);
  return (
    <section className="group-block" aria-labelledby="ledger-heading">
      <h3 className="section-title" id="ledger-heading">Distance to every zone <span>{clearances.length}</span></h3>
      <p className="muted-copy ledger-hint">
        {technical
          ? "Every rex:ZoneClearance measured for this proposal, tightest first. Bar = distance; tick = required."
          : "Closest first. The bar is the actual distance, the white tick is the minimum allowed, and a gold tick adds the sensitive-site margin. The number is the room to spare (negative means too close)."}
      </p>
      <ul className="ledger" onMouseLeave={() => onFocusZone(null)}>
        {clearances.map((row) => {
          const zone = zones.get(row.zone_id);
          const governing = row.sensitive_required ?? row.required;
          return (
            <li key={row.zone_id}>
              <button type="button" className={`ledger-row${row.violated ? " is-veto" : ""}${focusZone === row.zone_id ? " is-focus" : ""}`}
                aria-pressed={focusZone === row.zone_id}
                onMouseEnter={() => onFocusZone(row.zone_id)} onFocus={() => onFocusZone(row.zone_id)}
                onBlur={() => onFocusZone(null)}
                title={`distance ${row.distance} · required ${row.required}${row.sensitive_required !== null ? ` · sensitive ${row.sensitive_required}` : ""}`}>
                <span className="ledger-name">{zone?.label ?? row.zone_id}</span>
                <span className="ledger-margin">{row.margin > 0 ? "+" : ""}{row.margin.toFixed(1)} m</span>
                <span className="ledger-bar" aria-hidden="true">
                  <i style={{ width: `${(Math.min(row.distance, scale) / scale) * 100}%` }} />
                  <b style={{ left: `${(row.required / scale) * 100}%` }} />
                  {row.sensitive_required !== null && <b className="is-sensitive" style={{ left: `${(governing / scale) * 100}%` }} />}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
