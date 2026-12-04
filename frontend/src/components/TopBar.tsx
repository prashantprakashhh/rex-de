import type { Audit, Sector } from "../types";

type Props = {
  sector: Sector | null;
  audit: Audit | null;
  onExport: (audit: Audit) => void;
  technical: boolean;
  onTechnical: (value: boolean) => void;
  guide: boolean;
  onGuide: (value: boolean) => void;
};

export function TopBar({ sector, audit, onExport, technical, onTechnical, guide, onGuide }: Props) {
  return (
    <header className="top-bar">
      <div className="flag-stripe" aria-hidden="true"><i /><i /><i /></div>
      <div className="top-content">
        <div className="brand">
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path d="M1 1h18v18H1zM10 4v12M4 10h12" stroke="currentColor" />
          </svg>
          <strong>REX-DE</strong><span className="brand-divider">//</span>
          <span className="brand-description">Medevac route checker · training only</span>
        </div>
        <div className="status-block">
          <span className="local-mode" title="No maps, fonts, trackers or other external services; the whole check runs inside this app"><i aria-hidden="true" /> SELF-CONTAINED</span>
          {technical && <span className="header-sector">{sector?.name ?? "SECTOR UNAVAILABLE"}</span>}
          {technical && <span className="header-shapes">{sector ? `${sector.shapes_count} SHACL SHAPES` : "— SHAPES"}</span>}
          {technical && sector && (
            <span className="header-policy" title={`Policy SHA-256 over all Turtle inputs: ${sector.policy_sha256}`}>
              POLICY {sector.policy_sha256.slice(0, 8)}
            </span>
          )}
        </div>
        <div className="top-actions">
          {!guide && (
            <button className="control ghost" type="button" onClick={() => onGuide(true)}>Demo guide</button>
          )}
          <label className="tech-switch" title="Show RDF names, SHACL details and raw triples">
            <input type="checkbox" role="switch" checked={technical} onChange={(event) => onTechnical(event.target.checked)} />
            <span>Technical details</span>
          </label>
          <button className="control export" type="button" disabled={!audit} onClick={() => audit && onExport(audit)}
            title={audit ? "Download the signed audit for the current route" : "Waiting for the check to finish"}>
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M8 1v9m-3-3 3 3 3-3M2 11v3h12v-3" stroke="currentColor" />
            </svg>
            Download audit {technical && <span className="export-ext">.JSONLD</span>}
          </button>
        </div>
      </div>
    </header>
  );
}
