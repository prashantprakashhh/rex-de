import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterator

import owlrl
import pytest
from cryptography.exceptions import InvalidSignature
from fastapi.testclient import TestClient
from rdflib import Graph, URIRef
from rdflib.namespace import RDF

from app.audit import Signer, build_payload, verify
from app.kg_engine import REX, CatalogError, Engine
from app.main import app
from app.models import AuditKey, Proposal

ONTOLOGIES = Path(__file__).resolve().parents[2] / "ontologies"
FIXED_TIME = datetime(2026, 1, 1, 12, 0, tzinfo=timezone.utc)


@pytest.fixture(scope="module")
def engine() -> Engine:
    return Engine(ONTOLOGIES)


def preset(engine: Engine, name: str) -> Proposal:
    return next(scenario.proposal for scenario in engine.sector.scenarios if scenario.id == name)


def catalog_copy(tmp_path: Path, old: str, new: str) -> Path:
    for path in ONTOLOGIES.glob("*.ttl"):
        (tmp_path / path.name).write_text(path.read_text(encoding="utf-8").replace(old, new), encoding="utf-8")
    return tmp_path


def test_hospital_veto_contains_shacl_shape_and_actual_graph_edges(engine: Engine) -> None:
    outcome = engine.evaluate(preset(engine, "ward"))
    assert not outcome.conforms
    violation, = outcome.violations
    assert violation.zone_id == "hospital"
    assert violation.shape_iri == str(REX.ProtectedZoneShape)
    assert violation.distance == pytest.approx(46.53757)
    assert violation.required == 85
    first, second, third = violation.triples[:3]
    assert first.predicate == str(REX.hasClearance)
    assert first.object.model_dump(by_alias=True) == {"@id": second.subject}
    assert second.predicate == str(REX.checksZone)
    assert second.object.model_dump(by_alias=True) == {"@id": third.subject}
    assert (URIRef(third.subject), REX.protectedBy, URIRef(violation.policy_iri)) in engine.data


def test_open_corridor_clears_even_when_an_alternative_would_fail(engine: Engine) -> None:
    proposal = preset(engine, "open")
    assert not engine.evaluate(proposal.model_copy(update={"waypoint_id": "upper"})).conforms
    result = engine.evaluate(proposal)
    assert result.conforms
    assert result.violations == []
    assert result.alternatives.model_dump() == {"profile": None, "waypoint": None}


def test_sensitive_rule_is_switchable_without_changing_the_profile(engine: Engine) -> None:
    proposal = preset(engine, "grid")
    blocked = engine.evaluate(proposal)
    assert not blocked.conforms
    violation, = blocked.violations
    assert violation.zone_id == "power"
    assert violation.shape_iri == str(REX.SensitiveSiteShape)
    assert violation.required == 112
    assert {triple.predicate for triple in violation.triples} >= {
        str(REX.sensitiveRequiredClearance), str(REX.sensitiveSites), str(REX.sensitiveMargin),
    }
    assert engine.evaluate(proposal.model_copy(update={"sensitive_sites": False})).conforms


def test_profile_alternative_changes_only_profile_and_passes(engine: Engine) -> None:
    proposal = preset(engine, "ward")
    option = engine.evaluate(proposal).alternatives.profile
    assert option is not None
    assert option.profile_id == "compact"
    assert not engine.evaluate(proposal.model_copy(update={"profile_id": "quiet"})).conforms
    assert engine.evaluate(proposal.model_copy(update=option.model_dump())).conforms


def test_waypoint_alternative_is_nearest_approved_and_passes(engine: Engine) -> None:
    proposal = preset(engine, "ward")
    option = engine.evaluate(proposal).alternatives.waypoint
    assert option is not None
    assert option.waypoint_id == "north"
    assert option.point.model_dump() == {"x": 500, "y": 740}
    assert option.shift == 75
    assert engine.waypoint(option.waypoint_id).approved_alternative
    assert engine.evaluate(proposal.model_copy(update={"waypoint_id": option.waypoint_id})).conforms


def test_extra_margin_can_veto_previous_alternative(engine: Engine) -> None:
    proposal = preset(engine, "ward").model_copy(update={"profile_id": "compact", "extra_buffer": True})
    outcome = engine.evaluate(proposal)
    assert not outcome.conforms
    assert outcome.violations[0].required == 67
    assert outcome.alternatives.profile is None


