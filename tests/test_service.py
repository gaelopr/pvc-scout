"""Unit and integration tests for the inference service.

Each assertion here is a published number or a documented behaviour. If one of
these fails, the app is showing something the README does not claim.
"""
from __future__ import annotations

import math

import pytest

from api import service


def test_metrics_match_published_report():
    payload = service.metrics_payload()
    gbdt = payload["gbdt"]["test"]

    assert gbdt["tp"] == 3154
    assert gbdt["fp"] == 850
    assert gbdt["fn"] == 28
    assert gbdt["n"] == 49225
    assert gbdt["sensitivity"] == pytest.approx(0.9912, abs=1e-4)
    assert gbdt["ppv"] == pytest.approx(0.7877, abs=1e-4)
    assert payload["gbdt"]["burdenMaePp"] == pytest.approx(1.83, abs=0.01)
    assert payload["qrs"]["sensitivity"] == pytest.approx(0.9966, abs=1e-4)
    assert payload["qrs"]["ppv"] == pytest.approx(0.9856, abs=1e-4)


def test_records_payload_is_the_test_split():
    payload = service.records_payload()
    assert len(payload["rows"]) == 22
    assert [row["record"] for row in payload["rows"]] == sorted(
        row["record"] for row in payload["rows"]
    )
    record_117 = next(row for row in payload["rows"] if row["record"] == "117")
    assert record_117["pvcRef"] == 0
    assert record_117["burdenPredPct"] == pytest.approx(15.11, abs=0.01)
    assert record_117["burdenErrPp"] == pytest.approx(15.11, abs=0.01)


def test_cohort_reproduces_published_test_numbers():
    payload = service.cohort_payload(None, service.default_threshold())
    aggregate = payload["aggregate"]

    assert aggregate["nRecords"] == 22
    assert aggregate["nBeats"] == 49225
    assert aggregate["tp"] == 3154
    assert aggregate["fp"] == 850
    assert aggregate["fn"] == 28
    assert aggregate["sensitivity"] == pytest.approx(0.9912, abs=1e-4)
    assert aggregate["ppv"] == pytest.approx(0.7877, abs=1e-4)
    assert aggregate["burdenMaePp"] == pytest.approx(1.83, abs=0.01)
    assert payload["shippedThreshold"] == pytest.approx(0.0152, abs=1e-4)
    assert len(payload["records"]) == 22


def test_cohort_curve_moves_in_the_expected_direction():
    payload = service.cohort_payload(None, 0.0152)
    curve = payload["curve"]

    assert len(curve) == 14
    assert curve == sorted(curve, key=lambda point: point["threshold"])
    # Raising the threshold must not buy sensitivity at these operating points.
    assert curve[0]["sensitivity"] >= curve[-1]["sensitivity"]
    # ... and it should not cost precision.
    assert curve[0]["ppv"] <= curve[-1]["ppv"]
    for point in curve:
        assert 0.0 <= point["ppv"] <= 1.0
        assert point["burdenMaePp"] >= 0


def test_cohort_restricts_to_the_held_out_split():
    with pytest.raises(service.UnusableSignal):
        service.cohort_payload(["999"], 0.02)
    with pytest.raises(service.UnusableSignal):
        service.cohort_payload(["101"], 0.02)  # 101 is a training record


def test_single_record_analysis_is_labelled_and_scored():
    payload = service.analyze_record("200", service.default_threshold())

    assert payload["label"] == "Record 200"
    assert payload["nBeats"] == 2596
    assert payload["burdenRefPct"] == pytest.approx(31.7, abs=0.1)
    assert payload["burdenPredPct"] == pytest.approx(31.86, abs=0.1)
    assert payload["sensitivity"] == pytest.approx(0.9915, abs=1e-3)
    assert payload["flaggedTotal"] == payload["beatsFlagged"]
    # Every detected beat is either matched to a cardiologist mark or is extra.
    assert payload["detection"]["tp"] + payload["detection"]["fp"] == payload["beatsDetected"]
    # 12 seconds at 360 Hz.
    assert len(payload["strip"]["signal"]) == 4320
    assert payload["timeline"], "expected per-minute burden points"


