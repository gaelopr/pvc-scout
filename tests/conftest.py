"""Shared fixtures.

The tests run against the real artifacts in the repository (`artifacts/model.joblib`,
`artifacts/beats_detected.npz`, `reports/`, `data/mitdb/`). They are integration
tests on purpose: the whole point of this project is that the numbers the app
shows come from the evaluated pipeline, so the tests check that path rather than
mock it.

If the artifacts or the MIT-BIH copy are missing, run:
    python src/download_data.py && python src/run_pipeline.py && python src/train_eval.py
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

# Keep the limiter out of the way unless a test deliberately lowers it.
os.environ.setdefault("PVC_RATE_LIMIT", "10000")

from api import limiter, service  # noqa: E402
from api.main import app  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402


@pytest.fixture(scope="session")
def client() -> TestClient:
    return TestClient(app)


@pytest.fixture(autouse=True)
def clean_limiter():
    limiter.reset()
    yield
    limiter.reset()


@pytest.fixture()
def csv_slice() -> bytes:
    """A real 60-second single-lead ECG as CSV, the way a user would upload one."""
    from ecgpipe import load_record

    record = load_record("100")
    fs = int(record["fs"])
    samples = record["raw"][: fs * 60]
    rows = "\n".join(f"{value:.6f}" for value in samples)
    return rows.encode("utf-8")
