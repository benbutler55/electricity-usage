"""Unit tests for fetch_data.py account discovery, tariff discovery, and resilience."""

import os
import sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(__file__))

import pytest  # noqa: E402

import fetch_data as fd  # noqa: E402


class DummyClient:
    def __init__(self, responses=None, paginated=None):
        self._responses = responses or {}
        self._paginated = paginated or {}

    def get(self, path, params=None):
        val = self._responses[path]
        if isinstance(val, Exception):
            raise val
        return val

    def paginate(self, path, params=None, authenticated=True):
        val = self._paginated[path]
        if isinstance(val, Exception):
            raise val
        return val


def test_fetch_account_prefers_active_property_and_import_mpan():
    account_payload = {
        "properties": [
            {
                "moved_out_at": "2024-01-01T00:00:00Z",
                "electricity_meter_points": [
                    {
                        "mpan": "OLD_MPAN",
                        "is_export": False,
                        "meters": [{"serial_number": "OLD_SER"}],
                        "agreements": [
                            {"tariff_code": "E-1R-VAR-22-11-01-A", "valid_to": None}
                        ],
                    }
                ],
            },
            {
                "moved_out_at": None,
                "electricity_meter_points": [
                    {
                        "mpan": "EXPORT_MPAN",
                        "is_export": True,
                        "meters": [{"serial_number": "EXP_SER"}],
                        "agreements": [
                            {
                                "tariff_code": "E-1R-OUTGOING-FIX-12M-19-05-13-C",
                                "valid_to": None,
                            }
                        ],
                    },
                    {
                        "mpan": "IMPORT_MPAN",
                        "is_export": False,
                        "meters": [{"serial_number": "IMP_SER"}],
                        "agreements": [
                            {
                                "tariff_code": "E-1R-AGILE-24-10-01-C",
                                "valid_to": None,
                            }
                        ],
                    },
                ],
            },
        ]
    }
    client = DummyClient(
        responses={
            "/accounts/A-123/": account_payload,
            "/electricity-meter-points/IMPORT_MPAN/meters/IMP_SER/consumption/": {
                "count": 1,
                "results": [{"consumption": 0.5}],
            },
        }
    )
    info = fd.fetch_account(client, "A-123")
    assert info["mpan"] == "IMPORT_MPAN"
    assert info["meter_serial"] == "IMP_SER"
    assert info["product_slug"] == "AGILE-24-10-01"
    assert info["region"] == "C"


def test_discover_comparison_tariffs_picks_newest_open_import_slug():
    products = [
        {
            "code": "GO-FIX-12M-25-01-01",
            "available_from": "2025-01-01T00:00:00Z",
            "available_to": None,
            "direction": "IMPORT",
            "is_business": False,
            "is_prepay": False,
            "is_restricted": False,
        },
        {
            "code": "GO-FIX-12M-26-10-01",
            "available_from": "2026-10-01T00:00:00Z",
            "available_to": None,
            "direction": "IMPORT",
            "is_business": False,
            "is_prepay": False,
            "is_restricted": False,
        },
        {
            "code": "COSY-OUTGOING-26-01-01",
            "available_from": "2026-11-01T00:00:00Z",
            "available_to": None,
            "direction": "EXPORT",
            "is_business": False,
            "is_prepay": False,
            "is_restricted": False,
        },
        {
            "code": "COSY-26-09-15",
            "available_from": "2026-09-15T00:00:00Z",
            "available_to": None,
            "direction": "IMPORT",
            "is_business": False,
            "is_prepay": False,
            "is_restricted": False,
        },
    ]
    client = DummyClient(paginated={"/products/": products})
    resolved = {
        t["id"]: t["product_slug"] for t in fd.discover_comparison_tariffs(client)
    }
    assert resolved["go"] == "GO-FIX-12M-26-10-01"
    assert resolved["cosy"] == "COSY-26-09-15"
    # Undiscovered families fall back to pinned defaults
    assert resolved["flux"] == "INTELLI-FLUX-IMPORT-23-07-14"
    assert resolved["flexible"] == "VAR-22-11-01"


