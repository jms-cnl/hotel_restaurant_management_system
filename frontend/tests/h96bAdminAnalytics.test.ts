import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { rtl, vite } from "./helpers/dom.ts";
import { manilaDate, manilaToday } from "../../tests/helpers/dates.mjs";

const { render, screen, within, waitFor, cleanup, fireEvent } = rtl;
const auth = await vite.ssrLoadModule("/src/auth.tsx");
const { AdminDashboard } = await vite.ssrLoadModule("/src/components/AdminPages.tsx");
const reports = await vite.ssrLoadModule("/src/components/BookingDisplayPages.tsx");
const charts = await vite.ssrLoadModule("/src/components/Charts.tsx");

const originalFetch = globalThis.fetch;
test.afterEach(() => { cleanup(); globalThis.fetch = originalFetch; });
test.after(async () => { await vite.close(); });

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const admin = { user_id: "a1", role_id: 1, first_name: "Alex", last_name: "Admin", email: "alex@valment.test", role: { role_name: "Admin" } };
const withAuth = (user: unknown, element: unknown) => createElement(MemoryRouter, null,
    createElement(auth.AuthContext.Provider, { value: { user, loading: false, error: "", sessionWarning: false, login: async () => {}, register: async () => {}, logout: async () => {}, updateProfile: async () => {} } }, element));

const daysBetween = (from: string, to: string) => {
    const days: string[] = [];
    for (let day = new Date(`${from}T00:00:00Z`); day.toISOString().slice(0, 10) <= to; day.setUTCDate(day.getUTCDate() + 1)) days.push(day.toISOString().slice(0, 10));
    return days;
};
const analyticsFor = (from: string, to: string, empty = false) => {
    const days = daysBetween(from, to);
    const on = (date: string, value: number) => (!empty && date === to ? value : 0);
    return {
        range: { date_from: from, date_to: to },
        reservations: { total: empty ? 0 : 3, byStatus: { Pending: empty ? 0 : 1, Confirmed: empty ? 0 : 1, Rejected: 0, Cancelled: empty ? 0 : 1, Completed: 0 }, byType: { HOTEL: empty ? 0 : 2, RESTAURANT: empty ? 0 : 1 }, combined: empty ? 0 : 1,
            perDay: days.map((date) => ({ date, hotel: on(date, 2), restaurant: on(date, 1) })) },
        revenue: { paid: empty ? 0 : 200, refunded: empty ? 0 : 150, perDay: days.map((date) => ({ date, paid: on(date, 200) })) },
        occupancy: { totalRooms: 2, occupiedRooms: 1, availableRooms: 1, occupancyRate: 0.5, perDay: days.map((date) => ({ date, occupied: on(date, 1) })) },
        support: { total: empty ? 0 : 3, byStatus: { open: empty ? 0 : 1, resolved: empty ? 0 : 2 }, perDay: days.map((date) => ({ date, created: on(date, 1), resolved: 0 })), avgResolutionHours: empty ? null : 4.5 },
        accounts: { total: empty ? 0 : 3, byRole: { Admin: empty ? 0 : 1, Staff: empty ? 0 : 1, Customer: empty ? 0 : 1 }, perDay: days.map((date) => ({ date, created: on(date, 3) })) },
    };
};

const requests: string[] = [];
const mockDashboard = ({ empty = false, invalid = "" } = {}) => {
    requests.length = 0;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        requests.push(url);
        if (url.includes("/reports/analytics")) {
            const query = new URL(url, "http://localhost").searchParams;
            if (invalid) return json({ message: invalid }, 400);
            return json(analyticsFor(query.get("date_from")!, query.get("date_to")!, empty));
        }
        if (url.includes("/reports/occupancy")) return json({ totalRooms: 2, occupiedRooms: 1, occupancyRate: 0.5 });
        if (url.includes("/admin/users")) return json([{ user_id: "1" }, { user_id: "2" }, { user_id: "3" }, { user_id: "4" }]);
        if (url.includes("/support-messages")) return json([{ status: "open" }]);
        return json([]);
    }) as typeof fetch;
    return render(withAuth(admin, createElement(AdminDashboard)));
};
const analyticsRequests = () => requests.filter((url) => url.includes("/reports/analytics"));
const tableRows = (name: string) => within(screen.getByRole("table", { name })).getAllByRole("row");
const cells = (row: HTMLElement) => [row.querySelector("th")?.textContent, ...within(row).queryAllByRole("cell").map((cell) => cell.textContent)];

