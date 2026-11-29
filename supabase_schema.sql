-- ============================================================================
-- DealDesk Deep Agent - Supabase PostgreSQL Schema
-- Run this in Supabase Dashboard -> SQL Editor -> New Query
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Service Catalog (Domain knowledge + unit economics; fully editable via UI/API)
CREATE TABLE IF NOT EXISTS public.service_catalog (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    base_hours INTEGER NOT NULL CHECK (base_hours > 0),
    hourly_cost NUMERIC(10, 2) NOT NULL CHECK (hourly_cost >= 0),
    hourly_bill_rate NUMERIC(10, 2) NOT NULL CHECK (hourly_bill_rate > 0),
    min_weeks INTEGER NOT NULL DEFAULT 1 CHECK (min_weeks >= 1),
    requires_compliance TEXT[] NOT NULL DEFAULT '{}',
    prerequisites TEXT[] NOT NULL DEFAULT '{}',
    exclusions TEXT[] NOT NULL DEFAULT '{}',
    deliverables TEXT[] NOT NULL DEFAULT '{}',
    active BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Guardrail Rules (Configurable business policies that drive Ask for Approval interrupts)
CREATE TABLE IF NOT EXISTS public.guardrail_rules (
    id TEXT PRIMARY KEY DEFAULT 'default',
    name TEXT NOT NULL DEFAULT 'Studio Deal Desk Policy',
    min_gross_margin_pct NUMERIC(5, 2) NOT NULL DEFAULT 35.00,
    max_auto_discount_pct NUMERIC(5, 2) NOT NULL DEFAULT 10.00,
    require_approval_on_custom_gap BOOLEAN NOT NULL DEFAULT TRUE,
    require_approval_on_blocked_site BOOLEAN NOT NULL DEFAULT TRUE,
    require_approval_on_compliance BOOLEAN NOT NULL DEFAULT TRUE,
    require_approval_on_timeline_risk BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Deals (Persistent pipeline records + structured outputs + HITL pause state)
CREATE TABLE IF NOT EXISTS public.deals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title TEXT NOT NULL,
    prospect_name TEXT NOT NULL,
    prospect_url TEXT NOT NULL,
    discovery_notes TEXT NOT NULL,
    target_budget NUMERIC(12, 2),
    target_weeks INTEGER,
    requested_discount_pct NUMERIC(5, 2) NOT NULL DEFAULT 0,
    autonomy_mode TEXT NOT NULL DEFAULT 'ask_for_approval' CHECK (autonomy_mode IN ('ask_for_approval', 'auto')),
    status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'running', 'awaiting_approval', 'needs_clarification', 'ready', 'approved', 'rejected')),
    approval_reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
    crawl_report JSONB NOT NULL DEFAULT '{}'::jsonb,
    scope_analysis JSONB NOT NULL DEFAULT '{}'::jsonb,
    calculated_economics JSONB NOT NULL DEFAULT '{}'::jsonb,
    plan_steps JSONB NOT NULL DEFAULT '[]'::jsonb,
    thread_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Workspace Files (Virtual filesystem artifacts produced by the Deep Agent)
CREATE TABLE IF NOT EXISTS public.workspace_files (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    deal_id UUID NOT NULL REFERENCES public.deals(id) ON DELETE CASCADE,
    file_path TEXT NOT NULL,
    content TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (deal_id, file_path)
);

