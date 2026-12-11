import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { rtl, vite } from "./helpers/dom.ts";

const { render, screen, within, waitFor, cleanup, fireEvent } = rtl;
const { CustomerReservations } = await vite.ssrLoadModule("/src/components/CustomerReservations.tsx");
const { CustomerCombinedBookings } = await vite.ssrLoadModule("/src/components/CustomerCombinedBookings.tsx");
const { CombinedStayWizard } = await vite.ssrLoadModule("/src/components/CombinedStayWizard.tsx");
const api = await vite.ssrLoadModule("/src/api.ts");
const auth = await vite.ssrLoadModule("/src/auth.tsx");
const { Reservations } = await vite.ssrLoadModule("/src/components/StaffReservationsPage.tsx");
const { ConfirmPromptHost } = await vite.ssrLoadModule("/src/components/ConfirmDialog.tsx");

const originalFetch = globalThis.fetch;
test.afterEach(() => { cleanup(); globalThis.fetch = originalFetch; api.clearCsrfToken(); });
test.after(async () => { await vite.close(); });

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const hotel = { hotel_id: 8, name: "Maison Valment", address: "12 Roxas Blvd, Manila", contact_number: "1", status: "Active" };
const salt = { restaurant_id: 2, name: "Salt", address: "Ground Floor", contact_number: "1", status: "Active" };
const room = { room_id: 5, hotel_id: 8, room_number: "301", room_type: "Deluxe", capacity: 2, grace_period_minutes: 0, price_per_night: 4000, status: "Available", hotel };
const table = { table_id: 22, restaurant_id: 2, table_number: "3", capacity: 4, grace_period_minutes: 15, status: "Available", restaurant: salt };
const stay = { reservation_id: 101, user_id: "c1", reservation_type: "HOTEL", room_id: 5, check_in_date: "2030-03-14", check_out_date: "2030-03-16", status: "Confirmed", payment_status: "paid", room };
const dinner = { reservation_id: 102, user_id: "c1", reservation_type: "RESTAURANT", table_id: 22, reservation_date: "2030-04-02", start_time: "18:00:00", end_time: "20:00:00", status: "Pending", payment_status: "unpaid", restaurant_table: table };
const comboStay = { ...stay, reservation_id: 201, check_in_date: "2030-04-04", check_out_date: "2030-04-06", combined_booking_id: 7 };
const comboDinner = { ...dinner, reservation_id: 202, reservation_date: "2030-04-05", combined_booking_id: 7 };
const combined = { combined_booking_id: 7, user_id: "c1", status: "Pending", payment_status: "paid", created_at: "2026-12-01T00:00:00Z", reservation: [comboStay, comboDinner] };

type Calls = Array<{ url: string; method: string }>;
const mockApi = (calls: Calls = [], { reservationsFail = false } = {}) => {
    api.setCsrfToken("token");
    globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        calls.push({ url, method });
        if (method === "DELETE") return json({ message: "ok" });
        if (url.includes("/availability")) return json({ unavailable_room_ids: [], unavailable_table_ids: [] });
        if (url.includes("/combined-bookings")) return json([combined]);
        if (url.includes("/reservations")) return reservationsFail ? json({ message: "Reservations are down" }, 500) : json([stay, dinner, comboStay, comboDinner]);
        if (url.includes("/rooms")) return json([room]);
        if (url.includes("/tables")) return json([table]);
        if (url.includes("/staff/customers")) return json([]);
        return json([]);
    }) as typeof fetch;
};

const renderReservations = async (calls: Calls = [], options = {}) => {
    mockApi(calls, options);
    render(createElement(MemoryRouter, null, createElement(ConfirmPromptHost), createElement(CustomerReservations)));
    await waitFor(() => assert.ok(screen.getByRole("heading", { level: 1, name: "My reservations" })));
    await waitFor(() => assert.equal(screen.queryByText("Loading your reservations…"), null));
};
const rowFor = (title: string) => screen.getAllByRole("article").find((row) => within(row).queryByRole("heading", { name: title }))!;
const detail = (row: HTMLElement, label: string) => within(row).getByText(label).nextElementSibling?.textContent;

test("H103b: My reservations shows one summary line instead of stat tiles", async () => {
    await renderReservations();
    assert.ok(screen.getByText("3 upcoming, 3 in total"));
    assert.equal(screen.queryByText("Hotel Bookings"), null);
    assert.equal(screen.queryByText("Dining Reservations"), null);
    assert.equal(screen.getByRole("link", { name: "Plan a combined stay" }).getAttribute("href"), "/combined-bookings");
    assert.ok(screen.getByRole("option", { name: "All statuses" }));
});

test("H103b: the summary says plainly when counts are unavailable", async () => {
    await renderReservations([], { reservationsFail: true });
    assert.ok(screen.getByText("Booking counts are unavailable right now."));
});

test("H103b: a stay row has a check-in date block and sentence-case details", async () => {
    await renderReservations();
    const row = rowFor("Maison Valment");
    const date = within(row).getByText("14").closest("time")!;
    assert.equal(date.getAttribute("datetime"), "2030-03-14");
    assert.ok(within(date).getByText("Mar"));
    assert.ok(within(date).getByText("Thu"));
    assert.equal(detail(row, "Check-in"), "Thu, 14 Mar 2030");
    assert.equal(detail(row, "Check-out"), "Sat, 16 Mar 2030");
    assert.equal(detail(row, "Room"), "Deluxe, room 301");
    assert.doesNotMatch(row.textContent ?? "", /CHECK-IN|ROOM|HOTEL/);
    assert.ok(within(row).getByText("Confirmed"));
    assert.ok(within(row).getByText("Reservation #101"));
});

