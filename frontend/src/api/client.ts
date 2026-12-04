import type { Audit, Evaluation, KnowledgeGraph, Proposal, Sector } from "../types";

async function request<T>(path: string, init: RequestInit): Promise<T> {
  const response = await fetch(`/api/${path}`, { ...init, cache: "no-store" });
  if (!response.ok) {
    if (response.status === 422) {
      const body: { detail?: unknown } = await response.json();
      if (typeof body.detail === "string") throw new Error(body.detail);
    }
    throw new Error(`Local validation service returned HTTP ${response.status}.`);
  }
  return response.json();
}

export function getSector(signal: AbortSignal): Promise<Sector> {
  return request("sector", { signal });
}

export function getKnowledgeGraph(signal: AbortSignal): Promise<KnowledgeGraph> {
  return request("knowledge-graph", { signal });
}

export const CATALOG_TURTLE_URL = "/api/catalog.ttl";

export function evaluate(proposal: Proposal, signal: AbortSignal): Promise<Evaluation> {
  return request("evaluate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(proposal),
    signal,
  });
}

export function downloadAudit(audit: Audit): void {
  const blob = new Blob([`${JSON.stringify(audit, null, 2)}\n`], { type: "application/ld+json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `rex-de-audit-${audit.proof.sha256.slice(0, 12)}.jsonld`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
