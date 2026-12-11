import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { createElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { rtl, vite } from "./helpers/dom.ts";
import { manilaDate } from "../../tests/helpers/dates.mjs";

const { render, screen, within, waitFor, cleanup, fireEvent } = rtl;
const auth = await vite.ssrLoadModule("/src/auth.tsx");
const api = await vite.ssrLoadModule("/src/api.ts");
const { ConfirmPromptHost } = await vite.ssrLoadModule("/src/components/ConfirmDialog.tsx");
const { AdminDashboard } = await vite.ssrLoadModule("/src/components/AdminPages.tsx");
const { AdminManage } = await vite.ssrLoadModule("/src/components/AdminManage.tsx");
const { AdminInventoryPage } = await vite.ssrLoadModule("/src/components/AdminInventoryPage.tsx");
const { AdminUsersPage } = await vite.ssrLoadModule("/src/components/AdminUsersPage.tsx");
const { AdminAmenitiesPage } = await vite.ssrLoadModule("/src/components/AdminAmenitiesPage.tsx");
const { AdminSupportInbox } = await vite.ssrLoadModule("/src/components/AdminSupportInbox.tsx");
const { AdminPropertySettingsPage } = await vite.ssrLoadModule("/src/components/AdminPropertySettingsPage.tsx");

const originalFetch = globalThis.fetch;
test.beforeEach(() => { api.setCsrfToken("token"); });
test.afterEach(() => { cleanup(); globalThis.fetch = originalFetch; api.clearCsrfToken(); });
test.after(async () => { await vite.close(); });

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
const admin = { user_id: "a1", role_id: 1, first_name: "Alex", last_name: "Admin", email: "alex@valment.test", role: { role_name: "Admin" } };
const mockFetch = (routes: (url: string, method: string) => unknown) => {
    globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => json(routes(String(input), init.method ?? "GET") ?? [])) as typeof fetch;
};
const renderAdmin = (element: unknown) => render(createElement(MemoryRouter, null,
    createElement(auth.AuthContext.Provider, { value: { user: admin, loading: false, error: "", sessionWarning: false, login: async () => {}, register: async () => {}, logout: async () => {}, updateProfile: async () => {} } },
        createElement(ConfirmPromptHost), element)));
const noAllCapsEyebrow = () => assert.doesNotMatch(document.body.textContent ?? "", /MAISON VALMENT &|ADMIN MANAGEMENT|ADMIN WORKSPACE/);

const hotel = { hotel_id: 8, name: "Maison Valment", address: "1 Main St", description: "", contact_number: "555", email: "", status: "Active" };
const salt = { restaurant_id: 2, hotel_id: 8, name: "Salt", address: "Lobby", contact_number: "1", status: "Active" };

test("H108 dashboard: sentence-case heading, icon tiles and quick links to pending bookings and support messages", async () => {
    mockFetch((url) => {
        if (url.includes("/reports/occupancy")) return { totalRooms: 10, occupiedRooms: 4, occupancyRate: 0.4 };
        if (url.includes("/reports/analytics")) return { range: {}, reservations: { total: 0, byStatus: {}, byType: {}, combined: 0, perDay: [] }, revenue: { paid: 0, refunded: 0, perDay: [] }, occupancy: { totalRooms: 10, occupiedRooms: 4, availableRooms: 6, occupancyRate: 0.4, perDay: [] }, support: { total: 0, byStatus: {}, perDay: [], avgResolutionHours: null }, accounts: { total: 0, byRole: {}, perDay: [] } };
        if (url.includes("/reports/revenue")) return { totalRevenue: 125000 };
        if (url.includes("/reports/")) return { summary: { totalReservations: 3 } };
        if (url.includes("/admin/users")) return [{ user_id: "1" }, { user_id: "2" }];
        if (url.includes("/reservations?status=Pending")) return [{ reservation_id: 1 }, { reservation_id: 2 }, { reservation_id: 3 }];
        if (url.includes("/support-messages")) return [{ status: "open" }, { status: "resolved" }, { status: "open" }];
        return [];
    });
    renderAdmin(createElement(AdminDashboard));
    assert.ok(screen.getByRole("heading", { level: 1, name: "Dashboard" }));
    noAllCapsEyebrow();
    const tiles = screen.getByRole("group", { name: "Dashboard summary" });
    assert.deepEqual(within(tiles).getAllByRole("article").map((tile) => tile.querySelector(".stat-tile-label")?.textContent), ["Room occupancy", "Room reservations", "Table reservations", "Revenue", "Registered users"]);
    assert.equal(tiles.querySelectorAll("svg").length, 5);
    const links = screen.getByRole("navigation", { name: "Needs attention" });
    const pending = await within(links).findByRole("link", { name: /3 bookings waiting for approval/ });
    assert.equal(pending.getAttribute("href"), "/bookings");
    const support = await within(links).findByRole("link", { name: /2 unread support messages/ });
    assert.equal(support.getAttribute("href"), "/support-inbox");
});

