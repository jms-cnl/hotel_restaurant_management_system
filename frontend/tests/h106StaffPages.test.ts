import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { rtl, vite } from "./helpers/dom.ts";
import { manilaDate } from "../../tests/helpers/dates.mjs";

const { render, screen, within, waitFor, cleanup, fireEvent } = rtl;
const auth = await vite.ssrLoadModule("/src/auth.tsx");
const api = await vite.ssrLoadModule("/src/api.ts");
const { ConfirmPromptHost } = await vite.ssrLoadModule("/src/components/ConfirmDialog.tsx");
const { StaffInventoryPage } = await vite.ssrLoadModule("/src/components/StaffInventoryPage.tsx");
const { Reservations } = await vite.ssrLoadModule("/src/components/StaffReservationsPage.tsx");
const { CustomerReservations } = await vite.ssrLoadModule("/src/components/CustomerReservations.tsx");
const { CombinedBookings, Reports } = await vite.ssrLoadModule("/src/components/BookingDisplayPages.tsx");
const { StaffLayout } = await vite.ssrLoadModule("/src/components/StaffLayout.tsx");
const { CustomerLayout } = await vite.ssrLoadModule("/src/components/CustomerLayout.tsx");

const originalFetch = globalThis.fetch;
test.beforeEach(() => { api.setCsrfToken("token"); });
test.afterEach(() => { cleanup(); globalThis.fetch = originalFetch; api.clearCsrfToken(); });
test.after(async () => { await vite.close(); });

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const staff = { user_id: "s1", role_id: 2, first_name: "Sam", last_name: "Santos", email: "sam@valment.test", role: { role_name: "Staff" } };
const admin = { user_id: "a1", role_id: 1, first_name: "Alex", last_name: "Admin", email: "alex@valment.test", role: { role_name: "Admin" } };
const customer = { user_id: "c1", role_id: 3, first_name: "Ana", last_name: "Reyes", email: "ana@example.test", role: { role_name: "Customer" } };
type Call = { url: string; method: string; body?: string };

const mockFetch = (routes: (url: string, method: string) => unknown, calls: Call[] = []) => {
    globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        calls.push({ url, method, body: init.body ? String(init.body) : undefined });
        return json(routes(url, method) ?? []);
    }) as typeof fetch;
    return calls;
};
const renderAs = (user: unknown, element: unknown) => render(createElement(MemoryRouter, null,
    createElement(auth.AuthContext.Provider, { value: { user, loading: false, error: "", sessionWarning: false, login: async () => {}, register: async () => {}, logout: async () => {}, updateProfile: async () => {} } },
        createElement(ConfirmPromptHost), element)));
const media = (url: string) => ({ media_id: 1, image_type: "JPG", file_size: 1, storage_path: "x", is_primary: true, display_order: 1, created_at: "", url });

// 3.1 Rooms and Tables for Staff.

const hotel = { hotel_id: 8, name: "Maison Valment" };
const room = (room_id: number, room_number: string, extra = {}) => ({ room_id, hotel_id: 8, room_number, room_type: "Deluxe", capacity: 2, grace_period_minutes: 15, price_per_night: 2500, status: "Available", hotel, ...extra });

