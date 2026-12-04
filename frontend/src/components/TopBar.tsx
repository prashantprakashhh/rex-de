import type { Audit, Sector } from "../types";

type Props = { sector: Sector | null; audit: Audit | null; onExport: (audit: Audit) => void };

export function TopBar({ sector, audit, onExport }: Props) {
  return (
    <header className="top-bar">
      <div className="flag-stripe" aria-hidden="true"><i /><i /><i /></div>
      <div className="top-content">
        <div className="brand">
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path d="M1 1h18v18H1zM10 4v12M4 10h12" stroke="currentColor" />
          </svg>
          <strong>REX-DE</strong><span className="brand-divider">//</span>
          <span className="brand-description">MEDEVAC AIRSPACE TRAINING</span>
        </div>
        <div className="status-block">
          <span className="local-mode"><i aria-hidden="true" /> OFFLINE / LOCAL</span>
          <span className="header-sector">{sector?.name ?? "SECTOR UNAVAILABLE"}</span>
          <span className="header-shapes">{sector ? `${sector.shapes_count} SHACL SHAPES` : "— SHAPES"}</span>
          {sector && (
            <span className="header-policy" title={`Policy SHA-256 over all Turtle inputs: ${sector.policy_sha256}`}>
              POLICY {sector.policy_sha256.slice(0, 8)}
            </span>
          )}
        </div>
        <button className="control export" type="button" disabled={!audit} onClick={() => audit && onExport(audit)}
          title={audit ? "Download the signed JSON-LD audit for the current proposal" : "Waiting for the current proposal to validate"}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M8 1v9m-3-3 3 3 3-3M2 11v3h12v-3" stroke="currentColor" />
          </svg>
          EXPORT AUDIT <span className="export-ext">.JSONLD</span>
        </button>
      </div>
    </header>
  );
}
