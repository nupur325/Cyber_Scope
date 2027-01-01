"""Server-side Excel (.xlsx) and Visual Diagrammatic PDF (.pdf) report builders for CyberScope."""

from html import escape as html_escape
from io import BytesIO
import json
from xml.sax.saxutils import escape as xml_escape

from openpyxl import Workbook
from openpyxl.chart import LineChart, Reference
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from reportlab.graphics.charts.barcharts import VerticalBarChart
from reportlab.graphics.charts.piecharts import Pie
from reportlab.graphics.shapes import Circle, Drawing, Line, Polygon, PolyLine, Rect, String
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

NAVY = "#162A4B"
BLUE = "#1F6FEB"
LIGHT_BG = "#F4F7FC"
BORDER_HEX = "#D5DEEE"

SEV_FILLS = {
    "Critical": "FEE2E2",
    "High": "FFEDD5",
    "Medium": "FEF9C3",
    "Low": "DBEAFE",
}
SEV_TEXT = {
    "Critical": "991B1B",
    "High": "9A3412",
    "Medium": "854D0E",
    "Low": "1E40AF",
}


def _auto_fit_columns(ws, min_width: int = 12, max_width: int = 46) -> None:
    for col_idx in range(1, ws.max_column + 1):
        best = min_width
        letter = get_column_letter(col_idx)
        for row_idx in range(1, ws.max_row + 1):
            val = ws.cell(row=row_idx, column=col_idx).value
            if val is None:
                continue
            length = len(str(val).split("\n")[0]) + 2
            if length > best:
                best = length
        ws.column_dimensions[letter].width = min(max_width, best)


