"""Analyst-style 'Dashboard' sheet for the CyberScope Excel report."""

from openpyxl.chart import BarChart, DoughnutChart, LineChart, Reference
from openpyxl.chart.label import DataLabelList
from openpyxl.chart.marker import DataPoint, Marker
from openpyxl.chart.shapes import GraphicalProperties
from openpyxl.chart.text import RichText
from openpyxl.drawing.line import LineProperties
from openpyxl.drawing.text import CharacterProperties, Font as DFont, Paragraph, ParagraphProperties
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side

# CyberScope unified palette
NAVY = "162A4B"
BLUE = "166BF1"
SKY = "93C5FD"
LAVENDER = "C4B5FD"
RED = "C93A3A"
ORANGE = "E0702A"
AMBER = "D9A21B"
LOW_BLUE = "3B82F6"
GREEN = "0F9D76"
GREY = "94A3B8"
DARK_GREY = "64748B"
LIGHT = "E2E8F0"
CARD = "F4F7FC"
FONT = "Arial"

DEFAULT_ISSUE_COLORS = {
    "Missing info": "0863E4",
    "Bad date/time": "579DFA",
    "Duplicate logs": "9679F4",
    "Unusual drop": "C93A3A",
    "Unusual spike": "E0702A",
    "Stopped reporting": "B91C1C",
    "Unusual pattern": "6366F1",
}


def _text(size=900, color="334155", bold=False):
    cp = CharacterProperties(sz=size, b=bold, solidFill=color, latin=DFont(typeface=FONT))
    return RichText(p=[Paragraph(pPr=ParagraphProperties(defRPr=cp), endParaRPr=cp)])


def _no_line():
    return GraphicalProperties(ln=LineProperties(noFill=True))


def _clean(chart, width, height):
    chart.width, chart.height = width, height
    chart.roundedCorners = False
    chart.graphical_properties = _no_line()
    chart.visible_cells_only = False
    for ax in (getattr(chart, "x_axis", None), getattr(chart, "y_axis", None)):
        if ax is None:
            continue
        ax.delete = False
        ax.majorTickMark = "none"
        ax.txPr = _text()


def _labels(position="outEnd", color="334155", *, show_val=True, show_percent=False):
    dl = DataLabelList()
    dl.showVal = show_val
    dl.showPercent = show_percent
    dl.showSerName = False
    dl.showCatName = False
    dl.showLegendKey = False
    dl.showBubbleSize = False
    if position is not None:
        dl.position = position
    dl.txPr = _text(900, color, True)
    return dl


def _table(ws, row, headers, rows):
    """Write a small table on the data sheet; return (header_row, last_row)."""
    for c, h in enumerate(headers, 1):
        ws.cell(row, c, h).font = Font(name=FONT, bold=True)
    for i, values in enumerate(rows, 1):
        for c, v in enumerate(values, 1):
            ws.cell(row + i, c, v).font = Font(name=FONT)
    return row, row + len(rows)


def _vcol(ws_data, span, colors, number_format="#,##0"):
    """Vertical column chart with values on top, colored bars, and clean axes."""
    head, last = span
    ch = BarChart()
    ch.type = "col"
    ch.grouping = "clustered"
    ch.add_data(Reference(ws_data, min_col=2, min_row=head, max_row=last), titles_from_data=True)
    ch.set_categories(Reference(ws_data, min_col=1, min_row=head + 1, max_row=last))
    _clean(ch, 17.5, 7.2)
    ch.legend = None
    ch.gapWidth = 70
    ch.x_axis.tickLblPos = "low"
    ch.y_axis.tickLblPos = "low"
    ch.x_axis.graphicalProperties = GraphicalProperties(ln=LineProperties(solidFill=GREY))
    ch.y_axis.graphicalProperties = _no_line()
    ch.y_axis.majorGridlines.spPr = GraphicalProperties(ln=LineProperties(solidFill=LIGHT))
    ch.y_axis.scaling.min = 0
    ch.y_axis.number_format = number_format
    series = ch.series[0]
    series.graphicalProperties.solidFill = BLUE
    for i, color in enumerate(colors):
        pt = DataPoint(idx=i, invertIfNegative=False)
        pt.graphicalProperties.solidFill = color
        series.dPt.append(pt)
    ch.dataLabels = _labels(position="outEnd")
    ch.dataLabels.numFmt = number_format
    return ch