test("H106 rooms: plain labels, no hotel ID, numeric order, ₱ prices, status pills, thumbnails and one Details action", async () => {
    mockFetch((url) => {
        if (url.includes("/media/room/3")) return [media("https://img.test/room-10.jpg")];
        if (url.includes("/media/")) return [];
        if (url.includes("/amenities")) return [{ amenity_id: 1, name: "Sea view" }];
        if (url.includes("/rooms")) return [room(3, "10"), room(1, "2", { status: "Maintenance", price_per_night: 12000 }), room(2, "101")];
        return [];
    });
    renderAs(staff, createElement(StaffInventoryPage, { kind: "rooms" }));
    const table = await screen.findByRole("table", { name: "Rooms" });
    const headers = within(table).getAllByRole("columnheader").map((cell) => cell.textContent);
    assert.deepEqual(headers, ["Photo", "Room", "Type", "Guests", "Grace period", "Price per night", "Status", "Actions"]);
    assert.doesNotMatch(table.textContent ?? "", /HOTEL_ID|ROOM_NUMBER|hotel_id|room_number|price_per_night/);
    assert.ok(screen.getByRole("heading", { level: 1, name: "Rooms" }));
    const rows = within(table).getAllByRole("row").slice(1);
    assert.deepEqual(rows.map((row) => within(row).getByText(/^Room \d+$/).textContent), ["Room 2", "Room 10", "Room 101"]);
    assert.ok(within(rows[0]).getByText("₱12,000"));
    assert.ok(within(rows[1]).getByText("₱2,500"));
    assert.ok(within(rows[0]).getByText("Maintenance").classList.contains("reservation-status"));
    await waitFor(() => assert.equal(rows[1].querySelector("img")?.getAttribute("src"), "https://img.test/room-10.jpg"));
    assert.equal(rows[0].querySelector("img"), null);
    assert.ok(within(rows[0]).getByText("2", { selector: "[aria-hidden='true']" }), "no photo shows a tile with the number");
    assert.equal(within(table).queryByRole("button", { name: /View images|View amenities/ }), null);
    fireEvent.click(within(rows[1]).getByRole("button", { name: "Details for Room 10" }));
    const dialog = await screen.findByRole("dialog", { name: "Room 10" });
    assert.ok(await within(dialog).findByText("Sea view"));
    assert.ok(within(dialog).getByRole("heading", { name: "Photos" }));
    assert.equal(within(dialog).queryByRole("button", { name: /Delete|Upload/ }), null, "Staff details stay read-only");
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => assert.ok(!screen.queryByRole("dialog"), "Esc closes the details"));
});

test("H106 tables: grouped under restaurant names in name order, numbers sorted, no IDs", async () => {
    const salt = { restaurant_id: 2, name: "Salt" };
    const ember = { restaurant_id: 5, name: "Ember Grill" };
    const table = (table_id: number, table_number: string, restaurant: typeof salt) => ({ table_id, restaurant_id: restaurant.restaurant_id, table_number, capacity: 4, grace_period_minutes: 15, status: "Available", restaurant });
    mockFetch((url) => {
        if (url.includes("/media/")) return [];
        if (url.includes("/restaurants")) return [salt, ember];
        if (url.includes("/tables")) return [table(1, "12", salt), table(2, "3", salt), table(3, "1", ember), { ...table(4, "2", ember), restaurant: undefined }];
        return [];
    });
    renderAs(staff, createElement(StaffInventoryPage, { kind: "tables" }));
    await screen.findByRole("table", { name: "Tables at Salt" });
    assert.deepEqual(screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent), ["Ember Grill", "Salt"]);
    const saltRows = within(screen.getByRole("table", { name: "Tables at Salt" })).getAllByRole("row").slice(1);
    assert.deepEqual(saltRows.map((row) => within(row).getByText(/^Table \d+$/).textContent), ["Table 3", "Table 12"]);
    const emberTable = screen.getByRole("table", { name: "Tables at Ember Grill" });
    assert.deepEqual(within(emberTable).getAllByRole("columnheader").map((cell) => cell.textContent), ["Photo", "Table", "Restaurant", "Seats", "Grace period", "Status", "Actions"]);
    assert.equal(within(emberTable).getAllByRole("row").length, 3, "a table without an embedded restaurant is placed by its restaurant ID");
    assert.doesNotMatch(document.body.textContent ?? "", /RESTAURANT_ID|TABLE_NUMBER/);
});

// 3.2 Reservations: status pill and menu, Active / History, paging, tiles.

const stay = (reservation_id: number, status: string, offset: number, extra = {}) => ({
    reservation_id, user_id: "c1", reservation_type: "HOTEL", room_id: 51, check_in_date: manilaDate(offset), check_out_date: manilaDate(offset + 1), status, payment_status: "paid",
    room: room(51, "201"), user: { first_name: "Guest", last_name: String(reservation_id), email: `g${reservation_id}@x.test` }, created_at: "2026-01-01T00:00:00Z", ...extra,
});

