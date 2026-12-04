from dataclasses import dataclass, field
from decimal import Decimal
from hashlib import sha256
from math import hypot
from pathlib import Path
from typing import TypeVar, get_args

from pyshacl import validate
from rdflib import Graph, Literal, Namespace, URIRef
from rdflib.namespace import RDF, RDFS, SH, XSD
from rdflib.term import Identifier

from .counterfactual import candidates, select
from .models import (
    Alternatives,
    Clearance,
    IriObject,
    LiteralObject,
    Point,
    Profile,
    Proposal,
    Scenario,
    Sector,
    Triple,
    Violation,
    Waypoint,
    Zone,
    ZoneKind,
)

REX = Namespace("https://rex-de.invalid/ontology#")
RUN = Namespace("https://rex-de.invalid/evaluation/")
SECTOR_NODE = REX.sector
ZONE_KINDS: frozenset[ZoneKind] = frozenset(get_args(ZoneKind))
# Policy shapes, then data. Order is part of the policy hash.
SOURCES = ("roe_ontology.ttl", "sector_data.ttl", "roe_shapes.ttl", "catalog_shapes.ttl")
RdfValue = TypeVar("RdfValue", URIRef, Literal)


class UnknownSelection(ValueError):
    pass


class CatalogError(ValueError):
    pass


@dataclass(frozen=True)
class Outcome:
    conforms: bool
    violations: list[Violation]
    alternatives: Alternatives
    clearances: list[Clearance] = field(default_factory=list)
    graph_triples: int = 0
    candidates: int = 0


def required(graph: Graph, subject: Identifier, predicate: URIRef, kind: type[RdfValue]) -> RdfValue:
    value = graph.value(subject, predicate, any=False)
    if not isinstance(value, kind):
        raise ValueError(f"{subject} must have exactly one {kind.__name__} for {predicate}")
    return value


def code(iri: URIRef) -> str:
    return str(iri).rsplit("/", 1)[-1]


def distance_to_segment(point: Point, a: Point, b: Point) -> float:
    dx, dy = b.x - a.x, b.y - a.y
    length_squared = dx * dx + dy * dy
    if not length_squared:
        return hypot(point.x - a.x, point.y - a.y)
    fraction = ((point.x - a.x) * dx + (point.y - a.y) * dy) / length_squared
    fraction = max(0.0, min(1.0, fraction))
    return hypot(point.x - (a.x + fraction * dx), point.y - (a.y + fraction * dy))