def test_touching_a_boundary_is_a_violation(tmp_path: Path, engine: Engine) -> None:
    modified = Engine(catalog_copy(tmp_path, "rex:gridY 615 ; rex:radius 30", "rex:gridY 615 ; rex:radius 60"))
    result = modified.evaluate(preset(modified, "open"))
    assert not result.conforms
    assert len(result.violations) == 1
    assert result.violations[0].distance == result.violations[0].required == 115
    assert engine.sector.policy_sha256 != modified.sector.policy_sha256


@pytest.mark.parametrize(("old", "new", "reason"), [
    ("rex:gridY 615 ; rex:radius 30", "rex:gridY 615 ; rex:radius -30", "integrity shapes"),
    ('rex:expectedVerdict "CLEARED"', 'rex:expectedVerdict "MAYBE"', "integrity shapes"),
    ("zone:hospital a rex:HospitalZone", "zone:hospital a rex:ProtectedZone", "zone kind"),
])
def test_malformed_catalog_is_refused_at_startup(tmp_path: Path, old: str, new: str, reason: str) -> None:
    with pytest.raises(CatalogError, match=reason):
        Engine(catalog_copy(tmp_path, old, new))


def test_rdfs_closure_keeps_the_sector_out_of_flight_proposals(engine: Engine) -> None:
    closure = Graph()
    closure += engine.data
    owlrl.DeductiveClosure(owlrl.RDFS_Semantics).expand(closure)
    assert (REX.sector, RDF.type, REX.TrainingSector) in closure
    assert (REX.sector, RDF.type, REX.FlightProposal) not in closure
    scenarios = {URIRef(f"https://rex-de.invalid/scenario/{item.id}") for item in engine.sector.scenarios}
    assert set(closure.subjects(RDF.type, REX.FlightProposal)) == scenarios


def test_clearances_report_every_zone_and_match_shacl_findings(engine: Engine) -> None:
    outcome = engine.evaluate(preset(engine, "grid"))
    assert {row.zone_id for row in outcome.clearances} == {zone.id for zone in engine.sector.zones}
    assert {row.zone_id for row in outcome.clearances if row.violated} == {item.zone_id for item in outcome.violations}
    power = next(row for row in outcome.clearances if row.zone_id == "power")
    assert (power.required, power.sensitive_required) == (47, 112)
    assert power.margin == pytest.approx(power.distance - 112, abs=1e-3)
    assert outcome.clearances[0] == power
    assert outcome.candidates == 6


def test_audit_is_jsonld_deterministic_at_fixed_time_and_detects_tampering(
    engine: Engine, tmp_path: Path,
) -> None:
    signer = Signer.open(tmp_path / "key")
    reopened = Signer.open(tmp_path / "key")
    proposal = preset(engine, "ward")
    report = signer.sign(build_payload(engine, proposal, engine.evaluate(proposal), FIXED_TIME))
    duplicate = reopened.sign(build_payload(engine, proposal, engine.evaluate(proposal), FIXED_TIME))
    document = report.model_dump(mode="json", by_alias=True)
    assert document == duplicate.model_dump(mode="json", by_alias=True)
    assert verify(document, reopened.public) == report.proof.sha256
    graph = Graph().parse(data=json.dumps(document), format="json-ld")
    assert (None, RDF.type, URIRef("https://rex-de.invalid/audit#ComplianceAudit")) in graph
    with pytest.raises(ValueError, match="trusted key"):
        verify(document, Signer.open(tmp_path / "other").public)
    damaged_proof = {**document, "proof": {**report.proof.model_dump(), "signature": "AA=="}}
    with pytest.raises(InvalidSignature):
        verify(damaged_proof, signer.public)
    with pytest.raises(ValueError, match="digest mismatch"):
        verify({**document, "conforms": True}, signer.public)


