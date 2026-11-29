from __future__ import annotations

import json
import logging
import sqlite3
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import httpx

from app.config import settings

logger = logging.getLogger(__name__)


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def is_supabase_enabled() -> bool:
    return bool(settings.SUPABASE_URL.strip() and settings.SUPABASE_KEY.strip())


def _supabase_headers() -> Dict[str, str]:
    return {
        "apikey": settings.SUPABASE_KEY.strip(),
        "Authorization": f"Bearer {settings.SUPABASE_KEY.strip()}",
        "Content-Type": "application/json",
        "Prefer": "return=representation",
    }


def _rest_url(table: str) -> str:
    return f"{settings.SUPABASE_URL.rstrip('/')}/rest/v1/{table}"


def _get_sqlite() -> sqlite3.Connection:
    conn = sqlite3.connect(str(settings.LOCAL_DB_PATH))
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


DEFAULT_RULES = {
    "id": "default",
    "name": "Studio Deal Desk Policy",
    "min_gross_margin_pct": 35.0,
    "max_auto_discount_pct": 10.0,
    "require_approval_on_custom_gap": True,
    "require_approval_on_blocked_site": True,
    "require_approval_on_compliance": True,
    "require_approval_on_timeline_risk": True,
}

DEFAULT_SERVICES: List[Dict[str, Any]] = [
    {
        "id": "svc-ai-chat-agent",
        "name": "Website & Inbox AI Support Agent",
        "category": "AI Agents",
        "base_hours": 24,
        "hourly_cost": 65.0,
        "hourly_bill_rate": 165.0,
        "min_weeks": 2,
        "requires_compliance": [],
        "prerequisites": ["Approved FAQ or public website docs", "Widget embed access"],
        "exclusions": ["Custom ERP write-back", "Voice telephony"],
        "deliverables": ["Grounded RAG knowledge index", "Embeddable chat widget", "Human handoff rules"],
        "active": True,
    },
    {
        "id": "svc-voice-receptionist",
        "name": "24/7 AI Voice Receptionist & SMS Follow-Up",
        "category": "Voice & Comms",
        "base_hours": 36,
        "hourly_cost": 75.0,
        "hourly_bill_rate": 180.0,
        "min_weeks": 3,
        "requires_compliance": ["TCPA"],
        "prerequisites": ["Business phone number or SIP trunk", "Call routing rules"],
        "exclusions": ["Live EHR write-back without API", "Outbound cold robocalling"],
        "deliverables": ["Voice call flow & fallback routing", "Post-call SMS summary", "Call transcript logging"],
        "active": True,
    },
    {
        "id": "svc-crm-pipeline-sync",
        "name": "CRM Lead Qualification & Pipeline Automation",
        "category": "Operations",
        "base_hours": 20,
        "hourly_cost": 65.0,
        "hourly_bill_rate": 160.0,
        "min_weeks": 2,
        "requires_compliance": [],
        "prerequisites": ["HubSpot, Pipedrive, or REST CRM API key", "Lead stage definitions"],
        "exclusions": ["Legacy on-prem desktop CRM without API"],
        "deliverables": ["Webhook ingestion", "Lead scoring rubric", "Automated follow-up sequences"],
        "active": True,
    },
    {
        "id": "svc-hipaa-hardening",
        "name": "HIPAA Compliance & BAA Infrastructure Package",
        "category": "Compliance",
        "base_hours": 28,
        "hourly_cost": 95.0,
        "hourly_bill_rate": 220.0,
        "min_weeks": 3,
        "requires_compliance": ["HIPAA"],
        "prerequisites": ["Signed BAA scope", "Designated clinic security contact"],
        "exclusions": ["Full SOC 2 Type II audit certification"],
        "deliverables": ["PHI redaction & encryption boundaries", "Audit logging", "Access control matrix"],
        "active": True,
    },
    {
        "id": "svc-knowledge-rag",
        "name": "Private Knowledge Base & Policy Search Hub",
        "category": "AI Agents",
        "base_hours": 26,
        "hourly_cost": 70.0,
        "hourly_bill_rate": 175.0,
        "min_weeks": 2,
        "requires_compliance": [],
        "prerequisites": ["Structured docs (PDF/Markdown/URLs)"],
        "exclusions": ["Unstructured scanned handwritten fax OCR"],
        "deliverables": ["Document ingestion pipeline", "Citation-enforced Q&A", "Content-gap tracker"],
        "active": True,
    },
    {
        "id": "svc-custom-api-bridge",
        "name": "Custom API & Webhook Integration Bridge",
        "category": "Engineering",
        "base_hours": 40,
        "hourly_cost": 85.0,
        "hourly_bill_rate": 195.0,
        "min_weeks": 4,
        "requires_compliance": [],
        "prerequisites": ["Vendor API documentation & sandbox credentials"],
        "exclusions": ["Reverse-engineering undocumented private desktop apps"],
        "deliverables": ["Typed middleware service", "Retry & dead-letter queue", "Integration test suite"],
        "active": True,
    },
    {
        "id": "svc-booking-calendar",
        "name": "Calendar Scheduling & Reminder Workflow",
        "category": "Operations",
        "base_hours": 14,
        "hourly_cost": 60.0,
        "hourly_bill_rate": 150.0,
        "min_weeks": 1,
        "requires_compliance": [],
        "prerequisites": ["Google Calendar, Cal.com, or Outlook access"],
        "exclusions": ["Custom multi-resource hospital OR scheduling"],
        "deliverables": ["Availability lookup tool", "Booking confirmation & 24h reminders"],
        "active": True,
    },
    {
        "id": "svc-analytics-insights",
        "name": "Executive Ops & Conversion Insights Dashboard",
        "category": "Analytics",
        "base_hours": 22,
        "hourly_cost": 70.0,
        "hourly_bill_rate": 170.0,
        "min_weeks": 2,
        "requires_compliance": [],
        "prerequisites": ["Event tracking or CRM stage history"],
        "exclusions": ["Multi-year historical data warehouse migration"],
        "deliverables": ["Real-time conversion metrics", "Weekly digest report"],
        "active": True,
    },
]

