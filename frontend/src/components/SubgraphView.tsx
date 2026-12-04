import { useId } from "react";
import type { Triple, Violation } from "../types";

const local = (iri: string) => iri.slice(Math.max(iri.lastIndexOf("#"), iri.lastIndexOf("/")) + 1);
const trim = (label: string, limit: number) => label.length > limit ? `${label.slice(0, limit - 1)}…` : label;

function rdfText(triple: Triple): string {
  const object = "@id" in triple.object
    ? `<${triple.object["@id"]}>`
    : `${JSON.stringify(triple.object["@value"])}^^<${triple.object["@type"]}>`;
  return `<${triple.subject}> <${triple.predicate}> ${object} .`;
}

export function SubgraphView({ violation }: { violation: Violation }) {
  const id = useId();
  const edges = violation.triples.filter((triple) => "@id" in triple.object);
  const first = edges[0];
  if (!first) return null;
  const nodes = [first.subject, ...edges.flatMap(({ object }) => "@id" in object ? [object["@id"]] : [])];
  const labels = nodes.map((node) => node === violation.zone_iri ? violation.zone_label : local(node));
  labels[0] = "Flight proposal";
  labels[1] = "Zone clearance";

  return (
    <figure className="subgraph">
      <figcaption className="section-title">RDF evidence / {local(violation.shape_iri)}</figcaption>
      <svg viewBox={`0 0 310 ${nodes.length * 52 - 12}`} role="img"
        aria-label={`Flight proposal, zone clearance, ${violation.zone_label}, ${violation.policy_label}`}>
        <defs>
          <marker id={id} viewBox="0 0 8 8" refX="6" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M1 1l5 3-5 3" fill="none" stroke="#D4AF37" />
          </marker>
        </defs>
        {edges.map((edge, index) => {
          const y = 52 * index + 34;
          return (
            <g key={edge.predicate}>
              <path d={`M22 ${y}v17`} stroke="#D4AF37" markerEnd={`url(#${id})`} />
              <text className="graph-edge" x="35" y={y + 13}>{local(edge.predicate)}</text>
            </g>
          );
        })}
        {nodes.map((iri, index) => (
          <g key={iri} transform={`translate(6 ${52 * index + 6})`}>
            <title>{iri}</title>
            <rect width="298" height="28" fill="#121417" stroke={iri === violation.zone_iri ? "#DD0000" : "#343943"} />
            <rect y="0" width="2" height="28" fill={iri === violation.zone_iri ? "#DD0000" : "#D4AF37"} />
            <text className="graph-label" x="9" y="18">{trim(labels[index], 34)}</text>
          </g>
        ))}
      </svg>
      <details>
        <summary>Exact RDF triples ({violation.triples.length})</summary>
        <pre>{violation.triples.map(rdfText).join("\n\n")}</pre>
      </details>
    </figure>
  );
}
