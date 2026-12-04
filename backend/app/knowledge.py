"""Read-only description of the loaded knowledge graph for the console's explorer."""

import re
from dataclasses import dataclass

from rdflib import Graph, Literal, URIRef
from rdflib.namespace import OWL, RDF, RDFS, SH, XSD
from rdflib.term import Identifier, Node

from .kg_engine import REX, Engine
from .models import (
    GraphStats,
    KnowledgeGraph,
    OntologyClass,
    OntologyProperty,
    ShapeSummary,
    SparqlCell,
    SparqlQuery,
)

ONTOLOGY_IRI = URIRef("https://rex-de.invalid/ontology")
PREFIXES: dict[str, str] = {
    "rex": str(REX),
    "zone": "https://rex-de.invalid/zone/",
    "wp": "https://rex-de.invalid/waypoint/",
    "profile": "https://rex-de.invalid/profile/",
    "rule": "https://rex-de.invalid/policy/",
    "scenario": "https://rex-de.invalid/scenario/",
    "rdf": str(RDF),
    "rdfs": str(RDFS),
    "owl": str(OWL),
    "xsd": str(XSD),
    "sh": str(SH),
}
PROPERTY_KINDS = {
    OWL.ObjectProperty: "object",
    OWL.DatatypeProperty: "datatype",
    OWL.AnnotationProperty: "annotation",
}


@dataclass(frozen=True)
class CuratedQuery:
    id: str
    title: str
    description: str
    body: str


QUERIES = (
    CuratedQuery(
        "zones-by-class",
        "Protected zones by inferred class",
        "Uses an rdfs:subClassOf* property path, so every zone subclass is found without listing them.",
        """SELECT ?zone ?label ?class ?radius WHERE {
  ?zone a ?class ; rdfs:label ?label ; rex:radius ?radius .
  ?class rdfs:subClassOf+ rex:ProtectedZone .
}
ORDER BY ?class ?label""",
    ),
    CuratedQuery(
        "policy-coverage",
        "Policy clause coverage",
        "Aggregates the rex:protectedBy edges to show which zones each exercise clause protects.",
        """SELECT ?clause ?title (COUNT(?zone) AS ?zones) (GROUP_CONCAT(?name; separator=", ") AS ?protects) WHERE {
  ?zone rex:protectedBy ?clause ; rdfs:label ?name .
  ?clause rdfs:label ?title .
}
GROUP BY ?clause ?title
ORDER BY ?clause""",
    ),
    CuratedQuery(
        "sensitive-sites",
        "Sensitive sites and base separation",
        "Computes radius + sensitive margin in SPARQL; the corridor buffer is added per proposal.",
        """SELECT ?zone ?label ?radius ?margin ((?radius + ?margin) AS ?separation) WHERE {
  ?zone rex:sensitiveMargin ?margin ; rex:radius ?radius ; rdfs:label ?label .
}
ORDER BY DESC(?separation)""",
    ),
    CuratedQuery(
        "approved-waypoints",
        "Approved alternate waypoints",
        "Candidates the counterfactual search may propose when a corridor is vetoed.",
        """SELECT ?waypoint ?label ?x ?y WHERE {
  ?waypoint a rex:TrainingWaypoint ; rex:approvedAlternative true ;
            rdfs:label ?label ; rex:gridX ?x ; rex:gridY ?y .
}
ORDER BY ?label""",
    ),
    CuratedQuery(
        "profiles",
        "Flight profiles by buffer",
        "Profile alternatives are drawn from profiles with a smaller buffer than the proposal's.",
        """SELECT ?profile ?label ?band ?buffer WHERE {
  ?profile a rex:FlightProfile ; rdfs:label ?label ;
           rex:altitudeBand ?band ; rex:profileBuffer ?buffer .
}
ORDER BY DESC(?buffer)""",
    ),
    CuratedQuery(
        "scenarios",
        "Scenario presets",
        "Presets are rex:ScenarioPreset individuals, a subclass of rex:FlightProposal.",
        """SELECT ?order ?scenario ?via ?profile ?sensitive ?expected WHERE {
  ?scenario a rex:ScenarioPreset ; rex:presetOrder ?order ;
            rex:via/rdfs:label ?via ; rex:usesProfile/rdfs:label ?profile ;
            rex:sensitiveSites ?sensitive ; rex:expectedVerdict ?expected .
}
ORDER BY ?order""",
    ),
    CuratedQuery(
        "shape-traceability",
        "Shape → policy traceability",
        "Joins the SHACL shapes graph with the catalog to trace each executable rule to its clause.",
        """SELECT ?shape ?path ?lessThan ?clause ?title WHERE {
  ?shape a sh:PropertyShape ; sh:path ?path ; sh:lessThan ?lessThan ;
         rex:policyClause ?clause .
  ?clause rdfs:label ?title .
}
ORDER BY ?clause""",
    ),
)


def curie(iri: Node | str) -> str:
    text = str(iri)
    best = max(
        ((prefix, namespace) for prefix, namespace in PREFIXES.items() if text.startswith(namespace)),
        key=lambda item: len(item[1]), default=None,
    )
    return f"{best[0]}:{text[len(best[1]):]}" if best else text


def _text(graph: Graph, subject: Identifier, predicate: URIRef) -> str | None:
    value = graph.value(subject, predicate)
    return str(value) if isinstance(value, Literal) else None


def _iri(graph: Graph, subject: Identifier, predicate: URIRef) -> URIRef | None:
    value = graph.value(subject, predicate)
    return value if isinstance(value, URIRef) else None


