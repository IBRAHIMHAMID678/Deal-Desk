export type DealStatus =
  | "new"
  | "running"
  | "awaiting_approval"
  | "needs_clarification"
  | "conversation"
  | "ready"
  | "approved"
  | "rejected";

export interface GuardrailReason {
  code: string;
  severity: "high" | "medium" | "low";
  message: string;
}

export interface LineItem {
  service_id: string;
  name: string;
  category: string;
  hours: number;
  hourly_cost: number;
  hourly_bill_rate: number;
  min_weeks: number;
  requires_compliance: string[];
  exclusions: string[];
  deliverables: string[];
  internal_cost: number;
  subtotal_price: number;
}

export interface CalculatedEconomics {
  line_items?: LineItem[];
  invalid_service_ids?: string[];
  total_hours?: number;
  total_internal_cost?: number;
  subtotal_price?: number;
  min_required_weeks?: number;
  target_weeks?: number | null;
  timeline_risk?: boolean;
  rush_fee_pct?: number;
  rush_fee_amount?: number;
  discount_pct?: number;
  discount_amount?: number;
  final_price?: number;
  gross_profit?: number;
  gross_margin_pct?: number;
  target_budget?: number | null;
  budget_gap?: number | null;
}

export interface ScopeAnalysis {
  selected_service_ids?: string[];
  invalid_service_ids?: string[];
  custom_unpriced_gaps?: string[];
  compliance_flags?: string[];
  missing_client_info?: string[];
  risks?: string[];
  reviewer_summary?: string;
  recommended_action?: string;
  proposed_trimmed_service_ids?: string[];
  clarification_questions?: string[];
}

export interface CrawledPage {
  url: string;
  status: string;
  method: string;
  http_status: number;
  title: string;
  meta_description: string;
  text: string;
  error?: string | null;
}

export interface CrawlReport {
  base_url?: string;
  overall_status?: "ok" | "blocked" | "error";
  pages_fetched?: number;
  pages_blocked?: number;
  pages?: CrawledPage[];
  error?: string;
}

export interface PlanStep {
  content: string;
  status: "pending" | "in_progress" | "completed";
}

export interface Deal {
  id: string;
  title: string;
  prospect_name: string;
  prospect_url: string;
  discovery_notes: string;
  target_budget: number | null;
  target_weeks: number | null;
  requested_discount_pct: number;
  autonomy_mode: "ask_for_approval" | "auto";
  status: DealStatus;
  approval_reasons: GuardrailReason[];
  crawl_report: CrawlReport;
  scope_analysis: ScopeAnalysis;
  calculated_economics: CalculatedEconomics;
  plan_steps: PlanStep[];
  thread_id?: string;
  created_at: string;
  updated_at: string;
}

export interface WorkspaceFile {
  id?: string;
  deal_id: string;
  file_path: string;
  content: string;
  updated_at: string;
}

export interface DealEvent {
  id: number;
  deal_id: string;
  entry_type: "trace" | "chat" | "approval" | "system";
  role: string;
  content: string;
  metadata?: Record<string, unknown>;
  created_at: string;
}

export interface ServiceItem {
  id: string;
  name: string;
  category: string;
  base_hours: number;
  hourly_cost: number;
  hourly_bill_rate: number;
  min_weeks: number;
  requires_compliance: string[];
  prerequisites: string[];
  exclusions: string[];
  deliverables: string[];
  active: boolean;
}

export interface GuardrailRules {
  id: string;
  name: string;
  min_gross_margin_pct: number;
  max_auto_discount_pct: number;
  require_approval_on_custom_gap: boolean;
  require_approval_on_blocked_site: boolean;
  require_approval_on_compliance: boolean;
  require_approval_on_timeline_risk: boolean;
}
