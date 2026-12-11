import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { rtl, vite } from "./helpers/dom.ts";

const { render, screen, waitFor, cleanup, fireEvent } = rtl;
const auth = await vite.ssrLoadModule("/src/auth.tsx");
const reports = await vite.ssrLoadModule("/src/components/BookingDisplayPages.tsx");
const pdf = await vite.ssrLoadModule("/src/reportPdf.ts");

const originalFetch = globalThis.fetch;
const originalDownload = pdf.reportPdf.download;
test.afterEach(() => { cleanup(); globalThis.fetch = originalFetch; pdf.reportPdf.download = originalDownload; });
test.after(async () => { await vite.close(); });

const srcRoot = path.resolve(import.meta.dirname, "../src");
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const admin = { user_id: "a1", role_id: 1, first_name: "Alex", last_name: "Admin", email: "alex@valment.test", role: { role_name: "Admin" } };
const staff = { ...admin, user_id: "s1", role: { role_name: "Staff" } };
const withAuth = (user: unknown, element: unknown) => createElement(MemoryRouter, null,
    createElement(auth.AuthContext.Provider, { value: { user, loading: false, error: "", sessionWarning: false, login: async () => {}, register: async () => {}, logout: async () => {}, updateProfile: async () => {} } }, element));

const reservationData = { summary: { totalReservations: 2 }, reservations: [
    { reservation_type: "HOTEL", check_in_date: "2026-12-01", check_out_date: "2026-12-03", status: "Confirmed", combined_booking_id: 4, room: { room_number: "102" } },
    { reservation_type: "RESTAURANT", reservation_date: "2026-12-02", start_time: "18:00:00", end_time: "20:00:00", status: "Pending", restaurant_table: { table_number: "3", restaurant: { name: "Salt, Lobby" } } },
] };

const mockReports = (user: unknown, data: unknown) => {
    globalThis.fetch = (async (input: RequestInfo | URL) => json(String(input).includes("/reports/") ? data : [])) as typeof fetch;
    return render(withAuth(user, createElement(reports.Reports)));
};

test("H113 the report table rows are what the PDF prints (time joined to the first cell)", () => {
    const table = reports.reportTableRows("reservations", reservationData);
    assert.deepEqual(table.headers, ["Date", "Type", "Booking", "Status", "Combined"]);
    assert.deepEqual(pdf.reportPdfBody(table.rows), [
        ["2026-12-01 – 2026-12-03", "Hotel", "Room 102", "Confirmed", "Yes"],
        ["2026-12-02 18:00–20:00", "Table", "Table 3 · Salt, Lobby", "Pending", "No"],
    ]);
});

test("H113 PDF money is PHP 1,234.00 (no peso glyph); the screen keeps ₱", () => {
    assert.equal(pdf.pdfMoney(1234), "PHP 1,234.00");
    assert.equal(pdf.pdfMoney(5997.6), "PHP 5,997.60");
    assert.equal(pdf.pdfMoney("not a number"), "PHP 0.00");
    assert.equal(pdf.pdfText("₱7,497 total, ₱ 500 deposit"), "PHP 7,497.00 total, PHP 500.00 deposit");
    assert.doesNotMatch(pdf.pdfText("₱"), /₱/);
    const input = reports.reportPdfInput("revenue", { totalRevenue: 7997.6, hotelRevenue: 7497.6, restaurantRevenue: 500, reservations: [] }, { date_from: "2026-12-01", date_to: "2026-12-11" });
    assert.deepEqual(input.summary, [
        { label: "Total revenue", value: "PHP 7,997.60" },
        { label: "Hotel revenue", value: "PHP 7,497.60" },
        { label: "Restaurant revenue", value: "PHP 500.00" },
    ]);
    assert.equal(input.title, "Revenue report");
    assert.match(reports.reportSummaryCards("revenue", { totalRevenue: 7997.6 })[0].value, /₱/);
});

test("H113 PDF filename, date range, generated time and orientation rule", () => {
    assert.equal(pdf.reportPdfFilename("reservations", { date_from: "2026-12-01", date_to: "2026-12-11" }), "maison-valment-reservations-2026-12-01-to-2026-12-11.pdf");
    assert.equal(pdf.reportPdfFilename("revenue", { date_from: "", date_to: "" }), "maison-valment-revenue-earliest-to-latest.pdf");
    assert.equal(pdf.reportPdfDateRange({ date_from: "2026-12-01", date_to: "2026-12-11" }), "2026-12-01 to 2026-12-11");
    assert.equal(pdf.reportPdfDateRange({ date_from: "", date_to: "" }), "All dates");
    assert.equal(pdf.reportPdfGenerated(new Date("2026-12-11T07:04:00Z")), "Generated December 11, 2026, 3:04 PM (Asia/Manila)");
    assert.equal(pdf.reportPdfOrientation(5), "portrait");
    assert.equal(pdf.reportPdfOrientation(6), "portrait");
    assert.equal(pdf.reportPdfOrientation(7), "landscape");
});