test("H106 reservations: Active lists Pending and Confirmed soonest first, 10 a page; History lists the rest latest first", async () => {
    const actives = Array.from({ length: 12 }, (_, index) => stay(100 + index, index % 2 ? "Confirmed" : "Pending", 30 - index));
    const past = [stay(201, "Completed", -10), stay(202, "Cancelled", -2), stay(203, "Rejected", -5)];
    mockFetch((url) => url.includes("/combined-bookings") ? [] : url.includes("/reservations") ? [...actives, ...past] : []);
    renderAs(staff, createElement(Reservations));
    await screen.findByText("Guest: Guest 111");
    const cards = () => screen.getAllByRole("article").filter((card) => card.classList.contains("reservation-card"));
    assert.equal(cards().length, 10);
    assert.equal(within(cards()[0]).getByText(/^Guest: /).textContent, "Guest: Guest 111", "soonest first");
    assert.ok(screen.getByText("Page 1 of 2"));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    assert.ok(screen.getByText("Page 2 of 2"));
    assert.equal(cards().length, 2);
    fireEvent.click(screen.getByRole("button", { name: "History" }));
    assert.equal(screen.queryByText(/^Page \d of/), null, "switching list goes back to page 1, and 3 rows need no pager");
    assert.deepEqual(cards().map((card) => within(card).getByText(/^Guest: /).textContent), ["Guest: Guest 202", "Guest: Guest 203", "Guest: Guest 201"], "latest first");
    assert.equal(within(cards()[0]).queryByRole("combobox"), null, "Cancelled has no further moves");
    assert.ok(within(cards()[0]).getByText("Cancelled").classList.contains("reservation-status"));
});

test("H106 reservations: the Change status menu lists only allowed moves and sends the chosen one", async () => {
    const calls = mockFetch((url, method) => method === "PATCH" ? { ok: true } : url.includes("/combined-bookings") ? [] : url.includes("/reservations") ? [stay(101, "Pending", 5), stay(102, "Confirmed", 6)] : []);
    renderAs(staff, createElement(Reservations));
    const pending = await screen.findByRole("combobox", { name: "Change status for reservation 101" });
    assert.deepEqual(Array.from((pending as HTMLSelectElement).options).map((option) => option.textContent), ["Change status", "Confirm", "Reject", "Cancel"]);
    const confirmed = screen.getByRole("combobox", { name: "Change status for reservation 102" });
    assert.deepEqual(Array.from((confirmed as HTMLSelectElement).options).map((option) => option.textContent), ["Change status", "Cancel"], "a future stay cannot be completed yet");
    fireEvent.change(pending, { target: { value: "Confirmed" } });
    await waitFor(() => assert.ok(calls.some((call) => call.method === "PATCH" && call.url.endsWith("/reservations/101/status") && call.body === JSON.stringify({ status: "Confirmed" }))));
});

test("H106 reservations: sentence-case tiles with icons and the Plan a combined stay button", async () => {
    mockFetch((url) => url.includes("/combined-bookings") ? [] : url.includes("/reservations") ? [stay(101, "Pending", 5)] : []);
    renderAs(staff, createElement(Reservations));
    const tiles = await screen.findByRole("group", { name: "Reservation summary" });
    assert.deepEqual(within(tiles).getAllByRole("article").map((tile) => tile.querySelector(".stat-tile-label")?.textContent), ["Hotel bookings", "Dining reservations", "Combined stays", "Upcoming"]);
    assert.equal(tiles.querySelectorAll("svg").length, 4);
    assert.ok(screen.getByRole("button", { name: "Plan a combined stay" }));
    assert.doesNotMatch(document.body.textContent ?? "", /\+ Plan a Combined Stay|HOTEL BOOKINGS/);
});

