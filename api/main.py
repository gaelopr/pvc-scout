"""HTTP API for the PVC Scout web app.

Run from the repository root:

    python -m uvicorn api.main:app --host 127.0.0.1 --port 8000

Interactive docs: http://127.0.0.1:8000/docs

The Next.js app proxies to this service from its route handlers, so the browser
never talks to it directly and no credential is needed in the client. The
payloads are the evaluated pipeline's own outputs; nothing here re-implements
the model.
"""
from __future__ import annotations

import logging
import os
import time

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from . import limiter, service

log = logging.getLogger("pvc_scout")
logging.basicConfig(
    level=os.environ.get("PVC_LOG_LEVEL", "INFO"),
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)

app = FastAPI(
    title="PVC Scout API",
    version="1.1.0",
    description=(
        "Inference and evaluation for the PVC Scout pipeline. "
        "`/analyze` and `/analyze-upload` return one run (uploads accept a retry id); "
        "`/cohort` recomputes the "
        "held-out operating point; `/metrics` and `/records` expose the stored report."
    ),
)

_origins = os.environ.get(
    "PVC_WEB_ORIGINS",
    "http://localhost:3000,http://127.0.0.1:3000,http://localhost:3100,http://127.0.0.1:3100",
).split(",")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin.strip() for origin in _origins if origin.strip()],
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)

# Paths that cost real CPU or read a file from disk.
PROTECTED_PATHS = {"/analyze", "/analyze-upload", "/cohort", "/strip"}

# When the service is reachable only through the Next.js proxy on loopback, the
# real client address arrives in X-Forwarded-For. Never enable this on a service
# that is directly exposed, where the header could be spoofed.
TRUST_PROXY = os.environ.get("PVC_TRUST_PROXY", "0") == "1"


class RecordRequest(BaseModel):
    record: str = Field(..., min_length=3, max_length=3, pattern=r"^\d{3}$",
                        examples=["200"])
    threshold: float | None = Field(default=None, gt=0, lt=1)


class StripRequest(BaseModel):
    analysis_id: str = Field(..., min_length=1, max_length=64)
    start_s: float = Field(default=0.0, ge=0)
    span_s: float = Field(default=service.STRIP_SPAN_S, ge=2, le=60)
    threshold: float | None = Field(
        default=None, gt=0, lt=1,
        description="The run's threshold, used only if the analysis must be rebuilt.",
    )


class CohortRequest(BaseModel):
    records: list[str] | None = Field(
        default=None, max_length=48,
        description="Held-out record ids; omit for all 22 test records.",
    )
    threshold: float | None = Field(default=None, gt=0, lt=1)


def _translate(exc: Exception) -> HTTPException:
    """Map service exceptions to status codes without leaking internals."""
    if isinstance(exc, service.UnknownRecord):
        return HTTPException(404, str(exc))
    if isinstance(exc, service.UnusableSignal):
        return HTTPException(422, str(exc))
    if isinstance(exc, (FileNotFoundError, RuntimeError)):
        return HTTPException(503, str(exc))
    log.exception("unhandled service error")
    return HTTPException(500, "The inference service failed. See the server log for details.")


@app.middleware("http")
async def rate_limit_requests(request: Request, call_next):
    if request.url.path in PROTECTED_PATHS:
        client = request.client.host if request.client else "unknown"
        if TRUST_PROXY:
            forwarded = request.headers.get("x-forwarded-for", "")
            client = forwarded.split(",")[0].strip() or client
        allowed, retry_after = limiter.allow(client)
        if not allowed:
            return JSONResponse(
                status_code=429,
                content={"detail": "Too many requests. Retry shortly."},
                headers={"Retry-After": str(max(1, int(retry_after + 0.5)))},
            )
    return await call_next(request)


@app.middleware("http")
async def observe_requests(request: Request, call_next):
    started = time.perf_counter()
    response = await call_next(request)
    elapsed_ms = (time.perf_counter() - started) * 1000
    response.headers["X-Response-Time"] = f"{elapsed_ms:.0f}ms"
    log.info("%s %s %s %.0fms", request.method, request.url.path,
             response.status_code, elapsed_ms)
    return response


@app.get("/health", tags=["meta"], summary="Readiness and configuration")
def health() -> dict:
    return {
        "status": "ok",
        "version": app.version,
        "model": {"threshold": service.default_threshold()},
        "records": len(service.metrics_payload()["records"]),
        "cache": {"entries": service.cache_size(), "max": service.MAX_CACHE},
        "rateLimit": limiter.describe(),
    }


@app.get("/metrics", tags=["evaluation"], summary="Stored held-out metrics")
def metrics() -> dict:
    try:
        return service.metrics_payload()
    except Exception as exc:  # noqa: BLE001 - translated to a status code
        raise _translate(exc) from exc


@app.get("/records", tags=["evaluation"], summary="Per-record held-out results")
def records() -> dict:
    try:
        return service.records_payload()
    except Exception as exc:  # noqa: BLE001
        raise _translate(exc) from exc


@app.post("/cohort", tags=["evaluation"],
          summary="Held-out results at a chosen threshold")
def cohort(request: CohortRequest) -> dict:
    threshold = request.threshold if request.threshold is not None else service.default_threshold()
    try:
        return service.cohort_payload(request.records, threshold)
    except Exception as exc:  # noqa: BLE001
        raise _translate(exc) from exc


@app.post("/analyze", tags=["inference"], summary="Analyse one MIT-BIH record")
def analyze(request: RecordRequest) -> dict:
    threshold = request.threshold if request.threshold is not None else service.default_threshold()
    try:
        return service.analyze_record(request.record, threshold)
    except Exception as exc:  # noqa: BLE001
        raise _translate(exc) from exc


@app.post("/analyze-upload", tags=["inference"], summary="Analyse an uploaded lead")
async def analyze_upload(
    file: UploadFile = File(...),
    fs: float = Form(360),
    units: str = Form("mV"),
    threshold: float | None = Form(None),
    request_id: str | None = Form(
        None,
        description="Retry id for this upload. Repeating it with the same bytes reuses "
                    "the cached analysis instead of running the pipeline again.",
    ),
) -> dict:
    payload = await file.read()
    if not payload:
        raise HTTPException(422, "That file is empty.")
    units = "uV" if units.lower() in {"uv", "µv"} else "mV"
    thr = threshold if threshold is not None else service.default_threshold()
    try:
        return service.analyze_upload(payload, fs, units, thr, request_id=request_id)
    except (service.UnusableSignal, ValueError) as exc:
        raise HTTPException(422, str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        log.exception("upload failed")
        raise HTTPException(
            500, "That file could not be processed. See the server log for details."
        ) from exc


@app.post("/strip", tags=["inference"], summary="One window of an analysed signal")
def strip(request: StripRequest) -> dict:
    try:
        return service.strip_window(
            request.analysis_id, request.start_s, request.span_s, request.threshold
        )
    except Exception as exc:  # noqa: BLE001
        error = _translate(exc)
        # A forgotten analysis is a 410, not a server error.
        if error.status_code == 422:
            error.status_code = 410
        raise error from exc
