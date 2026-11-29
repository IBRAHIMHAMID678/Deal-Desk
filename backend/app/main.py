from __future__ import annotations

import asyncio
import logging
import sys
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sse_starlette.sse import EventSourceResponse

from app.agent.harness import (
    parse_deal_from_chat,
    stream_conversational_start,
    stream_deal_chat,
    stream_resolve_approval,
    stream_run_deal,
    stream_smart_deal_start,
)
from app.config import settings
from app.db.repository import is_supabase_enabled, repo
from app.tools.exporter import generate_csv_bytes, generate_docx_bytes, generate_pdf_bytes

if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")

app = FastAPI(title="DealDesk Deep Agent API", version="1.0.0")

origins = [o.strip() for o in settings.ALLOWED_ORIGINS.split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class CreateDealRequest(BaseModel):
    title: str = Field(..., min_length=2, max_length=160)
    prospect_name: str = Field(..., min_length=1, max_length=120)
    prospect_url: str = Field(..., min_length=3, max_length=400)
    discovery_notes: str = Field(..., min_length=5, max_length=8000)
    target_budget: Optional[float] = Field(default=None, ge=0)
    target_weeks: Optional[int] = Field(default=None, ge=1, le=104)
    requested_discount_pct: float = Field(default=0.0, ge=0, le=100)
    autonomy_mode: str = Field(default="ask_for_approval", pattern="^(ask_for_approval|auto)$")


class ResolveRequest(BaseModel):
    action: str = Field(..., pattern="^(approve_override|trim_to_budget|request_clarification|reject_deal)$")
    note: str = Field(default="", max_length=1500)


class ChatStartRequest(BaseModel):
    message: str = Field(..., min_length=3, max_length=8000)
    autonomy_mode: str = Field(default="ask_for_approval", pattern="^(ask_for_approval|auto)$")


class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=4000)


class ServiceUpsertRequest(BaseModel):
    id: str = Field(..., min_length=2, max_length=80)
    name: str = Field(..., min_length=2, max_length=160)
    category: str = Field(..., min_length=2, max_length=80)
    base_hours: int = Field(..., ge=1, le=2000)
    hourly_cost: float = Field(..., ge=0, le=2000)
    hourly_bill_rate: float = Field(..., ge=1, le=5000)
    min_weeks: int = Field(default=1, ge=1, le=52)
    requires_compliance: List[str] = Field(default_factory=list)
    prerequisites: List[str] = Field(default_factory=list)
    exclusions: List[str] = Field(default_factory=list)
    deliverables: List[str] = Field(default_factory=list)
    active: bool = True


class GuardrailUpdateRequest(BaseModel):
    name: Optional[str] = None
    min_gross_margin_pct: Optional[float] = Field(default=None, ge=0, le=95)
    max_auto_discount_pct: Optional[float] = Field(default=None, ge=0, le=100)
    require_approval_on_custom_gap: Optional[bool] = None
    require_approval_on_blocked_site: Optional[bool] = None
    require_approval_on_compliance: Optional[bool] = None
    require_approval_on_timeline_risk: Optional[bool] = None


@app.get("/api/health")
def health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "persistence": "supabase" if is_supabase_enabled() else "sqlite_local",
        "orchestrator_model": settings.GROQ_ORCHESTRATOR_MODEL,
        "subagent_model": settings.GROQ_SUBAGENT_MODEL,
        "groq_configured": bool(settings.GROQ_API_KEY),
    }


@app.get("/api/deals")
def list_deals() -> List[Dict[str, Any]]:
    return repo.list_deals()


@app.post("/api/deals")
def create_deal(body: CreateDealRequest) -> Dict[str, Any]:
    return repo.create_deal(body.model_dump())


@app.get("/api/deals/{deal_id}")
def get_deal_detail(deal_id: str) -> Dict[str, Any]:
    deal = repo.get_deal(deal_id)
    if not deal:
        raise HTTPException(status_code=404, detail="Deal not found")
    return {
        "deal": deal,
        "files": repo.get_workspace_files(deal_id),
        "events": repo.get_events(deal_id),
    }


