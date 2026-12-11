import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { rtl, vite } from "./helpers/dom.ts";
import { manilaDate, manilaToday } from "../../tests/helpers/dates.mjs";

const { render, screen, within, cleanup } = rtl;
const { StaffDashboardPage, greetingFor } = await vite.ssrLoadModule("/src/components/StaffDashboardPage.tsx");

const originalFetch = globalThis.fetch;
test.afterEach(() => { cleanup(); globalThis.fetch = originalFetch; });
test.after(async () => { await vite.close(); });

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
const staff = { user_id: "s1", role_id: 2, first_name: "Sam", last_name: "Santos", email: "sam@valment.test", role: { role_name: "Staff" } };
const hotel = { hotel_id: 8, name: "Maison Valment" };
const room = { room_id: 51, hotel_id: 8, room_number: "102", room_type: "Deluxe", capacity: 2, grace_period_minutes: 15, price_per_night: 2500, status: "Available", hotel };
const table = { table_id: 22, restaurant_id: 2, table_number: "3", capacity: 4, grace_period_minutes: 15, status: "Available", restaurant: { restaurant_id: 2, name: "Sakura Table" } };
const guest = (name: string) => ({ first_name: name, last_name: "Guest", email: `${name}@x.test` });
const createdDaysAgo = (days: number) => `${manilaDate(-days)}T04:00:00Z`;
const stay = (id: number, status: string, offset: number, extra = {}) => ({ reservation_id: id, user_id: "c", reservation_type: "HOTEL", room_id: 51, check_in_date: manilaDate(offset), check_out_date: manilaDate(offset + 1), status, payment_status: "paid", user: guest(`Stay${id}`), room, created_at: createdDaysAgo(1), ...extra });
const dinner = (id: number, status: string, offset: number, extra = {}) => ({ reservation_id: id, user_id: "c", reservation_type: "RESTAURANT", table_id: 22, reservation_date: manilaDate(offset), start_time: "18:00:00", end_time: "20:00:00", status, payment_status: "paid", user: guest(`Dinner${id}`), restaurant_table: table, created_at: createdDaysAgo(0), ...extra });

const reservations = [
    stay(1, "Confirmed", 0), stay(2, "Pending", 2), stay(3, "Pending", 5), stay(4, "Confirmed", 9), stay(5, "Confirmed", 12), stay(6, "Pending", 20),
    stay(7, "Cancelled", 3, { payment_status: "refunded", created_at: createdDaysAgo(3) }), stay(8, "Completed", -4, { created_at: createdDaysAgo(20) }),
    dinner(11, "Confirmed", 0), dinner(12, "Rejected", 4, { payment_status: "refunded" }), dinner(13, "Pending", 1, { payment_status: "unpaid" }),
];

const renderDashboard = (data = reservations) => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/reports/occupancy")) return json({ totalRooms: 4, occupiedRooms: 1, occupancyRate: 0.25 });
        if (url.includes("/dashboard")) return json({ rooms: 4 });
        if (url.includes("/reservations")) return json(data);
        if (url.includes("/rooms")) return json([room]);
        if (url.includes("/tables")) return json([table]);
        return json([]);
    }) as typeof fetch;
    return render(createElement(MemoryRouter, null, createElement(StaffDashboardPage, { user: staff })));
};

test("H110 greeting follows Asia/Manila time of day", () => {
    assert.equal(greetingFor("Sam", new Date("2026-12-10T23:30:00Z")), "Good morning, Sam"); // 07:30 Manila
    assert.equal(greetingFor("Sam", new Date("2026-12-11T05:00:00Z")), "Good afternoon, Sam"); // 13:00 Manila
    assert.equal(greetingFor("Sam", new Date("2026-12-11T11:00:00Z")), "Good evening, Sam"); // 19:00 Manila
});