test("H96b Admin dashboard asks for the last 30 days and draws six labelled charts with hidden tables", async () => {
    mockDashboard();
    const today = manilaToday();
    await screen.findByRole("img", { name: /^New bookings per day/ });
    assert.deepEqual(analyticsRequests(), [`/api/reports/analytics?date_from=${manilaDate(-29)}&date_to=${today}`]);
    for (const title of ["New bookings per day", "Revenue per day", "Reservation status", "Room occupancy", "Support messages", "New accounts per day"]) {
        assert.ok(screen.getByRole("region", { name: title }), title);
    }
    assert.ok(screen.getByRole("img", { name: "New bookings per day: 2 hotel and 1 dining" }));
    const bookingRows = tableRows("New bookings per day");
    assert.equal(bookingRows.length, 31, "header plus 30 days");
    assert.deepEqual(cells(bookingRows.at(-1)!).slice(1), ["2", "1"]);

    const revenue = screen.getByRole("region", { name: "Revenue per day" });
    assert.ok(within(revenue).getByText("₱200 paid · ₱150 refunded"));
    assert.deepEqual(cells(tableRows("Revenue per day").at(-1)!).slice(1), ["₱200"]);

    const status = screen.getByRole("region", { name: "Reservation status" });
    assert.ok(within(status).getByRole("img", { name: /Reservations by status: 1 pending, 1 confirmed/ }));
    const typeRows = tableRows("Reservations by type").map(cells);
    assert.deepEqual(typeRows, [["Hotel", "2"], ["Dining", "1"], ["Combined", "1"]]);

    const occupancy = screen.getByRole("region", { name: "Room occupancy" });
    assert.ok(within(occupancy).getByRole("img", { name: "Occupancy now: 50%" }));
    assert.deepEqual(cells(tableRows("Rooms occupied per day").at(-1)!).slice(1), ["1"]);

    const support = screen.getByRole("region", { name: "Support messages" });
    assert.match(support.textContent ?? "", /1 open · 2 resolved/);
    assert.match(support.textContent ?? "", /4\.5 h/);
    assert.deepEqual(cells(tableRows("Support messages per day").at(-1)!).slice(1), ["1", "0"]);

    assert.deepEqual(tableRows("New accounts by role").map(cells), [["Admin", "1"], ["Staff", "1"], ["Customer", "1"]]);

    const tiles = screen.getByRole("group", { name: "Dashboard summary" });
    const note = (label: string) => within(tiles).getByText(label).closest("article")?.querySelector(".stat-tile-note")?.textContent;
    await waitFor(() => assert.equal(within(tiles).getByText("Room reservations").closest("article")?.querySelector(".stat-tile-value")?.textContent, "2"));
    assert.equal(note("Room reservations"), "Booked in the last 30 days");
    assert.equal(note("Revenue"), "Paid in the last 30 days");
    assert.equal(note("Registered users"), "3 new in the last 30 days");
    assert.equal(note("Room occupancy"), "1 of 2 rooms occupied now");
});

test("H96b presets and a custom range re-request analytics with the right dates", async () => {
    mockDashboard();
    const today = manilaToday();
    await screen.findByRole("img", { name: /^New bookings per day/ });
    const range = screen.getByRole("group", { name: "Date range" });
    fireEvent.click(within(range).getByRole("button", { name: "Last 7 days" }));
    await waitFor(() => assert.equal(analyticsRequests().at(-1), `/api/reports/analytics?date_from=${manilaDate(-6)}&date_to=${today}`));
    assert.equal(within(range).getByRole("button", { name: "Last 7 days" }).getAttribute("aria-pressed"), "true");
    await waitFor(() => assert.equal(tableRows("New bookings per day").length, 8));
    fireEvent.click(within(range).getByRole("button", { name: "This month" }));
    await waitFor(() => assert.equal(analyticsRequests().at(-1), `/api/reports/analytics?date_from=${today.slice(0, 8)}01&date_to=${today}`));
    fireEvent.click(within(range).getByRole("button", { name: "Last 90 days" }));
    await waitFor(() => assert.equal(analyticsRequests().at(-1), `/api/reports/analytics?date_from=${manilaDate(-89)}&date_to=${today}`));
    const before = analyticsRequests().length;
    fireEvent.change(within(range).getByLabelText("From"), { target: { value: "2026-11-01" } });
    fireEvent.change(within(range).getByLabelText("To"), { target: { value: "2026-11-15" } });
    assert.equal(analyticsRequests().length, before, "typing dates alone does not request");
    fireEvent.click(within(range).getByRole("button", { name: "Apply" }));
    await waitFor(() => assert.equal(analyticsRequests().at(-1), "/api/reports/analytics?date_from=2026-11-01&date_to=2026-11-15"));
    assert.equal(analyticsRequests().length, before + 1);
    await waitFor(() => assert.equal(tableRows("New bookings per day").length, 16));
});

test("H96b an invalid range shows the server message inline and the tiles still render", async () => {
    mockDashboard({ invalid: "date_from must be on or before date_to" });
    assert.ok(await screen.findByText("date_from must be on or before date_to"));
    assert.ok(screen.getByRole("group", { name: "Dashboard summary" }));
    assert.ok(screen.getByRole("navigation", { name: "Needs attention" }));
    assert.equal(screen.queryByRole("region", { name: "New bookings per day" }), null);
});

test("H96b each chart has an empty state when the range has no data", async () => {
    mockDashboard({ empty: true });
    assert.ok(await screen.findByText("No bookings in this range."));
    assert.ok(screen.getByText("No payments in this range."));
    assert.ok(screen.getByText("No support messages in this range."));
    assert.ok(screen.getByText("No new accounts in this range."));
    assert.match(screen.getByRole("region", { name: "Support messages" }).textContent ?? "", /—/);
});