@pytest.fixture
def client(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> Iterator[TestClient]:
    monkeypatch.setenv("REX_AUDIT_KEY", str(tmp_path / "signing.key"))
    with TestClient(app) as session:
        yield session


def test_http_contract_and_trusted_key(client: TestClient) -> None:
    assert client.get("/api/health").json() == {"status": "ok"}
    sector_response = client.get("/api/sector")
    assert sector_response.status_code == 200
    sector = sector_response.json()
    assert len(sector["zones"]) == 12
    assert sector["shapes_count"] == 2
    assert [item["id"] for item in sector["scenarios"]] == ["ward", "grid", "open"]
    key_response = client.get("/api/audit-key")
    key = AuditKey.model_validate(key_response.json())
    for scenario in sector["scenarios"]:
        response = client.post("/api/evaluate", json=scenario["proposal"])
        assert response.status_code == 200
        document = response.json()["audit"]
        assert document["conforms"] == (scenario["expected"] == "CLEARED")
        assert verify(document, key) == document["proof"]["sha256"]
        assert len(response.json()["clearances"]) == len(sector["zones"])


def test_http_knowledge_graph_summary_and_turtle_export(client: TestClient) -> None:
    summary = client.get("/api/knowledge-graph").json()
    classes = {item["curie"]: item for item in summary["classes"]}
    assert classes["rex:HospitalZone"]["parent"] == str(REX.ProtectedZone)
    assert classes["rex:ProtectedZone"]["instances"] == 12
    assert {shape["role"] for shape in summary["shapes"]} == {"policy", "catalog"}
    queries = {item["id"]: item for item in summary["queries"]}
    assert all(item["rows"] for item in queries.values())
    assert queries["sensitive-sites"]["rows"][0][4]["text"] == "100"
    assert queries["scenarios"]["sparql"].startswith("PREFIX rdfs:")
    response = client.get("/api/catalog.ttl")
    assert response.headers["content-type"].startswith("text/turtle")
    exported = Graph().parse(data=response.text, format="turtle")
    assert len(exported) == summary["stats"]["data_triples"] + summary["stats"]["policy_shape_triples"] \
        + summary["stats"]["catalog_shape_triples"]


@pytest.mark.parametrize("changes", [
    {"waypoint_id": "base"},
    {"profile_id": "missing"},
    {"sensitive_sites": "false"},
    {"target_lat": 52.988},
])
def test_http_rejects_non_catalog_or_untyped_inputs(client: TestClient, changes: dict[str, object]) -> None:
    proposal = {"waypoint_id": "open", "profile_id": "utility", "sensitive_sites": False, "extra_buffer": False}
    assert client.post("/api/evaluate", json={**proposal, **changes}).status_code == 422


def test_http_rate_limit_uses_trusted_proxy_hop(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setenv("REX_AUDIT_KEY", str(tmp_path / "signing.key"))
    monkeypatch.setenv("REX_RATE_LIMIT", "2")
    monkeypatch.setenv("REX_PROXY_HOPS", "1")
    proposal = {"waypoint_id": "open", "profile_id": "utility", "sensitive_sites": False, "extra_buffer": False}
    with TestClient(app) as session:
        def post(chain: str) -> int:
            return session.post("/api/evaluate", json=proposal, headers={"X-Forwarded-For": chain}).status_code
        # A client-supplied left-most entry must not create a fresh bucket.
        assert [post("1.1.1.1, 10.0.0.1"), post("2.2.2.2, 10.0.0.1")] == [200, 200]
        blocked = session.post("/api/evaluate", json=proposal, headers={"X-Forwarded-For": "3.3.3.3, 10.0.0.1"})
        assert blocked.status_code == 429
        assert int(blocked.headers["retry-after"]) >= 1
        assert post("10.0.0.2") == 200


def test_signer_from_seed_is_stable_and_validated() -> None:
    seed = "B0jrphAPOY7pg92AN0c9MN4yecczLMdwnx4OkA1KFUk="
    assert Signer.from_seed(seed).public == Signer.from_seed(seed + "\n").public
    with pytest.raises(ValueError, match="32 bytes"):
        Signer.from_seed("c2hvcnQ=")


def test_http_serves_console_with_security_headers(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    static = tmp_path / "static"
    (static / "assets").mkdir(parents=True)
    (static / "index.html").write_text("<!doctype html><title>console</title>", encoding="utf-8")
    (static / "assets" / "app.js").write_text("console.log(1)", encoding="utf-8")
    (tmp_path / "secret.txt").write_text("nope", encoding="utf-8")
    monkeypatch.setenv("REX_AUDIT_KEY", str(tmp_path / "signing.key"))
    monkeypatch.setenv("REX_STATIC_DIR", str(static))
    with TestClient(app) as session:
        home = session.get("/")
        assert home.status_code == 200 and "console" in home.text
        assert "frame-ancestors 'none'" in home.headers["content-security-policy"]
        assert session.get("/assets/app.js").headers["cache-control"].endswith("immutable")
        assert session.get("/some/view").text == home.text
        assert session.get("/assets/missing.js").status_code == 404
        assert session.get("/api/missing").status_code == 404
        assert session.get("/%2e%2e/secret.txt").status_code == 404
        assert session.get("/api/health").headers["x-content-type-options"] == "nosniff"
        too_big = session.post("/api/evaluate", content=b"{" + b" " * 40_000 + b"}",
                               headers={"content-type": "application/json"})
        assert too_big.status_code == 413
