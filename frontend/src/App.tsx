import { useEffect, useState } from "react";
import { downloadAudit, evaluate, getKnowledgeGraph, getSector } from "./api/client";
import { DemoGuide, type Progress } from "./components/DemoGuide";
import { EvidenceGraph } from "./components/EvidenceGraph";
import { MissionPanel } from "./components/MissionPanel";
import { OntologyView } from "./components/OntologyView";
import { SparqlView } from "./components/SparqlView";
import { TacticalMap } from "./components/TacticalMap";
import { TopBar } from "./components/TopBar";
import { VerdictPanel } from "./components/VerdictPanel";
import { WorkspaceTabs, type View } from "./components/WorkspaceTabs";
import type { Audit, Evaluation, KnowledgeGraph, Proposal, Sector } from "./types";

type Submission = { proposal: Proposal; revision: number };
type Result = { revision: number; evaluation: Evaluation | null; error: string | null };
type Knowledge = { data: KnowledgeGraph | null; error: string | null };
const NO_PROGRESS: Progress = { picked: false, fixed: false, explored: false, exported: false };
const stored = (key: string, fallback: boolean) => {
  try { const value = localStorage.getItem(key); return value === null ? fallback : value === "1"; } catch { return fallback; }
};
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
  const [technical, setTechnical] = useState(() => stored("rex-technical", false));
  const [showGuide, setShowGuide] = useState(() => stored("rex-guide", true));
  const [progress, setProgress] = useState<Progress>(NO_PROGRESS);

  useEffect(() => { try { localStorage.setItem("rex-technical", technical ? "1" : "0"); } catch { /* private mode */ } }, [technical]);
  useEffect(() => { try { localStorage.setItem("rex-guide", showGuide ? "1" : "0"); } catch { /* private mode */ } }, [showGuide]);
  useEffect(() => { if (view === "graph") setProgress((state) => state.explored ? state : { ...state, explored: true }); }, [view]);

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

  const choosePreset = (proposal: Proposal) => {
    setProgress({ ...NO_PROGRESS, picked: true });
    setView("airspace");
    update(proposal);
  };
  const applyFix = (proposal: Proposal) => {
    setProgress((state) => ({ ...state, fixed: true }));
    update(proposal);
  };
  const exportAudit = (audit: Audit) => {
    downloadAudit(audit);
    setProgress((state) => ({ ...state, exported: true }));
  };
  const retryKnowledge = () => { setKnowledge(null); setKnowledgeRetry((count) => count + 1); };

  return (
    <div className="console">
      <TopBar sector={sector} audit={fresh?.audit ?? null} onExport={exportAudit}
        technical={technical} onTechnical={setTechnical} guide={showGuide} onGuide={setShowGuide} />
      {sector && submission && showGuide && (
        <DemoGuide progress={progress} evaluation={fresh} onClose={() => setShowGuide(false)}
          onFix={applyFix} onExplain={() => setView("graph")} onExport={exportAudit}
          onRestart={() => { setProgress(NO_PROGRESS); setView("airspace"); }} />
      )}
      {sector && submission ? (
        <main className="workspace">
          <MissionPanel sector={sector} proposal={submission.proposal} onChange={update} onPreset={choosePreset}
            technical={technical} />
          <section className="center-panel" aria-label="Workspace">
            <WorkspaceTabs view={view} onView={setView} technical={technical} />
            <div className="tab-panel" role="tabpanel" id={`panel-${view}`} aria-labelledby={`tab-${view}`}>
              {view === "airspace" && (
                <TacticalMap sector={sector} proposal={submission.proposal} evaluation={fresh}
                  focusZone={focusZone} onFocusZone={setFocusZone}
                  technical={technical}
                  onWaypoint={(id) => {
                    if (id !== submission.proposal.waypoint_id) update({ ...submission.proposal, waypoint_id: id });
                  }} />
              )}
              {view === "graph" && (
                <EvidenceGraph sector={sector} proposal={submission.proposal} evaluation={evaluation} stale={stale}
                  focusZone={focusZone} onFocusZone={setFocusZone} technical={technical} />
              )}
              {(view === "ontology" || view === "sparql") && (
                knowledge?.data ? (
                  view === "ontology" ? <OntologyView knowledge={knowledge.data} technical={technical} />
                    : <SparqlView knowledge={knowledge.data} technical={technical} />
                ) : (
                  <div className="tab-state">
                    {knowledge?.error ? (
                      <div className="error-box"><strong>Could not load the knowledge graph</strong>
                        <p>{knowledge.error}</p>
                        <button className="control" type="button" onClick={retryKnowledge}>Try again</button>
                      </div>
                    ) : <div className="pending-box">Loading the knowledge graph…</div>}
                  </div>
                )
              )}
            </div>
          </section>
          <VerdictPanel sector={sector} evaluation={evaluation} stale={stale} error={error}
            focusZone={focusZone} onFocusZone={setFocusZone} technical={technical}
            onApply={applyFix} onRetry={() => update(submission.proposal)} />
        </main>
      ) : (
        <main className="boot-state">
          <p className="eyebrow">REX-DE</p>
          <h1>{sectorError ? "Can't reach the local service" : "Loading the training area…"}</h1>
          {sectorError && <p role="alert">{sectorError}</p>}
          {sectorError && <button className="control" type="button"
            onClick={() => { setSectorError(null); setSectorRetry((count) => count + 1); }}>Try again</button>}
        </main>
      )}
    </div>
  );
}