def with_prefixes(body: str) -> str:
    used = sorted(set(re.findall(r"\b([a-z]+):", body)) & PREFIXES.keys())
    header = "\n".join(f"PREFIX {prefix}: <{PREFIXES[prefix]}>" for prefix in used)
    return f"{header}\n\n{body}"


def _cell(value: Node | None) -> SparqlCell | None:
    if value is None:
        return None
    if isinstance(value, URIRef):
        return SparqlCell(text=curie(value), iri=str(value))
    return SparqlCell(text=str(value), iri=None)


def _classes(data: Graph) -> list[OntologyClass]:
    counts = {
        cls: int(total)  # type: ignore[call-overload]
        for cls, total in data.query("""
            SELECT ?cls (COUNT(DISTINCT ?item) AS ?total) WHERE {
                ?cls a owl:Class .
                OPTIONAL { ?item a/rdfs:subClassOf* ?cls . }
            } GROUP BY ?cls""", initNs={"owl": OWL, "rdfs": RDFS})
    }
    classes = []
    for cls in data.subjects(RDF.type, OWL.Class):
        if not isinstance(cls, URIRef):
            continue
        parent = _iri(data, cls, RDFS.subClassOf)
        classes.append(OntologyClass(
            iri=str(cls), curie=curie(cls), label=_text(data, cls, RDFS.label) or curie(cls),
            comment=_text(data, cls, RDFS.comment), parent=str(parent) if parent else None,
            instances=counts.get(cls, 0),
        ))
    return sorted(classes, key=lambda item: item.curie)


def _properties(data: Graph, combined: Graph) -> list[OntologyProperty]:
    properties = []
    for kind_iri, kind in PROPERTY_KINDS.items():
        for prop in data.subjects(RDF.type, kind_iri):
            if not isinstance(prop, URIRef):
                continue
            domain = _iri(data, prop, RDFS.domain)
            range_ = _iri(data, prop, RDFS.range)
            properties.append(OntologyProperty(
                iri=str(prop), curie=curie(prop), label=_text(data, prop, RDFS.label) or curie(prop),
                comment=_text(data, prop, RDFS.comment), kind=kind,  # type: ignore[arg-type]
                domain=curie(domain) if domain else None, range=curie(range_) if range_ else None,
                uses=sum(1 for _ in combined.triples((None, prop, None))),
            ))
    return sorted(properties, key=lambda item: (item.kind, item.curie))


def _shapes(data: Graph, policy: Graph, catalog: Graph) -> list[ShapeSummary]:
    shapes = []
    for shape in sorted(set(policy.subjects(RDF.type, SH.PropertyShape)), key=str):
        clause = _iri(policy, shape, REX.policyClause)
        path = _iri(policy, shape, SH.path)
        less_than = _iri(policy, shape, SH.lessThan)
        shapes.append(ShapeSummary(
            iri=str(shape), curie=curie(shape), label=_text(policy, shape, RDFS.label) or curie(shape),
            role="policy", targets=sorted(curie(item) for item in policy.objects(shape, SH.targetClass)),
            path=curie(path) if path else None, less_than=curie(less_than) if less_than else None,
            clause_iri=str(clause) if clause else None,
            clause_label=_text(data, clause, RDFS.label) if clause else None,
            clause_comment=_text(data, clause, RDFS.comment) if clause else None,
            message=_text(policy, shape, SH.message), constraints=1,
        ))
    for shape in sorted(set(catalog.subjects(RDF.type, SH.NodeShape)), key=str):
        shapes.append(ShapeSummary(
            iri=str(shape), curie=curie(shape), label=_text(catalog, shape, RDFS.label) or curie(shape),
            role="catalog", targets=sorted(curie(item) for item in catalog.objects(shape, SH.targetClass)),
            path=None, less_than=None, clause_iri=None, clause_label=None, clause_comment=None, message=None,
            constraints=sum(1 for _ in catalog.objects(shape, SH.property)),
        ))
    return shapes


def describe(engine: Engine) -> KnowledgeGraph:
    data = engine.data
    combined = Graph()
    combined += data
    combined += engine.shapes
    queries = []
    for item in QUERIES:
        sparql = with_prefixes(item.body)
        result = combined.query(sparql)
        columns = [str(var) for var in result.vars or []]
        queries.append(SparqlQuery(
            id=item.id, title=item.title, description=item.description, sparql=sparql, columns=columns,
            rows=[[_cell(row[index]) for index in range(len(columns))] for row in result],  # type: ignore[index]
        ))
    classes = _classes(data)
    properties = _properties(data, combined)
    individuals = {
        subject for subject, cls in data.subject_objects(RDF.type)
        if isinstance(subject, URIRef) and cls not in (OWL.Class, OWL.Ontology, *PROPERTY_KINDS)
    }
    return KnowledgeGraph(
        ontology_iri=str(ONTOLOGY_IRI),
        label=_text(data, ONTOLOGY_IRI, RDFS.label) or "Ontology",
        comment=_text(data, ONTOLOGY_IRI, RDFS.comment),
        version=_text(data, ONTOLOGY_IRI, OWL.versionInfo),
        prefixes=PREFIXES,
        stats=GraphStats(
            data_triples=len(data), policy_shape_triples=len(engine.shapes),
            catalog_shape_triples=len(engine.catalog_shapes), classes=len(classes),
            properties=len(properties), individuals=len(individuals),
        ),
        classes=classes, properties=properties,
        shapes=_shapes(data, engine.shapes, engine.catalog_shapes), queries=queries,
    )


def turtle(engine: Engine) -> str:
    graph = Graph()
    for prefix, namespace in PREFIXES.items():
        graph.bind(prefix, namespace, replace=True)
    graph += engine.data
    graph += engine.shapes
    graph += engine.catalog_shapes
    return graph.serialize(format="turtle")
