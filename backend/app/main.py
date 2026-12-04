import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from time import perf_counter
from typing import Annotated

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import Response

from .audit import ENGINE_VERSION, Signer, build_payload
from .kg_engine import Engine, UnknownSelection
from .knowledge import describe, turtle
from .models import AuditKey, Evaluation, EvaluationStats, KnowledgeGraph, Proposal, Sector

ROOT = Path(__file__).resolve().parents[2]


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    engine = Engine(Path(os.getenv("REX_ONTOLOGY_DIR", str(ROOT / "ontologies"))))
    app.state.engine = engine
    # The catalog is immutable while the service runs, so describe it once.
    app.state.knowledge = describe(engine)
    app.state.turtle = turtle(engine)
    app.state.signer = Signer.open(
        Path(os.getenv("REX_AUDIT_KEY", str(ROOT / ".audit" / "signing.key"))),
    )
    yield


app = FastAPI(title="REX-DE MedEvac Training", version=ENGINE_VERSION, lifespan=lifespan,
              docs_url=None, redoc_url=None)


def get_engine(request: Request) -> Engine:
    return request.app.state.engine


def get_signer(request: Request) -> Signer:
    return request.app.state.signer


EngineDependency = Annotated[Engine, Depends(get_engine)]
SignerDependency = Annotated[Signer, Depends(get_signer)]


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/sector")
def sector(engine: EngineDependency) -> Sector:
    return engine.sector


@app.get("/api/knowledge-graph")
def knowledge_graph(request: Request) -> KnowledgeGraph:
    return request.app.state.knowledge


@app.get("/api/catalog.ttl", response_class=Response)
def catalog_turtle(request: Request) -> Response:
    return Response(
        content=request.app.state.turtle, media_type="text/turtle; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="rex-de-knowledge-graph.ttl"'},
    )


@app.get("/api/audit-key")
def audit_key(signer: SignerDependency) -> AuditKey:
    return signer.public


@app.post("/api/evaluate")
def evaluate(proposal: Proposal, engine: EngineDependency, signer: SignerDependency) -> Evaluation:
    started = perf_counter()
    try:
        outcome = engine.evaluate(proposal)
    except UnknownSelection as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    audit = signer.sign(build_payload(engine, proposal, outcome))
    return Evaluation(
        latency_ms=round((perf_counter() - started) * 1000, 1), audit=audit, clearances=outcome.clearances,
        stats=EvaluationStats(graph_triples=outcome.graph_triples, candidates=outcome.candidates),
    )