-- 5. Deal Runs & Messages (Execution trace, tool audit log, approval decisions, and chat)
CREATE TABLE IF NOT EXISTS public.deal_events (
    id BIGSERIAL PRIMARY KEY,
    deal_id UUID NOT NULL REFERENCES public.deals(id) ON DELETE CASCADE,
    entry_type TEXT NOT NULL CHECK (entry_type IN ('trace', 'chat', 'approval', 'system')),
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_deals_updated_at ON public.deals (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_workspace_files_deal ON public.workspace_files (deal_id, file_path);
CREATE INDEX IF NOT EXISTS idx_deal_events_deal ON public.deal_events (deal_id, id ASC);

-- Row Level Security & Grants
ALTER TABLE public.service_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guardrail_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deal_events ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated, service_role;

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['service_catalog', 'guardrail_rules', 'deals', 'workspace_files', 'deal_events']
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS "allow_all_%s" ON public.%I', tbl, tbl);
        EXECUTE format('CREATE POLICY "allow_all_%s" ON public.%I FOR ALL TO anon, authenticated, service_role USING (true) WITH CHECK (true)', tbl, tbl);
    END LOOP;
END $$;

-- ============================================================================
-- Seed Domain Knowledge (Editable in app; never hardcoded in agent prompts)
-- ============================================================================

INSERT INTO public.guardrail_rules (id, name, min_gross_margin_pct, max_auto_discount_pct, require_approval_on_custom_gap, require_approval_on_blocked_site, require_approval_on_compliance, require_approval_on_timeline_risk)
VALUES ('default', 'Studio Deal Desk Policy', 35.00, 10.00, TRUE, TRUE, TRUE, TRUE)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.service_catalog (id, name, category, base_hours, hourly_cost, hourly_bill_rate, min_weeks, requires_compliance, prerequisites, exclusions, deliverables)
VALUES
    ('svc-ai-chat-agent', 'Website & Inbox AI Support Agent', 'AI Agents', 24, 65.00, 165.00, 2, '{}',
     ARRAY['Approved FAQ or public website docs', 'Widget embed access'],
     ARRAY['Custom ERP write-back', 'Voice telephony'],
     ARRAY['Grounded RAG knowledge index', 'Embeddable chat widget', 'Human handoff rules']),
    ('svc-voice-receptionist', '24/7 AI Voice Receptionist & SMS Follow-Up', 'Voice & Comms', 36, 75.00, 180.00, 3, ARRAY['TCPA'],
     ARRAY['Business phone number or SIP trunk', 'Call routing rules'],
     ARRAY['Live EHR write-back without API', 'Outbound cold robocalling'],
     ARRAY['Voice call flow & fallback routing', 'Post-call SMS summary', 'Call transcript logging']),
    ('svc-crm-pipeline-sync', 'CRM Lead Qualification & Pipeline Automation', 'Operations', 20, 65.00, 160.00, 2, '{}',
     ARRAY['HubSpot, Pipedrive, or REST CRM API key', 'Lead stage definitions'],
     ARRAY['Legacy on-prem desktop CRM without API'],
     ARRAY['Webhook ingestion', 'Lead scoring rubric', 'Automated follow-up sequences']),
    ('svc-hipaa-hardening', 'HIPAA Compliance & BAA Infrastructure Package', 'Compliance', 28, 95.00, 220.00, 3, ARRAY['HIPAA'],
     ARRAY['Signed BAA scope', 'Designated clinic security contact'],
     ARRAY['Full SOC 2 Type II audit certification'],
     ARRAY['PHI redaction & encryption boundaries', 'Audit logging', 'Access control matrix']),
    ('svc-knowledge-rag', 'Private Knowledge Base & Policy Search Hub', 'AI Agents', 26, 70.00, 175.00, 2, '{}',
     ARRAY['Structured docs (PDF/Markdown/URLs)'],
     ARRAY['Unstructured scanned handwritten fax OCR'],
     ARRAY['Document ingestion pipeline', 'Citation-enforced Q&A', 'Content-gap tracker']),
    ('svc-custom-api-bridge', 'Custom API & Webhook Integration Bridge', 'Engineering', 40, 85.00, 195.00, 4, '{}',
     ARRAY['Vendor API documentation & sandbox credentials'],
     ARRAY['Reverse-engineering undocumented private desktop apps'],
     ARRAY['Typed middleware service', 'Retry & dead-letter queue', 'Integration test suite']),
    ('svc-booking-calendar', 'Calendar Scheduling & Reminder Workflow', 'Operations', 14, 60.00, 150.00, 1, '{}',
     ARRAY['Google Calendar, Cal.com, or Outlook access'],
     ARRAY['Custom multi-resource hospital OR scheduling'],
     ARRAY['Availability lookup tool', 'Booking confirmation & 24h reminders']),
    ('svc-analytics-insights', 'Executive Ops & Conversion Insights Dashboard', 'Analytics', 22, 70.00, 170.00, 2, '{}',
     ARRAY['Event tracking or CRM stage history'],
     ARRAY['Multi-year historical data warehouse migration'],
     ARRAY['Real-time conversion metrics', 'Weekly digest report'])
ON CONFLICT (id) DO NOTHING;