test("H96b x-axis labels are thinned to at most 8 and always include the last day", () => {
    assert.deepEqual(charts.axisLabelIndexes(14), [1, 3, 5, 7, 9, 11, 13]);
    const ninety = charts.axisLabelIndexes(90);
    assert.ok(ninety.length <= 8);
    assert.equal(ninety.at(-1), 89);
    assert.deepEqual(charts.axisLabelIndexes(5), [0, 1, 2, 3, 4]);
});

test("H96b toCsv escapes quotes, commas and newlines", () => {
    assert.equal(reports.toCsv([["Date", "Booking"], ["2026-12-01", "Table 3 · Salt, Lobby"], ['Say "hi"', "line\nbreak"]]),
        'Date,Booking\r\n2026-12-01,"Table 3 · Salt, Lobby"\r\n"Say ""hi""","line\nbreak"');
});

const reservationData = { summary: { totalReservations: 2 }, reservations: [
    { reservation_type: "HOTEL", check_in_date: "2026-12-01", check_out_date: "2026-12-03", status: "Confirmed", combined_booking_id: 4, room: { room_number: "102" } },
    { reservation_type: "RESTAURANT", reservation_date: "2026-12-02", start_time: "18:00:00", end_time: "20:00:00", status: "Pending", restaurant_table: { table_number: "3", restaurant: { name: "Salt, Lobby" } } },
] };

test("H96b reportCsv matches the report table and names the file by range", () => {
    assert.equal(reports.reportCsv("reservations", reservationData),
        'Date,Type,Booking,Status,Combined\r\n2026-12-01 – 2026-12-03,Hotel,Room 102,Confirmed,Yes\r\n2026-12-02 18:00–20:00,Table,"Table 3 · Salt, Lobby",Pending,No');
    assert.equal(reports.reportCsvFilename("reservations", { date_from: "2026-12-01", date_to: "2026-12-11" }), "reservations-report-2026-12-01-to-2026-12-11.csv");
    assert.equal(reports.reportCsvFilename("revenue", { date_from: "", date_to: "" }), "revenue-report-all-dates.csv");
});

const mockReports = (data: unknown) => {
    requests.length = 0;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        requests.push(url);
        return json(url.includes("/reports/reservations") ? data : []);
    }) as typeof fetch;
    return render(withAuth(admin, createElement(reports.Reports)));
};

test("H96b Reports date presets fill From and To; Custom keeps the typed dates", async () => {
    mockReports(reservationData);
    const filters = screen.getByRole("form", { name: "Report filters" });
    const dates = within(filters).getByLabelText("Dates") as HTMLSelectElement;
    const from = within(filters).getByLabelText("From") as HTMLInputElement;
    const to = within(filters).getByLabelText("To") as HTMLInputElement;
    fireEvent.change(dates, { target: { value: "last7" } });
    assert.equal(from.value, manilaDate(-6));
    assert.equal(to.value, manilaToday());
    fireEvent.change(dates, { target: { value: "today" } });
    assert.equal(from.value, manilaToday());
    fireEvent.change(dates, { target: { value: "month" } });
    assert.equal(from.value, `${manilaToday().slice(0, 8)}01`);
    fireEvent.change(from, { target: { value: "2026-10-05" } });
    assert.equal(dates.value, "custom", "typing a date switches to Custom");
    fireEvent.change(dates, { target: { value: "custom" } });
    assert.equal(from.value, "2026-10-05");
});

test("H96b Download CSV saves the loaded rows with a BOM and is disabled with no rows", async () => {
    const saved: Blob[] = [];
    const urlApi = URL as unknown as Record<string, unknown>;
    const original = { create: urlApi.createObjectURL, revoke: urlApi.revokeObjectURL };
    const anchorProto = Object.getPrototypeOf(document.createElement("a"));
    const originalClick = anchorProto.click;
    let downloadName = "";
    urlApi.createObjectURL = (blob: Blob) => { saved.push(blob); return "blob:report"; };
    urlApi.revokeObjectURL = () => {};
    anchorProto.click = function (this: HTMLAnchorElement) { downloadName = this.download; };
    try {
        mockReports(reservationData);
        const button = await screen.findByRole("button", { name: "Download CSV" });
        await waitFor(() => assert.equal((button as HTMLButtonElement).disabled, false));
        fireEvent.click(button);
        assert.equal(saved.length, 1);
        assert.equal(downloadName, "reservations-report-all-dates.csv");
        const bytes = new Uint8Array(await saved[0].arrayBuffer());
        assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf], "UTF-8 BOM");
        assert.match(await saved[0].text(), /Date,Type,Booking,Status,Combined/);
        cleanup();
        mockReports({ summary: {}, reservations: [] });
        await screen.findByText("No matching records.");
        assert.equal((screen.getByRole("button", { name: "Download CSV" }) as HTMLButtonElement).disabled, true);
    } finally {
        urlApi.createObjectURL = original.create;
        urlApi.revokeObjectURL = original.revoke;
        anchorProto.click = originalClick;
    }
});
