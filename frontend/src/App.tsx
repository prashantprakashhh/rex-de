import { useEffect, useState } from "react";
import { downloadAudit, evaluate, getKnowledgeGraph, getSector } from "./api/client";
import { EvidenceGraph } from "./components/EvidenceGraph";
import { MissionPanel } from "./components/MissionPanel";
import { OntologyView } from "./components/OntologyView";
import { SparqlView } from "./components/SparqlView";
import { TacticalMap } from "./components/TacticalMap";
import { TopBar } from "./components/TopBar";
import { VerdictPanel } from "./components/VerdictPanel";
import { WorkspaceTabs, type View } from "./components/WorkspaceTabs";
import type { Evaluation, KnowledgeGraph, Proposal, Sector } from "./types";

type Submission = { proposal: Proposal; revision: number };
type Result = { revision: number; evaluation: Evaluation | null; error: string | null };
type Knowledge = { data: KnowledgeGraph | null; error: string | null };
const errorText = (error: unknown) => error instanceof Error ? error.message : "The local service is unavailable.";

export default function App() {
  const [sector, setSector] = useState<Sector | null>(null);
  const [sectorError, setSectorError] = useState<string | null>(null);
  const [sectorRetry, setSectorRetry] = useState(0);
  const [submission, setSubmission] = useState<Submission | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [view, setView] = useState<View>("airspace");
  const [focusZone, setFocusZone] = useState<string | null>(null);
  const [knowledge, setKnowledge] = useState<Knowledge | null>(null);
  const [knowledgeRetry, setKnowledgeRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    getSector(controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        const preset = data.scenarios[0];
        if (!preset) throw new Error("The local sector has no training presets.");
        setSector(data);
        setSubmission({ proposal: preset.proposal, revision: 1 });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setSectorError(errorText(error));
      });
    return () => controller.abort();
  }, [sectorRetry]);

  useEffect(() => {
    if (!submission) return;
    const { proposal, revision } = submission;
    const controller = new AbortController();
    evaluate(proposal, controller.signal)
      .then((evaluation) => {
        if (!controller.signal.aborted) setResult({ revision, evaluation, error: null });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setResult({ revision, evaluation: null, error: errorText(error) });
      });
    return () => controller.abort();
  }, [submission]);

  const wantsKnowledge = view === "ontology" || view === "sparql";
  const loadedKnowledge = knowledge !== null;
  useEffect(() => {
    if (!wantsKnowledge || loadedKnowledge) return;
    const controller = new AbortController();
    getKnowledgeGraph(controller.signal)
      .then((data) => { if (!controller.signal.aborted) setKnowledge({ data, error: null }); })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setKnowledge({ data: null, error: errorText(error) });
      });
    return () => controller.abort();
  }, [wantsKnowledge, loadedKnowledge, knowledgeRetry]);

  const update = (proposal: Proposal) =>
    setSubmission((current) => ({ proposal, revision: (current?.revision ?? 0) + 1 }));
  const current = result?.revision === submission?.revision ? result : null;
  // Keep the last verdict on screen while the next proposal validates, but mark it stale.
  const evaluation = result?.evaluation ?? null;
  const stale = current === null;
  const error = current?.error ?? null;
  const fresh = stale ? null : current.evaluation;

  const retryKnowledge = () => { setKnowledge(null); setKnowledgeRetry((count) => count + 1); };

  return (
    <div className="console">
      <TopBar sector={sector} audit={fresh?.audit ?? null} onExport={downloadAudit} />
      {sector && submission ? (
        <main className="workspace">
          <MissionPanel sector={sector} proposal={submission.proposal} onChange={update} />
          <section className="center-panel" aria-label="Workspace">
            <WorkspaceTabs view={view} onView={setView} />
            <div className="tab-panel" role="tabpanel" id={`panel-${view}`} aria-labelledby={`tab-${view}`}>
              {view === "airspace" && (
                <TacticalMap sector={sector} proposal={submission.proposal} evaluation={fresh}
                  focusZone={focusZone} onFocusZone={setFocusZone}
                  onWaypoint={(id) => {
                    if (id !== submission.proposal.waypoint_id) update({ ...submission.proposal, waypoint_id: id });
                  }} />
              )}
              {view === "graph" && (
                <EvidenceGraph sector={sector} proposal={submission.proposal} evaluation={evaluation} stale={stale}
                  focusZone={focusZone} onFocusZone={setFocusZone} />
              )}
              {(view === "ontology" || view === "sparql") && (
                knowledge?.data ? (
                  view === "ontology" ? <OntologyView knowledge={knowledge.data} /> : <SparqlView knowledge={knowledge.data} />
                ) : (
                  <div className="tab-state">
                    {knowledge?.error ? (
                      <div className="error-box"><strong>KNOWLEDGE GRAPH UNAVAILABLE</strong>
                        <p>{knowledge.error}</p>
                        <button className="control" type="button" onClick={retryKnowledge}>RETRY</button>
                      </div>
                    ) : <div className="pending-box">LOADING KNOWLEDGE GRAPH…</div>}
                  </div>
                )
              )}
            </div>
          </section>
          <VerdictPanel sector={sector} evaluation={evaluation} stale={stale} error={error}
            focusZone={focusZone} onFocusZone={setFocusZone}
            onApply={update} onRetry={() => update(submission.proposal)} />
        </main>
      ) : (
        <main className="boot-state">
          <p className="eyebrow">REX-DE / LOCAL SECTOR</p>
          <h1>{sectorError ? "Sector unavailable" : "Loading training sector"}</h1>
          {sectorError && <p role="alert">{sectorError}</p>}
          {sectorError && <button className="control" type="button"
            onClick={() => { setSectorError(null); setSectorRetry((count) => count + 1); }}>RETRY CONNECTION</button>}
        </main>
      )}
    </div>
  );
}
