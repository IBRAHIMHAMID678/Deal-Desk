import json
import sys
from pathlib import Path

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.main import app


client = TestClient(app)


def test_health_and_catalog_endpoints():
    r = client.get("/api/health")
    assert r.status_code == 200
    data = r.json()
    assert data["status"] == "ok"
    assert data["groq_configured"] is True

    cat = client.get("/api/catalog")
    assert cat.status_code == 200
    cdata = cat.json()
    assert len(cdata["services"]) >= 8
    assert cdata["rules"]["min_gross_margin_pct"] == 25.0


def test_create_and_delete_deal():
    payload = {
        "title": "Test Deal",
        "prospect_name": "Acme Clinic",
        "prospect_url": "https://example.com",
        "discovery_notes": "Looking for website AI support chat in 3 weeks.",
        "target_budget": 5000,
        "target_weeks": 3,
        "requested_discount_pct": 0,
        "autonomy_mode": "ask_for_approval",
    }
    res = client.post("/api/deals", json=payload)
    assert res.status_code == 200
    created = res.json()
    did = created["id"]
    assert created["status"] == "new"

    detail = client.get(f"/api/deals/{did}")
    assert detail.status_code == 200
    assert detail.json()["deal"]["prospect_name"] == "Acme Clinic"

    d = client.delete(f"/api/deals/{did}")
    assert d.status_code == 200


def test_live_chat_start_and_exports_on_real_deal():
    """Runs the single-chatbox entry point on a real website and verifies PDF, DOCX, and CSV exports."""
    events = []
    did = None
    with client.stream(
        "POST",
        "/api/chat/start",
        json={
            "message": (
                "Analyze https://cal.com — we need a 24/7 AI voice receptionist, website AI support chat, "
                "and executive dashboard in 2 weeks with a 22% discount to stay near $9,000."
            ),
            "autonomy_mode": "ask_for_approval",
        },
    ) as resp:
        assert resp.status_code == 200
        cur_event = None
        for line in resp.iter_lines():
            if not line:
                continue
            if line.startswith("event:"):
                cur_event = line.split(":", 1)[1].strip()
            elif line.startswith("data:"):
                raw = line.split(":", 1)[1].strip()
                payload = json.loads(raw)
                events.append((cur_event, payload))
                if cur_event == "started":
                    did = payload.get("deal_id")

    assert did is not None
    event_names = [e[0] for e in events]
    assert "started" in event_names
    assert ("paused" in event_names or "done" in event_names)
    assert "error" not in event_names

    detail = client.get(f"/api/deals/{did}").json()
    deal_after = detail["deal"]
    assert deal_after["crawl_report"].get("overall_status") in ("ok", "blocked", "error")
    assert len(deal_after["calculated_economics"].get("line_items", [])) >= 1
    assert deal_after["status"] == "awaiting_approval"

    # Verify real PDF, DOCX, and CSV file generation
    pdf_res = client.get(f"/api/deals/{did}/export/pdf")
    assert pdf_res.status_code == 200
    assert pdf_res.content.startswith(b"%PDF")

    docx_res = client.get(f"/api/deals/{did}/export/docx")
    assert docx_res.status_code == 200
    assert docx_res.content.startswith(b"PK")

    csv_res = client.get(f"/api/deals/{did}/export/csv")
    assert csv_res.status_code == 200
    assert "Final Quoted Price" in csv_res.text

    # Clean up test deal so DB stays clean for the user
    client.delete(f"/api/deals/{did}")