test("H108 bookings: shared heading, details in the booking-modal look with pills and tidy rows", async () => {
    const reservation = { reservation_id: 31, user_id: "c1", reservation_type: "HOTEL", room_id: 51, check_in_date: manilaDate(5), check_out_date: manilaDate(7), status: "Confirmed", payment_status: "paid", payment_reference: "MOCK-ABC", user: { first_name: "Ana", last_name: "Reyes", email: "ana@x.test" }, room: { room_id: 51, room_number: "102", room_type: "Deluxe" } };
    mockFetch((url) => {
        if (url.includes("/reservations/31")) return reservation;
        if (url.includes("/reservations")) return [reservation];
        return [];
    });
    renderAdmin(createElement(AdminManage));
    assert.ok(screen.getByRole("heading", { level: 1, name: "Bookings" }));
    fireEvent.click(await screen.findByRole("button", { name: "View reservation 31" }));
    const dialog = await screen.findByRole("dialog", { name: "Reservation #31" });
    noAllCapsEyebrow();
    assert.ok(dialog.classList.contains("booking-modal"));
    assert.ok(within(dialog).getByText("Confirmed").classList.contains("reservation-status"));
    assert.ok(within(dialog).getByText("Paid"));
    assert.ok(within(dialog).getByText("Room 102 · Deluxe"));
    assert.ok(within(dialog).getByText("Check-in"));
    assert.doesNotMatch(dialog.textContent ?? "", /Check-in Date|Reservation Status|\d{4}-\d{2}-\d{2}/);
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => assert.ok(!screen.queryByRole("dialog"), "Esc closes the details"));
});

test("H108 tables: plain labels, restaurant names, numeric order, status pills, tiles and an 'Edit table 3' modal", async () => {
    const table = (table_id: number, table_number: string) => ({ table_id, restaurant_id: 2, table_number, capacity: 4, grace_period_minutes: 15, status: "Available" });
    mockFetch((url) => {
        if (url.includes("/media/")) return [];
        if (url.includes("/amenities")) return [];
        if (url.includes("/restaurants")) return [salt];
        if (url.includes("/tables")) return [table(1, "12"), table(2, "3")];
        return [];
    });
    renderAdmin(createElement(AdminInventoryPage, { kind: "tables" }));
    assert.ok(screen.getByRole("heading", { level: 1, name: "Tables" }));
    const grid = await screen.findByRole("table");
    assert.deepEqual(within(grid).getAllByRole("columnheader").map((cell) => cell.textContent), ["Photo", "Table", "Restaurant", "Seats", "Grace period", "Status", "Actions"]);
    const rows = within(grid).getAllByRole("row").slice(1);
    assert.deepEqual(rows.map((row) => within(row).getByText(/^Table \d+$/).textContent), ["Table 3", "Table 12"]);
    assert.ok(await within(rows[0]).findByText("Salt"));
    assert.ok(within(rows[0]).getByText("Available").classList.contains("reservation-status"));
    const tiles = screen.getByRole("group", { name: "Tables summary" });
    assert.equal(tiles.querySelectorAll("svg").length, 2);
    fireEvent.click(within(rows[0]).getByRole("button", { name: "Edit Table 3" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit table 3" });
    noAllCapsEyebrow();
    assert.ok(dialog.classList.contains("booking-modal"));
    const restaurant = within(dialog).getByRole("combobox", { name: /^Restaurant/ }) as HTMLSelectElement;
    assert.equal(restaurant.selectedOptions[0]?.textContent, "Salt", "restaurants are chosen by name");
});

test("H108 rooms: ₱ prices and an 'Add room' modal", async () => {
    mockFetch((url) => {
        if (url.includes("/media/")) return [];
        if (url.includes("/amenities")) return [];
        if (url.includes("/hotels")) return [hotel];
        if (url.includes("/rooms")) return [{ room_id: 5, hotel_id: 8, room_number: "102", room_type: "Deluxe Room", capacity: 2, grace_period_minutes: 30, price_per_night: 2500, status: "Available", hotel }];
        return [];
    });
    renderAdmin(createElement(AdminInventoryPage, { kind: "rooms" }));
    assert.ok(await screen.findByText("₱2,500"));
    assert.doesNotMatch(screen.getByRole("table").textContent ?? "", /Hotel ID|8 Deluxe/);
    fireEvent.click(screen.getByRole("button", { name: "Add room" }));
    assert.ok(await screen.findByRole("dialog", { name: "Add room" }));
});

test("H108 Role assignments, Amenities, Property settings and Support inbox use the shared sentence-case heading", async () => {
    mockFetch((url) => {
        if (url.includes("/hotels/8") || url.endsWith("/hotels")) return url.endsWith("/hotels") ? [hotel] : hotel;
        if (url.includes("/hotels")) return [hotel];
        return [];
    });
    for (const [element, title] of [[AdminUsersPage, "Role assignments"], [AdminAmenitiesPage, "Amenities"], [AdminPropertySettingsPage, "Property settings"], [AdminSupportInbox, "Support inbox"]] as const) {
        renderAdmin(createElement(element));
        const heading = await screen.findByRole("heading", { level: 1, name: title });
        assert.ok(heading.closest(".page-heading-block"), `${title} uses the shared heading`);
        noAllCapsEyebrow();
        cleanup();
    }
});

test("H108 no all-caps eyebrow remains on Admin or Staff pages", async () => {
    const dir = new URL("../src/components/", import.meta.url);
    const customerOnly = new Set(["CustomerHome.tsx", "HotelDiscovery.tsx"]);
    const files = (await readdir(dir)).filter((name) => name.endsWith(".tsx") && !customerOnly.has(name));
    for (const name of files) assert.doesNotMatch(await readFile(new URL(name, dir), "utf8"), /className="eyebrow"/, name);
    const app = await readFile(new URL("../src/App.tsx", import.meta.url), "utf8");
    assert.doesNotMatch(app, /className="eyebrow"/);
});
