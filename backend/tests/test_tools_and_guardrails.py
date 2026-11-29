import asyncio
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.tools.crawler import crawl_prospect_site, normalize_url, parse_html_to_markdown
from app.tools.pricing import calculate_deal_economics, evaluate_guardrails


def test_normalize_url_blocks_ssrf():
    url, err = normalize_url("http://127.0.0.1:8000/admin")
    assert url is None
    assert err is not None

    url2, err2 = normalize_url("z360.biz/platform/")
    assert url2 == "https://z360.biz/platform/"
    assert err2 is None


def test_parse_html_preserves_tables_and_strips_scripts():
    html = """
    <html>
      <head><title>Clinic SaaS</title><script>alert(1)</script></head>
      <body>
        <nav>Home Pricing Login</nav>
        <h1>Plans</h1>
        <table>
          <thead><tr><th>Tier</th><th>Price</th></tr></thead>
          <tbody><tr><td>Starter</td><td>$299/mo</td></tr></tbody>
        </table>
        <a href="/pricing">Pricing</a>
      </body>
    </html>
    """
    parsed = parse_html_to_markdown(html, "https://example.com/")
    assert "alert(1)" not in parsed["text"]
    assert "| Tier | Price |" in parsed["text"]
    assert "| Starter | $299/mo |" in parsed["text"]
    assert "https://example.com/pricing" in parsed["discovered_links"]


def test_deterministic_pricing_rejects_unknown_ids_and_calculates_margin():
    econ = calculate_deal_economics(
        selected_service_ids=["svc-voice-receptionist", "svc-invented-fake"],
        requested_discount_pct=20.0,
        target_weeks=1,
        target_budget=2000.0,
    )
    assert econ["invalid_service_ids"] == ["svc-invented-fake"]
    assert len(econ["line_items"]) == 1
    assert econ["timeline_risk"] is True
    assert econ["rush_fee_pct"] == 25.0
    # Base: 20h * $95 = $1,900; +25% rush ($475) = $2,375; -20% discount ($475) = $1,900; cost = 20 * 45 = 900
    assert econ["subtotal_price"] == 1900.0
    assert econ["final_price"] == 1900.0
    assert econ["total_internal_cost"] == 900.0
    assert econ["budget_gap"] == -100.0


def test_guardrails_pause_on_violations():
    econ = calculate_deal_economics(
        selected_service_ids=["svc-voice-receptionist", "svc-crm-pipeline-sync", "svc-analytics-insights"],
        requested_discount_pct=22.0,
        target_weeks=2,
        target_budget=9000.0,
    )
    res = evaluate_guardrails(
        economics=econ,
        custom_unpriced_gaps=["Legacy desktop EHR write-back"],
        compliance_flags=["HIPAA"],
        crawl_status="ok",
        missing_client_info=[],
    )
    assert res["requires_approval"] is True
    codes = {r["code"] for r in res["reasons"]}
    assert "DISCOUNT_EXCEEDS_AUTO" in codes
    assert "TIMELINE_INFEASIBLE" in codes
    assert "CUSTOM_UNPRICED_SCOPE" in codes
    assert "COMPLIANCE_REVIEW_REQUIRED" in codes


@pytest.mark.asyncio
async def test_live_crawl_z360():
    report = await crawl_prospect_site("https://z360.biz/platform/", max_pages=2)
    assert report["overall_status"] == "ok"
    assert report["pages_fetched"] >= 1
    combined = " ".join(p["text"] for p in report["pages"])
    assert "Z360" in combined