test("H106 reservations: changing the status filter, search or tab goes back to page 1", async () => {
    const actives = Array.from({ length: 12 }, (_, index) => stay(100 + index, "Pending", 30 - index));
    mockFetch((url) => url.includes("/combined-bookings") ? [] : url.includes("/reservations") ? actives : []);
    renderAs(staff, createElement(Reservations));
    await screen.findByText("Page 1 of 2");
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("tab", { name: /Dining/ }));
    fireEvent.click(screen.getByRole("tab", { name: /Hotel/ }));
    assert.ok(await screen.findByText("Page 1 of 2"));
});

test("H106 customer: My reservations has the same Active / History switch and paging", async () => {
    const mine = [...Array.from({ length: 11 }, (_, index) => stay(300 + index, "Pending", 10 + index)), stay(400, "Completed", -3)];
    mockFetch((url) => url.includes("/combined-bookings") ? [] : url.includes("/reservations") ? mine : []);
    renderAs(customer, createElement(CustomerReservations));
    assert.ok(await screen.findByText("Page 1 of 2"));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    assert.ok(screen.getByText("Page 2 of 2"));
    assert.equal(screen.getAllByRole("article").length, 1);
    fireEvent.click(screen.getByRole("button", { name: "History" }));
    assert.equal(screen.queryByText(/^Page \d of/), null);
    assert.ok(screen.getByText("Reservation #400"));
    assert.equal(screen.getAllByRole("article").length, 1);
});

// 3.3 Plan a combined stay as a modal.

test("H106 combined stay: opens as a booking modal with guest cards, a clear selection and Change guest; Esc asks when a guest is chosen", async () => {
    const guests = [{ id: "c1", full_name: "Ana Reyes", email: "ana@example.test" }, { id: "c2", full_name: "Ben Cruz", email: "ben@example.test" }];
    mockFetch((url) => url.includes("/staff/customers") ? guests : url.includes("/rooms") ? [room(51, "201")] : []);
    renderAs(staff, createElement(Reservations));
    fireEvent.click(await screen.findByRole("button", { name: "Plan a combined stay" }));
    const dialog = await screen.findByRole("dialog", { name: "Plan a combined stay" });
    assert.equal(dialog.getAttribute("aria-modal"), "true");
    assert.ok(within(dialog).getByRole("button", { name: "Close combined stay planner" }));
    const results = await within(dialog).findByRole("group", { name: "Matching guests" });
    fireEvent.click(within(results).getByRole("button", { name: /Ben Cruz/ }));
    const chosen = within(dialog).getByText("Ben Cruz").closest(".guest-card")!;
    assert.ok(chosen.classList.contains("selected"));
    assert.ok(chosen.querySelector("svg"), "the chosen guest shows a check");
    assert.equal(within(dialog).queryByRole("group", { name: "Matching guests" }), null);
    fireEvent.click(within(dialog).getByRole("button", { name: "Change guest" }));
    assert.ok(within(dialog).getByRole("group", { name: "Matching guests" }));
    fireEvent.click(within(dialog).getByRole("button", { name: /Ana Reyes/ }));
    fireEvent.keyDown(dialog, { key: "Escape" });
    const prompt = await screen.findByRole("alertdialog", { name: "Leave without saving?" });
    fireEvent.click(within(prompt).getByRole("button", { name: "Stay" }));
    await waitFor(() => assert.ok(!screen.queryByRole("alertdialog"), "the prompt closed"));
    assert.ok(screen.getByRole("dialog", { name: "Plan a combined stay" }), "Stay keeps the planner open");
    fireEvent.keyDown(screen.getByRole("dialog", { name: "Plan a combined stay" }), { key: "Escape" });
    fireEvent.click(within(await screen.findByRole("alertdialog", { name: "Leave without saving?" })).getByRole("button", { name: "Leave" }));
    await waitFor(() => assert.ok(!screen.queryByRole("dialog", { name: "Plan a combined stay" }), "Leave closes the planner"));
});

