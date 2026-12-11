import assert from "node:assert/strict";
import test from "node:test";
import { createElement, type ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { rtl, vite } from "./helpers/dom.ts";

const { render, screen, fireEvent, waitFor, within, cleanup, act } = rtl;
const auth = await vite.ssrLoadModule("/src/auth.tsx");
const api = await vite.ssrLoadModule("/src/api.ts");
const app = await vite.ssrLoadModule("/src/App.tsx");
const reservationsPage = await vite.ssrLoadModule("/src/components/StaffReservationsPage.tsx");
const profilePage = await vite.ssrLoadModule("/src/components/ProfilePage.tsx");
const staffLayout = await vite.ssrLoadModule("/src/components/StaffLayout.tsx");
const inventoryPage = await vite.ssrLoadModule("/src/components/AdminInventoryPage.tsx");
const kinds = await vite.ssrLoadModule("/src/adminInventoryKinds.ts");

const originalFetch = globalThis.fetch;
test.afterEach(() => { cleanup(); globalThis.fetch = originalFetch; });
test.after(async () => { await vite.close(); });

type Call = { method: string; url: string; body?: unknown };
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
const stubFetch = (respond: (url: string, method: string) => unknown) => {
    const calls: Call[] = [];
    api.setCsrfToken("test-token");
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input).replace(/^.*\/api/, "");
        const method = init?.method ?? "GET";
        calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
        return json(respond(url, method) ?? []);
    }) as typeof fetch;
    return calls;
};
const authValue = (user: unknown) => ({ user, loading: false, error: "", sessionWarning: false, login: async () => {}, register: async () => true, logout: async () => {}, updateProfile: async () => {} });
const withAuth = (user: unknown, children: ReactNode, route = "/") =>
    createElement(MemoryRouter, { initialEntries: [route] }, createElement(auth.AuthContext.Provider, { value: authValue(user) }, children));
const staff = { user_id: 2, first_name: "Sam", last_name: "Staff", email: "sam@example.test", phone: "0917", role: { role_name: "Staff" } };
const customer = { user_id: 3, first_name: "Casey", last_name: "Guest", email: "casey@example.test", role: { role_name: "Customer" } };
const admin = { user_id: 1, first_name: "Alex", last_name: "Admin", role: { role_name: "Admin" } };
const room = { room_id: 1, hotel_id: 8, room_number: "101", room_type: "Deluxe", capacity: 2, price_per_night: 4500, status: "Available", hotel: { hotel_id: 8, name: "Maison Valment" } };
const reservation = { reservation_id: 1, user_id: "u", reservation_type: "HOTEL", room_id: 1, table_id: null, check_in_date: "2026-12-20", check_out_date: "2026-12-22", status: "Pending", payment_status: "unpaid", user: { first_name: "Guest", last_name: "One", email: "g@x.test" }, room };

test("G7: App still exports the Reservations page and its view toggle from the new module", () => {
    assert.equal(app.Reservations, reservationsPage.Reservations);
    assert.equal(app.StaffReservationsViewToggle, reservationsPage.StaffReservationsViewToggle);
});

test("G7: the Staff Reservations page renders and switches views from StaffReservationsPage", async () => {
    stubFetch(url => url.includes("/history") ? [] : url.includes("/reservations") ? [reservation] : url.includes("/rooms") ? [room] : []);
    render(withAuth(staff, createElement(staffLayout.StaffLayout, null, createElement(reservationsPage.Reservations)), "/reservations"));
    assert.ok(screen.getByRole("heading", { level: 1, name: "Reservations" }));
    await waitFor(() => assert.ok(screen.getByText("Guest: Guest One")));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Table view" })); });
    assert.ok(within(screen.getByRole("table")).getByText("#1"));
    assert.equal(screen.getByRole("button", { name: "Table view" }).getAttribute("aria-pressed"), "true");
    assert.equal(screen.getAllByRole("tablist", { name: "Reservation categories" }).length, 1);
});

