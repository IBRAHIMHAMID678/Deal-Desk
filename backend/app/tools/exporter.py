from __future__ import annotations

import csv
import io
import re
import tempfile
from pathlib import Path
from typing import Any, Dict, List

from docx import Document
from docx.shared import Inches, Pt, RGBColor
from reportlab.lib import colors
from reportlab.lib.pagesizes import LETTER
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

EXPORT_ROOT = Path(tempfile.gettempdir()) / "dealdesk_exports"


def _safe_slug(name: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9_-]+", "_", (name or "deal").strip()).strip("_")
    return cleaned[:48] or "deal"


def _deal_export_dir(deal_id: str) -> Path:
    d = EXPORT_ROOT / deal_id
    d.mkdir(parents=True, exist_ok=True)
    return d


def generate_csv_bytes(deal: Dict[str, Any]) -> bytes:
    econ = deal.get("calculated_economics") or {}
    scope = deal.get("scope_analysis") or {}
    items: List[Dict[str, Any]] = econ.get("line_items") or []

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["DealDesk Pricing & Scope Breakdown", deal.get("prospect_name", ""), deal.get("prospect_url", "")])
    writer.writerow([])
    writer.writerow(
        [
            "Service ID",
            "Module Name",
            "Category",
            "Hours",
            "Hourly Cost ($)",
            "Bill Rate ($)",
            "Internal Cost ($)",
            "Subtotal Price ($)",
            "Min Weeks",
        ]
    )
    for item in items:
        writer.writerow(
            [
                item.get("service_id", ""),
                item.get("name", ""),
                item.get("category", ""),
                item.get("hours", 0),
                item.get("hourly_cost", 0),
                item.get("hourly_bill_rate", 0),
                item.get("internal_cost", 0),
                item.get("subtotal_price", 0),
                item.get("min_weeks", 1),
            ]
        )
    writer.writerow([])
    writer.writerow(["Summary Metric", "Value"])
    writer.writerow(["Total Hours", econ.get("total_hours", 0)])
    writer.writerow(["Total Internal Cost ($)", econ.get("total_internal_cost", 0)])
    writer.writerow(["Subtotal Price ($)", econ.get("subtotal_price", 0)])
    writer.writerow(["Rush Fee (%)", econ.get("rush_fee_pct", 0)])
    writer.writerow(["Rush Fee ($)", econ.get("rush_fee_amount", 0)])
    writer.writerow(["Discount (%)", econ.get("discount_pct", 0)])
    writer.writerow(["Discount ($)", econ.get("discount_amount", 0)])
    writer.writerow(["Final Quoted Price ($)", econ.get("final_price", 0)])
    writer.writerow(["Gross Profit ($)", econ.get("gross_profit", 0)])
    writer.writerow(["Gross Margin (%)", econ.get("gross_margin_pct", 0)])
    writer.writerow(["Min Delivery (Weeks)", econ.get("min_required_weeks", "")])
    writer.writerow(["Status", deal.get("status", "")])

    gaps = scope.get("custom_unpriced_gaps") or []
    if gaps:
        writer.writerow([])
        writer.writerow(["Custom / Unpriced Gaps (Excluded from Fixed Quote)"])
        for g in gaps:
            writer.writerow([g])

    return buf.getvalue().encode("utf-8-sig")