test("H110 heading: greeting, one line, small role badge, no workspace eyebrow, sentence-case tiles with icons", async () => {
    renderDashboard();
    assert.ok(screen.getByRole("heading", { level: 1, name: /^Good (morning|afternoon|evening), Sam$/ }));
    assert.doesNotMatch(document.body.textContent ?? "", /STAFF WORKSPACE|HOTEL BOOKINGS|TABLE RESERVATIONS/);
    assert.ok(screen.getByText("Staff", { selector: ".staff-dashboard-badge" }));
    const tiles = await screen.findByRole("group", { name: "Dashboard summary" });
    const labels = within(tiles).getAllByRole("article").map((tile) => tile.querySelector(".stat-tile-label")?.textContent);
    assert.deepEqual(labels, ["Hotel bookings", "Dining reservations", "Room occupancy", "Pending approval"]);
    assert.equal(tiles.querySelectorAll("svg").length, 4);
    assert.ok(await within(tiles).findByText("25%"));
});

test("H110 Today panel lists today's check-ins and table bookings, with an empty state otherwise", async () => {
    renderDashboard();
    const today = await screen.findByRole("region", { name: "Today" });
    assert.ok(await within(today).findByText("Stay1 Guest"));
    assert.ok(within(today).getByText("Dinner11 Guest"));
    assert.equal(within(today).queryByText("Stay2 Guest"), null);
    cleanup();
    renderDashboard([stay(2, "Pending", 2)]);
    const empty = await screen.findByRole("region", { name: "Today" });
    assert.ok(await within(empty).findByText("No check-ins or table bookings today."));
});

test("H110 charts are labelled images with a hidden data table", async () => {
    renderDashboard();
    const perDay = await screen.findByRole("img", { name: /^New bookings per day, last 14 days/ });
    assert.equal(perDay.tagName.toLowerCase(), "svg");
    const perDayTable = screen.getByRole("table", { name: "New bookings per day, last 14 days" });
    const rows = within(perDayTable).getAllByRole("row");
    assert.equal(rows.length, 15, "header plus 14 days");
    assert.deepEqual(within(rows[0]).getAllByRole("columnheader").map((cell) => cell.textContent), ["Date", "Hotel", "Dining"]);
    const todayRow = rows.find((row) => row.querySelector("th")?.getAttribute("data-date") === manilaToday())!;
    assert.deepEqual(within(todayRow).getAllByRole("cell").map((cell) => cell.textContent), ["0", "3"]);
    assert.ok(perDayTable.closest(".visually-hidden"));
    const status = screen.getByRole("img", { name: /Reservations by status/ });
    assert.ok(status);
    const statusTable = screen.getByRole("table", { name: "Reservations by status" });
    const pendingRow = within(statusTable).getByText("Pending").closest("tr")!;
    assert.equal(within(pendingRow).getAllByRole("cell")[0].textContent, "4");
    assert.ok(await screen.findByRole("img", { name: "Room occupancy: 1 of 4 rooms occupied (25%)" }));
});

test("H110 payments, upcoming arrivals and recent activity", async () => {
    renderDashboard();
    const payments = await screen.findByRole("region", { name: "Payments" });
    assert.equal(within(payments).getByText("Paid deposits").closest("div")?.querySelector("strong")?.textContent, "8");
    assert.equal(within(payments).getByText("Refunds").closest("div")?.querySelector("strong")?.textContent, "2");
    assert.equal(within(payments).getByText("Awaiting payment").closest("div")?.querySelector("strong")?.textContent, "1");
    const arrivals = screen.getByRole("region", { name: "Upcoming arrivals" });
    const arrivalItems = within(arrivals).getAllByRole("listitem");
    assert.equal(arrivalItems.length, 5);
    assert.deepEqual(arrivalItems.map((item) => item.querySelector("strong")?.textContent), ["Stay1 Guest", "Stay2 Guest", "Stay3 Guest", "Stay4 Guest", "Stay5 Guest"]);
    assert.equal(arrivalItems[1].querySelector("time.booking-date")?.getAttribute("datetime"), manilaDate(2));
    const activity = screen.getByRole("region", { name: "Recent activity" });
    const activityItems = within(activity).getAllByRole("listitem");
    assert.ok(activityItems.length <= 5);
    assert.ok(activityItems.every((item) => item.querySelector("svg") && item.querySelector("time.booking-date")));
    assert.doesNotMatch(activity.textContent ?? "", /🏨|🍽/u);
});
