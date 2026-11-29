# DealDesk — Deep Agent Harness

> Autonomous B2B Deal Scoping, Live Web Research & Margin Protection Deep Agent.

[![Frontend Live](https://img.shields.io/badge/Frontend-deal--desk--ui.vercel.app-1facd3?style=flat&logo=vercel)](https://deal-desk-ui.vercel.app)
[![Backend Live](https://img.shields.io/badge/Backend-FastAPI%20Live-0b3a4a?style=flat&logo=fastapi)](https://deal-desk-eight-rose.vercel.app/api/health)
[![LangGraph](https://img.shields.io/badge/LangGraph-deepagents-blueviolet?style=flat)](https://github.com/langchain-ai/deepagents)
[![Supabase](https://img.shields.io/badge/Database-Supabase%20PostgreSQL-3ecf8e?style=flat&logo=supabase)](https://supabase.com)

---

## Live Deployments

* **Web App (Next.js 16)**: [https://deal-desk-ui.vercel.app](https://deal-desk-ui.vercel.app)
* **API & Interactive Docs (FastAPI)**: [https://deal-desk-eight-rose.vercel.app/docs](https://deal-desk-eight-rose.vercel.app/docs)

---

## How It Works

Paste any prospect's live website URL and rough discovery notes into the chat:

```
Cal.com wants an AI Voice Receptionist + CRM sync. 
They need it in 2 weeks and requested a 22% discount.
```

1. **Live Prospect Intelligence**: The `prospect-researcher` subagent crawls the live website (using TLS fingerprint impersonation with fallback) to extract verified company context.
2. **Catalog Scope Mapping**: Maps requested items strictly against approved service modules in Supabase. Unsupported or legacy asks (e.g. undocumented desktop EHRs) are isolated into custom unpriced gaps.
3. **Deterministic Math & Guardrail Defense**: 
   - Python computes hours, internal costs, rush fees, and margins deterministically (zero LLM math).
   - If margin drops below floor (35%), discount exceeds limit (10%), or delivery timeline is infeasible, the harness halts at an approval gate (**Human-In-The-Loop**).
   - Defends against prompt injections or fake discount requests found in client notes.
4. **Instant Downloadable Deliverables**: Produces real **PDF Proposal**, **Word (.docx)**, and **CSV Pricing Breakdown** downloads on the fly.

---

## Core Evaluation Alignment

### 1. Product Judgment (Specific, Useful, Scoped Real-World Workflow)
* **The Real Problem**: Technical agencies and software consultants lose 4–8 hours per client manually researching prospects, calculating developer hours across spreadsheets, and drafting quotes. Sales reps frequently underquote or accept steep discounts that destroy agency margins.
* **The Solution**: DealDesk replaces this fragmented, risky process with a focused workflow:
  - Takes raw prospect inputs (a URL, rough notes, or conversational questions).
  - Verifies company technical stack and legitimacy through live website crawling.
  - Automatically maps requests to structured agency catalog modules ($75–$110/hr).
  - Enforces deterministic margin protection (25% gross margin floor, 15% discount limit).
  - Provides instant, executive-ready PDF, Word (DOCX), and CSV export deliverables on demand.

### 2. Agent Design (Domain Context, Custom Tools, Beyond Generic Chat)
* **Domain Context**: Embedded agency service catalog (8 standardized modules with hours, bill rates, costs, deliverables, and prerequisites) and strict business guardrails stored in Supabase PostgreSQL.
* **Custom Tool Harness**:
  - `prospect-researcher` Subagent: Dedicated worker with TLS browser impersonation (`curl_cffi` + `BeautifulSoup`) to extract real-world prospect context without getting blocked.
  - `calculate_deal_economics`: Deterministic Python execution engine (zero LLM math hallucinations) calculating blended bill rates, developer costs, discount limits, and gross margins.
  - `check_guardrail_violations`: Automated policy check enforcing margin floors, maximum discounts, and delivery timeline feasibility.
  - Multi-Format Document Exporters: Generates formatted, client-ready ReportLab PDFs, python-docx Word proposals, and CSV models.
* **Workflow Behavior Beyond Generic Chat**:
  - **Multi-Agent Delegation**: Orchestrator dynamically plans, spawns subagents, gathers intelligence, and executes deterministic tools.
  - **Human-in-the-Loop (HITL) Gate**: When policies are breached (e.g. margin below 25% or discount > 15%), the agent pauses execution in an `awaiting_approval` state, presenting specific override options (*Trim Scope to Fit*, *Ask Clarification*, or *Approve Override*).
  - **Conversational Qualification & Reasoned Refusal**: Rejects invalid, empty, or non-commercial URLs with clear rationale; asks clarifying scoping questions when requirements are ambiguous rather than hallucinating pricing.

---

```mermaid
flowchart LR
    A[Single Chatbox UI] -->|SSE Stream| B[FastAPI Backend]
    B --> C[LangGraph Orchestrator<br/>openai/gpt-oss-120b]
    C -->|Delegate| D[Research Subagent<br/>qwen/qwen3.8-27b]
    D -->|Real Crawl| E[Target Website]
    C -->|Deterministic Math| F[Python Economics Tool]
    F -->|Policy Checks| G{Guardrail Gate}
    G -->|Pass| H[Auto Finalize Deal]
    G -->|Violations| I[Human-In-The-Loop Pause]
    C --> J[(Supabase PostgreSQL)]
    H & I --> K[PDF / DOCX / CSV Exporters]
```

---

## Tech Stack

* **Frontend**: Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS, Lucide Icons.
* **Agent Engine**: LangGraph, `deepagents`, Groq (`openai/gpt-oss-120b` + `qwen/qwen3.8-27b`).
* **Backend**: Python 3.12, FastAPI, SSE Starlette, ReportLab, python-docx.
* **Storage**: Supabase (PostgreSQL with PostgREST), local SQLite parity fallback.
* **Hosting**: Vercel Serverless (Frontend + Backend).

---

## Quickstart (Run Locally)

### 1. Backend
```bash
cd backend
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
copy .env.example .env
uvicorn app.main:app --port 8000 --reload
```

### 2. Frontend
```bash
cd frontend
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.
