import type { Audit, Evaluation, Proposal } from "../types";

export type Progress = { picked: boolean; fixed: boolean; explored: boolean; exported: boolean };

type Props = {
  progress: Progress;
  evaluation: Evaluation | null;
  onClose: () => void;
  onFix: (proposal: Proposal) => void;
  onExplain: () => void;
  onExport: (audit: Audit) => void;
  onRestart: () => void;
};

type Step = { title: string; done: boolean; hint: string; action?: { label: string; run: () => void } };

function suggestedFix(audit: Audit): Proposal | null {
  const { profile, waypoint } = audit.alternatives;
  if (profile) return { ...audit.proposal, profile_id: profile.profile_id };
  if (waypoint) return { ...audit.proposal, waypoint_id: waypoint.waypoint_id };
  return null;
}

export function DemoGuide({ progress, evaluation, onClose, onFix, onExplain, onExport, onRestart }: Props) {
  const audit = evaluation?.audit ?? null;
  const fix = audit && !audit.conforms ? suggestedFix(audit) : null;
  const steps: Step[] = [
    {
      title: "Choose a scenario",
      done: progress.picked,
      hint: "Pick one of the ready-made scenarios on the left. \"Hospital approach\" is a good place to start.",
    },
    {
      title: "Read the verdict",
      done: progress.picked && audit !== null,
      hint: "The checker is measuring the route against every protected zone…",
    },
    {
      title: "Fix the route",
      done: progress.fixed || (progress.picked && audit?.conforms === true),
      hint: fix
        ? "The route is blocked. The checker already found a change that makes it safe. Apply it and watch the verdict flip."
        : "No single change fixes this route. Try another waypoint by clicking a dot on the map.",
      action: fix ? { label: "Apply the suggested fix", run: () => onFix(fix) } : undefined,
    },
    {
      title: "See why",
      done: progress.explored,
      hint: "Open the evidence graph to see the facts and rules behind the decision, as a knowledge graph.",
      action: { label: "Show me why", run: onExplain },
    },
    {
      title: "Download the audit",
      done: progress.exported,
      hint: "Download the signed audit file. It records the route, the rules, the evidence and a digital signature.",
      action: audit ? { label: "Download audit", run: () => onExport(audit) } : undefined,
    },
  ];
  const current = steps.findIndex((step) => !step.done);
  const active = current === -1 ? null : steps[current];

  return (
    <section className="demo-guide" aria-label="Demo guide">
      <ol className="guide-steps">
        {steps.map((step, index) => (
          <li key={step.title} className={`guide-step${step.done ? " is-done" : ""}${index === current ? " is-current" : ""}`}
            aria-current={index === current ? "step" : undefined}>
            <span className="guide-dot" aria-hidden="true">{step.done ? "✓" : index + 1}</span>
            <span className="guide-title">{step.title}</span>
          </li>
        ))}
      </ol>
      <div className="guide-hint" role="status" aria-live="polite">
        {active ? (
          <>
            <p><strong>Step {current + 1}.</strong> {active.hint}</p>
            {active.action && <button type="button" className="guide-action" onClick={active.action.run}>{active.action.label} →</button>}
          </>
        ) : (
          <>
            <p><strong>Demo complete.</strong> Try another scenario, or switch on <em>Technical details</em> to see the RDF and SHACL underneath.</p>
            <button type="button" className="guide-action" onClick={onRestart}>Start again</button>
          </>
        )}
      </div>
      <button type="button" className="guide-close" onClick={onClose} aria-label="Hide demo guide" title="Hide demo guide">×</button>
    </section>
  );
}
