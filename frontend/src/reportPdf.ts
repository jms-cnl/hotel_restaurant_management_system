/**
 * H113 report PDF export. jsPDF and jspdf-autotable are loaded with import() only when Download PDF is clicked,
 * so neither is in the main chunk. jsPDF's built-in fonts have no peso sign: money is written "PHP 1,234.00" here
 * (the screen keeps ₱).
 */
import type { jsPDF as JsPdfDocument } from "jspdf";
import type { UserOptions } from "jspdf-autotable";

export type ReportPdfRow = { cells: string[]; time: string };
export type ReportPdfInput = {
    report: string;
    title: string;
    filters: { date_from: string; date_to: string };
    headers: string[];
    rows: ReportPdfRow[];
    summary?: Array<{ label: string; value: string }>;
    now?: Date;
};

/** Portrait A4 up to 6 columns; landscape when the table has more. */
export const reportPdfOrientation = (columnCount: number): "portrait" | "landscape" => columnCount > 6 ? "landscape" : "portrait";

const moneyFormat = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** 1234 as "PHP 1,234.00". */
export const pdfMoney = (value: unknown) => `PHP ${moneyFormat.format(Number.isFinite(Number(value)) ? Number(value) : 0)}`;

/** Text safe for jsPDF's built-in fonts: ₱ amounts become "PHP 1,234.00", narrow and no-break spaces become plain spaces. */
export const pdfText = (text: string) => text
    .replace(/₱\s?(-?[\d,]+(?:\.\d+)?)/g, (_, amount: string) => pdfMoney(amount.replaceAll(",", "")))
    .replaceAll("₱", "PHP ")
    .replace(/[  ]/g, " ");

/** maison-valment-<report>-<date_from>-to-<date_to>.pdf; an empty bound reads "earliest" or "latest". */
export const reportPdfFilename = (report: string, { date_from, date_to }: { date_from: string; date_to: string }) =>
    `maison-valment-${report}-${date_from || "earliest"}-to-${date_to || "latest"}.pdf`;

export const reportPdfDateRange = ({ date_from, date_to }: { date_from: string; date_to: string }) =>
    date_from && date_to ? `${date_from} to ${date_to}` : date_from ? `From ${date_from}` : date_to ? `Until ${date_to}` : "All dates";

const generatedFormat = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Manila", year: "numeric", month: "long", day: "numeric", hour: "numeric", minute: "2-digit", hourCycle: "h12" });
/** "Generated December 11, 2026, 3:04 PM (Asia/Manila)". */
export const reportPdfGenerated = (now = new Date()) => {
    const parts = generatedFormat.formatToParts(now);
    const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((entry) => entry.type === type)?.value ?? "";
    return `Generated ${part("month")} ${part("day")}, ${part("year")}, ${part("hour")}:${part("minute")} ${part("dayPeriod").toUpperCase()} (Asia/Manila)`;
};

/** The table body as text rows: the first cell carries the booking time when there is one, as on screen. */
export const reportPdfBody = (rows: ReportPdfRow[]) => rows.map(({ cells: [first = "", ...rest], time }) => [time ? `${first} ${time}` : first, ...rest].map(pdfText));

type JsPdfConstructor = new (options: { orientation: "portrait" | "landscape"; unit: "pt"; format: "a4" }) => JsPdfDocument;
type AutoTable = (doc: JsPdfDocument, options: UserOptions) => void;

/** Lays the report out on A4: heading, title, date range, generated time, summary, then the table (header row on every page) and "Page X of Y". */
export const buildReportPdf = (JsPdf: JsPdfConstructor, autoTable: AutoTable, input: ReportPdfInput) => {
    const doc = new JsPdf({ orientation: reportPdfOrientation(input.headers.length), unit: "pt", format: "a4" });
    const margin = 40;
    const width = doc.internal.pageSize.getWidth();
    const height = doc.internal.pageSize.getHeight();
    let y = margin + 8;
    doc.setFont("helvetica", "bold"); doc.setFontSize(18); doc.text("Maison Valment", margin, y);
    y += 24; doc.setFontSize(14); doc.text(pdfText(input.title), margin, y);
    doc.setFont("helvetica", "normal"); doc.setFontSize(10);
    y += 18; doc.text(pdfText(`Dates: ${reportPdfDateRange(input.filters)}`), margin, y);
    y += 14; doc.text(reportPdfGenerated(input.now), margin, y);
    for (const card of input.summary ?? []) { y += 14; doc.text(pdfText(`${card.label}: ${card.value}`), margin, y); }
    autoTable(doc, {
        head: [input.headers.map(pdfText)],
        body: reportPdfBody(input.rows),
        startY: y + 16,
        showHead: "everyPage",
        margin: { left: margin, right: margin, top: margin, bottom: margin + 10 },
        styles: { font: "helvetica", fontSize: 9, cellPadding: 5, textColor: [17, 24, 39] },
        headStyles: { fillColor: [17, 24, 39], textColor: [255, 255, 255], fontStyle: "bold" },
        alternateRowStyles: { fillColor: [243, 244, 246] },
    });
    const pages = doc.getNumberOfPages();
    doc.setFontSize(9);
    for (let page = 1; page <= pages; page += 1) {
        doc.setPage(page);
        doc.text(`Page ${page} of ${pages}`, width - margin, height - margin / 2, { align: "right" });
    }
    return doc;
};

/** Builds the PDF and saves it; jsPDF and the table plugin are fetched now, not with the app. */
export const downloadReportPdf = async (input: ReportPdfInput) => {
    const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
    buildReportPdf(jsPDF as unknown as JsPdfConstructor, autoTable as unknown as AutoTable, input).save(reportPdfFilename(input.report, input.filters));
};

/** The one entry point the Reports page calls; tests replace reportPdf.download to check the call without making a PDF. */
export const reportPdf = { download: downloadReportPdf };