test("H113 Download PDF replaces Download CSV for Admin and Staff and calls the PDF builder with the loaded report", async () => {
    for (const user of [admin, staff]) {
        const calls: unknown[] = [];
        pdf.reportPdf.download = async (input: unknown) => { calls.push(input); };
        mockReports(user, reservationData);
        const button = await screen.findByRole("button", { name: "Download PDF" }) as HTMLButtonElement;
        assert.equal(screen.queryByRole("button", { name: /csv/i }), null);
        await waitFor(() => assert.equal(button.disabled, false));
        fireEvent.click(button);
        await waitFor(() => assert.equal(calls.length, 1));
        const input = calls[0] as Record<string, any>;
        assert.equal(input.report, "reservations");
        assert.equal(input.title, "Reservation summary");
        assert.deepEqual(input.filters, { date_from: "", date_to: "" });
        assert.deepEqual(input.headers, ["Date", "Type", "Booking", "Status", "Combined"]);
        assert.equal(input.rows.length, 2);
        cleanup();
    }
});

test("H113 Download PDF is disabled with no rows and shows a message if the PDF fails", async () => {
    mockReports(admin, { summary: {}, reservations: [] });
    await screen.findByText("No matching records.");
    assert.equal((screen.getByRole("button", { name: "Download PDF" }) as HTMLButtonElement).disabled, true);
    cleanup();
    pdf.reportPdf.download = async () => { throw new Error("chunk failed"); };
    mockReports(admin, reservationData);
    const button = await screen.findByRole("button", { name: "Download PDF" }) as HTMLButtonElement;
    await waitFor(() => assert.equal(button.disabled, false));
    fireEvent.click(button);
    assert.equal((await screen.findByRole("alert")).textContent, "The PDF could not be created. Try again.");
});

test("H113 jsPDF is only loaded on click: no static import outside reportPdf.ts, and there only import()", () => {
    const pdfSource = readFileSync(path.join(srcRoot, "reportPdf.ts"), "utf8");
    assert.match(pdfSource, /await Promise\.all\(\[import\("jspdf"\), import\("jspdf-autotable"\)\]\)/);
    assert.doesNotMatch(pdfSource, /^import\s+(?!type\b)[^;]*from\s+"jspdf/m);
    const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => { const full = path.join(dir, name); return statSync(full).isDirectory() ? files(full) : [full]; });
    for (const file of files(srcRoot).filter((name) => /\.(ts|tsx)$/.test(name) && !name.endsWith("reportPdf.ts"))) {
        assert.doesNotMatch(readFileSync(file, "utf8"), /from\s+["']jspdf|import\(["']jspdf/, path.relative(srcRoot, file));
    }
});

test("H113 no CSV code or text remains anywhere in frontend/src", () => {
    const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => { const full = path.join(dir, name); return statSync(full).isDirectory() ? files(full) : [full]; });
    const offenders = files(srcRoot)
        .filter((file) => /\.(ts|tsx|css|html|json|md)$/.test(file))
        // "%3Csvg" is a URL-encoded "<svg" in CSS data URIs, not CSV.
        .filter((file) => /csv/i.test(readFileSync(file, "utf8").replaceAll("%3Csvg", "")))
        .map((file) => path.relative(srcRoot, file));
    assert.deepEqual(offenders, []);
});

test("H113 smoke: a long report becomes a multi-page A4 PDF with the header on every page and Page X of Y", async () => {
    const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
    const rows = Array.from({ length: 90 }, (_, index) => ({ cells: [`2026-12-${String(index % 28 + 1).padStart(2, "0")}`, "Hotel", `Room ${100 + index}`, "Confirmed", "No"], time: "" }));
    const doc = pdf.buildReportPdf(jsPDF, autoTable, { report: "revenue", title: "Revenue report", filters: { date_from: "2026-12-01", date_to: "2026-12-11" }, headers: ["Date", "Type", "Booking", "Status", "Combined"], rows, summary: [{ label: "Total revenue", value: "PHP 7,497.00" }], now: new Date("2026-12-11T07:04:00Z") });
    const pages = doc.getNumberOfPages();
    assert.ok(pages >= 2, `expected several pages, got ${pages}`);
    const width = doc.internal.pageSize.getWidth();
    assert.ok(width < doc.internal.pageSize.getHeight(), "5 columns stay portrait");
    const text = doc.output();
    assert.match(text, /\(Maison Valment\) Tj/);
    assert.match(text, /\(Revenue report\) Tj/);
    assert.match(text, /\(Dates: 2026-12-01 to 2026-12-11\) Tj/);
    assert.match(text, /\(Generated December 11, 2026, 3:04 PM \\\(Asia\/Manila\\\)\) Tj/);
    assert.match(text, /\(Total revenue: PHP 7,497.00\) Tj/);
    assert.match(text, new RegExp(`\\(Page ${pages} of ${pages}\\) Tj`));
    assert.equal(text.match(/\(Combined\) Tj/g)?.length, pages, "header row repeated on every page");
    const wide = pdf.buildReportPdf(jsPDF, autoTable, { report: "x", title: "Wide", filters: { date_from: "", date_to: "" }, headers: ["1", "2", "3", "4", "5", "6", "7"], rows: [] });
    assert.ok(wide.internal.pageSize.getWidth() > wide.internal.pageSize.getHeight(), "7 columns turn landscape");
});