def generate_docx_bytes(deal: Dict[str, Any], files: List[Dict[str, Any]]) -> bytes:
    file_map = {f["file_path"]: f["content"] for f in files}
    econ = deal.get("calculated_economics") or {}
    scope = deal.get("scope_analysis") or {}
    items: List[Dict[str, Any]] = econ.get("line_items") or []

    doc = Document()
    for section in doc.sections:
        section.top_margin = Inches(1)
        section.bottom_margin = Inches(1)
        section.left_margin = Inches(1)
        section.right_margin = Inches(1)

    title = doc.add_heading(f"{deal.get('prospect_name', 'Client')} — Scoped Proposal", level=0)
    for run in title.runs:
        run.font.color.rgb = RGBColor(0x0F, 0x17, 0x2A)

    meta = doc.add_paragraph()
    meta.paragraph_format.space_after = Pt(12)
    meta.add_run("Website: ").bold = True
    meta.add_run(f"{deal.get('prospect_url', '')}   |   ")
    meta.add_run("Status: ").bold = True
    meta.add_run(f"{deal.get('status', '')}   |   ")
    meta.add_run("Quoted Total: ").bold = True
    meta.add_run(f"${econ.get('final_price', 0):,.2f}   |   ")
    meta.add_run("Gross Margin: ").bold = True
    meta.add_run(f"{econ.get('gross_margin_pct', 0):.1f}%")

    if file_map.get("01_prospect_intel.md"):
        h = doc.add_heading("1. Prospect Intelligence (Grounded Live Website)", level=1)
        h.paragraph_format.space_before = Pt(14)
        h.paragraph_format.space_after = Pt(6)
        for line in file_map["01_prospect_intel.md"].splitlines():
            clean = line.strip()
            if clean and not clean.startswith("#"):
                p = doc.add_paragraph(clean.lstrip("-* ").strip())
                p.paragraph_format.space_after = Pt(4)
                p.paragraph_format.line_spacing = 1.15

    if items:
        h = doc.add_heading("2. Scoped Services & Pricing Breakdown", level=1)
        h.paragraph_format.space_before = Pt(14)
        h.paragraph_format.space_after = Pt(6)
        tbl = doc.add_table(rows=1, cols=4)
        tbl.style = "Light Grid Accent 1"
        hdr = tbl.rows[0].cells
        hdr[0].text = "Module"
        hdr[1].text = "Hours"
        hdr[2].text = "Rate"
        hdr[3].text = "Subtotal"
        for it in items:
            row = tbl.add_row().cells
            row[0].text = f"{it.get('name', '')} ({it.get('service_id', '')})"
            row[1].text = f"{it.get('hours', 0)}h"
            row[2].text = f"${it.get('hourly_bill_rate', 0)}/h"
            row[3].text = f"${it.get('subtotal_price', 0):,.2f}"

        summary_p = doc.add_paragraph()
        summary_p.paragraph_format.space_before = Pt(10)
        summary_p.paragraph_format.space_after = Pt(10)
        summary_p.add_run(
            f"Total Hours: {econ.get('total_hours', 0)}h   |   "
            f"Min Timeline: {econ.get('min_required_weeks', 1)} weeks   |   "
            f"Rush Fee: ${econ.get('rush_fee_amount', 0):,.2f}   |   "
            f"Discount: -${econ.get('discount_amount', 0):,.2f}   |   "
            f"Final Quoted Price: ${econ.get('final_price', 0):,.2f}"
        ).bold = True

    gaps = scope.get("custom_unpriced_gaps") or []
    if gaps:
        h = doc.add_heading("3. Custom / Unpriced Scope Gaps (Excluded from Fixed Quote)", level=1)
        h.paragraph_format.space_before = Pt(14)
        h.paragraph_format.space_after = Pt(6)
        for g in gaps:
            p = doc.add_paragraph(g, style="List Bullet")
            p.paragraph_format.space_after = Pt(3)

    if file_map.get("05_client_proposal.md"):
        h = doc.add_heading("4. Executive Proposal", level=1)
        h.paragraph_format.space_before = Pt(14)
        h.paragraph_format.space_after = Pt(6)
        for line in file_map["05_client_proposal.md"].splitlines():
            clean = line.strip()
            if clean and not clean.startswith("#"):
                p = doc.add_paragraph(clean.lstrip("-* ").strip())
                p.paragraph_format.space_after = Pt(4)
                p.paragraph_format.line_spacing = 1.15

    if file_map.get("06_followup_email.md"):
        h = doc.add_heading("5. Client Follow-up Communication", level=1)
        h.paragraph_format.space_before = Pt(14)
        h.paragraph_format.space_after = Pt(6)
        for line in file_map["06_followup_email.md"].splitlines():
            clean = line.strip()
            if clean and not clean.startswith("#"):
                p = doc.add_paragraph(clean)
                p.paragraph_format.space_after = Pt(4)

    out = io.BytesIO()
    doc.save(out)
    return out.getvalue()