# Empty by default so every deal conversation starts with real user input (never hardcoded fake deals)
STARTER_DEALS: List[Dict[str, Any]] = []


class DealDeskRepository:
    """Unified persistence repository: Supabase PostgREST when configured, SQLite locally."""

    def __init__(self) -> None:
        self.init_db()

    def init_db(self) -> None:
        if is_supabase_enabled():
            logger.info("Using Supabase PostgreSQL backend at %s", settings.SUPABASE_URL)
            self._seed_if_empty_supabase()
            return

        logger.info("Supabase env vars not set; using local SQLite store at %s", settings.LOCAL_DB_PATH)
        conn = _get_sqlite()
        try:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS service_catalog (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    category TEXT NOT NULL,
                    base_hours INTEGER NOT NULL,
                    hourly_cost REAL NOT NULL,
                    hourly_bill_rate REAL NOT NULL,
                    min_weeks INTEGER NOT NULL DEFAULT 1,
                    requires_compliance TEXT NOT NULL DEFAULT '[]',
                    prerequisites TEXT NOT NULL DEFAULT '[]',
                    exclusions TEXT NOT NULL DEFAULT '[]',
                    deliverables TEXT NOT NULL DEFAULT '[]',
                    active INTEGER NOT NULL DEFAULT 1,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS guardrail_rules (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    min_gross_margin_pct REAL NOT NULL,
                    max_auto_discount_pct REAL NOT NULL,
                    require_approval_on_custom_gap INTEGER NOT NULL,
                    require_approval_on_blocked_site INTEGER NOT NULL,
                    require_approval_on_compliance INTEGER NOT NULL,
                    require_approval_on_timeline_risk INTEGER NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS deals (
                    id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    prospect_name TEXT NOT NULL,
                    prospect_url TEXT NOT NULL,
                    discovery_notes TEXT NOT NULL,
                    target_budget REAL,
                    target_weeks INTEGER,
                    requested_discount_pct REAL NOT NULL DEFAULT 0,
                    autonomy_mode TEXT NOT NULL DEFAULT 'ask_for_approval',
                    status TEXT NOT NULL DEFAULT 'new',
                    approval_reasons TEXT NOT NULL DEFAULT '[]',
                    crawl_report TEXT NOT NULL DEFAULT '{}',
                    scope_analysis TEXT NOT NULL DEFAULT '{}',
                    calculated_economics TEXT NOT NULL DEFAULT '{}',
                    plan_steps TEXT NOT NULL DEFAULT '[]',
                    thread_id TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS workspace_files (
                    id TEXT PRIMARY KEY,
                    deal_id TEXT NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
                    file_path TEXT NOT NULL,
                    content TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    UNIQUE(deal_id, file_path)
                );
                CREATE TABLE IF NOT EXISTS deal_events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    deal_id TEXT NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
                    entry_type TEXT NOT NULL,
                    role TEXT NOT NULL,
                    content TEXT NOT NULL,
                    metadata TEXT NOT NULL DEFAULT '{}',
                    created_at TEXT NOT NULL
                );
                """
            )
            conn.commit()
            self._seed_if_empty_sqlite(conn)
        finally:
            conn.close()

    def _seed_if_empty_sqlite(self, conn: sqlite3.Connection) -> None:
        now = _now_iso()
        if conn.execute("SELECT COUNT(*) FROM guardrail_rules").fetchone()[0] == 0:
            conn.execute(
                """INSERT INTO guardrail_rules
                (id, name, min_gross_margin_pct, max_auto_discount_pct, require_approval_on_custom_gap,
                 require_approval_on_blocked_site, require_approval_on_compliance, require_approval_on_timeline_risk, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    DEFAULT_RULES["id"],
                    DEFAULT_RULES["name"],
                    DEFAULT_RULES["min_gross_margin_pct"],
                    DEFAULT_RULES["max_auto_discount_pct"],
                    int(DEFAULT_RULES["require_approval_on_custom_gap"]),
                    int(DEFAULT_RULES["require_approval_on_blocked_site"]),
                    int(DEFAULT_RULES["require_approval_on_compliance"]),
                    int(DEFAULT_RULES["require_approval_on_timeline_risk"]),
                    now,
                ),
            )
        if conn.execute("SELECT COUNT(*) FROM service_catalog").fetchone()[0] == 0:
            for svc in DEFAULT_SERVICES:
                conn.execute(
                    """INSERT INTO service_catalog
                    (id, name, category, base_hours, hourly_cost, hourly_bill_rate, min_weeks,
                     requires_compliance, prerequisites, exclusions, deliverables, active, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    (
                        svc["id"],
                        svc["name"],
                        svc["category"],
                        svc["base_hours"],
                        svc["hourly_cost"],
                        svc["hourly_bill_rate"],
                        svc["min_weeks"],
                        json.dumps(svc["requires_compliance"]),
                        json.dumps(svc["prerequisites"]),
                        json.dumps(svc["exclusions"]),
                        json.dumps(svc["deliverables"]),
                        int(svc["active"]),
                        now,
                    ),
                )
        if conn.execute("SELECT COUNT(*) FROM deals").fetchone()[0] == 0:
            for d in STARTER_DEALS:
                deal_id = str(uuid.uuid4())
                conn.execute(
                    """INSERT INTO deals
                    (id, title, prospect_name, prospect_url, discovery_notes, target_budget, target_weeks,
                     requested_discount_pct, autonomy_mode, status, approval_reasons, crawl_report,
                     scope_analysis, calculated_economics, plan_steps, thread_id, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', '[]', '{}', '{}', '{}', '[]', ?, ?, ?)""",
                    (
                        deal_id,
                        d["title"],
                        d["prospect_name"],
                        d["prospect_url"],
                        d["discovery_notes"],
                        d["target_budget"],
                        d["target_weeks"],
                        d["requested_discount_pct"],
                        d["autonomy_mode"],
                        f"deal-{deal_id}",
                        now,
                        now,
                    ),
                )
        conn.commit()

    def _seed_if_empty_supabase(self) -> None:
        try:
            with httpx.Client(timeout=8.0, headers=_supabase_headers()) as client:
                r = client.get(_rest_url("service_catalog"), params={"select": "id", "limit": "1"})
                if r.status_code == 200 and len(r.json()) == 0:
                    client.post(_rest_url("guardrail_rules"), json=DEFAULT_RULES)
                    client.post(_rest_url("service_catalog"), json=DEFAULT_SERVICES)
                d = client.get(_rest_url("deals"), params={"select": "id", "limit": "1"})
                if d.status_code == 200 and len(d.json()) == 0:
                    for item in STARTER_DEALS:
                        did = str(uuid.uuid4())
                        client.post(
                            _rest_url("deals"),
                            json={**item, "id": did, "status": "new", "thread_id": f"deal-{did}"},
                        )
        except Exception as exc:
            logger.warning("Supabase seed check skipped: %s", exc)

    # ---- Catalog & Rules ----
    def list_catalog(self, active_only: bool = False) -> List[Dict[str, Any]]:
        if is_supabase_enabled():
            params = {"order": "category.asc,name.asc"}
            if active_only:
                params["active"] = "eq.true"
            with httpx.Client(timeout=8.0, headers=_supabase_headers()) as c:
                r = c.get(_rest_url("service_catalog"), params=params)
                r.raise_for_status()
                return r.json()

        conn = _get_sqlite()
        try:
            q = "SELECT * FROM service_catalog"
            if active_only:
                q += " WHERE active = 1"
            q += " ORDER BY category ASC, name ASC"
            rows = conn.execute(q).fetchall()
            return [self._row_to_service(r) for r in rows]
        finally:
            conn.close()

    def upsert_service(self, svc: Dict[str, Any]) -> Dict[str, Any]:
        now = _now_iso()
        payload = {
            "id": svc["id"],
            "name": svc["name"],
            "category": svc["category"],
            "base_hours": int(svc["base_hours"]),
            "hourly_cost": float(svc["hourly_cost"]),
            "hourly_bill_rate": float(svc["hourly_bill_rate"]),
            "min_weeks": int(svc.get("min_weeks", 1)),
            "requires_compliance": list(svc.get("requires_compliance", [])),
            "prerequisites": list(svc.get("prerequisites", [])),
            "exclusions": list(svc.get("exclusions", [])),
            "deliverables": list(svc.get("deliverables", [])),
            "active": bool(svc.get("active", True)),
            "updated_at": now,
        }
        if is_supabase_enabled():
            hdrs = {**_supabase_headers(), "Prefer": "resolution=merge-duplicates,return=representation"}
            with httpx.Client(timeout=8.0, headers=hdrs) as c:
                r = c.post(_rest_url("service_catalog"), json=payload)
                r.raise_for_status()
                return r.json()[0]

        conn = _get_sqlite()
        try:
            conn.execute(
                """INSERT INTO service_catalog
                (id, name, category, base_hours, hourly_cost, hourly_bill_rate, min_weeks,
                 requires_compliance, prerequisites, exclusions, deliverables, active, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    name=excluded.name, category=excluded.category, base_hours=excluded.base_hours,
                    hourly_cost=excluded.hourly_cost, hourly_bill_rate=excluded.hourly_bill_rate,
                    min_weeks=excluded.min_weeks, requires_compliance=excluded.requires_compliance,
                    prerequisites=excluded.prerequisites, exclusions=excluded.exclusions,
                    deliverables=excluded.deliverables, active=excluded.active, updated_at=excluded.updated_at""",
                (
                    payload["id"],
                    payload["name"],
                    payload["category"],
                    payload["base_hours"],
                    payload["hourly_cost"],
                    payload["hourly_bill_rate"],
                    payload["min_weeks"],
                    json.dumps(payload["requires_compliance"]),
                    json.dumps(payload["prerequisites"]),
                    json.dumps(payload["exclusions"]),
                    json.dumps(payload["deliverables"]),
                    int(payload["active"]),
                    now,
                ),
            )
            conn.commit()
            return payload
        finally:
            conn.close()

    def delete_service(self, service_id: str) -> None:
        if is_supabase_enabled():
            with httpx.Client(timeout=8.0, headers=_supabase_headers()) as c:
                c.delete(_rest_url("service_catalog"), params={"id": f"eq.{service_id}"}).raise_for_status()
            return

        conn = _get_sqlite()
        try:
            conn.execute("DELETE FROM service_catalog WHERE id = ?", (service_id,))
            conn.commit()
        finally:
            conn.close()

    def get_rules(self) -> Dict[str, Any]:
        if is_supabase_enabled():
            with httpx.Client(timeout=8.0, headers=_supabase_headers()) as c:
                r = c.get(_rest_url("guardrail_rules"), params={"id": "eq.default"})
                r.raise_for_status()
                data = r.json()
                return data[0] if data else dict(DEFAULT_RULES)

        conn = _get_sqlite()
        try:
            row = conn.execute("SELECT * FROM guardrail_rules WHERE id = 'default'").fetchone()
            if not row:
                return dict(DEFAULT_RULES)
            return {
                "id": row["id"],
                "name": row["name"],
                "min_gross_margin_pct": float(row["min_gross_margin_pct"]),
                "max_auto_discount_pct": float(row["max_auto_discount_pct"]),
                "require_approval_on_custom_gap": bool(row["require_approval_on_custom_gap"]),
                "require_approval_on_blocked_site": bool(row["require_approval_on_blocked_site"]),
                "require_approval_on_compliance": bool(row["require_approval_on_compliance"]),
                "require_approval_on_timeline_risk": bool(row["require_approval_on_timeline_risk"]),
                "updated_at": row["updated_at"],
            }
        finally:
            conn.close()

    def update_rules(self, updates: Dict[str, Any]) -> Dict[str, Any]:
        current = self.get_rules()
        merged = {**current, **updates, "id": "default", "updated_at": _now_iso()}
        if is_supabase_enabled():
            with httpx.Client(timeout=8.0, headers=_supabase_headers()) as c:
                r = c.patch(_rest_url("guardrail_rules"), params={"id": "eq.default"}, json=merged)
                r.raise_for_status()
                return r.json()[0]

        conn = _get_sqlite()
        try:
            conn.execute(
                """UPDATE guardrail_rules SET
                    name=?, min_gross_margin_pct=?, max_auto_discount_pct=?,
                    require_approval_on_custom_gap=?, require_approval_on_blocked_site=?,
                    require_approval_on_compliance=?, require_approval_on_timeline_risk=?, updated_at=?
                WHERE id='default'""",
                (
                    merged["name"],
                    float(merged["min_gross_margin_pct"]),
                    float(merged["max_auto_discount_pct"]),
                    int(bool(merged["require_approval_on_custom_gap"])),
                    int(bool(merged["require_approval_on_blocked_site"])),
                    int(bool(merged["require_approval_on_compliance"])),
                    int(bool(merged["require_approval_on_timeline_risk"])),
                    merged["updated_at"],
                ),
            )
            conn.commit()
            return merged
        finally:
            conn.close()

    # ---- Deals ----
    def list_deals(self) -> List[Dict[str, Any]]:
        if is_supabase_enabled():
            with httpx.Client(timeout=8.0, headers=_supabase_headers()) as c:
                r = c.get(_rest_url("deals"), params={"order": "updated_at.desc"})
                r.raise_for_status()
                return r.json()

        conn = _get_sqlite()
        try:
            rows = conn.execute("SELECT * FROM deals ORDER BY updated_at DESC").fetchall()
            return [self._row_to_deal(r) for r in rows]
        finally:
            conn.close()

    def get_deal(self, deal_id: str) -> Optional[Dict[str, Any]]:
        if is_supabase_enabled():
            with httpx.Client(timeout=8.0, headers=_supabase_headers()) as c:
                r = c.get(_rest_url("deals"), params={"id": f"eq.{deal_id}"})
                r.raise_for_status()
                rows = r.json()
                return rows[0] if rows else None

        conn = _get_sqlite()
        try:
            row = conn.execute("SELECT * FROM deals WHERE id = ?", (deal_id,)).fetchone()
            return self._row_to_deal(row) if row else None
        finally:
            conn.close()

    def create_deal(self, data: Dict[str, Any]) -> Dict[str, Any]:
        deal_id = str(uuid.uuid4())
        now = _now_iso()
        payload = {
            "id": deal_id,
            "title": data["title"],
            "prospect_name": data["prospect_name"],
            "prospect_url": data["prospect_url"],
            "discovery_notes": data["discovery_notes"],
            "target_budget": float(data["target_budget"]) if data.get("target_budget") is not None else None,
            "target_weeks": int(data["target_weeks"]) if data.get("target_weeks") is not None else None,
            "requested_discount_pct": float(data.get("requested_discount_pct") or 0.0),
            "autonomy_mode": data.get("autonomy_mode", "ask_for_approval"),
            "status": "new",
            "approval_reasons": [],
            "crawl_report": {},
            "scope_analysis": {},
            "calculated_economics": {},
            "plan_steps": [],
            "thread_id": f"deal-{deal_id}",
            "created_at": now,
            "updated_at": now,
        }
        if is_supabase_enabled():
            with httpx.Client(timeout=8.0, headers=_supabase_headers()) as c:
                r = c.post(_rest_url("deals"), json=payload)
                r.raise_for_status()
                return r.json()[0]

        conn = _get_sqlite()
        try:
            conn.execute(
                """INSERT INTO deals
                (id, title, prospect_name, prospect_url, discovery_notes, target_budget, target_weeks,
                 requested_discount_pct, autonomy_mode, status, approval_reasons, crawl_report,
                 scope_analysis, calculated_economics, plan_steps, thread_id, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    payload["id"],
                    payload["title"],
                    payload["prospect_name"],
                    payload["prospect_url"],
                    payload["discovery_notes"],
                    payload["target_budget"],
                    payload["target_weeks"],
                    payload["requested_discount_pct"],
                    payload["autonomy_mode"],
                    payload["status"],
                    json.dumps(payload["approval_reasons"]),
                    json.dumps(payload["crawl_report"]),
                    json.dumps(payload["scope_analysis"]),
                    json.dumps(payload["calculated_economics"]),
                    json.dumps(payload["plan_steps"]),
                    payload["thread_id"],
                    now,
                    now,
                ),
            )
            conn.commit()
            return payload
        finally:
            conn.close()

    def delete_service(self, service_id: str) -> None:
        if is_supabase_enabled():
            with httpx.Client(timeout=8.0, headers=_supabase_headers()) as c:
                c.delete(_rest_url("service_catalog"), params={"id": f"eq.{service_id}"}).raise_for_status()
            return

        conn = _get_sqlite()
        try:
            conn.execute("DELETE FROM service_catalog WHERE id = ?", (service_id,))
            conn.commit()
        finally:
            conn.close()

    def update_deal(self, deal_id: str, updates: Dict[str, Any]) -> Dict[str, Any]:
        updates = {**updates, "updated_at": _now_iso()}
        if is_supabase_enabled():
            with httpx.Client(timeout=8.0, headers=_supabase_headers()) as c:
                r = c.patch(_rest_url("deals"), params={"id": f"eq.{deal_id}"}, json=updates)
                r.raise_for_status()
                return r.json()[0]

        json_cols = {"approval_reasons", "crawl_report", "scope_analysis", "calculated_economics", "plan_steps"}
        cols = []
        vals = []
        for k, v in updates.items():
            cols.append(f"{k} = ?")
            vals.append(json.dumps(v) if k in json_cols else v)
        vals.append(deal_id)
        conn = _get_sqlite()
        try:
            conn.execute(f"UPDATE deals SET {', '.join(cols)} WHERE id = ?", vals)
            conn.commit()
            return self.get_deal(deal_id) or {}
        finally:
            conn.close()

    def delete_deal(self, deal_id: str) -> None:
        if is_supabase_enabled():
            with httpx.Client(timeout=8.0, headers=_supabase_headers()) as c:
                c.delete(_rest_url("deals"), params={"id": f"eq.{deal_id}"}).raise_for_status()
            return

        conn = _get_sqlite()
        try:
            conn.execute("DELETE FROM deals WHERE id = ?", (deal_id,))
            conn.commit()
        finally:
            conn.close()

    # ---- Workspace Files (Virtual Filesystem Sync) ----
    def upsert_workspace_file(self, deal_id: str, file_path: str, content: str) -> Dict[str, Any]:
        now = _now_iso()
        if is_supabase_enabled():
            hdrs = {**_supabase_headers(), "Prefer": "resolution=merge-duplicates,return=representation"}
            payload = {"deal_id": deal_id, "file_path": file_path, "content": content, "updated_at": now}
            with httpx.Client(timeout=8.0, headers=hdrs) as c:
                r = c.post(_rest_url("workspace_files"), params={"on_conflict": "deal_id,file_path"}, json=payload)
                r.raise_for_status()
                return r.json()[0]

        conn = _get_sqlite()
        try:
            fid = str(uuid.uuid4())
            conn.execute(
                """INSERT INTO workspace_files (id, deal_id, file_path, content, updated_at)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(deal_id, file_path) DO UPDATE SET content=excluded.content, updated_at=excluded.updated_at""",
                (fid, deal_id, file_path, content, now),
            )
            conn.commit()
            return {"deal_id": deal_id, "file_path": file_path, "content": content, "updated_at": now}
        finally:
            conn.close()

    def get_workspace_files(self, deal_id: str) -> List[Dict[str, Any]]:
        if is_supabase_enabled():
            with httpx.Client(timeout=8.0, headers=_supabase_headers()) as c:
                r = c.get(_rest_url("workspace_files"), params={"deal_id": f"eq.{deal_id}", "order": "file_path.asc"})
                r.raise_for_status()
                return r.json()

        conn = _get_sqlite()
        try:
            rows = conn.execute(
                "SELECT * FROM workspace_files WHERE deal_id = ? ORDER BY file_path ASC", (deal_id,)
            ).fetchall()
            return [dict(r) for r in rows]
        finally:
            conn.close()

    # ---- Events & Chat ----
    def append_event(
        self, deal_id: str, entry_type: str, role: str, content: str, metadata: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        now = _now_iso()
        meta = metadata or {}
        if is_supabase_enabled():
            with httpx.Client(timeout=8.0, headers=_supabase_headers()) as c:
                r = c.post(
                    _rest_url("deal_events"),
                    json={
                        "deal_id": deal_id,
                        "entry_type": entry_type,
                        "role": role,
                        "content": content,
                        "metadata": meta,
                        "created_at": now,
                    },
                )
                r.raise_for_status()
                return r.json()[0]

        conn = _get_sqlite()
        try:
            cur = conn.execute(
                """INSERT INTO deal_events (deal_id, entry_type, role, content, metadata, created_at)
                VALUES (?, ?, ?, ?, ?, ?)""",
                (deal_id, entry_type, role, content, json.dumps(meta), now),
            )
            conn.commit()
            return {
                "id": cur.lastrowid,
                "deal_id": deal_id,
                "entry_type": entry_type,
                "role": role,
                "content": content,
                "metadata": meta,
                "created_at": now,
            }
        finally:
            conn.close()

    def get_events(self, deal_id: str) -> List[Dict[str, Any]]:
        if is_supabase_enabled():
            with httpx.Client(timeout=8.0, headers=_supabase_headers()) as c:
                r = c.get(_rest_url("deal_events"), params={"deal_id": f"eq.{deal_id}", "order": "id.asc"})
                r.raise_for_status()
                return r.json()

        conn = _get_sqlite()
        try:
            rows = conn.execute(
                "SELECT * FROM deal_events WHERE deal_id = ? ORDER BY id ASC", (deal_id,)
            ).fetchall()
            out = []
            for r in rows:
                d = dict(r)
                d["metadata"] = json.loads(d["metadata"] or "{}")
                out.append(d)
            return out
        finally:
            conn.close()

    def clear_trace_events(self, deal_id: str) -> None:
        if is_supabase_enabled():
            with httpx.Client(timeout=8.0, headers=_supabase_headers()) as c:
                c.delete(_rest_url("deal_events"), params={"deal_id": f"eq.{deal_id}", "entry_type": "eq.trace"})
            return

        conn = _get_sqlite()
        try:
            conn.execute("DELETE FROM deal_events WHERE deal_id = ? AND entry_type = 'trace'", (deal_id,))
            conn.commit()
        finally:
            conn.close()

    # ---- Helpers ----
    @staticmethod
    def _row_to_service(r: sqlite3.Row) -> Dict[str, Any]:
        return {
            "id": r["id"],
            "name": r["name"],
            "category": r["category"],
            "base_hours": int(r["base_hours"]),
            "hourly_cost": float(r["hourly_cost"]),
            "hourly_bill_rate": float(r["hourly_bill_rate"]),
            "min_weeks": int(r["min_weeks"]),
            "requires_compliance": json.loads(r["requires_compliance"]),
            "prerequisites": json.loads(r["prerequisites"]),
            "exclusions": json.loads(r["exclusions"]),
            "deliverables": json.loads(r["deliverables"]),
            "active": bool(r["active"]),
            "updated_at": r["updated_at"],
        }

    @staticmethod
    def _row_to_deal(r: sqlite3.Row) -> Dict[str, Any]:
        return {
            "id": r["id"],
            "title": r["title"],
            "prospect_name": r["prospect_name"],
            "prospect_url": r["prospect_url"],
            "discovery_notes": r["discovery_notes"],
            "target_budget": r["target_budget"],
            "target_weeks": r["target_weeks"],
            "requested_discount_pct": float(r["requested_discount_pct"]),
            "autonomy_mode": r["autonomy_mode"],
            "status": r["status"],
            "approval_reasons": json.loads(r["approval_reasons"] or "[]"),
            "crawl_report": json.loads(r["crawl_report"] or "{}"),
            "scope_analysis": json.loads(r["scope_analysis"] or "{}"),
            "calculated_economics": json.loads(r["calculated_economics"] or "{}"),
            "plan_steps": json.loads(r["plan_steps"] or "[]"),
            "thread_id": r["thread_id"],
            "created_at": r["created_at"],
            "updated_at": r["updated_at"],
        }


repo = DealDeskRepository()