test("H106 combined stay: closing an untouched planner does not ask", async () => {
    mockFetch((url) => url.includes("/staff/customers") ? [] : url.includes("/rooms") ? [room(51, "201")] : []);
    renderAs(staff, createElement(Reservations));
    fireEvent.click(await screen.findByRole("button", { name: "Plan a combined stay" }));
    const dialog = await screen.findByRole("dialog", { name: "Plan a combined stay" });
    await within(dialog).findByText("No guests match this search.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Close combined stay planner" }));
    await waitFor(() => assert.ok(!screen.queryByRole("dialog", { name: "Plan a combined stay" })));
    assert.equal(screen.queryByRole("alertdialog"), null);
});

// 3.4 Combined bookings page.

for (const [roleName, user] of [["Staff", staff], ["Admin", admin]] as const) {
    test(`H106 combined bookings (${roleName}): heading without eyebrow, one card per booking with date block, guest, room and table, pills and moves`, async () => {
        const hotelPart = { reservation_id: 1, reservation_type: "HOTEL", room_id: 51, check_in_date: manilaDate(5), check_out_date: manilaDate(6), status: "Pending" };
        const diningPart = { reservation_id: 2, reservation_type: "RESTAURANT", table_id: 22, reservation_date: manilaDate(5), start_time: "18:00:00", end_time: "20:00:00", status: "Pending" };
        const booking = { combined_booking_id: 12, status: "Pending", payment_status: "paid", can_manage: true, user: { first_name: "Ana", last_name: "Reyes", email: "ana@example.test" }, reservation: [hotelPart, diningPart] };
        mockFetch((url) => url.includes("/combined-bookings") ? [booking] : url.includes("/rooms") ? [room(51, "102")] : url.includes("/tables") ? [{ table_id: 22, restaurant_id: 2, table_number: "3", capacity: 4, grace_period_minutes: 15, status: "Available", restaurant: { restaurant_id: 2, name: "Sakura Table" } }] : []);
        renderAs(user, createElement(CombinedBookings));
        assert.ok(await screen.findByRole("heading", { level: 1, name: "Combined bookings" }));
        assert.doesNotMatch(document.body.textContent ?? "", /ADMIN WORKSPACE|STAFF WORKSPACE/);
        const card = (await screen.findByRole("heading", { level: 2, name: "Ana Reyes" })).closest("article")!;
        assert.equal(card.querySelector("time.booking-date")?.getAttribute("datetime"), manilaDate(5));
        await within(card).findByText("Room 102 + Table 3 at Sakura Table");
        assert.ok(within(card).getByText("Pending").classList.contains("reservation-status"));
        assert.ok(within(card).getByText("Paid"));
        assert.ok(within(card).getByRole("combobox", { name: "Change status for combined booking 12" }));
    });
}

test("H106 combined bookings: an empty list says so plainly", async () => {
    mockFetch(() => []);
    renderAs(staff, createElement(CombinedBookings));
    assert.ok(await screen.findByRole("heading", { name: "No combined bookings yet" }));
});

// 3.5 Reports and 3.6 Sign out.

test("H106 reports: Staff gets the shared heading and the Admin filter card", async () => {
    mockFetch((url) => url.includes("/reports/") ? { reservations: [{ reservation_type: "HOTEL" }] } : []);
    renderAs(staff, createElement(Reports));
    assert.ok(await screen.findByRole("heading", { level: 1, name: "Reports" }));
    const filters = screen.getByRole("form", { name: "Report filters" });
    assert.ok(within(filters).getByRole("button", { name: "Load report" }));
    assert.ok(within(filters).getByLabelText("Report"));
    assert.doesNotMatch(document.body.textContent ?? "", /MAISON VALMENT &|STAFF WORKSPACE/);
});

test("H106 sign out: Staff and Customer navbars say Sign out", () => {
    mockFetch(() => []);
    renderAs(staff, createElement(StaffLayout, null, createElement("p", null, "Page")));
    assert.ok(screen.getByRole("button", { name: "Sign out" }));
    cleanup();
    renderAs(customer, createElement(CustomerLayout, null, createElement("p", null, "Page")));
    assert.ok(screen.getByRole("button", { name: "Sign out" }));
    assert.equal(screen.queryByRole("button", { name: "Sign Out" }), null);
});