def generate_pdf_bytes(deal: Dict[str, Any], files: List[Dict[str, Any]]) -> bytes:
    file_map = {f["file_path"]: f["content"] for f in files}
    econ = deal.get("calculated_economics") or {}
    scope = deal.get("scope_analysis") or {}
    items: List[Dict[str, Any]] = econ.get("line_items") or []

    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=LETTER,
        leftMargin=48,
        rightMargin=48,
        topMargin=48,
        bottomMargin=48,
    )
    styles = getSampleStyleSheet()
    navy = colors.HexColor("#0f172a")
    teal = colors.HexColor("#0284c7")
    soft_bg = colors.HexColor("#f8fafc")
    ink = colors.HexColor("#1e293b")
    border_color = colors.HexColor("#cbd5e1")

    h1 = ParagraphStyle("ZTitle", parent=styles["Heading1"], fontSize=18, leading=22, textColor=navy, spaceAfter=8)
    h2 = ParagraphStyle("ZH2", parent=styles["Heading2"], fontSize=12, leading=16, textColor=navy, spaceBefore=14, spaceAfter=6)
    meta_style = ParagraphStyle("ZMeta", parent=styles["Normal"], fontSize=9, leading=13, textColor=colors.HexColor("#475569"), spaceAfter=12)
    body = ParagraphStyle("ZBody", parent=styles["Normal"], fontSize=9.5, leading=14, textColor=ink, spaceAfter=5)

    story: List[Any] = []
    story.append(Paragraph(f"DealDesk Scoped Proposal — {deal.get('prospect_name', 'Prospect')}", h1))
    story.append(
        Paragraph(
            f"<b>Website:</b> {deal.get('prospect_url', 'N/A')} &nbsp;|&nbsp; "
            f"<b>Status:</b> {deal.get('status', 'Ready').upper()} &nbsp;|&nbsp; "
            f"<b>Quoted Total:</b> ${econ.get('final_price', 0):,.2f} &nbsp;|&nbsp; "
            f"<b>Gross Margin:</b> {econ.get('gross_margin_pct', 0):.1f}%",
            meta_style,
        )
    )
    story.append(Spacer(1, 4))

    if items:
        story.append(Paragraph("Scoped Modules & Pricing Breakdown", h2))
        table_data = [["Module", "Hours", "Bill Rate", "Subtotal"]]
        for it in items:
            table_data.append(
                [
                    f"{it.get('name', '')}\n({it.get('service_id', '')})",
                    f"{it.get('hours', 0)}h",
                    f"${it.get('hourly_bill_rate', 0)}/h",
                    f"${it.get('subtotal_price', 0):,.2f}",
                ]
            )
        if econ.get("rush_fee_amount", 0) > 0:
            table_data.append(["Rush Timeline Fee", "", f"+{econ.get('rush_fee_pct', 0)}%", f"${econ['rush_fee_amount']:,.2f}"])
        if econ.get("discount_amount", 0) > 0:
            table_data.append(["Discount", "", f"-{econ.get('discount_pct', 0)}%", f"-${econ['discount_amount']:,.2f}"])
        table_data.append(["Final Quoted Total", f"{econ.get('total_hours', 0)}h", f"{econ.get('min_required_weeks', 1)}w min", f"${econ.get('final_price', 0):,.2f}"])

        t = Table(table_data, colWidths=[260, 60, 85, 110])
        t.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), navy),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                    ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                    ("FONTSIZE", (0, 0), (-1, -1), 9),
                    ("BACKGROUND", (0, -1), (-1, -1), soft_bg),
                    ("FONTNAME", (0, -1), (-1, -1), "Helvetica-Bold"),
                    ("GRID", (0, 0), (-1, -1), 0.5, border_color),
                    ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                    ("TOPPADDING", (0, 0), (-1, -1), 6),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                    ("LINEABOVE", (0, 0), (-1, 0), 1.5, teal),
                ]
            )
        )
        story.append(t)
        story.append(Spacer(1, 8))

    gaps = scope.get("custom_unpriced_gaps") or []
    if gaps:
        story.append(Paragraph("Custom / Unpriced Scope Gaps (Excluded from Quote)", h2))
        for g in gaps:
            story.append(Paragraph(f"• {g}", body))
        story.append(Spacer(1, 6))

    if file_map.get("01_prospect_intel.md"):
        story.append(Paragraph("Grounded Website Intelligence", h2))
        for line in file_map["01_prospect_intel.md"].splitlines()[:16]:
            clean = line.strip().lstrip("# ").replace("**", "")
            if clean:
                story.append(Paragraph(clean, body))
        story.append(Spacer(1, 6))

    if file_map.get("05_client_proposal.md"):
        story.append(Paragraph("Executive Proposal Summary", h2))
        for line in file_map["05_client_proposal.md"].splitlines()[:24]:
            clean = line.strip().lstrip("# ").replace("**", "")
            if clean:
                story.append(Paragraph(clean, body))

    doc.build(story)
    return buf.getvalue()


def export_all_for_deal(deal: Dict[str, Any], files: List[Dict[str, Any]]) -> Dict[str, str]:
    """Generates PDF, DOCX, and CSV filenames (and writes to /tmp when writable)."""
    slug = _safe_slug(deal.get("prospect_name", "deal"))
    names = {
        "pdf": f"{slug}_Proposal.pdf",
        "docx": f"{slug}_Proposal.docx",
        "csv": f"{slug}_Pricing.csv",
    }
    try:
        out_dir = _deal_export_dir(deal["id"])
        (out_dir / names["pdf"]).write_bytes(generate_pdf_bytes(deal, files))
        (out_dir / names["docx"]).write_bytes(generate_docx_bytes(deal, files))
        (out_dir / names["csv"]).write_bytes(generate_csv_bytes(deal))
    except OSError:
        # Read-only serverless filesystems still serve exports in-memory via /api/deals/{id}/export/{fmt}
        pass
    return names