class Engine:
    def __init__(self, directory: Path) -> None:
        self.data = Graph()
        self.shapes = Graph()
        self.catalog_shapes = Graph()
        targets = dict(zip(SOURCES, (self.data, self.data, self.shapes, self.catalog_shapes)))
        digest = sha256()
        for name in SOURCES:
            content = (directory / name).read_bytes()
            digest.update(name.encode("ascii") + b"\0" + str(len(content)).encode("ascii") + b"\0")
            digest.update(content)
            targets[name].parse(data=content, format="turtle")
        self._check_catalog()

        self._zone_iris: dict[str, URIRef] = {}
        self._waypoint_iris: dict[str, URIRef] = {}
        self._profile_iris: dict[str, URIRef] = {}
        self._waypoints: dict[str, Waypoint] = {}
        self._profiles: dict[str, Profile] = {}
        self.sector = self._load_sector(digest.hexdigest())
        self._zones = {zone.id: zone for zone in self.sector.zones}
        # The grid is immutable: cache measurements, not validation results.
        self._distances = {
            (waypoint.id, zone.id): min(
                distance_to_segment(zone, self.sector.launch, waypoint),
                distance_to_segment(zone, waypoint, self.sector.destination),
            )
            for waypoint in self.sector.waypoints
            for zone in self.sector.zones
        }

    def _check_catalog(self) -> None:
        conforms, _, text = validate(
            self.data, shacl_graph=self.catalog_shapes, inference="rdfs", abort_on_first=False,
        )
        if not conforms:
            raise CatalogError(f"The exercise catalog failed its integrity shapes:\n{text}")

    def _zone_kinds(self) -> dict[URIRef, ZoneKind]:
        """Resolve each protected zone's kind code through its rdfs:subClassOf chain."""
        kinds: dict[URIRef, set[str]] = {}
        for row in self.data.query("""
            SELECT ?zone ?kind WHERE {
                ?zone a/rdfs:subClassOf* rex:ProtectedZone .
                OPTIONAL { ?zone a/rdfs:subClassOf* ?class . ?class rex:zoneKind ?kind . }
            }""", initNs={"rex": REX, "rdfs": RDFS}):
            zone, kind = row  # type: ignore[misc]
            if not isinstance(zone, URIRef):
                raise CatalogError("A protected zone must have a stable IRI")
            kinds.setdefault(zone, set())
            if kind is not None:
                kinds[zone].add(str(kind))
        resolved: dict[URIRef, ZoneKind] = {}
        for zone, codes in kinds.items():
            if len(codes) != 1 or not codes <= ZONE_KINDS:
                raise CatalogError(f"{zone} must resolve to exactly one known zone kind, found {sorted(codes)}")
            resolved[zone] = codes.pop()  # type: ignore[assignment]
        return resolved

    def _scenarios(self) -> list[Scenario]:
        presets = []
        for iri in self.data.subjects(RDF.type, REX.ScenarioPreset):
            if not isinstance(iri, URIRef):
                raise CatalogError("A scenario preset must have a stable IRI")
            flags = {
                name: required(self.data, iri, predicate, Literal).toPython()
                for name, predicate in (("sensitive_sites", REX.sensitiveSites), ("extra_buffer", REX.extraBuffer))
            }
            proposal = Proposal(
                waypoint_id=code(required(self.data, iri, REX.via, URIRef)),
                profile_id=code(required(self.data, iri, REX.usesProfile, URIRef)),
                **flags,
            )
            self.waypoint(proposal.waypoint_id)
            self.profile(proposal.profile_id)
            order = int(required(self.data, iri, REX.presetOrder, Literal))
            presets.append((order, Scenario(
                id=code(iri), label=self._label(iri), proposal=proposal,
                description=str(required(self.data, iri, RDFS.comment, Literal)),
                expected=str(required(self.data, iri, REX.expectedVerdict, Literal)),  # type: ignore[arg-type]
            )))
        return [scenario for _, scenario in sorted(presets, key=lambda item: (item[0], item[1].id))]

    def _label(self, iri: URIRef) -> str:
        return str(required(self.data, iri, RDFS.label, Literal))

    def _point(self, iri: URIRef) -> Point:
        return Point(
            x=int(required(self.data, iri, REX.gridX, Literal)),
            y=int(required(self.data, iri, REX.gridY, Literal)),
        )

    def _load_sector(self, digest: str) -> Sector:
        zones = []
        waypoints = {}
        profiles = []
        for iri, kind in self._zone_kinds().items():
            margin = self.data.value(iri, REX.sensitiveMargin, any=False)
            if code(iri) in self._zone_iris:
                raise CatalogError(f"Duplicate zone code: {code(iri)}")
            self._zone_iris[code(iri)] = iri
            zones.append(Zone(
                id=code(iri), label=self._label(iri), kind=kind,
                radius=int(required(self.data, iri, REX.radius, Literal)),
                sensitive_margin=int(str(margin)) if margin is not None else None,
                policies=sorted(self._label(policy) for policy in self.data.objects(iri, REX.protectedBy)
                                if isinstance(policy, URIRef)),
                **self._point(iri).model_dump(),
            ))
        for iri in self.data.subjects(RDF.type, REX.TrainingWaypoint):
            if not isinstance(iri, URIRef):
                raise ValueError("A waypoint must have a stable IRI")
            self._waypoint_iris[code(iri)] = iri
            waypoints[iri] = Waypoint(
                id=code(iri), label=self._label(iri),
                approved_alternative=(iri, REX.approvedAlternative, Literal(True)) in self.data,
                **self._point(iri).model_dump(),
            )
        for iri in self.data.subjects(RDF.type, REX.FlightProfile):
            if not isinstance(iri, URIRef):
                raise ValueError("A profile must have a stable IRI")
            self._profile_iris[code(iri)] = iri
            profiles.append(Profile(
                id=code(iri), label=self._label(iri),
                altitude_band=str(required(self.data, iri, REX.altitudeBand, Literal)),
                buffer=int(required(self.data, iri, REX.profileBuffer, Literal)),
            ))
        launch = required(self.data, SECTOR_NODE, REX.defaultLaunch, URIRef)
        destination = required(self.data, SECTOR_NODE, REX.defaultDestination, URIRef)
        intermediate = sorted(
            (item for iri, item in waypoints.items() if iri not in (launch, destination)),
            key=lambda item: item.label,
        )
        self._waypoints = {waypoint.id: waypoint for waypoint in intermediate}
        self._profiles = {profile.id: profile for profile in profiles}
        return Sector(
            name=self._label(SECTOR_NODE),
            launch=waypoints[launch], destination=waypoints[destination],
            waypoints=intermediate,
            zones=sorted(zones, key=lambda zone: zone.id),
            profiles=sorted(profiles, key=lambda profile: (-profile.buffer, profile.id)),
            scenarios=self._scenarios(),
            shapes_count=len(set(self.shapes.subjects(RDF.type, SH.PropertyShape))),
            extra_margin=int(required(self.data, SECTOR_NODE, REX.extraMargin, Literal)),
            policy_sha256=digest,
        )

    def waypoint(self, waypoint_id: str) -> Waypoint:
        if waypoint_id not in self._waypoints:
            raise UnknownSelection(f"Unknown intermediate training waypoint: {waypoint_id}")
        return self._waypoints[waypoint_id]

    def profile(self, profile_id: str) -> Profile:
        if profile_id not in self._profiles:
            raise UnknownSelection(f"Unknown training profile: {profile_id}")
        return self._profiles[profile_id]

    def _project(self, graph: Graph, iri: URIRef, proposal: Proposal) -> None:
        profile = self.profile(proposal.profile_id)
        waypoint = self.waypoint(proposal.waypoint_id)
        graph.add((iri, RDF.type, REX.FlightProposal))
        graph.add((iri, REX.launch, self._waypoint_iris[self.sector.launch.id]))
        graph.add((iri, REX.destination, self._waypoint_iris[self.sector.destination.id]))
        graph.add((iri, REX.via, self._waypoint_iris[waypoint.id]))
        graph.add((iri, REX.usesProfile, self._profile_iris[profile.id]))
        graph.add((iri, REX.sensitiveSites, Literal(proposal.sensitive_sites)))
        graph.add((iri, REX.extraBuffer, Literal(proposal.extra_buffer)))
        buffer = profile.buffer + (self.sector.extra_margin if proposal.extra_buffer else 0)
        for zone in self.sector.zones:
            evidence = URIRef(f"{iri}/clearance/{zone.id}")
            graph.add((iri, REX.hasClearance, evidence))
            graph.add((evidence, REX.checksZone, self._zone_iris[zone.id]))
            distance = self._distances[waypoint.id, zone.id]
            graph.add((evidence, REX.distance, Literal(Decimal(str(distance)), datatype=XSD.decimal)))
            threshold = zone.radius + buffer
            graph.add((evidence, REX.requiredClearance, Literal(Decimal(threshold), datatype=XSD.decimal)))
            if proposal.sensitive_sites and zone.sensitive_margin is not None:
                graph.add((evidence, REX.sensitiveRequiredClearance, Literal(
                    Decimal(threshold + zone.sensitive_margin), datatype=XSD.decimal,
                )))

    def _violation(
        self, graph: Graph, report: Graph, result: Identifier, proposal: URIRef, evidence: URIRef,
    ) -> Violation:
        shape = required(report, result, SH.sourceShape, URIRef)
        path = required(report, result, SH.resultPath, URIRef)
        policy = required(self.shapes, shape, REX.policyClause, URIRef)
        zone_iri = required(graph, evidence, REX.checksZone, URIRef)
        distance = required(graph, evidence, REX.distance, Literal)
        threshold = required(report, result, SH.value, Literal)
        triples = [
            Triple(subject=str(proposal), predicate=str(REX.hasClearance), object=IriObject(**{"@id": str(evidence)})),
            Triple(subject=str(evidence), predicate=str(REX.checksZone), object=IriObject(**{"@id": str(zone_iri)})),
            Triple(subject=str(zone_iri), predicate=str(REX.protectedBy), object=IriObject(**{"@id": str(policy)})),
            self._literal_triple(evidence, REX.distance, distance),
            self._literal_triple(evidence, path, threshold),
        ]
        if (zone_iri, REX.protectedBy, policy) not in graph:
            raise RuntimeError(f"No policy assertion for {zone_iri} and {policy}")
        if shape == REX.SensitiveSiteShape:
            margin = required(graph, zone_iri, REX.sensitiveMargin, Literal)
            triples += [
                self._literal_triple(proposal, REX.sensitiveSites, required(graph, proposal, REX.sensitiveSites, Literal)),
                self._literal_triple(zone_iri, REX.sensitiveMargin, margin),
            ]
        zone = self._zones[code(zone_iri)]
        return Violation(
            zone_id=zone.id, zone_label=zone.label, zone_iri=str(zone_iri),
            shape_iri=str(shape), policy_iri=str(policy), policy_label=self._label(policy),
            message=str(required(report, result, SH.resultMessage, Literal)),
            distance=float(distance), required=int(threshold), triples=triples,
        )

    @staticmethod
    def _literal_triple(subject: URIRef, predicate: URIRef, value: Literal) -> Triple:
        if value.datatype is None:
            raise ValueError(f"Evidence literal for {predicate} has no datatype")
        return Triple(
            subject=str(subject), predicate=str(predicate),
            object=LiteralObject(**{"@value": str(value), "@type": str(value.datatype)}),
        )

    def evaluate(self, proposal: Proposal) -> Outcome:
        self.waypoint(proposal.waypoint_id)
        self.profile(proposal.profile_id)
        graph = Graph()
        graph += self.data
        active = RUN.proposal
        self._project(graph, active, proposal)
        options = {
            RUN[f"candidate/{index}"]: candidate
            for index, candidate in enumerate(candidates(proposal, self.sector))
        }
        for iri, candidate in options.items():
            self._project(graph, iri, candidate.proposal)

        batch_conforms, report, _ = validate(
            graph, shacl_graph=self.shapes, inference="rdfs", inplace=True, abort_on_first=False,
        )
        if not isinstance(report, Graph):
            raise RuntimeError(f"SHACL did not return a validation graph: {report}")
        findings = list(report.subject_objects(SH.focusNode))
        if batch_conforms != (not findings):
            raise RuntimeError("SHACL conformance and focus-node results are inconsistent")
        rejected = set()
        violations = []
        failed_evidence = set()
        for result, focus in findings:
            proposal_iri = graph.value(predicate=REX.hasClearance, object=focus, any=False)
            if not isinstance(proposal_iri, URIRef) or not isinstance(focus, URIRef):
                raise RuntimeError(f"Unrecognized SHACL focus node: {focus}")
            rejected.add(proposal_iri)
            if proposal_iri == active:
                failed_evidence.add(focus)
                violations.append(self._violation(graph, report, result, active, focus))
        violations.sort(key=lambda item: (item.zone_id, item.shape_iri))
        clearances = self._clearances(graph, active, failed_evidence)
        stats = {"graph_triples": len(graph), "candidates": len(options)}
        if active in rejected:
            return Outcome(False, violations, select(
                (candidate for iri, candidate in options.items() if iri not in rejected), self.sector,
            ), clearances, **stats)
        return Outcome(True, violations, Alternatives(), clearances, **stats)

    def _clearances(self, graph: Graph, proposal: URIRef, failed: set[Identifier]) -> list[Clearance]:
        """Read every measured clearance for one proposal back out of the evaluated graph."""
        rows = []
        for evidence in graph.objects(proposal, REX.hasClearance):
            zone_iri = required(graph, evidence, REX.checksZone, URIRef)
            distance = float(required(graph, evidence, REX.distance, Literal))
            threshold = int(required(graph, evidence, REX.requiredClearance, Literal))
            sensitive = graph.value(evidence, REX.sensitiveRequiredClearance, any=False)
            sensitive_required = int(sensitive) if isinstance(sensitive, Literal) else None
            governing = max(threshold, sensitive_required or 0)
            rows.append(Clearance(
                zone_id=code(zone_iri), distance=round(distance, 3), required=threshold,
                sensitive_required=sensitive_required, margin=round(distance - governing, 3),
                violated=evidence in failed,
            ))
        return sorted(rows, key=lambda row: (row.margin, row.zone_id))
