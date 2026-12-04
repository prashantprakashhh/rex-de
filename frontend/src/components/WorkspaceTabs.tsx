import { useRef, type KeyboardEvent } from "react";

export type View = "airspace" | "graph" | "ontology" | "sparql";

const TABS: { id: View; index: string; label: string; hint: string; tech: string }[] = [
  { id: "airspace", index: "1", label: "Map", hint: "Route and protected zones", tech: "Corridor overlay" },
  { id: "graph", index: "2", label: "Why? Evidence graph", hint: "How the decision was made", tech: "Proposal subgraph · SHACL" },
  { id: "ontology", index: "3", label: "Knowledge model", hint: "Concepts and rules", tech: "OWL ontology · shapes" },
  { id: "sparql", index: "4", label: "Ask the graph", hint: "Ready-made questions", tech: "Curated SPARQL" },
];

export function WorkspaceTabs({ view, onView, technical }: { view: View; onView: (view: View) => void; technical: boolean }) {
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
          <span className="workspace-tab-label">{tab.label}<small>{technical ? tab.tech : tab.hint}</small></span>
        </button>
      ))}
      {technical && <span className="small-tag workspace-tag">LOCAL GRID / NO GPS</span>}
    </div>
  );
}
