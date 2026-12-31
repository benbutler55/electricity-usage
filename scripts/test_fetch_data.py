"""Unit tests for fetch_data.py account discovery, tariff discovery, and resilience."""

import os
import sys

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
