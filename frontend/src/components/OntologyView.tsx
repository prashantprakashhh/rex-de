import { CATALOG_TURTLE_URL } from "../api/client";
import type { KnowledgeGraph, OntologyClass } from "../types";

function ClassTree({ classes, parent }: { classes: OntologyClass[]; parent: string | null }) {
  const children = classes.filter((item) => item.parent === parent);
  if (!children.length) return null;
  return (
    <ul className={parent ? "class-children" : "class-tree"}>
      {children.map((item) => (
        <li key={item.iri}>
          <div className="class-node" title={item.iri}>
            <span className="class-name"><strong>{item.label}</strong><code>{item.curie}</code></span>
            <span className={`count-badge${item.instances ? "" : " is-empty"}`}
              title={item.instances ? `${item.instances} individuals (incl. subclasses)` : "Created per evaluation"}>
              {item.instances || "runtime"}
            </span>
          </div>
          {item.comment && <p className="class-comment">{item.comment}</p>}
          <ClassTree classes={classes} parent={item.iri} />
        </li>
      ))}
    </ul>
  );
}

export function OntologyView({ knowledge, technical }: { knowledge: KnowledgeGraph; technical: boolean }) {
  const { stats } = knowledge;
  const policy = knowledge.shapes.filter((shape) => shape.role === "policy");
  const catalog = knowledge.shapes.filter((shape) => shape.role === "catalog");
  return (
    <div className="kg-view">
      {!technical && (
        <div className="explainer">
          <strong>What is the knowledge model?</strong>
          <p>
            All the data the checker uses (zones, waypoints, aircraft, rules and scenarios) is stored as a <em>knowledge
            graph</em>, not hard-coded. The <em>ontology</em> defines the concepts (for example "a hospital is a protected
            zone"). The <em>shapes</em> are the safety rules, written so a computer can check them. Change the graph and the
            checker's behaviour changes with it.
          </p>
        </div>
      )}
      <header className="kg-header">
        <div>
          <p className="eyebrow">OWL ONTOLOGY{knowledge.version ? ` / v${knowledge.version}` : ""}</p>
          <h3>{knowledge.label}</h3>
          {knowledge.comment && <p className="muted-copy">{knowledge.comment}</p>}
          {technical && <code className="iri">{knowledge.ontology_iri}</code>}
        </div>
        <a className="control" href={CATALOG_TURTLE_URL} download>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M8 1v9m-3-3 3 3 3-3M2 11v3h12v-3" stroke="currentColor" />
          </svg>
          Download the graph <span className="export-ext">.TTL</span>
        </a>
      </header>

      <dl className="stat-grid">
        <div><dt>{technical ? "Catalog triples" : "Facts"}</dt><dd>{stats.data_triples}</dd></div>
        <div><dt>{technical ? "Classes" : "Concepts"}</dt><dd>{stats.classes}</dd></div>
        <div><dt>{technical ? "Properties" : "Relationships"}</dt><dd>{stats.properties}</dd></div>
        <div><dt>{technical ? "Individuals" : "Things"}</dt><dd>{stats.individuals}</dd></div>
        {technical && <div><dt>Policy shape triples</dt><dd>{stats.policy_shape_triples}</dd></div>}
        {technical && <div><dt>Catalog shape triples</dt><dd>{stats.catalog_shape_triples}</dd></div>}
      </dl>

      <div className="kg-columns">
        <section className="kg-card" aria-labelledby="classes-heading">
          <h4 className="section-title" id="classes-heading">{technical ? <>Class hierarchy <span>rdfs:subClassOf</span></> : <>Concepts <span>number = how many exist</span></>}</h4>
          <ClassTree classes={knowledge.classes} parent={null} />
        </section>

        <section className="kg-card" aria-labelledby="shapes-heading">
          <h4 className="section-title" id="shapes-heading">{technical ? "Policy shapes" : "Safety rules"} <span>{policy.length}</span></h4>
          {policy.map((shape) => (
            <article className="shape-card" key={shape.iri}>
              <div className="shape-head">
                <strong>{shape.label}</strong>{technical && <code>{shape.curie}</code>}
              </div>
              {technical && (
                <p className="shape-rule">
                  <span>FOR EACH</span> {shape.targets.join(", ")} <span>REQUIRE</span> {shape.path}
                  <span> &lt; </span>{shape.less_than}
                </p>
              )}
              {shape.clause_label && <p className="policy-label">{shape.clause_label}</p>}
              {shape.clause_comment && <p className="muted-copy">{shape.clause_comment}</p>}
              {technical && shape.message && <p className="shape-message">sh:message “{shape.message}”</p>}
            </article>
          ))}
          <h4 className="section-title catalog-title">{technical ? "Catalog integrity shapes" : "Data quality checks"} <span>{catalog.length}</span></h4>
          <p className="muted-copy">
            {technical
              ? "Validated with RDFS inference when the service starts; a nonconforming catalog is refused."
              : "Checked when the service starts. If the data is broken (for example a zone with a negative radius), the checker refuses to run instead of giving wrong answers."}
          </p>
          <ul className="catalog-shapes">
            {catalog.map((shape) => (
              <li key={shape.iri} title={shape.iri}>
                <span>{shape.label}</span>
                {technical && <small>{shape.targets.join(" · ")} · {shape.constraints} property constraint{shape.constraints === 1 ? "" : "s"}</small>}
              </li>
            ))}
          </ul>
        </section>
      </div>

      {technical && <section className="kg-card" aria-labelledby="properties-heading">
        <h4 className="section-title" id="properties-heading">Properties <span>{knowledge.properties.length}</span></h4>
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr><th scope="col">Property</th><th scope="col">Kind</th><th scope="col">Domain → Range</th><th scope="col" className="num">Uses</th></tr>
            </thead>
            <tbody>
              {knowledge.properties.map((prop) => (
                <tr key={prop.iri} title={prop.comment ?? prop.iri}>
                  <td><code>{prop.curie}</code><small>{prop.label}</small></td>
                  <td><span className={`kind-badge kind-${prop.kind}`}>{prop.kind}</span></td>
                  <td className="mono">{prop.domain ?? "—"} → {prop.range ?? "—"}</td>
                  <td className="num mono">{prop.uses}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>}
    </div>
  );
}
