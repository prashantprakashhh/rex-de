import math
import os
from collections import deque
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from pathlib import Path
from threading import Lock
from time import monotonic, perf_counter
from typing import Annotated

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, Response

from .audit import ENGINE_VERSION, Signer, build_payload
from .kg_engine import Engine, UnknownSelection
from .knowledge import describe, turtle
from .models import AuditKey, Evaluation, EvaluationStats, KnowledgeGraph, Proposal, Sector

ROOT = Path(__file__).resolve().parents[2]
MAX_BODY_BYTES = 32 * 1024
SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": (
        "default-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
        "object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
    ),
}


class RateLimiter:
    """Per-client sliding window; in memory, so limits apply per process."""

    def __init__(self, limit: int, window: float = 60.0) -> None:
        self.limit, self.window = limit, window
        self._hits: dict[str, deque[float]] = {}
        self._lock = Lock()

    def retry_after(self, client: str) -> float | None:
        """Record a hit and return None, or the seconds to wait if the client is over the limit."""
        now = monotonic()
        with self._lock:
            if len(self._hits) > 10_000:
                self._hits = {key: hits for key, hits in self._hits.items() if hits[-1] > now - self.window}
            hits = self._hits.setdefault(client, deque())
            while hits and hits[0] <= now - self.window:
                hits.popleft()
            if len(hits) >= self.limit:
                return self.window - (now - hits[0])
            hits.append(now)
            return None


def load_signer() -> Signer:
    if seed := os.getenv("REX_AUDIT_KEY_SEED"):
        return Signer.from_seed(seed)
    return Signer.open(Path(os.getenv("REX_AUDIT_KEY", str(ROOT / ".audit" / "signing.key"))))


def static_dir() -> Path | None:
    configured = os.getenv("REX_STATIC_DIR")
    if not configured:
        return None
    path = Path(configured).resolve()
    if not (path / "index.html").is_file():
        raise RuntimeError(f"REX_STATIC_DIR has no index.html: {path}")
    return path


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    engine = Engine(Path(os.getenv("REX_ONTOLOGY_DIR", str(ROOT / "ontologies"))))
    app.state.engine = engine
    # The catalog is immutable while the service runs, so describe it once.
    app.state.knowledge = describe(engine)
    app.state.turtle = turtle(engine)
    app.state.signer = load_signer()
    limit = int(os.getenv("REX_RATE_LIMIT", "60"))
    app.state.limiter = RateLimiter(limit) if limit > 0 else None
    app.state.proxy_hops = int(os.getenv("REX_PROXY_HOPS", "0"))
    app.state.static_dir = static_dir()
    yield


app = FastAPI(title="REX-DE MedEvac Training", version=ENGINE_VERSION, lifespan=lifespan,
              docs_url=None, redoc_url=None)


@app.middleware("http")
async def guard(request: Request, call_next: Callable[[Request], Awaitable[Response]]) -> Response:
    length = request.headers.get("content-length")
    if request.method in {"POST", "PUT", "PATCH"}:
        if length is None or not length.isdigit():
            response: Response = JSONResponse({"detail": "Content-Length required"}, status_code=411)
        elif int(length) > MAX_BODY_BYTES:
            response = JSONResponse({"detail": "Request body too large"}, status_code=413)
        else:
            response = await call_next(request)
    else:
        response = await call_next(request)
    for name, value in SECURITY_HEADERS.items():
        response.headers.setdefault(name, value)
    return response


def client_address(request: Request) -> str:
    """The peer address, or the entry appended by the outermost of N trusted proxies."""
    hops = request.app.state.proxy_hops
    if hops > 0:
        chain = [part.strip() for part in request.headers.get("x-forwarded-for", "").split(",") if part.strip()]
        if len(chain) >= hops:
            return chain[-hops]
    return request.client.host if request.client else "unknown"


def rate_limit(request: Request) -> None:
    limiter: RateLimiter | None = request.app.state.limiter
    if limiter is None:
        return
    wait = limiter.retry_after(client_address(request))
    if wait is not None:
        raise HTTPException(status_code=429, detail="Too many evaluations; slow down.",
                            headers={"Retry-After": str(max(1, math.ceil(wait)))})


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


@app.post("/api/evaluate", dependencies=[Depends(rate_limit)])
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


@app.get("/{path:path}", include_in_schema=False)
def single_page_app(path: str, request: Request) -> FileResponse:
    """Serve the built console when REX_STATIC_DIR is set (single-container deployments)."""
    root: Path | None = request.app.state.static_dir
    if root is None or path == "api" or path.startswith("api/"):
        raise HTTPException(status_code=404)
    candidate = (root / path).resolve()
    if candidate.is_relative_to(root) and candidate.is_file():
        cache = "public, max-age=31536000, immutable" if path.startswith("assets/") else "no-cache"
        return FileResponse(candidate, headers={"Cache-Control": cache})
    if Path(path).suffix:
        raise HTTPException(status_code=404)
    return FileResponse(root / "index.html", headers={"Cache-Control": "no-cache"})