def _heading(ws, cell, title, subtitle):
    ws[cell] = title
    ws[cell].font = Font(name=FONT, size=12, bold=True, color=NAVY)
    below = ws.cell(ws[cell].row + 1, ws[cell].column, subtitle)
    below.font = Font(name=FONT, size=9, color=DARK_GREY)


def _card(ws, col, label, value, note, color=NAVY, number_format="General"):
    for row, val, size, bold, fg in (
        (4, label, 9, False, DARK_GREY),
        (5, value, 24, True, color),
        (6, note, 9, False, DARK_GREY),
    ):
        ws.merge_cells(start_row=row, start_column=col, end_row=row, end_column=col + 3)
        cell = ws.cell(row, col, val)
        cell.font = Font(name=FONT, size=size, bold=bold, color=fg)
        cell.alignment = Alignment(horizontal="center", vertical="center")
        for c in range(col, col + 4):
            ws.cell(row, c).fill = PatternFill("solid", fgColor=CARD)
    ws.cell(5, col).number_format = number_format


def add_dashboard(wb, data: dict) -> None:
    """Create a CyberScope-themed 'Dashboard' sheet with Doughnut, Column, Stacked Bar & Line charts."""
    for sheet in wb.worksheets:
        sheet._charts = []
        sheet.sheet_view.tabSelected = False

    ws = wb.create_sheet("Dashboard", 0)
    wd = wb.create_sheet("Chart Data")
    wd.column_dimensions["A"].width = 32
    for letter in "BCD":
        wd.column_dimensions[letter].width = 16

    ws.sheet_view.showGridLines = False
    ws.sheet_view.tabSelected = True
    wb.active = 0
    ws.column_dimensions["A"].width = 2
    for letter in "BCDEFGHIJKLMNOPQ":
        ws.column_dimensions[letter].width = 11.5
    ws.column_dimensions["J"].width = 13
    ws.row_dimensions[1].height = 28
    ws.row_dimensions[5].height = 38

    stats = data["stats"]
    ws["B1"] = data["report_title"]
    ws["B1"].font = Font(name=FONT, size=18, bold=True, color=NAVY)
    ws["B2"] = f"{data['company_name']}  |  {data['scope_label']}  |  Generated {data['generated_at_label']}"
    ws["B2"].font = Font(name=FONT, size=9, color=DARK_GREY)

    # ---- KPI cards ----
    total = stats["total_records"]
    usable = stats["accepted_records"] / total if total else 0
    score = data["health_score"]
    score_color = DARK_GREY if score is None else RED if score < 50 else ORANGE if score < 80 else GREEN
    _card(ws, 2, "HEALTH SCORE", "No data" if score is None else score,
          data.get("health_label") or "", score_color)
    _card(ws, 6, "LOGS CHECKED", total, f"{stats['total_uploads']} file(s)", number_format="#,##0")
    _card(ws, 10, "USABLE ROWS", usable, f"{stats['rejected_records']:,} skipped",
          RED if usable < 0.8 else BLUE, "0%")
    _card(ws, 14, "OPEN ISSUES", stats["open_issues"], f"{stats['critical_issues']} critical",
          RED if stats["critical_issues"] else NAVY, "#,##0")

    # ---- 1. Data quality (Doughnut / Pie chart in CyberScope colors) ----
    q = data["quality_breakdown"]
    quality = [
        ("Complete & Valid", float(q.get("complete_pct", 0)) / 100),
        ("Blank Fields", float(q.get("missing_pct", 0)) / 100),
        ("Bad Date/Time", float(q.get("invalid_pct", 0)) / 100),
    ]
    span = _table(wd, 1, ["Data quality", "Share"], quality)
    for r in range(span[0] + 1, span[1] + 1):
        wd.cell(r, 2).number_format = "0%"
    _heading(
        ws,
        "B8",
        f"Only {quality[0][1]:.0%} of data is complete and valid"
        if quality[0][1] < 0.8
        else f"{quality[0][1]:.0%} of data is complete and valid",
        "Data completeness breakdown (%)",
    )
    donut = DoughnutChart()
    donut.width, donut.height = 17.5, 7.2
    donut.holeSize = 55
    donut.firstSliceAng = 0
    donut.roundedCorners = False
    donut.graphical_properties = _no_line()
    donut.visible_cells_only = False
    donut.add_data(Reference(wd, min_col=2, min_row=span[0], max_row=span[1]), titles_from_data=True)
    donut.set_categories(Reference(wd, min_col=1, min_row=span[0] + 1, max_row=span[1]))
    donut.legend.position = "b"
    donut.legend.overlay = False
    donut.legend.txPr = _text()
    donut.dataLabels = _labels(position=None, color=NAVY, show_val=False, show_percent=True)
    for i, hex_col in enumerate((BLUE, SKY, LAVENDER)):
        pt = DataPoint(idx=i)
        pt.graphicalProperties.solidFill = hex_col
        donut.series[0].dPt.append(pt)
    ws.add_chart(donut, "B10")

    # ---- 2. Open issues by type (Vertical Column chart with values & CyberScope colors) ----
    raw_types = list(data.get("issues_by_type") or [])
    raw_types.sort(key=lambda i: -int(i.get("count", 0)))
    if raw_types:
        type_rows = [(str(i["name"]), int(i["count"])) for i in raw_types]
        type_colors = [
            str(i.get("color") or DEFAULT_ISSUE_COLORS.get(str(i["name"]), BLUE)).lstrip("#").upper()
            for i in raw_types
        ]
        span = _table(wd, 7, ["Issue type", "Open issues"], type_rows)
        _heading(ws, "J8", f"'{type_rows[0][0]}' is the most common issue", "Open issues by type")
        ws.add_chart(_vcol(wd, span, type_colors), "J10")
    else:
        _heading(ws, "J8", "No open issues", "Open issues by type")

    # ---- 3. Severity (Vertical Column chart with values & CyberScope colors, open findings only) ----
    levels = ("Critical", "High", "Medium", "Low")
    sev_colors = [RED, ORANGE, AMBER, LOW_BLUE]
    counts = dict.fromkeys(levels, 0)
    for f in data.get("findings") or []:
        if str(f.get("status", "Open")) != "Resolved":
            sev = str(f.get("severity") or "Low")
            counts[sev if sev in counts else "Low"] += 1
    next_row = span[1] + 3 if raw_types else 10
    span = _table(wd, next_row, ["Severity", "Open issues"], list(counts.items()))
    urgent = counts["Critical"] + counts["High"]
    _heading(ws, "B25", f"{urgent} open issue(s) are Critical or High", "Open issues by severity")
    ws.add_chart(_vcol(wd, span, sev_colors), "B27")

    # ---- 4. Files: valid vs skipped (Stacked Horizontal Bar from Dashboard design, CyberScope colors) ----
    files = sorted(data.get("uploads") or [], key=lambda u: -int(u.get("total_records", 0)))[:8]
    _heading(ws, "J25", "Which files lose the most rows", "Valid vs skipped rows (largest 8 files)")
    if files:
        rows = [(u.get("file_name", ""), int(u.get("records_accepted", 0)),
                 int(u.get("records_rejected", 0))) for u in files]
        head, last = _table(wd, span[1] + 3, ["File", "Valid", "Skipped"], rows)
        ch = BarChart()
        ch.type, ch.grouping, ch.overlap, ch.gapWidth = "bar", "stacked", 100, 45
        ch.add_data(Reference(wd, min_col=2, max_col=3, min_row=head, max_row=last), titles_from_data=True)
        ch.set_categories(Reference(wd, min_col=1, min_row=head + 1, max_row=last))
        _clean(ch, 17.5, 7.2)
        ch.x_axis.scaling.orientation = "maxMin"
        ch.y_axis.crosses = "min"
        ch.x_axis.tickLblPos = "low"
        ch.y_axis.tickLblPos = "low"
        ch.y_axis.scaling.min = 0
        ch.y_axis.number_format = "#,##0"
        ch.y_axis.majorGridlines.spPr = GraphicalProperties(ln=LineProperties(solidFill=LIGHT))
        ch.y_axis.graphicalProperties = _no_line()
        ch.series[0].graphicalProperties.solidFill = BLUE
        ch.series[1].graphicalProperties.solidFill = RED
        ch.legend.position = "b"
        ch.legend.overlay = False
        ch.legend.txPr = _text()
        ws.add_chart(ch, "J27")

    # ---- 5. Volume trend (Full-width Line chart from Dashboard design, CyberScope colors) ----
    series = data.get("volume_series") or []
    active = sum(1 for p in series if p.get("actual", 0) > 0)
    _heading(ws, "B42", "Log volume over time", "Events per time window, with normal range")
    if active < 3:
        ws["B44"] = (f"Not enough history for a trend: only {active} time window(s) contain logs. "
                     "At least 3 are needed.")
        ws["B44"].font = Font(name=FONT, size=10, italic=True, color=DARK_GREY)
        summary_start = 47
    else:
        rows = [(str(p.get("label", "")), int(p.get("actual", 0)),
                 round(float(p.get("expectedMin", 0)), 1), round(float(p.get("expectedMax", 0)), 1))
                for p in series]
        head, last = _table(wd, wd.max_row + 3, ["Time window", "Actual", "Normal min", "Normal max"], rows)
        line = LineChart()
        line.add_data(Reference(wd, min_col=2, max_col=4, min_row=head, max_row=last), titles_from_data=True)
        line.set_categories(Reference(wd, min_col=1, min_row=head + 1, max_row=last))
        _clean(line, 36, 7.8)
        line.y_axis.scaling.min = 0
        line.y_axis.number_format = "#,##0"
        line.y_axis.majorGridlines.spPr = GraphicalProperties(ln=LineProperties(solidFill=LIGHT))
        line.y_axis.graphicalProperties = _no_line()
        line.x_axis.tickLblSkip = max(1, len(rows) // 12)
        line.x_axis.tickMarkSkip = line.x_axis.tickLblSkip
        line.legend.position = "b"
        line.legend.overlay = False
        line.legend.txPr = _text()
        for s, color, width, dash in zip(line.series, (BLUE, GREY, DARK_GREY), (28000, 12000, 12000),
                                         (None, "dash", "dash")):
            s.smooth = False
            s.marker.symbol = "none"
            s.graphicalProperties.line.solidFill = color
            s.graphicalProperties.line.width = width
            s.graphicalProperties.line.prstDash = dash
        for i, p in enumerate(series):  # red markers only on anomalies
            if p.get("anomaly"):
                pt = DataPoint(idx=i)
                pt.marker = Marker(symbol="circle", size=7)
                pt.marker.spPr = GraphicalProperties(solidFill=RED, ln=LineProperties(solidFill=RED))
                pt.graphicalProperties.line.solidFill = BLUE
                line.series[0].dPt.append(pt)
        ws.add_chart(line, "B44")
        summary_start = 62

    # ---- Full Bordered Summary Tables on Dashboard (always rendered, even when active < 3) ----
    _heading(ws, f"B{summary_start}", "Summary Report Tables", "Complete report metadata, metrics, completeness, severity & issue counts")
    thin = Side(border_style="thin", color="D5DEEE")
    tbl_border = Border(left=thin, right=thin, top=thin, bottom=thin)
    hdr_fill = PatternFill("solid", fgColor=NAVY)
    sub_fill = PatternFill("solid", fgColor="E8F0FE")
    meta_fill = PatternFill("solid", fgColor="F8FAFC")

    def _style_merged_range(r_num: int, c_start: int, c_end: int, fill_obj):
        for c_i in range(c_start, c_end + 1):
            cell = ws.cell(r_num, c_i)
            cell.fill = fill_obj
            cell.border = tbl_border

    # Table 1: Metadata
    meta_rows = [
        ("Company", data.get("company_name", "")),
        ("File(s) Analyzed", data.get("files_label", "")),
        ("Uploaded Date & Time", data.get("uploaded_at_label", "")),
        ("Analysis Done By", data.get("analyzed_by_label", "")),
        ("Report Generated At", data.get("generated_at_label", "")),
        ("Scope / Time Range", data.get("scope_label", "")),
        ("Health Score", f"{data['health_score']}/100 ({data['health_label']})" if data.get("health_score") is not None else "No data"),
        ("Summary Takeaway", data.get("takeaway", "")),
    ]
    row_cur = summary_start + 2
    for k, v in meta_rows:
        ws.merge_cells(start_row=row_cur, start_column=2, end_row=row_cur, end_column=5)
        ws.merge_cells(start_row=row_cur, start_column=6, end_row=row_cur, end_column=17)
        ck = ws.cell(row_cur, 2, k)
        ck.font = Font(name=FONT, size=9, bold=True, color=NAVY)
        ck.alignment = Alignment(horizontal="left", vertical="center")
        cv = ws.cell(row_cur, 6, v)
        cv.font = Font(name=FONT, size=9, color="0F172A")
        cv.alignment = Alignment(wrap_text=True, vertical="center")
        _style_merged_range(row_cur, 2, 5, sub_fill)
        _style_merged_range(row_cur, 6, 17, meta_fill)
        ws.row_dimensions[row_cur].height = 24 if k == "Summary Takeaway" else 19
        row_cur += 1

    # Table 2: Metric | Value | Metric | Value (B73:Q79)
    row_cur += 1  # Row 73
    for c_start, c_end, label in (
        (2, 5, "Metric"),
        (6, 9, "Value"),
        (10, 13, "Metric"),
        (14, 17, "Value"),
    ):
        ws.merge_cells(start_row=row_cur, start_column=c_start, end_row=row_cur, end_column=c_end)
        cell = ws.cell(row_cur, c_start, label)
        cell.font = Font(name=FONT, size=9, bold=True, color="FFFFFF")
        cell.alignment = Alignment(horizontal="center", vertical="center")
        _style_merged_range(row_cur, c_start, c_end, hdr_fill)
    ws.row_dimensions[row_cur].height = 21
    row_cur += 1

    kpi_pairs = [
        ("Total Logs Checked", stats["total_records"], "Complete & Valid Data", round(float(q.get("complete_pct", 0)) / 100.0, 4)),
        ("Valid Logs Accepted", stats["accepted_records"], "Blank Fields", round(float(q.get("missing_pct", 0)) / 100.0, 4)),
        ("Skipped / Rejected Rows", stats["rejected_records"], "Bad Date/Time", round(float(q.get("invalid_pct", 0)) / 100.0, 4)),
        ("Open Issues", stats["open_issues"], "Urgent (Critical)", stats["critical_issues"]),
        ("Sudden Log Drops", stats["drop_count"], "Sources Stopped Reporting", stats["silent_sources"]),
        ("Files Analyzed", stats["total_uploads"], "Unusual Spikes", stats["spike_count"]),
    ]
    for k1, v1, k2, v2 in kpi_pairs:
        for c_start, c_end, val, is_lbl in (
            (2, 5, k1, True),
            (6, 9, v1, False),
            (10, 13, k2, True),
            (14, 17, v2, False),
        ):
            ws.merge_cells(start_row=row_cur, start_column=c_start, end_row=row_cur, end_column=c_end)
            cell = ws.cell(row_cur, c_start, val)
            if is_lbl:
                cell.font = Font(name=FONT, size=9, bold=True, color=NAVY)
                cell.alignment = Alignment(horizontal="left", vertical="center")
                _style_merged_range(row_cur, c_start, c_end, meta_fill)
            else:
                cell.font = Font(name=FONT, size=10, bold=True, color="0F172A")
                cell.alignment = Alignment(horizontal="right", vertical="center")
                if isinstance(val, float):
                    cell.number_format = "0.0%"
                elif isinstance(val, int):
                    cell.number_format = "#,##0"
                _style_merged_range(row_cur, c_start, c_end, PatternFill("solid", fgColor="FFFFFF"))
        ws.row_dimensions[row_cur].height = 19
        row_cur += 1

    # Table 3: Data Completeness | Share (%) | Severity Level | Issues (B81:Q85)
    row_cur += 1  # Row 81
    for c_start, c_end, title in (
        (2, 5, "Data Completeness"),
        (6, 9, "Share (%)"),
        (10, 13, "Severity Level"),
        (14, 17, "Issues"),
    ):
        ws.merge_cells(start_row=row_cur, start_column=c_start, end_row=row_cur, end_column=c_end)
        ch = ws.cell(row_cur, c_start, title)
        ch.font = Font(name=FONT, size=9, bold=True, color="FFFFFF")
        ch.alignment = Alignment(horizontal="center" if c_start in (6, 14) else "left", vertical="center")
        _style_merged_range(row_cur, c_start, c_end, hdr_fill)
    ws.row_dimensions[row_cur].height = 21
    row_cur += 1

    comp_tbl = [
        ("Complete & Valid", round(float(q.get("complete_pct", 0)), 1)),
        ("Blank Fields", round(float(q.get("missing_pct", 0)), 1)),
        ("Bad Date/Time", round(float(q.get("invalid_pct", 0)), 1)),
    ]
    sev_tbl = list(counts.items())
    for i in range(4):
        if i < len(comp_tbl):
            ws.merge_cells(start_row=row_cur, start_column=2, end_row=row_cur, end_column=5)
            ws.merge_cells(start_row=row_cur, start_column=6, end_row=row_cur, end_column=9)
            ws.cell(row_cur, 2, comp_tbl[i][0]).font = Font(name=FONT, size=9, color="0F172A")
            vc = ws.cell(row_cur, 6, comp_tbl[i][1])
            vc.font = Font(name=FONT, size=9, bold=True, color=NAVY)
            vc.alignment = Alignment(horizontal="right", vertical="center")
            vc.number_format = "0.0"
            _style_merged_range(row_cur, 2, 5, meta_fill)
            _style_merged_range(row_cur, 6, 9, PatternFill("solid", fgColor="FFFFFF"))
        ws.merge_cells(start_row=row_cur, start_column=10, end_row=row_cur, end_column=13)
        ws.merge_cells(start_row=row_cur, start_column=14, end_row=row_cur, end_column=17)
        ws.cell(row_cur, 10, sev_tbl[i][0]).font = Font(name=FONT, size=9, color="0F172A")
        sv_cell = ws.cell(row_cur, 14, sev_tbl[i][1])
        sv_cell.font = Font(name=FONT, size=9, bold=True, color=NAVY)
        sv_cell.alignment = Alignment(horizontal="right", vertical="center")
        sv_cell.number_format = "#,##0"
        _style_merged_range(row_cur, 10, 13, meta_fill)
        _style_merged_range(row_cur, 14, 17, PatternFill("solid", fgColor="FFFFFF"))
        ws.row_dimensions[row_cur].height = 19
        row_cur += 1

    # Table 4: Open Issue Type | Count (B87:I...)
    row_cur += 1
    for c_start, c_end, title in ((2, 5, "Open Issue Type"), (6, 9, "Count")):
        ws.merge_cells(start_row=row_cur, start_column=c_start, end_row=row_cur, end_column=c_end)
        ch = ws.cell(row_cur, c_start, title)
        ch.font = Font(name=FONT, size=9, bold=True, color="FFFFFF")
        ch.alignment = Alignment(horizontal="center" if c_start == 6 else "left", vertical="center")
        _style_merged_range(row_cur, c_start, c_end, hdr_fill)
    ws.row_dimensions[row_cur].height = 21
    row_cur += 1

    issue_tbl = [(str(i["name"]), int(i["count"])) for i in raw_types] or [("No Open Issues", 0)]
    for name, cnt in issue_tbl:
        ws.merge_cells(start_row=row_cur, start_column=2, end_row=row_cur, end_column=5)
        ws.merge_cells(start_row=row_cur, start_column=6, end_row=row_cur, end_column=9)
        ws.cell(row_cur, 2, name).font = Font(name=FONT, size=9, color="0F172A")
        cnt_cell = ws.cell(row_cur, 6, cnt)
        cnt_cell.font = Font(name=FONT, size=9, bold=True, color=NAVY)
        cnt_cell.alignment = Alignment(horizontal="right", vertical="center")
        cnt_cell.number_format = "#,##0"
        _style_merged_range(row_cur, 2, 5, meta_fill)
        _style_merged_range(row_cur, 6, 9, PatternFill("solid", fgColor="FFFFFF"))
        ws.row_dimensions[row_cur].height = 19
        row_cur += 1
