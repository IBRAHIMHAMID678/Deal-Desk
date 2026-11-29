from __future__ import annotations

from typing import Any, Dict, List, Optional

from app.db.repository import repo


def calculate_deal_economics(
    selected_service_ids: List[str],
    requested_discount_pct: float = 0.0,
    target_weeks: Optional[int] = None,
    target_budget: Optional[float] = None,
) -> Dict[str, Any]:
    """
    Deterministic pricing & margin calculator backed by Supabase/SQLite service_catalog.
    Zero LLM arithmetic: unknown service IDs are rejected explicitly.
    """
    catalog = {s["id"]: s for s in repo.list_catalog(active_only=True)}
    line_items: List[Dict[str, Any]] = []
    invalid_ids: List[str] = []
    seen = set()

    for sid in selected_service_ids:
        if sid in seen:
            continue
        seen.add(sid)
        svc = catalog.get(sid)
        if not svc:
            invalid_ids.append(sid)
            continue
        hours = int(svc["base_hours"])
        cost = round(hours * float(svc["hourly_cost"]), 2)
        price = round(hours * float(svc["hourly_bill_rate"]), 2)
        line_items.append(
            {
                "service_id": svc["id"],
                "name": svc["name"],
                "category": svc["category"],
                "hours": hours,
                "hourly_cost": float(svc["hourly_cost"]),
                "hourly_bill_rate": float(svc["hourly_bill_rate"]),
                "min_weeks": int(svc["min_weeks"]),
                "requires_compliance": svc["requires_compliance"],
                "exclusions": svc["exclusions"],
                "deliverables": svc["deliverables"],
                "internal_cost": cost,
                "subtotal_price": price,
            }
        )

    total_hours = sum(i["hours"] for i in line_items)
    total_cost = round(sum(i["internal_cost"] for i in line_items), 2)
    subtotal_price = round(sum(i["subtotal_price"] for i in line_items), 2)

    # Minimum feasible timeline: max single module duration + 1 week coordination if >2 modules
    base_min_weeks = max((i["min_weeks"] for i in line_items), default=1)
    min_required_weeks = base_min_weeks + (1 if len(line_items) >= 3 else 0)

    timeline_risk = False
    rush_fee_pct = 0.0
    if target_weeks is not None and line_items and target_weeks < min_required_weeks:
        timeline_risk = True
        rush_fee_pct = 25.0

    rush_fee_amount = round(subtotal_price * (rush_fee_pct / 100.0), 2)
    pre_discount_price = round(subtotal_price + rush_fee_amount, 2)

    discount_pct = max(0.0, min(100.0, float(requested_discount_pct or 0.0)))
    discount_amount = round(pre_discount_price * (discount_pct / 100.0), 2)
    final_price = round(pre_discount_price - discount_amount, 2)

    gross_profit = round(final_price - total_cost, 2)
    gross_margin_pct = round((gross_profit / final_price) * 100.0, 2) if final_price > 0 else 0.0
    budget_gap = round(final_price - float(target_budget), 2) if target_budget is not None else None

    return {
        "line_items": line_items,
        "invalid_service_ids": invalid_ids,
        "total_hours": total_hours,
        "total_internal_cost": total_cost,
        "subtotal_price": subtotal_price,
        "min_required_weeks": min_required_weeks,
        "target_weeks": target_weeks,
        "timeline_risk": timeline_risk,
        "rush_fee_pct": rush_fee_pct,
        "rush_fee_amount": rush_fee_amount,
        "discount_pct": discount_pct,
        "discount_amount": discount_amount,
        "final_price": final_price,
        "gross_profit": gross_profit,
        "gross_margin_pct": gross_margin_pct,
        "target_budget": target_budget,
        "budget_gap": budget_gap,
    }


