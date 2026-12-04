from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, JsonValue

Code = Annotated[str, Field(pattern=r"^[a-z][a-z0-9-]{0,31}$")]
ZoneKind = Literal["hospital", "school", "infrastructure", "exclusion", "community"]


class Point(BaseModel):
    x: int
    y: int


class Waypoint(Point):
    id: Code
    label: str
    approved_alternative: bool


class Zone(Point):
    id: Code
    label: str
    kind: ZoneKind
    radius: int
    sensitive_margin: int | None
    policies: list[str]


class Profile(BaseModel):
    id: Code
    label: str
    altitude_band: str
    buffer: int


class Proposal(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)

    waypoint_id: Code
    profile_id: Code
    sensitive_sites: bool
    extra_buffer: bool


class Scenario(BaseModel):
    id: str
    label: str
    description: str
    expected: Literal["VETO", "CLEARED"]
    proposal: Proposal


class Sector(BaseModel):
    name: str
    launch: Waypoint
    destination: Waypoint
    waypoints: list[Waypoint]
    zones: list[Zone]
    profiles: list[Profile]
    scenarios: list[Scenario]
    shapes_count: int
    extra_margin: int
    policy_sha256: str


class IriObject(BaseModel):
    model_config = ConfigDict(extra="forbid")

    iri: str = Field(alias="@id")


class LiteralObject(BaseModel):
    model_config = ConfigDict(extra="forbid")

    value: str = Field(alias="@value")
    datatype: str = Field(alias="@type")


class Triple(BaseModel):
    subject: str
    predicate: str
    object: IriObject | LiteralObject


class Violation(BaseModel):
    zone_id: Code
    zone_label: str
    zone_iri: str
    shape_iri: str
    policy_iri: str
    policy_label: str
    message: str
    distance: float
    required: int
    triples: list[Triple]


class Clearance(BaseModel):
    zone_id: Code
    distance: float
    required: int
    sensitive_required: int | None
    margin: float
    violated: bool


class ProfileAlternative(BaseModel):
    profile_id: Code


class WaypointAlternative(BaseModel):
    waypoint_id: Code
    point: Point
    shift: float


class Alternatives(BaseModel):
    profile: ProfileAlternative | None = None
    waypoint: WaypointAlternative | None = None


class AuditPayload(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    context: dict[str, JsonValue] = Field(alias="@context")
    type: Literal["ComplianceAudit"] = Field(alias="@type")
    engine_version: str
    timestamp: str
    sector: str
    policy_sha256: str
    proposal: Proposal
    launch: Waypoint
    via: Waypoint
    destination: Waypoint
    profile: Profile
    conforms: bool
    violations: list[Violation]
    alternatives: Alternatives


class AuditKey(BaseModel):
    model_config = ConfigDict(extra="forbid")

    algorithm: Literal["Ed25519"] = "Ed25519"
    key_id: str
    public_key: str


class Proof(AuditKey):
    canonicalization: Literal["RFC8785"] = "RFC8785"
    sha256: str
    signature: str


class AuditReport(AuditPayload):
    proof: Proof


class EvaluationStats(BaseModel):
    graph_triples: int
    candidates: int


class Evaluation(BaseModel):
    latency_ms: float
    audit: AuditReport
    clearances: list[Clearance]
    stats: EvaluationStats


class OntologyClass(BaseModel):
    iri: str
    curie: str
    label: str
    comment: str | None
    parent: str | None
    instances: int


class OntologyProperty(BaseModel):
    iri: str
    curie: str
    label: str
    comment: str | None
    kind: Literal["object", "datatype", "annotation"]
    domain: str | None
    range: str | None
    uses: int


class ShapeSummary(BaseModel):
    iri: str
    curie: str
    label: str
    role: Literal["policy", "catalog"]
    targets: list[str]
    path: str | None
    less_than: str | None
    clause_iri: str | None
    clause_label: str | None
    clause_comment: str | None
    message: str | None
    constraints: int


class SparqlCell(BaseModel):
    text: str
    iri: str | None


class SparqlQuery(BaseModel):
    id: str
    title: str
    description: str
    sparql: str
    columns: list[str]
    rows: list[list[SparqlCell | None]]


class GraphStats(BaseModel):
    data_triples: int
    policy_shape_triples: int
    catalog_shape_triples: int
    classes: int
    properties: int
    individuals: int


class KnowledgeGraph(BaseModel):
    ontology_iri: str
    label: str
    comment: str | None
    version: str | None
    prefixes: dict[str, str]
    stats: GraphStats
    classes: list[OntologyClass]
    properties: list[OntologyProperty]
    shapes: list[ShapeSummary]
    queries: list[SparqlQuery]
