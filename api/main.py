"""HTTP API for the PVC Scout web app.

Run from the repository root:

    python -m uvicorn api.main:app --host 127.0.0.1 --port 8000

The Next.js app proxies to this service, so the browser never talks to it
directly in development.
"""
from __future__ import annotations

import os

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from . import service

app = FastAPI(title="PVC Scout API", version="1.0.0")

_origins = os.environ.get(
    "PVC_WEB_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000"
).split(",")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin.strip() for origin in _origins if origin.strip()],
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


class RecordRequest(BaseModel):
    record: str = Field(..., min_length=1, max_length=8)
    threshold: float | None = Field(default=None, gt=0, lt=1)


class StripRequest(BaseModel):
    analysis_id: str = Field(..., min_length=1, max_length=64)
    start_s: float = Field(default=0.0, ge=0)
    span_s: float = Field(default=service.STRIP_SPAN_S, ge=2, le=60)


@app.get("/health")
def health() -> dict:
    return {
        "status": "ok",
        "records": len(service.metrics_payload()["records"]),
        "threshold": service.default_threshold(),
    }


@app.get("/metrics")
def metrics() -> dict:
    try:
        return service.metrics_payload()
    except FileNotFoundError as exc:
        raise HTTPException(503, f"Reports are missing on the server: {exc}") from exc


@app.get("/records")
def records() -> dict:
    try:
        return service.records_payload()
    except FileNotFoundError as exc:
        raise HTTPException(503, f"Reports are missing on the server: {exc}") from exc


@app.post("/analyze")
def analyze(request: RecordRequest) -> dict:
    threshold = request.threshold if request.threshold is not None else service.default_threshold()
    try:
        return service.analyze_record(request.record, threshold)
    except service.UnusableSignal as exc:
        raise HTTPException(422, str(exc)) from exc


@app.post("/analyze-upload")
async def analyze_upload(
    file: UploadFile = File(...),
    fs: float = Form(360),
    units: str = Form("mV"),
    threshold: float | None = Form(None),
) -> dict:
    payload = await file.read()
    units = "uV" if units.lower() in {"uv", "µv"} else "mV"
    thr = threshold if threshold is not None else service.default_threshold()
    try:
        return service.analyze_upload(payload, fs, units, thr)
    except service.UnusableSignal as exc:
        raise HTTPException(422, str(exc)) from exc
    except Exception as exc:  # noqa: BLE001 - the reason is useful to the user
        raise HTTPException(422, f"Could not read that file: {exc}") from exc


@app.post("/strip")
def strip(request: StripRequest) -> dict:
    try:
        return service.strip_window(request.analysis_id, request.start_s, request.span_s)
    except service.UnusableSignal as exc:
        raise HTTPException(410, str(exc)) from exc