def evaluate_guardrails(
    economics: Dict[str, Any],
    custom_unpriced_gaps: List[str],
    compliance_flags: List[str],
    crawl_status: str,
    missing_client_info: List[str],
) -> Dict[str, Any]:
    """
    Deterministic policy engine deciding Auto-Proceed vs Ask-for-Approval interrupt.
    Reads thresholds directly from guardrail_rules in DB.
    """
    rules = repo.get_rules()
    reasons: List[Dict[str, str]] = []

    margin = float(economics.get("gross_margin_pct", 0.0))
    min_margin = float(rules["min_gross_margin_pct"])
    if economics.get("line_items") and margin < min_margin:
        reasons.append(
            {
                "code": "MARGIN_BELOW_FLOOR",
                "severity": "high",
                "message": f"Projected gross margin ({margin:.1f}%) is below the {min_margin:.1f}% policy floor.",
            }
        )

    disc = float(economics.get("discount_pct", 0.0))
    max_disc = float(rules["max_auto_discount_pct"])
    if disc > max_disc:
        reasons.append(
            {
                "code": "DISCOUNT_EXCEEDS_AUTO",
                "severity": "high",
                "message": f"Requested discount ({disc:.1f}%) exceeds the {max_disc:.1f}% auto-approval limit.",
            }
        )

    budget_gap = economics.get("budget_gap")
    if budget_gap is not None and budget_gap > 0:
        reasons.append(
            {
                "code": "OVER_CLIENT_BUDGET",
                "severity": "high",
                "message": (
                    f"Scoped price (${economics['final_price']:,.0f}) exceeds client's target budget "
                    f"(${economics['target_budget']:,.0f}) by ${budget_gap:,.0f}."
                ),
            }
        )

    if rules["require_approval_on_timeline_risk"] and economics.get("timeline_risk"):
        reasons.append(
            {
                "code": "TIMELINE_INFEASIBLE",
                "severity": "high",
                "message": (
                    f"Requested {economics.get('target_weeks')}w timeline is shorter than the "
                    f"{economics.get('min_required_weeks')}w minimum delivery window (25% rush fee triggered)."
                ),
            }
        )

    if rules["require_approval_on_custom_gap"] and custom_unpriced_gaps:
        reasons.append(
            {
                "code": "CUSTOM_UNPRICED_SCOPE",
                "severity": "high",
                "message": f"{len(custom_unpriced_gaps)} requested requirement(s) fall outside standard catalog and cannot be auto-priced.",
            }
        )

    if rules["require_approval_on_compliance"] and compliance_flags:
        selected_ids = {i["service_id"] for i in economics.get("line_items", [])}
        missing_hipaa = "HIPAA" in [c.upper() for c in compliance_flags] and "svc-hipaa-hardening" not in selected_ids
        extra = " (HIPAA hardening package not yet included)" if missing_hipaa else ""
        reasons.append(
            {
                "code": "COMPLIANCE_REVIEW_REQUIRED",
                "severity": "medium" if not missing_hipaa else "high",
                "message": f"Regulated compliance detected ({', '.join(compliance_flags)}){extra}.",
            }
        )

    if rules["require_approval_on_blocked_site"] and crawl_status in ("blocked", "error"):
        reasons.append(
            {
                "code": "SITE_UNVERIFIED",
                "severity": "medium",
                "message": f"Prospect website returned '{crawl_status}'; site intel could not be verified automatically.",
            }
        )

    if missing_client_info and not reasons:
        reasons.append(
            {
                "code": "MISSING_DISCOVERY_INFO",
                "severity": "medium",
                "message": f"{len(missing_client_info)} critical technical detail(s) missing before committing to a fixed price.",
            }
        )

    if economics.get("invalid_service_ids"):
        reasons.append(
            {
                "code": "INVALID_SERVICE_REFERENCE",
                "severity": "high",
                "message": f"Rejected non-catalog service IDs: {', '.join(economics['invalid_service_ids'])}.",
            }
        )

    requires_approval = len(reasons) > 0
    if any(r["code"] in ("OVER_CLIENT_BUDGET", "CUSTOM_UNPRICED_SCOPE", "TIMELINE_INFEASIBLE") for r in reasons):
        recommended = "trim_to_budget"
    elif missing_client_info or crawl_status in ("blocked", "error"):
        recommended = "request_clarification"
    else:
        recommended = "approve_override"

    return {
        "requires_approval": requires_approval,
        "reasons": reasons,
        "recommended_action": recommended if requires_approval else "auto_ready",
        "policy_snapshot": rules,
    }
