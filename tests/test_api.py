"""HTTP-level tests: status codes, validation and the failure paths a client hits."""
from __future__ import annotations

import pytest

from api import limiter, service


def test_health_reports_readiness(client):
    response = client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["records"] == 22
    assert body["cache"]["max"] == service.MAX_CACHE
    assert "limit" in body["rateLimit"]
    assert response.headers["X-Response-Time"].endswith("ms")


def test_metrics_and_records_are_served(client):
    metrics = client.get("/metrics")
    records = client.get("/records")
    assert metrics.status_code == 200
    assert records.status_code == 200
    assert len(records.json()["rows"]) == 22


def test_analysis_validation(client):
    assert client.post("/analyze", json={"record": "abc"}).status_code == 422
    assert client.post("/analyze", json={"record": "20"}).status_code == 422
    assert client.post("/analyze", json={"record": "999"}).status_code == 404
    assert client.post("/analyze", json={"record": "200", "threshold": 1.0}).status_code == 422
    assert client.post("/analyze", json={"record": "200", "threshold": -0.1}).status_code == 422


def test_analysis_success(client):
    response = client.post("/analyze", json={"record": "100"})
    assert response.status_code == 200
    body = response.json()
    assert body["record"] == "100"
    assert body["burdenRefPct"] == pytest.approx(0.04, abs=0.02)


def test_strip_unknown_analysis_is_gone_not_broken(client):
    response = client.post("/strip", json={"analysis_id": "up-missing", "start_s": 0})
    assert response.status_code == 410
    assert "again" in response.json()["detail"]


def test_upload_rejects_empty_file(client):
    response = client.post(
        "/analyze-upload",
        files={"file": ("empty.csv", b"", "text/csv")},
        data={"fs": "360", "units": "mV"},
    )
    assert response.status_code == 422


def test_upload_accepts_a_real_signal(client, csv_slice):
    response = client.post(
        "/analyze-upload",
        files={"file": ("slice.csv", csv_slice, "text/csv")},
        data={"fs": "360", "units": "mV"},
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["source"] == "upload"
    assert body["nBeats"] > 0


def test_upload_retry_over_http_returns_the_same_analysis(client, csv_slice):
    before = service.cache_size()
    data = {"fs": "360", "units": "mV", "request_id": "retry-http-0001"}
    files = {"file": ("slice.csv", csv_slice, "text/csv")}

    first = client.post("/analyze-upload", files=files, data=data)
    second = client.post("/analyze-upload", files=files, data=data)

    assert first.status_code == 200, first.text
    assert second.status_code == 200, second.text
    assert second.json()["id"] == first.json()["id"]
    # One run stored, not two.
    assert service.cache_size() - before in (0, 1)

    other = client.post(
        "/analyze-upload",
        files=files,
        data={**data, "request_id": "retry-http-0002"},
    )
    assert other.status_code == 200
    assert other.json()["id"] != first.json()["id"]


def test_cohort_defaults_to_the_whole_test_split(client):
    response = client.post("/cohort", json={})
    assert response.status_code == 200
    body = response.json()
    assert body["aggregate"]["nRecords"] == 22
    assert body["aggregate"]["tp"] == 3154
    assert len(body["curve"]) == 14


def test_cohort_rejects_training_records(client):
    response = client.post("/cohort", json={"records": ["101"]})
    assert response.status_code == 422
    assert "held-out" in response.json()["detail"].lower()


def test_rate_limit_returns_429_with_retry_after(client, monkeypatch):
    monkeypatch.setattr(limiter, "LIMIT", 2)

    assert client.post("/strip", json={"analysis_id": "up-x"}).status_code == 410
    assert client.post("/strip", json={"analysis_id": "up-x"}).status_code == 410
    limited = client.post("/strip", json={"analysis_id": "up-x"})

    assert limited.status_code == 429
    assert int(limited.headers["Retry-After"]) >= 1


def test_openapi_documents_the_endpoints(client):
    schema = client.get("/openapi.json").json()
    paths = schema["paths"]
    for path in ("/analyze", "/analyze-upload", "/cohort", "/metrics", "/records", "/strip"):
        assert path in paths, f"{path} missing from OpenAPI description"
