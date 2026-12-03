"""Measure the deployed service, not the laptop it was built on.

The README claims ~4 s for a 30-minute record on one CPU core. That number comes
from local runs. This script measures the actual deployment: cold first request,
then the distribution of analysis latency, against whatever URL you give it.

    python tools/bench_deployment.py                       # the public instance
    python tools/bench_deployment.py --url http://127.0.0.1:3000 --runs 7

Writes ``reports/deployment_benchmark.json``. Re-run it after every deploy: the
free instance sleeps after 15 minutes idle, so the first request of a session is
a cold start and does not belong in the latency distribution (it is reported
separately).
"""
from __future__ import annotations

import argparse
import json
import statistics
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "reports" / "deployment_benchmark.json"
DEFAULT_URL = "https://pvc-scout-tech.onrender.com"


def call(url: str, method: str = "GET", body: bytes | None = None, timeout: float = 180.0):
    request = urllib.request.Request(url, data=body, method=method)
    if body is not None:
        request.add_header("content-type", "application/json")
    started = time.perf_counter()
    with urllib.request.urlopen(request, timeout=timeout) as response:
        payload = response.read()
        status = response.status
    return status, payload, time.perf_counter() - started


def percentile(values: list[float], fraction: float) -> float:
    ordered = sorted(values)
    if not ordered:
        return float("nan")
    index = min(len(ordered) - 1, max(0, round(fraction * (len(ordered) - 1))))
    return ordered[index]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default=DEFAULT_URL)
    parser.add_argument("--runs", type=int, default=5)
    parser.add_argument("--record", default="200", help="record analysed first")
    args = parser.parse_args()
    # Analyses are cached per record in the service, so repeating one record
    # measures the cache, not the pipeline. Every timed run uses a new record.
    pool = [args.record] + [r for r in ("100", "105", "113", "121", "123", "210", "212") if r != args.record]
    base = args.url.rstrip("/")

    print(f"target {base}")
    status, _, cold = call(base + "/", timeout=300.0)
    print(f"first request after idle: {status} in {cold:.1f} s")
    status, index_payload, index_s = call(base + "/api/records")
    print(f"GET /api/records: {status} in {index_s:.2f} s ({len(index_payload)} bytes)")

    latencies: list[float] = []
    for run, record in enumerate(pool[: args.runs]):
        body = json.dumps({"record": record}).encode()
        status, payload, seconds = call(base + "/api/analyze", "POST", body)
        assert status == 200, f"unexpected status {status}"
        analysis = json.loads(payload)["analysis"]
        latencies.append(seconds)
        print(
            f"run {run + 1}/{min(args.runs, len(pool))}: record {record} in {seconds:.2f} s · "
            f"burden {analysis['burdenPredPct']} % · {analysis['nBeats']} beats"
        )

    # One upload, so the CSV path is measured too.
    upload_note = "not measured"
    csv_path = ROOT / "reports" / "example_60s.csv"
    if csv_path.exists():
        boundary = "----pvcboundary"
        raw = csv_path.read_bytes()
        form = (
            f"--{boundary}\r\n"
            'Content-Disposition: form-data; name="file"; filename="example_60s.csv"\r\n'
            "Content-Type: text/csv\r\n\r\n"
        ).encode() + raw + (
            f"\r\n--{boundary}\r\nContent-Disposition: form-data; name=\"fs\"\r\n\r\n360"
            f"\r\n--{boundary}\r\nContent-Disposition: form-data; name=\"units\"\r\n\r\nmV"
            f"\r\n--{boundary}--\r\n"
        ).encode()
        request = urllib.request.Request(base + "/api/analyze-upload", data=form, method="POST")
        request.add_header("content-type", f"multipart/form-data; boundary={boundary}")
        started = time.perf_counter()
        with urllib.request.urlopen(request, timeout=180.0) as response:
            response.read()
        upload_s = time.perf_counter() - started
        upload_note = f"{upload_s:.2f} s"

    report = {
        "measured_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "target": base,
        "records": pool[: args.runs],
        "runs": len(latencies),
        "note": "Each timed run analyses a different record; repeating one would hit the service cache.",
        "cold_start_s": round(cold, 2),
        "cold_start_note": (
            "the instance was awake (run again after 15 minutes idle for the sleep cost)"
            if cold < 5
            else "the instance was asleep and woke up in this time"
        ),
        "records_endpoint_s": round(index_s, 3),
        "analyze_s": {
            "p50": round(percentile(latencies, 0.50), 3),
            "p95": round(percentile(latencies, 0.95), 3),
            "mean": round(statistics.mean(latencies), 3),
            "min": round(min(latencies), 3),
            "max": round(max(latencies), 3),
        },
        "upload_60s_s": upload_note,
    }
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print()
    print(json.dumps(report, indent=2))
    print(f"\nwrote {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
