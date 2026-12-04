# REX-DE / MedEvac Airspace Training Console

An offline RDF/OWL and SHACL demo for **fictional, unarmed medevac training**. It uses a local Cartesian grid and a fixed catalog of fictional sites, flight profiles, and intermediate waypoints. Profile buffers are invented exercise values for privacy and noise separation, not measurements of real aircraft or sensors. The policy clauses are exercise rules, not laws or flight clearances. There is no GPS input, real airspace or basemap data, aircraft integration, or reconnaissance planning.

## Run

Requires Docker Engine and Docker Compose v2 or newer. From this directory:

```sh
docker compose up --build --wait
```

Open [the console](http://localhost:3000). The API is also available on [localhost:8000](http://localhost:8000/api/health). The ports bind to loopback only. No account or API key is needed. The first build pulls base images and dependencies; once built, the console, grid, fonts, validation, and export run without internet:

```sh
docker compose up --no-build --pull never --wait
```

To stage the built images on a different offline machine of the same architecture, copy this project and transfer the two images with `docker save -o rex-de-images.tar rex-de/backend:1.0.0 rex-de/frontend:1.0.0` and `docker load -i rex-de-images.tar`. A new installation generates its own signing key.

## 60-second demo

| Time | Show |
|---|---|
| 0–15 sec | Open **Hospital approach**. The corridor turns red and the validator returns **VETO** under CP-01. |
| 15–25 sec | Inspect the facility's measured vs. required clearance and open **Exact RDF triples** under its evidence graph. |
| 25–40 sec | Click **Apply profile**. The waypoint stays fixed and the proposal is revalidated to **CLEARED**. Reset the preset and try **Apply waypoint** to follow the gold shift line to the approved alternate waypoint. |
| 40–50 sec | Select **Sensitive infrastructure** and toggle sensitive-site separation off and on to see the effect of CP-02. |
| — | Open the **Evidence graph** tab to see the proposal → `rex:ZoneClearance` → zone → policy triples; hover a row to focus that zone on the map and in the clearance ledger. |
| — | Open **Ontology & shapes** for the class hierarchy, policy and catalog-integrity shapes, and a `.TTL` download; open **SPARQL** to run the curated catalog queries. |
| 50–60 sec | Click **Export audit .JSONLD** and open the downloaded file to see the proposal, policy provenance, evidence, hash, and signature. |

## How it works

- `ontologies/` is the single source of truth: `roe_ontology.ttl` (OWL/RDFS vocabulary, including `rex:zoneKind` annotations and `rex:ScenarioPreset`), `sector_data.ttl` (zones, waypoints, profiles, policy clauses, training scenarios), `roe_shapes.ttl` (the two executable policy shapes), and `catalog_shapes.ttl` (integrity shapes). At startup the catalog is validated against the integrity shapes under RDFS inference; a malformed catalog (e.g. a non-positive radius or a zone without a kind) stops the server instead of producing wrong verdicts. Zone kinds and scenario presets are read from the graph with SPARQL rather than hard-coded. The backend attaches measured minimum corridor-to-zone distances and required clearances to an ephemeral RDF graph. `pyshacl.validate(..., inference="rdfs")` evaluates inclusive intersections: touching a boundary is a violation.
- The engine evaluates the requested corridor and single-change alternatives in the same graph, using SHACL focus nodes to keep their results separate. It selects the passing profile with the largest buffer smaller than the proposed one, and independently the nearest passing pre-approved waypoint. Measurements, selection, and verdicts are deterministic for the same catalog and proposal.
- The inline JSON-LD context needs no network. The server signs the RFC 8785 bytes of the report without `proof` using Ed25519; `proof.sha256` is the hash of those same bytes. The timestamp is UTC and varies by request. The policy hash covers the four Turtle inputs. This is a local audit format, not a standardized W3C Data Integrity proof or third-party attestation.
- Each evaluation also returns per-zone `clearances` (distance, required, sensitive requirement, margin) read back from the evaluated graph and `stats` (graph triples, candidates). These are UI evidence only and are not part of the signed audit.
- The private key persists in the `rex-de_audit-key` Docker volume across service restarts. Do not remove that volume unless you intend to rotate the key. Pin the public key from a trusted installation before verifying; the key included in the exported proof does not establish trust by itself.

## Verify and develop

```sh
# Capture the trusted installation key (do this before moving offline).
curl -fsS http://localhost:8000/api/audit-key -o trusted-rex-key.json

# Local Python 3.12 environment; run these from the project directory.
python3.12 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.lock
(cd backend && ../.venv/bin/python -m pytest)
(cd backend && ../.venv/bin/python -m app.audit --public-key ../trusted-rex-key.json /path/to/audit.jsonld)
(cd frontend && npm ci && npm run build)
```

Without Docker, start `../.venv/bin/python -m uvicorn app.main:app --port 8000` in `backend/` and `npm run preview` in `frontend/` in two terminals. Use `npm run dev` instead of `preview` for source editing. If the Python dependencies, `node_modules`, and `frontend/dist` already exist, no installation or build is needed for preview.

The frontend proxies same-origin `/api` requests. API routes: `GET /api/health`, `GET /api/sector`, `GET /api/audit-key`, `GET /api/knowledge-graph` (classes, properties, shapes, and curated SPARQL results), `GET /api/catalog.ttl` (the merged ontology, catalog, and shapes as Turtle), and `POST /api/evaluate`. SPARQL queries are a fixed, curated set run at startup; there is deliberately no free-form query endpoint. The POST body contains `waypoint_id`, `profile_id`, `sensitive_sites`, and `extra_buffer`; start with a proposal from the sector's `scenarios` array.
