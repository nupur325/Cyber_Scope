"""Server-side Excel (.xlsx), Interactive HTML (.html), and Visual PDF (.pdf) report builders."""

from io import BytesIO
from xml.sax.saxutils import escape as xml_escape

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from app.excel_dashboard import add_dashboard
from app.html_report_builder import build_html_report  # noqa: F401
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
        ("Total Logs Checked", stats["total_records"], "Complete & Valid Data", round(float(breakdown["complete_pct"]) / 100.0, 4)),
        ("Valid Logs Accepted", stats["accepted_records"], "Blank Fields", round(float(breakdown["missing_pct"]) / 100.0, 4)),
        ("Skipped / Rejected Rows", stats["rejected_records"], "Bad Date/Time", round(float(breakdown["invalid_pct"]) / 100.0, 4)),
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
                if isinstance(val, float):
                    cell.number_format = "0.0%"
                elif isinstance(val, int):
                    cell.number_format = "#,##0"
        ws.row_dimensions[r].height = 20
        r += 1

    # Restored Summary tables: Data Completeness, Severity Level & Open Issue Type
    r += 1  # Row 21
    tbl_start = r
    for col_i, title in (
        (1, "Data Completeness"),
        (2, "Share (%)"),
        (3, "Severity Level"),
        (4, "Issues"),
    ):
        cell = ws.cell(row=r, column=col_i, value=title)
        cell.font = white_bold
        cell.fill = header_fill
        cell.border = border
        cell.alignment = Alignment(horizontal="left" if col_i in (1, 3) else "right", vertical="center")
    ws.row_dimensions[r].height = 21

    comp_rows = [
        ("Complete & Valid", round(float(breakdown.get("complete_pct", 0)), 1)),
        ("Blank Fields", round(float(breakdown.get("missing_pct", 0)), 1)),
        ("Bad Date/Time", round(float(breakdown.get("invalid_pct", 0)), 1)),
    ]
    sev_counts = {"Critical": 0, "High": 0, "Medium": 0, "Low": 0}
    for f in data.get("findings") or []:
        s_lbl = str(f.get("severity") or "Low").strip()
        sev_counts[s_lbl if s_lbl in sev_counts else "Low"] += 1
    sev_rows = [(s_lbl, sev_counts[s_lbl]) for s_lbl in ("Critical", "High", "Medium", "Low")]

    for offset in range(max(len(comp_rows), len(sev_rows))):
        rr = tbl_start + 1 + offset
        if offset < len(comp_rows):
            c1 = ws.cell(row=rr, column=1, value=comp_rows[offset][0])
            c2 = ws.cell(row=rr, column=2, value=comp_rows[offset][1])
            c1.font, c2.font = body_font, body_font
            c1.border, c2.border = border, border
            c2.number_format = "0.0"
            c2.alignment = Alignment(horizontal="right", vertical="center")
        if offset < len(sev_rows):
            c3 = ws.cell(row=rr, column=3, value=sev_rows[offset][0])
            c4 = ws.cell(row=rr, column=4, value=sev_rows[offset][1])
            c3.font, c4.font = body_font, body_font
            c3.border, c4.border = border, border
            c4.number_format = "#,##0"
            c4.alignment = Alignment(horizontal="right", vertical="center")
        ws.row_dimensions[rr].height = 19

    type_hdr_row = tbl_start + 6
    for col_i, title in ((1, "Open Issue Type"), (2, "Count")):
        cell = ws.cell(row=type_hdr_row, column=col_i, value=title)
        cell.font = white_bold
        cell.fill = header_fill
        cell.border = border
        cell.alignment = Alignment(horizontal="left" if col_i == 1 else "right", vertical="center")
    ws.row_dimensions[type_hdr_row].height = 21

    issue_type_items = data.get("issues_by_type") or [{"name": "No Open Issues", "count": 0}]
    for idx_t, itm in enumerate(issue_type_items, 1):
        rr = type_hdr_row + idx_t
        c1 = ws.cell(row=rr, column=1, value=str(itm.get("name", "")))
        c2 = ws.cell(row=rr, column=2, value=int(itm.get("count", 0)))
        c1.font, c2.font = body_font, body_font
        c1.border, c2.border = border, border
        c2.number_format = "#,##0"
        c2.alignment = Alignment(horizontal="right", vertical="center")
        ws.row_dimensions[rr].height = 19

    # Explicit dashboard canvas column widths & hide gridlines on Summary so charts never overlap
    ws.views.sheetView[0].showGridLines = False
    ws.column_dimensions["A"].width = 27
    ws.column_dimensions["B"].width = 17
    ws.column_dimensions["C"].width = 29
    ws.column_dimensions["D"].width = 17
    ws.column_dimensions["E"].width = 3
    for col_idx in range(6, 24):
        ws.column_dimensions[get_column_letter(col_idx)].width = 11.4
    ws.column_dimensions["N"].width = 3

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
                c.number_format = "#,##0" if isinstance(v, int) else "#,##0.#"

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

    add_dashboard(wb, data)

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