test("H103b: a dining row has the reservation date block, table and time", async () => {
    await renderReservations();
    fireEvent.click(screen.getByRole("button", { name: "Dining" }));
    const row = await waitFor(() => rowFor("Salt"));
    const date = within(row).getByText("2").closest("time")!;
    assert.equal(date.getAttribute("datetime"), "2030-04-02");
    assert.ok(within(date).getByText("Apr"));
    assert.ok(within(date).getByText("Tue"));
    assert.equal(detail(row, "Table"), "Table 3");
    assert.equal(detail(row, "Time"), "6:00 PM – 8:00 PM");
    assert.doesNotMatch(row.textContent ?? "", /DINING|TABLE|TIME/);
});

test("H103b: combined rows show both parts and keep the combined tag link", async () => {
    await renderReservations();
    const child = screen.getAllByRole("article").find((row) => within(row).queryByText("Reservation #201"))!;
    fireEvent.click(within(child).getByRole("button", { name: "Part of combined #7" }));
    const row = await waitFor(() => screen.getAllByRole("article").find((item) => within(item).queryByText("Combined booking #7"))!);
    assert.equal(detail(row, "Check-in"), "Thu, 4 Apr 2030");
    assert.equal(detail(row, "Dining date"), "Fri, 5 Apr 2030");
    assert.equal(detail(row, "Time"), "6:00 PM – 8:00 PM");
    assert.equal(within(row).getByText("4").closest("time")?.getAttribute("datetime"), "2030-04-04");
});

test("H103b: cancel still deletes the reservation and reports it", async () => {
    const calls: Calls = [];
    await renderReservations(calls);
    fireEvent.click(within(rowFor("Maison Valment")).getByRole("button", { name: "Cancel" }));
    fireEvent.click(within(await screen.findByRole("alertdialog", { name: "Cancel this reservation?" })).getByRole("button", { name: "Cancel reservation" }));
    const cancelled = await screen.findByRole("dialog", { name: "Reservation cancelled" });
    assert.ok(within(cancelled).getByText("Reservation cancelled."));
    assert.ok(calls.some((call) => call.method === "DELETE" && call.url.endsWith("/reservations/101")));
});

const allCaps = /\b(STAY AND DINE|COMBINED BOOKING|MAKE A REQUEST|CHOOSE YOUR|CHECK YOUR SELECTIONS|YOUR COMPLETE GETAWAY|DATES|SELECT A (ROOM|TABLE)|DINING DETAILS|STEP \d OF)\b/;

test("H103b: combined bookings page uses booking rows, sentence case and numbered planner steps", async () => {
    mockApi();
    render(createElement(MemoryRouter, null, createElement(CustomerCombinedBookings, { user: { user_id: "c1", first_name: "Ana", last_name: "Reyes", email: "a@x.test", role_id: 3, role: { role_name: "Customer" } } })));
    await waitFor(() => assert.ok(screen.getByText("Combined booking #7")));
    assert.ok(screen.getByRole("heading", { level: 1, name: "Combined bookings" }));
    assert.ok(screen.getByRole("heading", { level: 2, name: "Plan a stay and a meal" }));
    assert.doesNotMatch(document.body.textContent ?? "", allCaps);
    const row = screen.getAllByRole("article").find((item) => within(item).queryByText("Combined booking #7"))!;
    assert.equal(within(row).getByText("4").closest("time")?.getAttribute("datetime"), "2030-04-04");
    const steps = screen.getByRole("list", { name: "Planner steps" });
    assert.deepEqual(within(steps).getAllByRole("listitem").map((item) => item.textContent), ["1Room", "2Table", "3Review", "4Payment"]);
    assert.equal(within(steps).getAllByRole("listitem")[0].getAttribute("aria-current"), "step");
});

test("H103b: the staff combined wizard drops its all-caps eyebrows but keeps its steps", async () => {
    mockApi();
    render(createElement(CombinedStayWizard, { user: { user_id: "s1", first_name: "Sam", last_name: "Staff", email: "s@x.test", role_id: 2, role: { role_name: "Staff" } }, onCreated: () => {} }));
    await waitFor(() => assert.ok(screen.getByRole("heading", { level: 1, name: "Plan your complete stay" })));
    assert.doesNotMatch(document.body.textContent ?? "", allCaps);
    assert.ok(screen.getByText("Choose a guest"));
    assert.ok(screen.getByText("Room"));
    assert.ok(screen.getByRole("button", { name: "Continue" }));
});

const manager = (role_name: string) => ({ user_id: "m1", first_name: "Sam", last_name: "Lee", email: "s@x.test", role_id: 2, role: { role_name } });
const managerSession = (user: unknown) => ({ user, loading: false, error: "", sessionWarning: false, login: async () => {}, register: async () => {}, logout: async () => {}, updateProfile: async () => {} });

for (const roleName of ["Staff", "Admin"]) {
    test(`H103b: ${roleName} Reservations header drops the workspace eyebrow and cards use date blocks`, async () => {
        mockApi();
        render(createElement(MemoryRouter, null, createElement(auth.AuthContext.Provider, { value: managerSession(manager(roleName)) }, createElement(Reservations))));
        assert.ok(screen.getByRole("heading", { level: 1, name: "Reservations" }));
        assert.doesNotMatch(document.body.textContent ?? "", /WORKSPACE/);
        const row = await waitFor(() => { const found = screen.getAllByRole("article").find((item) => within(item).queryByText("14")); assert.ok(found, "the reservation card"); return found; });
        const date = within(row).getByText("14").closest("time")!;
        assert.equal(date.getAttribute("datetime"), "2030-03-14");
        assert.ok(within(date).getByText("Mar"));
        assert.ok(within(row).getByText("Check-in"));
        assert.doesNotMatch(row.textContent ?? "", /CHECK-IN|DURATION/);
    });
}