def test_discover_comparison_tariffs_falls_back_on_error():
    client = DummyClient(paginated={"/products/": RuntimeError("network down")})
    resolved = fd.discover_comparison_tariffs(client)
    assert resolved == fd.COMPARISON_TARIFFS


def test_main_exits_75_when_critical_prices_fail(monkeypatch, tmp_path):
    monkeypatch.setenv("OCTOPUS_API_KEY", "sk_test")
    monkeypatch.setenv("OCTOPUS_ACCOUNT_NUMBER", "A-TEST")
    monkeypatch.setattr(fd, "OUT_DIR", str(tmp_path))

    class FailingPricesClient:
        def __init__(self, _key):
            pass

        def get(self, path, params=None):
            if path.startswith("/accounts/"):
                return {
                    "properties": [
                        {
                            "moved_out_at": None,
                            "electricity_meter_points": [
                                {
                                    "mpan": "111",
                                    "is_export": False,
                                    "meters": [{"serial_number": "S1"}],
                                    "agreements": [
                                        {
                                            "tariff_code": "E-1R-AGILE-24-10-01-C",
                                            "valid_to": None,
                                        }
                                    ],
                                }
                            ],
                        }
                    ]
                }
            return {"count": 1, "results": [{"consumption": 0.1}]}

        def paginate(self, path, params=None, authenticated=True):
            if "standard-unit-rates" in path:
                raise RuntimeError("transient 403")
            return []

    monkeypatch.setattr(fd, "OctopusClient", FailingPricesClient)

    with pytest.raises(SystemExit) as exc:
        fd.main()
    assert exc.value.code == fd.EXIT_FETCH_BLOCKED


def test_expected_slots_handles_uk_dst_transitions():
    assert fd._expected_slots_for_london_date("2026-03-29") == 46  # spring forward
    assert fd._expected_slots_for_london_date("2026-10-25") == 50  # autumn back
    assert fd._expected_slots_for_london_date("2026-12-30") == 48  # normal day


def test_build_daily_marks_46_slot_dst_spring_day_complete():
    start = datetime(2026, 3, 29, 0, 0, tzinfo=timezone.utc)
    slots = []
    prices = {}
    for i in range(46):
        ts = (start + timedelta(minutes=30 * i)).strftime("%Y-%m-%dT%H:%M:%SZ")
        slots.append({"interval_start": ts, "consumption": 0.5})
        prices[ts] = 20.0
    days = fd.build_daily(slots, prices)
    assert len(days) == 1
    assert days[0]["date"] == "2026-03-29"
    assert days[0]["slot_count"] == 46
    assert days[0]["complete"] is True
    assert days[0]["cost_pence"] == pytest.approx(46 * 0.5 * 20.0)


def test_build_monthly_excludes_partial_day_from_daily_average_and_prorates_sc():
    days = [
        {
            "date": "2026-11-01",
            "cost_pence": 200.0,
            "kwh": 10.0,
            "slot_count": 48,
            "complete": True,
        },
        {
            "date": "2026-11-02",
            "cost_pence": 200.0,
            "kwh": 10.0,
            "slot_count": 48,
            "complete": True,
        },
        # Current month: 2 complete days at 100p unit cost + 1 half-complete day (24 slots = 50p)
        {
            "date": "2026-12-01",
            "cost_pence": 100.0,
            "kwh": 5.0,
            "slot_count": 48,
            "complete": True,
        },
        {
            "date": "2026-12-02",
            "cost_pence": 100.0,
            "kwh": 5.0,
            "slot_count": 48,
            "complete": True,
        },
        {
            "date": "2026-12-03",
            "cost_pence": 50.0,
            "kwh": 2.5,
            "slot_count": 24,
            "complete": False,
        },
    ]
    now_local = datetime(2026, 12, 3, 12, 0, tzinfo=fd.LONDON)
    res = fd.build_monthly(days, sc_per_day=60.0, now_local=now_local)
    cur = res["current"]
    # Complete-day daily average = 100p unit + 60p SC = 160p/day (unaffected by partial day)
    assert cur["avg_daily_cost_pence"] == pytest.approx(160.0)
    assert cur["projected_cost_pence"] == pytest.approx(160.0 * 31)
    # Spent so far = 250p unit + 2.5 days * 60p SC = 400p
    assert cur["cost_pence"] == pytest.approx(400.0)
    assert res["previous"]["month"] == "2026-11"
    assert res["previous"]["avg_daily_cost_pence"] == pytest.approx(260.0)


