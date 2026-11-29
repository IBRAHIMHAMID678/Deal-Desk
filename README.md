# DealDesk — LangGraph Deep Agent Harness

An autonomous B2B Deal Scoping & Margin Protection Deep Agent built with **Next.js (Tailwind)**, **FastAPI**, **LangGraph (`deepagents`)**, **Groq**, and **Supabase**.

## What It Does
Drop a prospect's live website URL and messy discovery notes into a single chatbox:
1. **Live Prospect Research (`CompiledSubAgent`):** Crawls up to 4 high-signal pages using Chrome TLS impersonation (`curl_cffi`) with a `r.jina.ai` fallback and explicit blocked-site reporting (zero hallucinated facts).
2. **Closed Catalog Mapping:** Maps requests strictly against editable service modules in Supabase (`service_catalog`). Excluded or unsupported requests (e.g., undocumented legacy desktop apps) are isolated into `custom_unpriced_gaps`.
3. **Deterministic Economics & Guardrails:** Python calculates effort hours, internal costs, 25% rush fees, discounts, and gross margin %. Policy violations (`MARGIN_BELOW_FLOOR`, `DISCOUNT_EXCEEDS_AUTO`, `OVER_CLIENT_BUDGET`, `TIMELINE_INFEASIBLE`, `CUSTOM_UNPRICED_SCOPE`, `COMPLIANCE_REVIEW_REQUIRED`) trigger a real LangGraph `HumanInTheLoopMiddleware` pause (`Ask for Approval`).
4. **Real Deliverables:** Generates downloadable **PDF Proposal**, **DOCX Word Document**, and **CSV Pricing Breakdown** files directly in the chat.

## Architecture
- `backend/` — FastAPI + LangGraph `deepagents` harness (`openai/gpt-oss-120b` orchestrator + `qwen/qwen3.8-27b` web research subagent), SSE streaming, PDF/DOCX/CSV exporters, and Supabase/SQLite repository.
- `frontend/` — Next.js App Router + Tailwind CSS styled in Z360's light sky-blue design system.
- `supabase_schema.sql` — PostgreSQL tables, RLS policies, and editable catalog/guardrail seed data.

## Local Setup

### 1. Supabase (Optional for Local, Required for Cloud)
Run `supabase_schema.sql` in your Supabase SQL Editor. (Without cloud env vars, the backend automatically uses a schema-identical local SQLite fallback.)

### 2. Backend
```bash
cd backend
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
copy .env.example .env   # Add GROQ_API_KEY (and optional SUPABASE_URL / SUPABASE_KEY)
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

### 3. Frontend
```bash
cd frontend
npm install
npm run dev
```
Open `http://localhost:3000`.