def build_excel_report(data: dict) -> bytes:
    """Build a formatted, multi-sheet Excel (.xlsx) report with an embedded Volume Trend chart."""
    wb = Workbook()
    thin = Side(border_style="thin", color="D5DEEE")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)
    header_fill = PatternFill("solid", fgColor="162A4B")
    sub_fill = PatternFill("solid", fgColor="E8F0FE")
    meta_fill = PatternFill("solid", fgColor="F8FAFC")
    white_bold = Font(color="FFFFFF", bold=True, size=11)
    title_font = Font(color="FFFFFF", bold=True, size=15)
    label_font = Font(color="1E293B", bold=True, size=10)
    body_font = Font(color="0F172A", size=10)

    # ---------- SHEET 1: SUMMARY ----------
    ws = wb.active
    ws.title = "Summary"
    ws.merge_cells("A1:D1")
    ws["A1"] = f"CyberScope — {data['report_title']}"
    ws["A1"].font = title_font
    ws["A1"].fill = header_fill
    ws["A1"].alignment = Alignment(horizontal="left", vertical="center", indent=1)
    ws.row_dimensions[1].height = 30

    ws.merge_cells("A2:D2")
    ws["A2"] = "Security Telemetry Health & Visibility Analysis Report"
    ws["A2"].font = Font(color="DBEAFE", size=10, italic=True)
    ws["A2"].fill = PatternFill("solid", fgColor="1F6FEB")
    ws["A2"].alignment = Alignment(horizontal="left", vertical="center", indent=1)
    ws.row_dimensions[2].height = 20

    meta_rows = [
        ("Company", data["company_name"]),
        ("File(s) Analyzed", data["files_label"]),
        ("Uploaded Date & Time", data["uploaded_at_label"]),
        ("Analysis Done By", data["analyzed_by_label"]),
        ("Report Generated At", data["generated_at_label"]),
        ("Scope / Time Range", data["scope_label"]),
        ("Health Score", f"{data['health_score']}/100 ({data['health_label']})" if data["health_score"] is not None else "No data"),
        ("Summary Takeaway", data["takeaway"]),
    ]
    r = 4
    for key, val in meta_rows:
        c_key = ws.cell(row=r, column=1, value=key)
        c_key.font = label_font
        c_key.fill = sub_fill
        c_key.border = border
        ws.merge_cells(start_row=r, start_column=2, end_row=r, end_column=4)
        c_val = ws.cell(row=r, column=2, value=val)
        c_val.font = body_font
        c_val.fill = meta_fill
        c_val.border = border
        c_val.alignment = Alignment(wrap_text=True, vertical="center")
        for col_i in range(3, 5):
            ws.cell(row=r, column=col_i).border = border
        ws.row_dimensions[r].height = 20 if key != "Summary Takeaway" else 30
        r += 1

    r += 1
    kpi_headers = ["Metric", "Value", "Metric", "Value"]
    for idx, h in enumerate(kpi_headers, 1):
        cell = ws.cell(row=r, column=idx, value=h)
        cell.font = white_bold
        cell.fill = header_fill
        cell.border = border
        cell.alignment = Alignment(horizontal="center", vertical="center")
    ws.row_dimensions[r].height = 22
    r += 1

    stats = data["stats"]
    breakdown = data["quality_breakdown"]
    kpi_pairs = [
        ("Total Logs Checked", stats["total_records"], "Complete & Valid Data", f"{breakdown['complete_pct']}%"),
        ("Valid Logs Accepted", stats["accepted_records"], "Blank Fields", f"{breakdown['missing_pct']}%"),
        ("Skipped / Rejected Rows", stats["rejected_records"], "Bad Date/Time", f"{breakdown['invalid_pct']}%"),
        ("Open Issues", stats["open_issues"], "Urgent (Critical)", stats["critical_issues"]),
        ("Sudden Log Drops", stats["drop_count"], "Sources Stopped Reporting", stats["silent_sources"]),
        ("Files Analyzed", stats["total_uploads"], "Unusual Spikes", stats["spike_count"]),
    ]
    for k1, v1, k2, v2 in kpi_pairs:
        row_cells = [(1, k1, True), (2, v1, False), (3, k2, True), (4, v2, False)]
        for col_i, val, is_lbl in row_cells:
            cell = ws.cell(row=r, column=col_i, value=val)
            cell.border = border
            if is_lbl:
                cell.font = label_font
                cell.fill = meta_fill
            else:
                cell.font = Font(color="0F172A", bold=True, size=11)
                cell.alignment = Alignment(horizontal="right", vertical="center")
                if isinstance(val, int):
                    cell.number_format = "#,##0"
        ws.row_dimensions[r].height = 20
        r += 1

    _auto_fit_columns(ws, min_width=18, max_width=52)

    # ---------- SHEET 2: VOLUME TREND ----------
    ws_vol = wb.create_sheet("Volume Trend")
    vol_headers = ["Time Window", "Actual Logs", "Normal Min", "Normal Max", "Status", "Anomaly Type"]
    for idx, h in enumerate(vol_headers, 1):
        cell = ws_vol.cell(row=1, column=idx, value=h)
        cell.font = white_bold
        cell.fill = header_fill
        cell.border = border
        cell.alignment = Alignment(horizontal="center", vertical="center")
    ws_vol.row_dimensions[1].height = 22

    series = data["volume_series"]
    for row_idx, pt in enumerate(series, 2):
        status_lbl = "Unusual" if pt.get("anomaly") else "Normal"
        anom_type = (pt.get("anomalyType") or "—").capitalize() if pt.get("anomaly") else "—"
        vals = [
            pt.get("label", ""),
            int(pt.get("actual", 0)),
            round(float(pt.get("expectedMin", 0)), 1),
            round(float(pt.get("expectedMax", 0)), 1),
            status_lbl,
            anom_type,
        ]
        for col_i, v in enumerate(vals, 1):
            c = ws_vol.cell(row=row_idx, column=col_i, value=v)
            c.border = border
            c.font = body_font
            if col_i == 5 and pt.get("anomaly"):
                c.fill = PatternFill("solid", fgColor="FEE2E2")
                c.font = Font(color="991B1B", bold=True, size=10)
            elif col_i in (2, 3, 4):
                c.number_format = "#,##0"

    if len(series) >= 2:
        chart = LineChart()
        chart.title = "Log Activity vs Normal Range"
        chart.style = 2
        chart.y_axis.title = "Log Events"
        chart.x_axis.title = "Time Window"
        chart.height = 11
        chart.width = 22
        data_ref = Reference(ws_vol, min_col=2, max_col=4, min_row=1, max_row=len(series) + 1)
        cats_ref = Reference(ws_vol, min_col=1, min_row=2, max_row=len(series) + 1)
        chart.add_data(data_ref, titles_from_data=True)
        chart.set_categories(cats_ref)
        chart.series[0].graphicalProperties.line.solidFill = "1F6FEB"
        chart.series[1].graphicalProperties.line.solidFill = "94A3B8"
        chart.series[2].graphicalProperties.line.solidFill = "64748B"
        ws_vol.add_chart(chart, "H2")

    ws_vol.freeze_panes = "A2"
    _auto_fit_columns(ws_vol)

    # ---------- SHEET 3: ISSUES & FINDINGS ----------
    ws_f = wb.create_sheet("Issues & Findings")
    f_headers = [
        "Severity",
        "Category",
        "Issue",
        "Source / File",
        "What Happened",
        "What to Check",
        "Status",
        "Uploaded By",
        "Resolved By",
    ]
    for idx, h in enumerate(f_headers, 1):
        cell = ws_f.cell(row=1, column=idx, value=h)
        cell.font = white_bold
        cell.fill = header_fill
        cell.border = border
        cell.alignment = Alignment(horizontal="center", vertical="center")
    ws_f.row_dimensions[1].height = 22

    for row_idx, f in enumerate(data["findings"], 2):
        sev = f.get("severity", "Low")
        vals = [
            sev,
            f.get("category", ""),
            f.get("title", ""),
            f.get("source_name", ""),
            f.get("reason", ""),
            f.get("recommendation", ""),
            f.get("status", "Open"),
            f.get("uploaded_by_name", "Team Member"),
            f.get("resolved_by_name") or "—",
        ]
        for col_i, v in enumerate(vals, 1):
            c = ws_f.cell(row=row_idx, column=col_i, value=v)
            c.border = border
            c.font = body_font
            c.alignment = Alignment(wrap_text=True, vertical="top")
            if col_i == 1 and sev in SEV_FILLS:
                c.fill = PatternFill("solid", fgColor=SEV_FILLS[sev])
                c.font = Font(color=SEV_TEXT[sev], bold=True, size=10)
            elif col_i == 7 and v == "Resolved":
                c.fill = PatternFill("solid", fgColor="DCFCE7")
                c.font = Font(color="166534", bold=True, size=10)

    ws_f.freeze_panes = "A2"
    _auto_fit_columns(ws_f, max_width=40)

    # ---------- SHEET 4: UPLOADS ----------
    ws_u = wb.create_sheet("Uploads")
    u_headers = [
        "File Name",
        "Source Type",
        "Uploaded By",
        "Uploaded Date & Time",
        "Total Rows",
        "Valid Rows",
        "Skipped Rows",
        "Status",
    ]
    for idx, h in enumerate(u_headers, 1):
        cell = ws_u.cell(row=1, column=idx, value=h)
        cell.font = white_bold
        cell.fill = header_fill
        cell.border = border
        cell.alignment = Alignment(horizontal="center", vertical="center")
    ws_u.row_dimensions[1].height = 22

    for row_idx, u in enumerate(data["uploads"], 2):
        vals = [
            u.get("file_name", ""),
            u.get("source_type", ""),
            u.get("uploaded_by_name", ""),
            u.get("uploaded_at_label", ""),
            int(u.get("total_records", 0)),
            int(u.get("records_accepted", 0)),
            int(u.get("records_rejected", 0)),
            u.get("status", ""),
        ]
        for col_i, v in enumerate(vals, 1):
            c = ws_u.cell(row=row_idx, column=col_i, value=v)
            c.border = border
            c.font = body_font
            if col_i in (5, 6, 7):
                c.number_format = "#,##0"
    ws_u.freeze_panes = "A2"
    _auto_fit_columns(ws_u)

    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _make_volume_drawing(series: list[dict], width: float = 515, height: float = 165) -> Drawing:
    d = Drawing(width, height)
    d.add(Rect(0, 0, width, height, fillColor=colors.HexColor("#FCFDFF"), strokeColor=colors.HexColor(BORDER_HEX), strokeWidth=0.8))

    if len(series) < 2:
        d.add(String(width / 2, height / 2, "Upload logs with timestamps over multiple windows to display activity chart.", textAnchor="middle", fontSize=9, fillColor=colors.HexColor("#64748B")))
        return d

    pad_l, pad_r, pad_t, pad_b = 42, 18, 22, 26
    pw = width - pad_l - pad_r
    ph = height - pad_t - pad_b
    max_val = max([max(float(p.get("actual", 0)), float(p.get("expectedMax", 0))) for p in series] + [10.0]) * 1.15

    # Horizontal grid + Y labels
    for i in range(5):
        frac = i / 4
        gy = pad_b + frac * ph
        d.add(Line(pad_l, gy, width - pad_r, gy, strokeColor=colors.HexColor("#E2E8F0"), strokeWidth=0.6))
        d.add(String(pad_l - 6, gy - 3, f"{int(round(max_val * frac)):,}", textAnchor="end", fontSize=7, fillColor=colors.HexColor("#64748B")))

    n = len(series)

    def x_pos(idx: int) -> float:
        return pad_l + (idx / max(1, n - 1)) * pw

    def y_pos(val: float) -> float:
        return pad_b + (max(0.0, float(val)) / max_val) * ph

    # Shaded normal band polygon
    top_pts = []
    bot_pts = []
    for i, pt in enumerate(series):
        top_pts.extend([x_pos(i), y_pos(pt.get("expectedMax", 0))])
        bot_pts = [x_pos(i), y_pos(pt.get("expectedMin", 0))] + bot_pts
    d.add(Polygon(top_pts + bot_pts, fillColor=colors.HexColor("#CBD5E1"), fillOpacity=0.55, strokeColor=None))

    # Blue actual line
    line_pts = []
    for i, pt in enumerate(series):
        line_pts.extend([x_pos(i), y_pos(pt.get("actual", 0))])
    d.add(PolyLine(line_pts, strokeColor=colors.HexColor("#1F6FEB"), strokeWidth=1.8))

    # Anomaly red dots + sparse X labels
    step = max(1, (n + 5) // 6)
    for i, pt in enumerate(series):
        if pt.get("anomaly"):
            d.add(Circle(x_pos(i), y_pos(pt.get("actual", 0)), 3.8, fillColor=colors.HexColor("#C93A3A"), strokeColor=colors.white, strokeWidth=1))
        if i % step == 0 or i == n - 1:
            d.add(String(x_pos(i), pad_b - 12, str(pt.get("label", ""))[:12], textAnchor="middle", fontSize=6.8, fillColor=colors.HexColor("#64748B")))

    # Inline Legend
    lx = pad_l
    ly = height - 12
    d.add(Line(lx, ly + 2, lx + 14, ly + 2, strokeColor=colors.HexColor("#1F6FEB"), strokeWidth=2))
    d.add(String(lx + 18, ly - 1, "Actual logs", fontSize=7.2, fillColor=colors.HexColor("#334155")))
    d.add(Rect(lx + 72, ly - 1, 10, 6, fillColor=colors.HexColor("#CBD5E1"), strokeColor=None))
    d.add(String(lx + 86, ly - 1, "Normal range", fontSize=7.2, fillColor=colors.HexColor("#334155")))
    d.add(Circle(lx + 150, ly + 2, 3, fillColor=colors.HexColor("#C93A3A"), strokeColor=None))
    d.add(String(lx + 157, ly - 1, "Unusual drop / spike", fontSize=7.2, fillColor=colors.HexColor("#334155")))
    return d


def _make_completeness_pie(breakdown: dict, width: float = 245, height: float = 148) -> Drawing:
    d = Drawing(width, height)
    d.add(Rect(0, 0, width, height, fillColor=colors.HexColor("#FCFDFF"), strokeColor=colors.HexColor(BORDER_HEX), strokeWidth=0.8))
    d.add(String(12, height - 16, "Data Completeness Breakdown", fontName="Helvetica-Bold", fontSize=9, fillColor=colors.HexColor(NAVY)))

    comp = max(0.0, float(breakdown.get("complete_pct", 0)))
    miss = max(0.0, float(breakdown.get("missing_pct", 0)))
    inv = max(0.0, float(breakdown.get("invalid_pct", 0)))
    if comp + miss + inv == 0:
        comp = 100.0

    pie = Pie()
    pie.x = 22
    pie.y = 22
    pie.width = 96
    pie.height = 96
    pie.data = [comp, miss, inv]
    pie.labels = ["", "", ""]
    pie.slices[0].fillColor = colors.HexColor("#166BF1")
    pie.slices[1].fillColor = colors.HexColor("#93C5FD")
    pie.slices[2].fillColor = colors.HexColor("#C4B5FD")
    pie.slices.strokeColor = colors.white
    pie.slices.strokeWidth = 1
    d.add(pie)

    # Donut hole
    d.add(Circle(70, 70, 27, fillColor=colors.HexColor("#FCFDFF"), strokeColor=None))
    d.add(String(70, 68, f"{comp:.1f}%", textAnchor="middle", fontName="Helvetica-Bold", fontSize=10, fillColor=colors.HexColor(NAVY)))

    legend = [
        ("#166BF1", f"Complete ({comp:.1f}%)"),
        ("#93C5FD", f"Blank fields ({miss:.1f}%)"),
        ("#C4B5FD", f"Bad date/time ({inv:.1f}%)"),
    ]
    for idx, (col, text_lbl) in enumerate(legend):
        ly = 88 - idx * 20
        d.add(Rect(132, ly, 9, 9, fillColor=colors.HexColor(col), strokeColor=None))
        d.add(String(146, ly + 1.5, text_lbl, fontSize=7.8, fillColor=colors.HexColor("#334155")))
    return d


def _make_issues_bar(issues_by_type: list[dict], width: float = 258, height: float = 148) -> Drawing:
    d = Drawing(width, height)
    d.add(Rect(0, 0, width, height, fillColor=colors.HexColor("#FCFDFF"), strokeColor=colors.HexColor(BORDER_HEX), strokeWidth=0.8))
    d.add(String(12, height - 16, "Open Issues by Type", fontName="Helvetica-Bold", fontSize=9, fillColor=colors.HexColor(NAVY)))

    if not issues_by_type:
        d.add(String(width / 2, height / 2 - 4, "No open issues found", textAnchor="middle", fontSize=9, fillColor=colors.HexColor("#065F46")))
        return d

    items = issues_by_type[:5]
    bc = VerticalBarChart()
    bc.x = 30
    bc.y = 32
    bc.width = width - 44
    bc.height = 88
    bc.data = [[int(item["count"]) for item in items]]
    bc.categoryAxis.categoryNames = [str(item["name"])[:10] for item in items]
    bc.categoryAxis.labels.fontSize = 6.5
    bc.categoryAxis.labels.angle = 18
    bc.categoryAxis.labels.boxAnchor = "ne"
    bc.valueAxis.valueMin = 0
    bc.valueAxis.valueMax = max(int(item["count"]) for item in items) + 1
    bc.valueAxis.valueStep = max(1, (int(bc.valueAxis.valueMax) + 3) // 4)
    bc.valueAxis.labels.fontSize = 7
    bc.bars[0].fillColor = colors.HexColor("#1F6FEB")
    for idx, item in enumerate(items):
        bc.bars[(0, idx)].fillColor = colors.HexColor(item.get("color", "#1F6FEB"))
    d.add(bc)
    return d


def _draw_page_chrome(canvas, doc) -> None:
    canvas.saveState()
    page_w, _ = A4
    canvas.setStrokeColor(colors.HexColor("#E2E8F0"))
    canvas.line(14 * mm, 12 * mm, page_w - 14 * mm, 12 * mm)
    canvas.setFont("Helvetica", 7.5)
    canvas.setFillColor(colors.HexColor("#64748B"))
    canvas.drawString(14 * mm, 8 * mm, "CyberScope — Security Telemetry Health & Visibility Report")
    canvas.drawRightString(page_w - 14 * mm, 8 * mm, f"Page {doc.page}")
    canvas.restoreState()


def build_pdf_report(data: dict) -> bytes:
    """Build a visual, diagrammatic PDF report with metadata header, charts, and findings tables."""
    buf = BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=14 * mm,
        rightMargin=14 * mm,
        topMargin=14 * mm,
        bottomMargin=18 * mm,
        title=data["report_title"],
    )
    styles = getSampleStyleSheet()
    title_style = ParagraphStyle("CSTitle", parent=styles["Heading1"], textColor=colors.white, fontSize=15, leading=18, spaceAfter=2)
    sub_style = ParagraphStyle("CSSub", parent=styles["Normal"], textColor=colors.HexColor("#DBEAFE"), fontSize=8.5, leading=11)
    h2_style = ParagraphStyle("CSH2", parent=styles["Heading2"], textColor=colors.HexColor(NAVY), fontSize=11, leading=14, spaceBefore=10, spaceAfter=5)
    cell_style = ParagraphStyle("CSCell", parent=styles["Normal"], fontSize=7.8, leading=10, textColor=colors.HexColor("#1E293B"))
    meta_key = ParagraphStyle("CSMetaK", parent=styles["Normal"], fontSize=8, leading=10, textColor=colors.HexColor("#475569"), fontName="Helvetica-Bold")
    meta_val = ParagraphStyle("CSMetaV", parent=styles["Normal"], fontSize=8.2, leading=10.5, textColor=colors.HexColor("#0F172A"))

    story = []

    # 1. Top Branded Banner
    banner = Table(
        [
            [Paragraph(f"<b>CyberScope</b> — {xml_escape(data['report_title'])}", title_style)],
            [Paragraph("Security Telemetry Health &amp; Visual Analysis Report", sub_style)],
        ],
        colWidths=[182 * mm],
    )
    banner.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor(NAVY)),
                ("BACKGROUND", (0, 1), (-1, 1), colors.HexColor(BLUE)),
                ("LEFTPADDING", (0, 0), (-1, -1), 12),
                ("RIGHTPADDING", (0, 0), (-1, -1), 12),
                ("TOPPADDING", (0, 0), (-1, 0), 10),
                ("BOTTOMPADDING", (0, 0), (-1, 0), 6),
                ("TOPPADDING", (0, 1), (-1, 1), 4),
                ("BOTTOMPADDING", (0, 1), (-1, 1), 5),
            ]
        )
    )
    story.append(banner)
    story.append(Spacer(1, 6))

    # 2. Metadata Header Card (File, Uploaded Date/Time, Analysis By Employee)
    meta_table = Table(
        [
            [
                Paragraph("File(s) Analyzed", meta_key),
                Paragraph(xml_escape(data["files_label"]), meta_val),
                Paragraph("Company", meta_key),
                Paragraph(xml_escape(data["company_name"]), meta_val),
            ],
            [
                Paragraph("Uploaded Date &amp; Time", meta_key),
                Paragraph(xml_escape(data["uploaded_at_label"]), meta_val),
                Paragraph("Report Generated", meta_key),
                Paragraph(xml_escape(data["generated_at_label"]), meta_val),
            ],
            [
                Paragraph("Analysis Done By", meta_key),
                Paragraph(xml_escape(data["analyzed_by_label"]), meta_val),
                Paragraph("Time Range / Scope", meta_key),
                Paragraph(xml_escape(data["scope_label"]), meta_val),
            ],
        ],
        colWidths=[34 * mm, 59 * mm, 32 * mm, 57 * mm],
    )
    meta_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#F8FAFC")),
                ("BOX", (0, 0), (-1, -1), 0.7, colors.HexColor(BORDER_HEX)),
                ("INNERGRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#E2E8F0")),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("LEFTPADDING", (0, 0), (-1, -1), 6),
                ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    story.append(meta_table)
    story.append(Spacer(1, 6))

    # 3. Takeaway Banner
    stats = data["stats"]
    takeaway_bg = "#FEF2F2" if stats["critical_issues"] > 0 else "#FFFBEB" if stats["open_issues"] > 0 else "#ECFDF5"
    takeaway_fg = "#991B1B" if stats["critical_issues"] > 0 else "#92400E" if stats["open_issues"] > 0 else "#065F46"
    tk_tbl = Table(
        [[Paragraph(f"<b>Summary:</b> {xml_escape(data['takeaway'])}", ParagraphStyle("TK", fontSize=8.4, leading=11, textColor=colors.HexColor(takeaway_fg)))]],
        colWidths=[182 * mm],
    )
    tk_tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor(takeaway_bg)),
                ("BOX", (0, 0), (-1, -1), 0.6, colors.HexColor(BORDER_HEX)),
                ("LEFTPADDING", (0, 0), (-1, -1), 9),
                ("RIGHTPADDING", (0, 0), (-1, -1), 9),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    story.append(tk_tbl)
    story.append(Spacer(1, 7))

    # 4. KPI Strip
    score_str = f"{data['health_score']}/100" if data["health_score"] is not None else "—"
    kpi_tbl = Table(
        [
            ["Health Score", "Total Logs", "Valid Logs", "Skipped", "Open Issues", "Urgent"],
            [
                score_str,
                f"{stats['total_records']:,}",
                f"{stats['accepted_records']:,}",
                f"{stats['rejected_records']:,}",
                f"{stats['open_issues']}",
                f"{stats['critical_issues']}",
            ],
        ],
        colWidths=[30.3 * mm] * 6,
    )
    kpi_tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#EEF4FF")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.HexColor(NAVY)),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, 0), 7.6),
                ("FONTNAME", (0, 1), (-1, 1), "Helvetica-Bold"),
                ("FONTSIZE", (0, 1), (-1, 1), 11.5),
                ("TEXTCOLOR", (5, 1), (5, 1), colors.HexColor("#B91C1C") if stats["critical_issues"] > 0 else colors.HexColor("#065F46")),
                ("ALIGN", (0, 0), (-1, -1), "CENTER"),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("BOX", (0, 0), (-1, -1), 0.7, colors.HexColor(BORDER_HEX)),
                ("INNERGRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#E2E8F0")),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    story.append(kpi_tbl)

    # 5. Visual Diagrams
    story.append(Paragraph("Log Activity vs Normal Range", h2_style))
    story.append(_make_volume_drawing(data["volume_series"], width=516, height=160))
    story.append(Spacer(1, 8))

    charts_row = Table(
        [[_make_completeness_pie(data["quality_breakdown"], width=250, height=146), _make_issues_bar(data["issues_by_type"], width=254, height=146)]],
        colWidths=[90 * mm, 92 * mm],
    )
    charts_row.setStyle(TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("VALIGN", (0, 0), (-1, -1), "TOP")]))
    story.append(charts_row)

    # 6. Findings Table
    story.append(Paragraph(f"Issues &amp; What to Check ({len(data['findings'])})", h2_style))
    if not data["findings"]:
        story.append(Paragraph("No issues found in the selected telemetry logs.", cell_style))
    else:
        f_rows = [["Severity", "Issue / File", "What Happened & What to Check", "Status", "By"]]
        t_style_cmds = [
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor(NAVY)),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("FONTSIZE", (0, 0), (-1, 0), 7.8),
            ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor(BORDER_HEX)),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("LEFTPADDING", (0, 0), (-1, -1), 5),
            ("RIGHTPADDING", (0, 0), (-1, -1), 5),
            ("TOPPADDING", (0, 0), (-1, -1), 4),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ]
        for idx, f in enumerate(data["findings"][:40], 1):
            sev = f.get("severity", "Low")
            who = f.get("resolved_by_name") or f.get("uploaded_by_name") or "—"
            f_rows.append(
                [
                    Paragraph(f"<b>{xml_escape(sev)}</b>", cell_style),
                    Paragraph(f"<b>{xml_escape(f.get('title', ''))}</b><br/>{xml_escape(f.get('source_name', ''))}", cell_style),
                    Paragraph(f"{xml_escape(f.get('reason', ''))}<br/><b>Check:</b> {xml_escape(f.get('recommendation', ''))}", cell_style),
                    Paragraph(xml_escape(f.get("status", "Open")), cell_style),
                    Paragraph(xml_escape(who), cell_style),
                ]
            )
            if sev in SEV_FILLS:
                t_style_cmds.append(("BACKGROUND", (0, idx), (0, idx), colors.HexColor(f"#{SEV_FILLS[sev]}")))
        ftbl = Table(f_rows, colWidths=[19 * mm, 41 * mm, 82 * mm, 17 * mm, 23 * mm], repeatRows=1)
        ftbl.setStyle(TableStyle(t_style_cmds))
        story.append(ftbl)

    # 7. Uploads Summary Table
    story.append(Paragraph(f"Analyzed Files ({len(data['uploads'])})", h2_style))
    u_rows = [["File Name", "Source", "Uploaded By", "Uploaded At", "Rows", "Skipped"]]
    for u in data["uploads"][:20]:
        u_rows.append(
            [
                Paragraph(xml_escape(u.get("file_name", "")), cell_style),
                Paragraph(xml_escape(u.get("source_type", "")), cell_style),
                Paragraph(xml_escape(u.get("uploaded_by_name", "")), cell_style),
                Paragraph(xml_escape(u.get("uploaded_at_label", "")), cell_style),
                Paragraph(f"{int(u.get('total_records', 0)):,}", cell_style),
                Paragraph(f"{int(u.get('records_rejected', 0)):,}", cell_style),
            ]
        )
    utbl = Table(u_rows, colWidths=[46 * mm, 26 * mm, 34 * mm, 38 * mm, 19 * mm, 19 * mm], repeatRows=1)
    utbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor(NAVY)),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, 0), 7.8),
                ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor(BORDER_HEX)),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("LEFTPADDING", (0, 0), (-1, -1), 5),
                ("RIGHTPADDING", (0, 0), (-1, -1), 5),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    story.append(utbl)

    doc.build(story, onFirstPage=_draw_page_chrome, onLaterPages=_draw_page_chrome)
    return buf.getvalue()


