export type Point = { x: number; y: number };
export type Waypoint = Point & { id: string; label: string; approved_alternative: boolean };
export type ZoneKind = "hospital" | "school" | "infrastructure" | "exclusion" | "community";
export type Zone = Point & {
  id: string;
  label: string;
  kind: ZoneKind;
  radius: number;
  sensitive_margin: number | null;
  policies: string[];
};
export type Profile = { id: string; label: string; altitude_band: string; buffer: number };
export type Proposal = {
  waypoint_id: string;
  profile_id: string;
  sensitive_sites: boolean;
  extra_buffer: boolean;
};
export type Verdict = "VETO" | "CLEARED";
export type Scenario = { id: string; label: string; description: string; expected: Verdict; proposal: Proposal };
export type Sector = {
  name: string;
  launch: Waypoint;
  destination: Waypoint;
  waypoints: Waypoint[];
  zones: Zone[];
  profiles: Profile[];
  scenarios: Scenario[];
  shapes_count: number;
  extra_margin: number;
  policy_sha256: string;
};

export type RdfObject = { "@id": string } | { "@value": string; "@type": string };
export type Triple = { subject: string; predicate: string; object: RdfObject };
export type Violation = {
  zone_id: string;
  zone_label: string;
  zone_iri: string;
  shape_iri: string;
  policy_iri: string;
  policy_label: string;
  message: string;
  distance: number;
  required: number;
  triples: Triple[];
};
export type Alternatives = {
  profile: { profile_id: string } | null;
  waypoint: { waypoint_id: string; point: Point; shift: number } | null;
};
type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
export type Audit = {
  "@context": Record<string, JsonValue>;
  "@type": "ComplianceAudit";
  engine_version: string;
  timestamp: string;
  sector: string;
  policy_sha256: string;
  proposal: Proposal;
  launch: Waypoint;
  via: Waypoint;
  destination: Waypoint;
  profile: Profile;
  conforms: boolean;
  violations: Violation[];
  alternatives: Alternatives;
  proof: {
    algorithm: "Ed25519";
    key_id: string;
    public_key: string;
    canonicalization: "RFC8785";
    sha256: string;
    signature: string;
  };
};
export type Clearance = {
  zone_id: string;
  distance: number;
  required: number;
  sensitive_required: number | null;
  margin: number;
  violated: boolean;
};
export type Evaluation = {
  latency_ms: number;
  audit: Audit;
  clearances: Clearance[];
  stats: { graph_triples: number; candidates: number };
};

export type OntologyClass = {
  iri: string;
  curie: string;
  label: string;
  comment: string | null;
  parent: string | null;
  instances: number;
};
export type OntologyProperty = {
  iri: string;
  curie: string;
  label: string;
  comment: string | null;
  kind: "object" | "datatype" | "annotation";
  domain: string | null;
  range: string | null;
  uses: number;
};
export type ShapeSummary = {
  iri: string;
  curie: string;
  label: string;
  role: "policy" | "catalog";
  targets: string[];
  path: string | null;
  less_than: string | null;
  clause_iri: string | null;
  clause_label: string | null;
  clause_comment: string | null;
  message: string | null;
  constraints: number;
};
export type SparqlCell = { text: string; iri: string | null };
export type SparqlQuery = {
  id: string;
  title: string;
  description: string;
  sparql: string;
  columns: string[];
  rows: (SparqlCell | null)[][];
};
export type KnowledgeGraph = {
  ontology_iri: string;
  label: string;
  comment: string | null;
  version: string | null;
  prefixes: Record<string, string>;
  stats: {
    data_triples: number;
    policy_shape_triples: number;
    catalog_shape_triples: number;
    classes: number;
    properties: number;
    individuals: number;
  };
  classes: OntologyClass[];
  properties: OntologyProperty[];
  shapes: ShapeSummary[];
  queries: SparqlQuery[];
};
