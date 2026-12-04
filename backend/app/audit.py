import argparse
import base64
import json
import os
import tempfile
from datetime import datetime, timezone
from hashlib import sha256
from pathlib import Path

import rfc8785
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
from pydantic import JsonValue

from .kg_engine import Engine, Outcome
from .models import AuditKey, AuditPayload, AuditReport, Proof, Proposal

ENGINE_VERSION = "1.0.0"
CONTEXT: dict[str, JsonValue] = {
    "@vocab": "https://rex-de.invalid/audit#",
    "timestamp": {"@type": "http://www.w3.org/2001/XMLSchema#dateTime"},
    "shape_iri": {"@type": "@id"},
    "zone_iri": {"@type": "@id"},
    "policy_iri": {"@type": "@id"},
    "subject": {"@type": "@id"},
    "predicate": {"@type": "@id"},
    "violations": {"@container": "@set"},
    "triples": {"@container": "@set"},
}


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode("ascii")


def _unb64(text: str) -> bytes:
    return base64.b64decode(text, altchars=b"-_", validate=True)


class Signer:
    def __init__(self, key: Ed25519PrivateKey) -> None:
        self._key = key
        public = key.public_key().public_bytes_raw()
        self.public = AuditKey(key_id=f"sha256:{sha256(public).hexdigest()}", public_key=_b64(public))

    @classmethod
    def open(cls, path: Path) -> "Signer":
        try:
            data = path.read_bytes()
        except FileNotFoundError:
            path.parent.mkdir(parents=True, mode=0o700, exist_ok=True)
            with tempfile.NamedTemporaryFile(dir=path.parent, prefix=".ed25519-") as pending:
                pending.write(Ed25519PrivateKey.generate().private_bytes_raw())
                pending.flush()
                os.fsync(pending.fileno())
                try:
                    path.hardlink_to(pending.name)
                except FileExistsError:
                    pass  # The other initializer installed the key atomically.
                data = path.read_bytes()
        return cls(Ed25519PrivateKey.from_private_bytes(data))

    @classmethod
    def from_seed(cls, text: str) -> "Signer":
        """Load a key from a base64-encoded 32-byte Ed25519 seed (e.g. a hosting secret)."""
        try:
            seed = base64.b64decode(text.strip().replace("-", "+").replace("_", "/"), validate=True)
        except ValueError as error:
            raise ValueError("REX_AUDIT_KEY_SEED must be base64") from error
        if len(seed) != 32:
            raise ValueError(f"REX_AUDIT_KEY_SEED must decode to 32 bytes, got {len(seed)}")
        return cls(Ed25519PrivateKey.from_private_bytes(seed))

    def sign(self, payload: AuditPayload) -> AuditReport:
        fields = payload.model_dump(mode="json", by_alias=True)
        canonical = rfc8785.dumps(fields)
        proof = Proof(
            **self.public.model_dump(),
            sha256=sha256(canonical).hexdigest(),
            signature=_b64(self._key.sign(canonical)),
        )
        return AuditReport.model_validate({**fields, "proof": proof})


def build_payload(
    engine: Engine, proposal: Proposal, outcome: Outcome, timestamp: datetime | None = None,
) -> AuditPayload:
    stamp = timestamp if timestamp is not None else datetime.now(timezone.utc)
    if stamp.tzinfo is None or stamp.utcoffset() is None:
        raise ValueError("Audit timestamps must include a time zone")
    return AuditPayload(
        context=CONTEXT,
        type="ComplianceAudit",
        engine_version=ENGINE_VERSION,
        timestamp=stamp.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
        sector=engine.sector.name,
        policy_sha256=engine.sector.policy_sha256,
        proposal=proposal, launch=engine.sector.launch, via=engine.waypoint(proposal.waypoint_id),
        destination=engine.sector.destination, profile=engine.profile(proposal.profile_id),
        conforms=outcome.conforms, violations=outcome.violations, alternatives=outcome.alternatives,
    )


def verify(document: dict[str, JsonValue], trusted_key: AuditKey) -> str:
    if "proof" not in document:
        raise ValueError("Missing audit proof")
    proof = Proof.model_validate(document["proof"])
    if (proof.key_id, proof.public_key) != (trusted_key.key_id, trusted_key.public_key):
        raise ValueError("Audit signer does not match the trusted key")
    public = _unb64(trusted_key.public_key)
    if trusted_key.key_id != f"sha256:{sha256(public).hexdigest()}":
        raise ValueError("Trusted key ID does not match its public key")
    fields = {key: value for key, value in document.items() if key != "proof"}
    canonical = rfc8785.dumps(fields)
    digest = sha256(canonical).hexdigest()
    if digest != proof.sha256:
        raise ValueError("Audit payload digest mismatch")
    Ed25519PublicKey.from_public_bytes(public).verify(_unb64(proof.signature), canonical)
    return digest


def _unique_pairs(pairs: list[tuple[str, JsonValue]]) -> dict[str, JsonValue]:
    result: dict[str, JsonValue] = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"Duplicate JSON member: {key}")
        result[key] = value
    return result


def _read_json(path: Path) -> dict[str, JsonValue]:
    value: JsonValue = json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=_unique_pairs)
    if not isinstance(value, dict):
        raise ValueError(f"Expected a JSON object in {path}")
    return value


def main() -> None:
    parser = argparse.ArgumentParser(description="Verify a REX-DE JSON-LD audit offline.")
    parser.add_argument("audit", type=Path)
    parser.add_argument("--public-key", type=Path, required=True, help="Trusted audit public-key JSON")
    args = parser.parse_args()
    try:
        digest = verify(_read_json(args.audit), AuditKey.model_validate(_read_json(args.public_key)))
    except InvalidSignature:
        parser.exit(1, "Verification failed: invalid Ed25519 signature\n")
    except (OSError, ValueError) as error:
        parser.exit(1, f"Verification failed: {error}\n")
    print(f"Verified SHA-256 {digest}")


if __name__ == "__main__":
    main()