def build_html_report(data: dict) -> bytes:
    """Build a standalone, offline-ready Interactive HTML report from live analysis data."""
    safe_json = json.dumps(data).replace("</", "<\\/").replace("<", "\\u003c")
    title = html_escape(str(data.get("report_title") or "CyberScope Telemetry Report"))
    company = html_escape(str(data.get("company_name") or "CyberScope Workspace"))
    files_lbl = html_escape(str(data.get("files_label") or "Uploaded Files"))
    uploaded_lbl = html_escape(str(data.get("uploaded_at_label") or "—"))
    by_lbl = html_escape(str(data.get("analyzed_by_label") or "Team Member"))
    gen_lbl = html_escape(str(data.get("generated_at_label") or "—"))
    scope_lbl = html_escape(str(data.get("scope_label") or "All files"))
    takeaway = html_escape(str(data.get("takeaway") or ""))
    stats = data.get("stats") or {}
    tone = "critical" if stats.get("critical_issues", 0) > 0 else "warning" if stats.get("open_issues", 0) > 0 else "healthy"

    html_doc = f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>{title} — CyberScope Interactive Report</title>
<style>
  * {{ box-sizing: border-box; }}
  body {{ margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, Arial, sans-serif; background: #f4f6f9; color: #0f172a; line-height: 1.45; }}
  .topbar {{ background: #162a4b; color: #fff; padding: 18px 28px; border-bottom: 4px solid #1f6feb; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; }}
  .topbar h1 {{ margin: 0; font-size: 20px; }}
  .topbar p {{ margin: 3px 0 0; font-size: 13px; color: #bfdbfe; }}
  .print-btn {{ background: #fff; color: #162a4b; border: none; border-radius: 7px; padding: 8px 14px; font-weight: 700; cursor: pointer; font-size: 13px; }}
  .wrap {{ max-width: 1200px; margin: 20px auto 36px; padding: 0 20px; display: flex; flex-direction: column; gap: 16px; }}
  .meta-grid {{ background: #fff; border: 1px solid #d5deee; border-radius: 10px; padding: 14px 18px; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px 18px; font-size: 13px; }}
  .meta-k {{ color: #64748b; font-size: 11.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.03em; }}
  .meta-v {{ color: #0f172a; font-weight: 600; margin-top: 2px; word-break: break-word; }}
  .banner {{ padding: 12px 16px; border-radius: 10px; font-size: 14px; font-weight: 600; border: 1px solid #cbd5e1; }}
  .banner.healthy {{ background: #ecfdf5; border-color: #a7f3d0; color: #065f46; }}
  .banner.warning {{ background: #fffbeb; border-color: #fde68a; color: #92400e; }}
  .banner.critical {{ background: #fef2f2; border-color: #fecaca; color: #991b1b; }}
  .kpis {{ display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 10px; }}
  .kpi {{ background: #fff; border: 1px solid #d5deee; border-radius: 10px; padding: 12px 14px; text-align: center; }}
  .kpi-lbl {{ font-size: 11.5px; color: #64748b; font-weight: 600; }}
  .kpi-val {{ font-size: 21px; font-weight: 800; color: #0f172a; margin-top: 4px; }}
  .kpi-val.danger {{ color: #b91c1c; }}
  .card {{ background: #fff; border: 1px solid #d5deee; border-radius: 10px; padding: 16px 18px; }}
  .card h2 {{ margin: 0 0 6px; font-size: 16px; color: #162a4b; }}
  .sub {{ font-size: 12.5px; color: #64748b; margin-bottom: 10px; }}
  .two-col {{ display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }}
  .legend {{ display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; }}
  .leg-btn {{ border: 1px solid #cbd5e1; background: #f8fafc; color: #334155; padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; }}
  .leg-btn.off {{ opacity: 0.4; }}
  .sw {{ width: 10px; height: 10px; border-radius: 2px; display: inline-block; }}
  .chart-box {{ position: relative; }}
  svg.chart {{ width: 100%; height: auto; display: block; }}
  .tip {{ position: absolute; display: none; pointer-events: none; background: #10203a; color: #fff; padding: 8px 11px; border-radius: 8px; font-size: 12px; z-index: 20; box-shadow: 0 8px 20px rgba(0,0,0,0.2); min-width: 170px; }}
  .controls {{ display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 10px; }}
  .search {{ height: 34px; padding: 0 12px; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 13px; min-width: 220px; }}
  .chip {{ border: 1px solid #cbd5e1; background: #fff; color: #334155; padding: 5px 11px; border-radius: 999px; font-size: 12px; font-weight: 600; cursor: pointer; }}
  .chip.active {{ background: #162a4b; color: #fff; border-color: #162a4b; }}
  .tbl-wrap {{ overflow-x: auto; }}
  table {{ width: 100%; border-collapse: collapse; font-size: 13px; }}
  th {{ text-align: left; background: #f1f5f9; color: #1e293b; font-size: 11.5px; text-transform: uppercase; padding: 9px 10px; border-bottom: 1px solid #d5deee; }}
  td {{ padding: 9px 10px; border-bottom: 1px solid #eef2f9; vertical-align: top; }}
  .pill {{ display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 11.5px; font-weight: 700; }}
  .sev-Critical {{ background: #fee2e2; color: #991b1b; }}
  .sev-High {{ background: #ffedd5; color: #9a3412; }}
  .sev-Medium {{ background: #fef9c3; color: #854d0e; }}
  .sev-Low {{ background: #dbeafe; color: #1e40af; }}
  .st-Resolved {{ background: #dcfce7; color: #166534; }}
  .st-Open {{ background: #eff6ff; color: #1d4ed8; }}
  .bar-row {{ margin-bottom: 9px; }}
  .bar-head {{ display: flex; justify-content: space-between; font-size: 12.5px; margin-bottom: 3px; }}
  .bar-track {{ height: 9px; background: #e2e8f0; border-radius: 999px; overflow: hidden; }}
  .bar-fill {{ height: 100%; border-radius: 999px; }}
  @media (max-width: 860px) {{ .meta-grid, .two-col {{ grid-template-columns: 1fr; }} .kpis {{ grid-template-columns: repeat(2, minmax(0, 1fr)); }} }}
  @media print {{ .print-btn, .controls, .legend {{ display: none !important; }} .card {{ break-inside: avoid; }} }}
</style>
</head>
<body>
  <header class="topbar">
    <div>
      <h1>CyberScope — {title}</h1>
      <p>Interactive Security Telemetry Health &amp; Visibility Report</p>
    </div>
    <button type="button" class="print-btn" onclick="window.print()">Print / Save PDF</button>
  </header>
  <main class="wrap">
    <section class="meta-grid">
      <div><div class="meta-k">File(s) Analyzed</div><div class="meta-v">{files_lbl}</div></div>
      <div><div class="meta-k">Uploaded Date &amp; Time</div><div class="meta-v">{uploaded_lbl}</div></div>
      <div><div class="meta-k">Analysis Done By</div><div class="meta-v">{by_lbl}</div></div>
      <div><div class="meta-k">Company</div><div class="meta-v">{company}</div></div>
      <div><div class="meta-k">Scope / Range</div><div class="meta-v">{scope_lbl}</div></div>
      <div><div class="meta-k">Report Generated</div><div class="meta-v">{gen_lbl}</div></div>
    </section>
    <div class="banner {tone}">{takeaway}</div>
    <section class="kpis" id="kpiRow"></section>
    <section class="card">
      <h2>Log Activity vs Normal Range</h2>
      <div class="sub">Hover over points to compare actual logs against the expected normal range.</div>
      <div class="legend" id="volLegend">
        <button type="button" class="leg-btn" data-layer="actual"><span class="sw" style="background:#1f6feb"></span>Actual logs</button>
        <button type="button" class="leg-btn" data-layer="band"><span class="sw" style="background:#cbd5e1"></span>Normal range</button>
        <button type="button" class="leg-btn" data-layer="anomaly"><span class="sw" style="background:#c93a3a;border-radius:50%"></span>Unusual drop / spike</button>
      </div>
      <div class="chart-box">
        <svg id="volSvg" class="chart" viewBox="0 0 820 260"></svg>
        <div id="volTip" class="tip"></div>
      </div>
    </section>
    <section class="two-col">
      <div class="card"><h2>Data Completeness</h2><div class="sub">Share of valid vs blank/invalid log data</div><div id="donutBox"></div></div>
      <div class="card"><h2>Open Issues by Type</h2><div class="sub">Grouped by plain-English category</div><div id="barBox"></div></div>
    </section>
    <section class="card">
      <h2>Issues &amp; What to Check</h2>
      <div class="controls">
        <input id="searchInput" type="search" class="search" placeholder="Search source, file, or issue..." />
        <div id="sevChips" style="display:flex;gap:6px;flex-wrap:wrap"></div>
      </div>
      <div class="tbl-wrap">
        <table><thead><tr><th>Severity</th><th>Issue / Source</th><th>What Happened &amp; What to Check</th><th>Status</th><th>Uploaded / Resolved By</th></tr></thead><tbody id="findingsBody"></tbody></table>
      </div>
    </section>
    <section class="card">
      <h2>Analyzed Files</h2>
      <div class="tbl-wrap">
        <table><thead><tr><th>File Name</th><th>Source</th><th>Uploaded By</th><th>Uploaded At</th><th>Rows</th><th>Skipped</th></tr></thead><tbody id="uploadsBody"></tbody></table>
      </div>
    </section>
  </main>
<script>
(function () {{
  var DATA = {safe_json};
  var state = {{ severity: 'All', search: '', layers: {{ actual: true, band: true, anomaly: true }} }};
  function esc(v) {{
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }}
  function renderKpis() {{
    var s = DATA.stats || {{}};
    var score = DATA.health_score != null ? DATA.health_score + '/100' : '—';
    var items = [
      ['Health Score', score, false],
      ['Total Logs', Number(s.total_records || 0).toLocaleString(), false],
      ['Valid Logs', Number(s.accepted_records || 0).toLocaleString(), false],
      ['Skipped Rows', Number(s.rejected_records || 0).toLocaleString(), false],
      ['Open Issues', String(s.open_issues || 0), false],
      ['Urgent Issues', String(s.critical_issues || 0), Number(s.critical_issues || 0) > 0]
    ];
    document.getElementById('kpiRow').innerHTML = items.map(function (it) {{
      return '<div class="kpi"><div class="kpi-lbl">' + esc(it[0]) + '</div><div class="kpi-val' + (it[2] ? ' danger' : '') + '">' + esc(it[1]) + '</div></div>';
    }}).join('');
  }}
  function renderVolume() {{
    var svg = document.getElementById('volSvg');
    var tip = document.getElementById('volTip');
    var series = DATA.volume_series || [];
    if (series.length < 2) {{
      svg.innerHTML = '<text x="410" y="130" text-anchor="middle" fill="#64748b" font-size="14">Not enough time windows to plot activity trend.</text>';
      return;
    }}
    var W = 820, H = 260, pL = 52, pR = 20, pT = 18, pB = 34, pw = W - pL - pR, ph = H - pT - pB;
    var maxV = 10;
    series.forEach(function (p) {{ maxV = Math.max(maxV, Number(p.actual || 0), Number(p.expectedMax || 0)); }});
    maxV = Math.ceil(maxV * 1.15);
    var out = [];
    for (var g = 0; g <= 4; g++) {{
      var f = g / 4, y = pT + ph - f * ph;
      out.push('<line x1="' + pL + '" y1="' + y.toFixed(1) + '" x2="' + (W - pR) + '" y2="' + y.toFixed(1) + '" stroke="#e2e8f0"/>');
      out.push('<text x="' + (pL - 8) + '" y="' + (y + 4).toFixed(1) + '" text-anchor="end" font-size="11" fill="#64748b">' + Math.round(maxV * f).toLocaleString() + '</text>');
    }}
    var pts = series.map(function (p, i) {{
      return {{
        x: pL + (i / (series.length - 1)) * pw,
        ya: pT + ph - (Number(p.actual || 0) / maxV) * ph,
        ymin: pT + ph - (Number(p.expectedMin || 0) / maxV) * ph,
        ymax: pT + ph - (Number(p.expectedMax || 0) / maxV) * ph,
        p: p
      }};
    }});
    if (state.layers.band) {{
      var top = pts.map(function (c) {{ return c.x.toFixed(1) + ',' + c.ymax.toFixed(1); }});
      var bot = pts.slice().reverse().map(function (c) {{ return c.x.toFixed(1) + ',' + c.ymin.toFixed(1); }});
      out.push('<polygon points="' + top.concat(bot).join(' ') + '" fill="#cbd5e1" fill-opacity="0.55"/>');
    }}
    if (state.layers.actual) {{
      out.push('<polyline fill="none" stroke="#1f6feb" stroke-width="2.5" points="' + pts.map(function (c) {{ return c.x.toFixed(1) + ',' + c.ya.toFixed(1); }}).join(' ') + '"/>');
    }}
    var step = Math.max(1, Math.ceil(pts.length / 8));
    pts.forEach(function (c, i) {{
      if (i % step === 0 || i === pts.length - 1) {{
        out.push('<text x="' + c.x.toFixed(1) + '" y="' + (H - 10) + '" text-anchor="middle" font-size="11" fill="#64748b">' + esc(c.p.label) + '</text>');
      }}
      if (state.layers.anomaly && c.p.anomaly) {{
        out.push('<circle cx="' + c.x.toFixed(1) + '" cy="' + c.ya.toFixed(1) + '" r="5.5" fill="#c93a3a" stroke="#fff" stroke-width="2"/>');
      }}
      out.push('<circle class="hit" data-i="' + i + '" cx="' + c.x.toFixed(1) + '" cy="' + c.ya.toFixed(1) + '" r="14" fill="transparent" style="cursor:pointer"/>');
    }});
    svg.innerHTML = out.join('');
    Array.prototype.forEach.call(svg.querySelectorAll('.hit'), function (el) {{
      el.addEventListener('mouseenter', function () {{
        var c = pts[Number(el.getAttribute('data-i'))];
        tip.innerHTML = '<strong>' + esc(c.p.label) + '</strong><div>Actual: ' + Number(c.p.actual || 0).toLocaleString() + ' logs</div><div>Normal: ' + Math.round(Number(c.p.expectedMin || 0)).toLocaleString() + ' – ' + Math.round(Number(c.p.expectedMax || 0)).toLocaleString() + '</div>' + (c.p.anomaly ? '<div style="color:#fca5a5;font-weight:700;margin-top:2px">Unusual activity</div>' : '');
        tip.style.display = 'block';
        var px = (c.x / W) * 100;
        tip.style.left = (px > 70 ? px - 24 : px + 2) + '%';
        tip.style.top = Math.max(4, (c.ya / H) * 100 - 12) + '%';
      }});
      el.addEventListener('mouseleave', function () {{ tip.style.display = 'none'; }});
    }});
  }}
  function renderQuality() {{
    var b = DATA.quality_breakdown || {{}};
    var comp = Math.max(0, Number(b.complete_pct || 0)), miss = Math.max(0, Number(b.missing_pct || 0)), inv = Math.max(0, Number(b.invalid_pct || 0));
    var r = 54, circ = 2 * Math.PI * r, cL = (comp / 100) * circ, mL = (miss / 100) * circ, iL = (inv / 100) * circ;
    document.getElementById('donutBox').innerHTML =
      '<div style="display:flex;align-items:center;gap:18px;flex-wrap:wrap">' +
      '<svg width="144" height="144" viewBox="0 0 144 144"><g transform="rotate(-90 72 72)">' +
      '<circle cx="72" cy="72" r="' + r + '" fill="none" stroke="#e2e8f0" stroke-width="18"/>' +
      '<circle cx="72" cy="72" r="' + r + '" fill="none" stroke="#166bf1" stroke-width="18" stroke-dasharray="' + cL + ' ' + circ + '"/>' +
      '<circle cx="72" cy="72" r="' + r + '" fill="none" stroke="#93c5fd" stroke-width="18" stroke-dasharray="' + mL + ' ' + circ + '" stroke-dashoffset="' + (-cL) + '"/>' +
      '<circle cx="72" cy="72" r="' + r + '" fill="none" stroke="#c4b5fd" stroke-width="18" stroke-dasharray="' + iL + ' ' + circ + '" stroke-dashoffset="' + (-(cL + mL)) + '"/>' +
      '</g><text x="72" y="76" text-anchor="middle" font-size="16" font-weight="800" fill="#162a4b">' + comp + '%</text></svg>' +
      '<div style="font-size:13px;display:flex;flex-direction:column;gap:6px">' +
      '<div><span class="sw" style="background:#166bf1;margin-right:6px"></span>Complete &amp; valid: <strong>' + comp + '%</strong></div>' +
      '<div><span class="sw" style="background:#93c5fd;margin-right:6px"></span>Blank fields: <strong>' + miss + '%</strong></div>' +
      '<div><span class="sw" style="background:#c4b5fd;margin-right:6px"></span>Bad date/time: <strong>' + inv + '%</strong></div>' +
      '</div></div>';
    var bars = DATA.issues_by_type || [];
    if (!bars.length) {{
      document.getElementById('barBox').innerHTML = '<div style="color:#065f46;font-size:13.5px;padding:24px 0">No open issues found.</div>';
      return;
    }}
    var maxB = Math.max.apply(null, bars.map(function (x) {{ return Number(x.count || 0); }}).concat([1]));
    document.getElementById('barBox').innerHTML = bars.map(function (x) {{
      return '<div class="bar-row"><div class="bar-head"><span>' + esc(x.name) + '</span><strong>' + x.count + '</strong></div><div class="bar-track"><div class="bar-fill" style="width:' + Math.round((x.count / maxB) * 100) + '%;background:' + esc(x.color || '#1f6feb') + '"></div></div></div>';
    }}).join('');
  }}
  function renderChips() {{
    var list = ['All', 'Critical', 'High', 'Medium', 'Low'];
    var wrap = document.getElementById('sevChips');
    wrap.innerHTML = list.map(function (s) {{ return '<button type="button" class="chip' + (state.severity === s ? ' active' : '') + '" data-s="' + s + '">' + s + '</button>'; }}).join('');
    Array.prototype.forEach.call(wrap.querySelectorAll('[data-s]'), function (btn) {{
      btn.addEventListener('click', function () {{ state.severity = btn.getAttribute('data-s'); renderChips(); renderTables(); }});
    }});
  }}
  function renderTables() {{
    var q = state.search.toLowerCase();
    var findings = (DATA.findings || []).filter(function (f) {{
      if (state.severity !== 'All' && f.severity !== state.severity) return false;
      if (!q) return true;
      return [f.title, f.source_name, f.category, f.reason, f.uploaded_by_name].some(function (v) {{ return String(v || '').toLowerCase().indexOf(q) !== -1; }});
    }});
    document.getElementById('findingsBody').innerHTML = findings.length ? findings.map(function (f) {{
      var who = 'By ' + esc(f.uploaded_by_name || 'Team Member') + (f.resolved_by_name ? '<br/><span style="color:#047857">Resolved by ' + esc(f.resolved_by_name) + '</span>' : '');
      return '<tr><td><span class="pill sev-' + esc(f.severity) + '">' + esc(f.severity) + '</span></td><td><strong>' + esc(f.title) + '</strong><br/><span style="font-size:12px;color:#64748b">' + esc(f.category) + ' · ' + esc(f.source_name) + '</span></td><td>' + esc(f.reason) + '<br/><strong>Check:</strong> ' + esc(f.recommendation) + '</td><td><span class="pill st-' + esc(f.status) + '">' + esc(f.status) + '</span></td><td style="font-size:12px">' + who + '</td></tr>';
    }}).join('') : '<tr><td colspan="5" style="text-align:center;color:#64748b;padding:18px">No matching issues found.</td></tr>';
    document.getElementById('uploadsBody').innerHTML = (DATA.uploads || []).map(function (u) {{
      return '<tr><td><strong>' + esc(u.file_name) + '</strong></td><td>' + esc(u.source_type) + '</td><td>' + esc(u.uploaded_by_name) + '</td><td>' + esc(u.uploaded_at_label) + '</td><td>' + Number(u.total_records || 0).toLocaleString() + '</td><td>' + Number(u.records_rejected || 0).toLocaleString() + '</td></tr>';
    }}).join('');
  }}
  Array.prototype.forEach.call(document.querySelectorAll('#volLegend [data-layer]'), function (btn) {{
    btn.addEventListener('click', function () {{
      var k = btn.getAttribute('data-layer');
      state.layers[k] = !state.layers[k];
      btn.classList.toggle('off', !state.layers[k]);
      renderVolume();
    }});
  }});
  document.getElementById('searchInput').addEventListener('input', function (e) {{ state.search = e.target.value.trim(); renderTables(); }});
  renderKpis(); renderVolume(); renderQuality(); renderChips(); renderTables();
}})();
</script>
</body>
</html>"""
    return html_doc.encode("utf-8")