def test_unknown_record_is_rejected_before_reading_disk():
    with pytest.raises(service.UnknownRecord):
        service.analyze_record("999", 0.02)
    with pytest.raises(service.UnusableSignal):
        service.analyze_record("not-a-record", 0.02)


def test_strip_survives_cache_eviction_for_database_records():
    analysis = service.analyze_record("208", 0.02)
    before = service.strip_window(analysis["id"], 300.0)
    service.reset_cache()
    assert service.cache_size() == 0

    window = service.strip_window(analysis["id"], 300.0, threshold=0.02)
    assert window["startS"] == pytest.approx(300.0)
    assert len(window["signal"]) == 4320
    assert service.cache_size() == 1
    # Rebuilding must reproduce the same marks, not the shipped threshold.
    assert [beat["flagged"] for beat in window["beats"]] == [
        beat["flagged"] for beat in before["beats"]
    ]
    assert [beat["p"] for beat in window["beats"]] == [beat["p"] for beat in before["beats"]]


def test_strip_reports_a_lost_upload_clearly():
    with pytest.raises(service.UnusableSignal):
        service.strip_window("up-doesnotexist", 0.0)


def test_upload_from_a_real_ecg_slice(csv_slice):
    payload = service.analyze_upload(csv_slice, 360, "mV", service.default_threshold())

    assert payload["source"] == "upload"
    assert payload["record"] is None
    assert payload["burdenRefPct"] is None
    assert payload["sensitivity"] is None
    assert payload["durationS"] == pytest.approx(60.0, abs=1.0)
    assert 40 <= payload["nBeats"] <= 110, "60 s of record 100 should hold roughly 60 beats"
    assert payload["id"].startswith("up-")


def test_upload_validation():
    with pytest.raises(service.UnusableSignal):
        service.analyze_upload(b"", 360, "mV", 0.02)
    with pytest.raises(service.UnusableSignal):
        service.analyze_upload(b"1\n2\n3\n", 10, "mV", 0.02)
    with pytest.raises(service.UnusableSignal):
        service.analyze_upload(b"header\nnot,a,number\n", 360, "mV", 0.02)


def test_reliability_gate_withholds_the_morphology_shift_record():
    payload = service.analyze_record("117", service.default_threshold())
    reliability = payload["reliability"]

    assert reliability["scoring"] == "refused"
    assert payload["burdenPredPct"] is None, "a blocked gate must not ship a burden"
    assert [gate["id"] for gate in reliability["gates"]] == ["template_shift"]
    assert reliability["gates"][0]["severity"] == "block"
    # The evidence stays on screen: the run is refused, not hidden.
    assert payload["flaggedTotal"] > 0
    assert payload["timeline"]
    assert payload["strip"]["signal"]
    # The stored evaluation keeps the ungated number, which is the point of the gate.
    assert payload["burdenRefPct"] == 0.0
    shift = reliability["templateShift"]
    assert shift["templateCorr"] < 0.7
    assert shift["burdenInsidePct"] > shift["burdenOutsidePct"]


def test_reliability_gate_lets_a_normal_record_through():
    payload = service.analyze_record("200", service.default_threshold())
    reliability = payload["reliability"]

    assert reliability["scoring"] == "reported"
    assert reliability["level"] == "ok"
    assert reliability["gates"] == []
    low, high = reliability["burdenCi95"]
    assert low < payload["burdenPredPct"] < high
    assert 0.0 <= low and high <= 100.0
    # No reference labels means no burden interval, but records always have one.
    assert payload["flagged"][0]["reasons"]


def test_every_flagged_beat_explains_itself():
    payload = service.analyze_record("200", service.default_threshold())

    assert payload["flagged"]
    for beat in payload["flagged"][:200]:
        assert 1 <= len(beat["reasons"]) <= 3
        for reason in beat["reasons"]:
            assert reason["label"]
            assert reason["feature"] in {
                "rr_ratio_prev", "qrs_width_ms", "template_corr", "qrs_amp_mv",
                "hf_lf_energy_ratio", "seg_skew", "rr_local_cv",
            }
            assert reason["direction"] in {"higher", "lower"}