def test_battery_catalog_uses_pinned_verification_date():
    cat = fd.build_battery_catalog("2026-12-31T00:00:00Z")
    assert cat["prices_verified"] == fd.BATTERY_PRICES_VERIFIED
    assert cat["prices_verified"] != "2026-12-31"


def test_simulate_tariff_30d_cost_matches_multi_hour_rate_periods():
    consumption = [
        {"interval_start": "2026-12-01T01:00:00Z", "consumption": 2.0},
        {"interval_start": "2026-12-01T17:00:00Z", "consumption": 1.0},
    ]
    rates = [
        {
            "valid_from": "2026-12-01T00:00:00Z",
            "valid_to": "2026-12-01T05:00:00Z",
            "value_inc_vat": 10.0,
        },
        {
            "valid_from": "2026-12-01T05:00:00Z",
            "valid_to": "2026-12-02T00:00:00Z",
            "value_inc_vat": 30.0,
        },
    ]
    sim = fd.simulate_tariff_30d_cost(consumption, rates, sc_per_day=48.0)
    assert sim is not None
    # Unit cost = 2*10 + 1*30 = 50p; SC for 2/48 day = 2p; total = 52p
    assert sim["est_30d_unit_pence"] == pytest.approx(50.0)
    assert sim["est_30d_cost_pence"] == pytest.approx(52.0)
    assert sim["matched_slots"] == 2


def test_backtest_batteries_30d_computes_savings_across_complete_days():
    start = datetime(2026, 12, 10, 0, 0, tzinfo=timezone.utc)
    consumption = []
    agile_prices = {}
    for i in range(48):
        ts = (start + timedelta(minutes=30 * i)).strftime("%Y-%m-%dT%H:%M:%SZ")
        hour = i // 2
        consumption.append(
            {"interval_start": ts, "consumption": 1.0 if 16 <= hour < 20 else 0.2}
        )
        agile_prices[ts] = 5.0 if hour < 5 else (35.0 if 16 <= hour < 20 else 20.0)

    cosy_rates = [
        {
            "valid_from": "2026-12-10T00:00:00Z",
            "valid_to": "2026-12-10T07:00:00Z",
            "value_inc_vat": 12.0,
        },
        {
            "valid_from": "2026-12-10T07:00:00Z",
            "valid_to": "2026-12-10T16:00:00Z",
            "value_inc_vat": 25.0,
        },
        {
            "valid_from": "2026-12-10T16:00:00Z",
            "valid_to": "2026-12-10T19:00:00Z",
            "value_inc_vat": 40.0,
        },
        {
            "valid_from": "2026-12-10T19:00:00Z",
            "valid_to": "2026-12-11T00:00:00Z",
            "value_inc_vat": 25.0,
        },
    ]

    bt = fd.backtest_batteries_30d(
        consumption, agile_prices, cosy_rate_slots=cosy_rates
    )
    assert "givenergy-all-in-one" in bt
    g = bt["givenergy-all-in-one"]
    assert g["basis_days"] == 1
    assert g["agile_avg_daily_pence"] > 100
    assert g["agile_monthly_pence"] == pytest.approx(
        g["agile_avg_daily_pence"] * 30, abs=0.2
    )
    assert g["cosy_avg_daily_pence"] is not None and g["cosy_avg_daily_pence"] > 0
