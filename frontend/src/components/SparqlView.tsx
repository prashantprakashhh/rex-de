import { useState, type ReactNode } from "react";
import type { KnowledgeGraph } from "../types";

const KEYWORDS = new Set([
  "PREFIX", "SELECT", "DISTINCT", "WHERE", "OPTIONAL", "FILTER", "ORDER", "BY", "GROUP", "DESC", "ASC", "AS",
  "COUNT", "GROUP_CONCAT", "separator", "BIND", "UNION", "LIMIT", "a", "true", "false",
]);
const TOKENS = /(<[^>\s]*>|"[^"]*"|\?[A-Za-z_]\w*|\b[a-z]+:[\w-]*|\b[A-Za-z_]+\b)/g;

function highlight(source: string): ReactNode[] {
  return source.split(TOKENS).map((part, index) => {
    if (!part) return null;
    if (part.startsWith("<")) return <span key={index} className="tok-iri">{part}</span>;
    if (part.startsWith("\"")) return <span key={index} className="tok-literal">{part}</span>;
    if (part.startsWith("?")) return <span key={index} className="tok-var">{part}</span>;
    if (/^[a-z]+:/.test(part)) return <span key={index} className="tok-curie">{part}</span>;
    if (KEYWORDS.has(part)) return <span key={index} className="tok-keyword">{part}</span>;
    return part;
  });
}

export function SparqlView({ knowledge, technical }: { knowledge: KnowledgeGraph; technical: boolean }) {
  const [selected, setSelected] = useState(knowledge.queries[0]?.id ?? "");
  const [copied, setCopied] = useState(false);
  const query = knowledge.queries.find((item) => item.id === selected) ?? knowledge.queries[0];
  if (!query) return <div className="tab-state"><div className="pending-box">NO CURATED QUERIES</div></div>;

  const copy = () => {
    navigator.clipboard?.writeText(query.sparql).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    }).catch(() => undefined);
  };

  return (
    <div className="sparql-view">
      <nav className="query-list" aria-label="Curated SPARQL queries">
        <p className="section-title">{technical ? "Curated queries" : "Questions"} <span>{knowledge.queries.length}</span></p>
        {knowledge.queries.map((item, index) => (
          <button key={item.id} type="button" className="query-item" aria-pressed={item.id === query.id}
            onClick={() => setSelected(item.id)}>
            <span className="preset-number">Q{index + 1}</span>
            <span>{item.title}</span>
            <span className="preset-verdict">{item.rows.length}</span>
          </button>
        ))}
        <p className="muted-copy">
          {technical
            ? "Queries run once at startup against the immutable catalog and policy shapes graph. They are read-only and never contact remote endpoints."
            : "SPARQL is the query language for knowledge graphs, like SQL for databases. Pick a question to see its answer and the query behind it."}
        </p>
      </nav>
      <section className="query-detail" aria-labelledby="query-title">
        <header className="query-head">
          <div>
            <h3 id="query-title">{query.title}</h3>
            <p className="muted-copy">{query.description}</p>
          </div>
          <button className="control" type="button" onClick={copy}>{copied ? "Copied" : "Copy query"}</button>
        </header>
        {technical && <pre className="sparql-code"><code>{highlight(query.sparql)}</code></pre>}
        <p className="section-title">{technical ? "Results" : "Answer"} <span>{query.rows.length} rows</span></p>
        <div className="table-scroll">
          <table className="data-table">
            <thead><tr>{query.columns.map((column) => <th scope="col" key={column}>{technical ? `?${column}` : column}</th>)}</tr></thead>
            <tbody>
              {query.rows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {row.map((cell, cellIndex) => (
                    <td key={cellIndex} className={cell?.iri ? "mono iri-cell" : undefined} title={cell?.iri ?? undefined}>
                      {cell?.text ?? "—"}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!technical && (
          <details className="query-source">
            <summary>Show the SPARQL query</summary>
            <pre className="sparql-code"><code>{highlight(query.sparql)}</code></pre>
          </details>
        )}
      </section>
    </div>
  );
}
