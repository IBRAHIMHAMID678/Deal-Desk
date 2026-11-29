# DealDesk Deep Agent — Build & Verification Checklist

Aligned with the Z360 Take-Home Evaluation Rubric:
- **Product judgment:** Specific, useful workflow scoped to real B2B scoping/pricing/guardrail pain.
- **Agent design:** Genuine LangGraph `deepagents` harness (planning, subagent context isolation, virtual workspace files, deterministic tools, HITL interrupts).
- **Full-stack execution:** Next.js + Tailwind/shadcn-styled UI + FastAPI/LangGraph + Supabase schema & persistence working seamlessly together.
- **Speed and clarity:** Fast Groq inference (`gpt-oss-120b` + `qwen3.8-27b` split TPM buckets), live streaming trace, easy to test on real websites.
- **Engineering ownership:** Explicit failure handling (blocked sites, missing info, margin floors), clean code, verified end-to-end.

---

## Phase 1: Project Setup & Clean Repo Structure
- [x] Inspect local environment (Python 3.11.9, Node v22.17.1) and existing scraper patterns.
- [x] Create isolated Python backend venv (`backend/.venv`) with LangGraph, `deepagents`, `langchain-groq`, FastAPI, `curl_cffi`, `bs4`.
- [x] Scaffold clean Next.js + TypeScript + Tailwind frontend (`frontend/`).
- **Done when:** Both `backend/.venv` and `frontend/node_modules` install cleanly with zero stray files.

## Phase 2: Supabase Schema, Guardrail Policies & Persistence Layer
- [x] Create `supabase_schema.sql` with `service_catalog`, `guardrail_rules`, `deals`, `workspace_files`, and `deal_events` + RLS policies.
- [x] Implement `backend/app/db/repository.py` supporting live Supabase PostgREST (`SUPABASE_URL` + `SUPABASE_KEY`) with automatic local SQLite schema parity fallback when cloud credentials are not yet set.
- [x] Seed realistic, editable service modules & guardrail rules in DB (zero hardcoded prices/rules in agent code) plus real-URL starter leads (`z360.biz`, `cal.com`, `simplepractice.com`) starting in `new` state.
- **Done when:** CRUD works on catalog, guardrail rules, deals, workspace files, and events, persisting across server restarts.

## Phase 3: Anti-Block Crawler & Deterministic Guardrail Tools
- [x] Build `backend/app/tools/crawler.py`:
  - Parallel fetch of up to 4 high-signal pages (`/`, `/services`, `/pricing`, `/platform`, `/about`).
  - Chrome TLS impersonation via sync-threaded `curl_cffi` -> `r.jina.ai` fallback for JS-only/403 pages -> explicit `blocked` / `error` status (never fabricates site data).
  - Clean HTML-to-Markdown table & heading extractor stripping boilerplate/scripts/nav.
- [x] Build `backend/app/tools/pricing.py`:
  - `calculate_deal_economics()` performing deterministic hours, cost, rush multiplier, discount, price, and gross margin math (zero LLM arithmetic; rejects unknown `service_id`s).
  - `evaluate_guardrails()` checking margin floor, max auto-discount, budget gap, timeline feasibility, custom unpriced gaps, compliance flags, missing discovery info, and blocked site status.
- **Done when:** Unit tests pass for real live URL crawling, blocked-URL graceful reporting, deterministic math, and all guardrail triggers.

## Phase 4: LangGraph `deepagents` Harness & Streaming FastAPI Backend
- [x] Build `backend/app/agent/harness.py` using `deepagents` (`create_deep_agent`) + Groq (`openai/gpt-oss-120b` orchestrator + `qwen/qwen3.8-27b` `CompiledSubAgent`) + LangGraph `InMemorySaver`:
  - `prospect-researcher` `CompiledSubAgent`: crawls real site, enforces exact crawled-URL citation allowlist in `01_prospect_intel.md`.
  - Orchestrator executes `score_and_price_deal`, generates `02_scope_and_gaps.json`, `03_pricing_and_margin.json`, `04_risk_register.md`, and gates finalization via `auto_finalize_deal` vs. `HumanInTheLoopMiddleware`-paused `request_human_approval`.
  - Supports human resolution (`trim_to_budget`, `request_clarification`, `approve_override`) with full DB context recovery and interactive follow-up chat revisions.
- [x] Expose clean REST + SSE streaming endpoints in `backend/app/main.py`.
- **Done when:** Running a real URL end-to-end streams live progress, persists workspace files & events, pauses on rule violations, and resumes cleanly.

## Phase 5: Z360-Themed Next.js + shadcn/ui Frontend
- [x] Apply Z360's authentic visual design tokens (`#1facd3` accent, `#0b3a4a` deep navy, `#f3fcff` sky cards, `#12181c` ink, `#e9eef0` borders, crisp light theme).
- [x] Build 3-pane DealDesk workspace:
  - Left: Deal queue + status badges + "New Deal" dialog (real URL + discovery notes + clean validation error formatting) + editable "Catalog & Rules" modal.
  - Center: Context-aware Approval Gate banner + Tabbed Deal Packet (`Scope & Gaps`, `Pricing & Margin`, `Company Intel`, `Deliverables`).
  - Right: Live Agent Plan Checklist, Harness Trace, and auto-scrolling Interactive Deal Chat.
- **Done when:** `npm run build` and TypeScript checks pass with zero errors and no generic dark/neon AI slop.

## Phase 6: Automated Tests, Live `/browser` Multi-Site QA & Brutal Critique
- [x] Run backend `pytest` suite covering tools, guardrails, and live API/harness endpoints (`8 passed`).
- [x] Start backend (`uvicorn`) + frontend (`next start`) locally and test live in Chrome via `/browser` across 3 real websites (`z360.biz`, `simplepractice.com`, `supabase.com`).
- [x] Fix all QA findings (HITL resume context/status guard, uncrawled URL citation allowlist, exclusion/proposal price consistency, clean API error parsing, accessible form labels, tab reset, chat scroll clipping) and re-verify.
