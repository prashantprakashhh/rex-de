import { useRef, type KeyboardEvent } from "react";

export type View = "airspace" | "graph" | "ontology" | "sparql";

const TABS: { id: View; index: string; label: string; hint: string }[] = [
  { id: "airspace", index: "02", label: "Airspace", hint: "Corridor overlay" },
  { id: "graph", index: "KG", label: "Evidence graph", hint: "Proposal subgraph" },
  { id: "ontology", index: "OWL", label: "Ontology & shapes", hint: "Schema · SHACL" },
  { id: "sparql", index: "RQ", label: "SPARQL", hint: "Curated queries" },
];

export function WorkspaceTabs({ view, onView }: { view: View; onView: (view: View) => void }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const move = (event: KeyboardEvent, index: number) => {
    const offset = { ArrowRight: 1, ArrowLeft: -1, Home: -index, End: TABS.length - 1 - index }[event.key];
    if (offset === undefined) return;
    event.preventDefault();
    const next = (index + offset + TABS.length) % TABS.length;
    onView(TABS[next].id);
    refs.current[next]?.focus();
  };
  return (
    <div className="workspace-tabs" role="tablist" aria-label="Workspace views">
      {TABS.map((tab, index) => (
        <button key={tab.id} ref={(node) => { refs.current[index] = node; }} type="button" role="tab"
          id={`tab-${tab.id}`} aria-controls={`panel-${tab.id}`} aria-selected={view === tab.id}
          tabIndex={view === tab.id ? 0 : -1} className="workspace-tab"
          onClick={() => onView(tab.id)} onKeyDown={(event) => move(event, index)}>
          <span className="workspace-tab-index">{tab.index}</span>
          <span className="workspace-tab-label">{tab.label}<small>{tab.hint}</small></span>
        </button>
      ))}
      <span className="small-tag workspace-tag">LOCAL GRID / NO GPS</span>
    </div>
  );
}