test("G7: the Profile page renders from ProfilePage for Staff and Customers", async () => {
    stubFetch(() => []);
    render(withAuth(staff, createElement(profilePage.Profile), "/profile"));
    assert.ok(screen.getByRole("heading", { name: "Sam Staff" }));
    assert.ok(screen.getByRole("heading", { name: "Profile information" }));
    fireEvent.click(within(screen.getByRole("navigation", { name: "Profile sections" })).getByRole("button", { name: "Change password" }));
    assert.ok(screen.getByRole("heading", { level: 2, name: "Change password" }));
    cleanup();

    render(withAuth(customer, createElement(profilePage.Profile), "/profile"));
    assert.ok(screen.getByRole("heading", { name: "Casey Guest" }));
    await waitFor(() => assert.ok(screen.getByText("0 upcoming, 0 completed, 0 in total")));
});

test("G7: only the tables kind supplies its own amenity link/unlink behaviour through the registry", async () => {
    const tables = kinds.getInventoryResourceKind("tables");
    assert.ok(tables.amenityLinks, "tables declares its amenity capability");
    for (const name of ["hotels", "restaurants", "rooms"]) assert.equal(kinds.getInventoryResourceKind(name).amenityLinks, undefined, `${name} has no special capability`);

    const calls = stubFetch(url => url.startsWith("/restaurants/3") ? { restaurant_id: 3, hotel_id: 8 } : []);
    const tableLinks = kinds.getInventoryAmenityLinks(tables);
    assert.equal(await tableLinks.resolveHotelId("3"), "8");
    await tableLinks.list({ table_id: 5 });
    await tableLinks.link({ table_id: 5 }, 11);
    await tableLinks.unlink({ table_id: 5 }, 12);

    const roomLinks = kinds.getInventoryAmenityLinks(kinds.getInventoryResourceKind("rooms"));
    assert.equal(await roomLinks.resolveHotelId("8"), "8", "rooms already hold the hotel id");
    await roomLinks.link({ room_id: 4 }, 11);
    await roomLinks.unlink({ room_id: 4 }, 12);

    assert.deepEqual(calls.map(({ method, url, body }) => [method, url, body]), [
        ["GET", "/restaurants/3", undefined],
        ["GET", "/tables/5/amenities", undefined],
        ["POST", "/tables/5/amenities", { amenity_id: 11 }],
        ["DELETE", "/tables/5/amenities/12", undefined],
        ["POST", "/rooms/4/amenities", { amenity_id: 11 }],
        ["DELETE", "/rooms/4/amenities/12", undefined],
    ]);
});

test("G7: editing a table on the Admin inventory page links and unlinks amenities through the table API", async () => {
    const table = { table_id: 5, restaurant_id: 3, table_number: "T5", capacity: 4, grace_period_minutes: 30, status: "Available" };
    const calls = stubFetch((url, method) => {
        if (method !== "GET") return {};
        if (url === "/tables") return [table];
        if (url === "/tables/5/amenities") return [{ amenity_id: 12, name: "Heater" }];
        if (url.startsWith("/restaurants/3")) return { restaurant_id: 3, hotel_id: 8 };
        if (url.startsWith("/amenities?hotel_id=8")) return [{ amenity_id: 11, name: "Patio" }, { amenity_id: 12, name: "Heater" }];
        return [];
    });
    render(withAuth(admin, createElement(inventoryPage.AdminInventoryPage, { kind: "tables" }), "/tables"));
    await waitFor(() => assert.ok(screen.getByText("Table T5")));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Edit Table T5" })); });
    const dialog = screen.getByRole("dialog");
    await waitFor(() => assert.ok(within(dialog).getByLabelText("Patio")));
    await waitFor(() => assert.equal((within(dialog).getByLabelText("Heater") as HTMLInputElement).checked, true));
    fireEvent.click(within(dialog).getByLabelText("Patio"));
    fireEvent.click(within(dialog).getByLabelText("Heater"));
    await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "Save changes" })); });
    const saved = await screen.findByRole("dialog", { name: "Table saved" });
    assert.ok(within(saved).getByText("Table updated."));
    assert.equal(screen.getAllByRole("dialog").length, 1, "the edit modal closed");
    const writes = calls.filter(call => call.method !== "GET").map(({ method, url, body }) => [method, url, body]);
    assert.deepEqual(writes, [
        ["PUT", "/tables/5", { restaurant_id: 3, table_number: "T5", capacity: 4, grace_period_minutes: 30, status: "Available" }],
        ["POST", "/tables/5/amenities", { amenity_id: 11 }],
        ["DELETE", "/tables/5/amenities/12", undefined],
    ]);
    assert.ok(calls.some(call => call.url === "/amenities?hotel_id=8"), "table amenities come from the restaurant's hotel");
});