@app.delete("/api/deals/{deal_id}")
def delete_deal(deal_id: str) -> Dict[str, str]:
    deal = repo.get_deal(deal_id)
    if not deal:
        raise HTTPException(status_code=404, detail="Deal not found")
    repo.delete_deal(deal_id)
    return {"status": "deleted"}


@app.post("/api/deals/{deal_id}/run")
async def run_deal_stream(deal_id: str):
    if not repo.get_deal(deal_id):
        raise HTTPException(status_code=404, detail="Deal not found")
    return EventSourceResponse(stream_run_deal(deal_id))


@app.post("/api/deals/{deal_id}/resolve")
async def resolve_deal_stream(deal_id: str, body: ResolveRequest):
    if not repo.get_deal(deal_id):
        raise HTTPException(status_code=404, detail="Deal not found")
    return EventSourceResponse(stream_resolve_approval(deal_id, body.action, body.note))


@app.post("/api/chat/start")
async def start_deal_from_chat(body: ChatStartRequest):
    """Single-chatbox entry point: handles pure conversational questions, quotes, or direct URLs."""
    parsed = parse_deal_from_chat(body.message, body.autonomy_mode)
    has_url = parsed.pop("has_url", False)
    if not has_url:
        deal = repo.create_deal({
            "title": f"Consultation: {body.message[:45].strip()}",
            "prospect_name": "Prospect Lead",
            "prospect_url": "",
            "discovery_notes": body.message.strip(),
            "target_budget": None,
            "target_weeks": None,
            "requested_discount_pct": 0.0,
            "autonomy_mode": body.autonomy_mode,
            "status": "conversation",
        })
        return EventSourceResponse(stream_conversational_start(deal["id"], body.message))

    deal = repo.create_deal(parsed)
    return EventSourceResponse(stream_smart_deal_start(deal["id"], body.message))


@app.post("/api/deals/{deal_id}/chat")
async def chat_deal_stream(deal_id: str, body: ChatRequest):
    if not repo.get_deal(deal_id):
        raise HTTPException(status_code=404, detail="Deal not found")
    return EventSourceResponse(stream_deal_chat(deal_id, body.message))


@app.get("/api/deals/{deal_id}/export/{fmt}")
def export_deal_file(deal_id: str, fmt: str):
    deal = repo.get_deal(deal_id)
    if not deal:
        raise HTTPException(status_code=404, detail="Deal not found")
    files = repo.get_workspace_files(deal_id)
    slug = "".join(c if c.isalnum() or c in "-_" else "_" for c in deal["prospect_name"]) or "deal"

    fmt_low = fmt.lower()
    if fmt_low == "pdf":
        data = generate_pdf_bytes(deal, files)
        return Response(
            content=data,
            media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="{slug}_Proposal.pdf"'},
        )
    if fmt_low == "docx":
        data = generate_docx_bytes(deal, files)
        return Response(
            content=data,
            media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            headers={"Content-Disposition": f'attachment; filename="{slug}_Proposal.docx"'},
        )
    if fmt_low == "csv":
        data = generate_csv_bytes(deal)
        return Response(
            content=data,
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="{slug}_Pricing.csv"'},
        )
    raise HTTPException(status_code=400, detail="Unsupported export format. Use pdf, docx, or csv.")


@app.get("/api/catalog")
def get_catalog_and_rules() -> Dict[str, Any]:
    return {
        "services": repo.list_catalog(active_only=False),
        "rules": repo.get_rules(),
    }


@app.post("/api/catalog/services")
def upsert_service(body: ServiceUpsertRequest) -> Dict[str, Any]:
    return repo.upsert_service(body.model_dump())


@app.delete("/api/catalog/services/{service_id}")
def delete_service(service_id: str) -> Dict[str, str]:
    repo.delete_service(service_id)
    return {"status": "deleted"}


@app.patch("/api/catalog/rules")
def update_guardrail_rules(body: GuardrailUpdateRequest) -> Dict[str, Any]:
    updates = {k: v for k, v in body.model_dump().items() if v is not None}
    return repo.update_rules(updates)