def test_signal_quality_flags_a_flat_and_a_saturated_signal():
    import numpy as np

    from api.reliability import signal_quality

    flat = signal_quality(np.zeros(3600), 360, np.array([100, 500, 900]))
    assert flat["level"] == "bad"
    assert {flag["id"] for flag in flat["flags"]} >= {"flatline", "amplitude"}

    wave = np.clip(np.sin(np.arange(36000) / 9.0), -0.5, 0.5)
    clipped = signal_quality(wave, 360, np.array([100, 500, 900]))
    assert "clipping" in {flag["id"] for flag in clipped["flags"]}


def test_short_upload_has_no_fabricated_interval(csv_slice):
    payload = service.analyze_upload(csv_slice, 360, "mV", service.default_threshold())
    reliability = payload["reliability"]

    assert reliability["scoring"] == "reported"
    assert reliability["quality"]["level"] in {"ok", "warn"}
    # 60 s is one minute: too few units to bootstrap an interval, so it says so.
    assert reliability["burdenCi95"] is None


def test_upload_retry_reuses_the_cached_analysis(csv_slice, monkeypatch):
    request_id = "retry-0c1f6b2a"
    first = service.analyze_upload(
        csv_slice, 360, "mV", service.default_threshold(), request_id=request_id
    )

    calls = {"n": 0}
    real = service.build_beat_set

    def counted(*args, **kwargs):
        calls["n"] += 1
        return real(*args, **kwargs)

    monkeypatch.setattr(service, "build_beat_set", counted)
    second = service.analyze_upload(
        csv_slice, 360, "mV", service.default_threshold(), request_id=request_id
    )

    # A retried upload must not parse, detect, featurise or score again.
    assert calls["n"] == 0
    assert second["id"] == first["id"]
    assert second["beatsFlagged"] == first["beatsFlagged"]
    assert second["burdenPredPct"] == first["burdenPredPct"]
    assert second["reliability"] == first["reliability"]


def test_a_reused_upload_id_cannot_serve_another_file(csv_slice):
    request_id = "retry-other-file"
    service.analyze_upload(
        csv_slice, 360, "mV", service.default_threshold(), request_id=request_id
    )
    with pytest.raises(service.UnusableSignal):
        service.analyze_upload(
            csv_slice + b"\n0.05\n0.04\n",
            360,
            "mV",
            service.default_threshold(),
            request_id=request_id,
        )
    # A different sampling rate is a different analysis too.
    with pytest.raises(service.UnusableSignal):
        service.analyze_upload(
            csv_slice, 250, "mV", service.default_threshold(), request_id=request_id
        )


def test_upload_ids_are_optional_and_checked(csv_slice):
    with pytest.raises(service.UnusableSignal):
        service.analyze_upload(
            csv_slice, 360, "mV", service.default_threshold(), request_id="short"
        )

    first = service.analyze_upload(
        csv_slice, 360, "mV", service.default_threshold(), request_id="retry-fresh-1"
    )
    second = service.analyze_upload(
        csv_slice, 360, "mV", service.default_threshold(), request_id="retry-fresh-2"
    )
    without_id = service.analyze_upload(csv_slice, 360, "mV", service.default_threshold())

    assert len({first["id"], second["id"], without_id["id"]}) == 3
    for payload in (first, second, without_id):
        assert payload["id"].startswith("up-")


def test_numbers_sent_to_the_client_are_finite():
    payload = service.analyze_record("117", service.default_threshold())

    def walk(value):
        if isinstance(value, float):
            assert math.isfinite(value), "JSON must never carry NaN or infinity"
        elif isinstance(value, dict):
            for item in value.values():
                walk(item)
        elif isinstance(value, list):
            for item in value:
                walk(item)

    walk(payload)
    assert payload["sensitivity"] is None  # record 117 has no reference PVCs
    assert payload["ppv"] == 0.0
