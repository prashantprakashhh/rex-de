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

The **demo guide** bar under the header walks through these steps and highlights the next one; hide it with **×** and bring it back with **Demo guide**. The **Technical details** switch in the header shows the RDF names, SHACL details, raw triples and full SPARQL. Leave it off for a non-technical audience.

| Time | Show |
|---|---|
| 0–10 sec | Click **Hospital approach**. The map and the right panel say **Route blocked**: the route passes 46.5 m from North Ward Hospital, but it must stay more than 85 m away (zone radius 30 m + safety buffer 55 m). |
| 10–25 sec | Under **How to fix it**, click **Use this aircraft** (smaller aircraft, same route) and watch it flip to **Route cleared**. Click the scenario again and try **Use this waypoint** to follow the gold dashed line instead. |
| 25–35 sec | Click **Sensitive infrastructure**: the power relay needs an extra sensitive-site margin. Open **Adjust the flight yourself** and switch that rule off and on. |
| 35–50 sec | Open **Why? Evidence graph** to read the decision as a knowledge graph (flight → measured distance → zone → rule), then **Knowledge model** and **Ask the graph** to show that the data and rules live in the graph. |
| 50–60 sec | Click **Download audit** and open the file to show the proposal, rules, evidence, hash and signature. |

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
