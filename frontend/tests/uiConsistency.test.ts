import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createElement, type ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { rtl, vite } from "./helpers/dom.ts";

const { render, screen, fireEvent, waitFor, within, cleanup, act } = rtl;
const auth = await vite.ssrLoadModule("/src/auth.tsx");
const app = await vite.ssrLoadModule("/src/App.tsx");
const adminLayout = await vite.ssrLoadModule("/src/components/AdminLayout.tsx");
const customerLayout = await vite.ssrLoadModule("/src/components/CustomerLayout.tsx");
const staffLayout = await vite.ssrLoadModule("/src/components/StaffLayout.tsx");
const reportsPage = await vite.ssrLoadModule("/src/components/BookingDisplayPages.tsx");

const originalFetch = globalThis.fetch;
test.afterEach(() => { cleanup(); globalThis.fetch = originalFetch; });
test.after(async () => { await vite.close(); });

const authValue = (user: unknown) => ({ user, loading: false, error: "", sessionWarning: false, login: async () => {}, register: async () => true, logout: async () => {}, updateProfile: async () => {} });
const admin = { user_id: 1, first_name: "Alex", last_name: "Admin", email: "alex@example.test", role: { role_name: "Admin" } };
const staff = { user_id: 2, first_name: "Sam", last_name: "Staff", email: "sam@example.test", phone: "0917", role: { role_name: "Staff" } };
const customer = { user_id: 3, first_name: "Casey", last_name: "Guest", email: "casey@example.test", role: { role_name: "Customer" } };
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
const withAuth = (user: unknown, children: ReactNode, route = "/dashboard") =>
    createElement(MemoryRouter, { initialEntries: [route] }, createElement(auth.AuthContext.Provider, { value: authValue(user) }, children));

const room = { room_id: 1, hotel_id: 8, room_number: "101", room_type: "Deluxe", capacity: 2, price_per_night: 4500, status: "Available", hotel: { hotel_id: 8, name: "Maison Valment" } };
const table = { table_id: 1, restaurant_id: 3, table_number: "T1", capacity: 4, status: "Available", restaurant: { restaurant_id: 3, name: "Le Jardin" } };
const reservations = [1, 2].map(id => ({ reservation_id: id, user_id: "u", reservation_type: id === 2 ? "RESTAURANT" : "HOTEL", room_id: id === 2 ? null : 1, table_id: id === 2 ? 1 : null, check_in_date: "2026-12-20", check_out_date: "2026-12-22", reservation_date: "2026-12-21", start_time: "18:00", end_time: "20:00", status: "Pending", payment_status: "unpaid", user: { first_name: "Guest", last_name: String(id), email: "g@x.test" }, room, restaurant_table: table }));
const stubApi = () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/history")) return json([]);
        if (url.includes("/reservations")) return json(reservations);
        if (url.includes("/rooms")) return json([room]);
        if (url.includes("/tables")) return json([table]);
        if (url.includes("/hotels")) return json([{ hotel_id: 8, name: "Maison Valment" }]);
        if (url.includes("/restaurants")) return json([{ restaurant_id: 3, name: "Le Jardin" }]);
        if (url.includes("/reports")) return json({ summary: {}, reservations: [] });
        return json([]);
    }) as typeof fetch;
};

test("H92: the theme toggle is a bare icon button (no bordered sign-out class) in every layout", () => {
    for (const [user, layout] of [[customer, customerLayout.CustomerLayout], [staff, staffLayout.StaffLayout], [admin, adminLayout.AdminLayout]] as const) {
        render(withAuth(user, createElement(layout, null, "content")));
        const toggle = screen.getByRole("button", { name: /switch to (light|dark) mode/i });
        assert.ok(toggle.classList.contains("theme-icon-button"));
        assert.equal(toggle.classList.contains("customer-signout-button"), false, `${user.role.role_name} toggle must not reuse the bordered Sign Out style`);
        assert.ok(toggle.closest(".customer-nav-actions"), "sits with the bell and profile icons");
        cleanup();
    }
});

test("H92: Admin Property dropdown holds Amenities, there is no top-level Amenities tab, and it is active on /amenities", () => {
    render(withAuth(admin, createElement(adminLayout.AdminLayout, null, "content"), "/amenities"));
    const nav = screen.getByRole("navigation", { name: "Admin navigation" });
    assert.equal(within(nav).queryByRole("link", { name: "Amenities" }), null);
    const toggle = within(nav).getByRole("button", { name: "Property" });
    assert.ok(toggle.classList.contains("active"));
    fireEvent.click(toggle);
    const items = within(screen.getByRole("menu", { name: "Property" })).getAllByRole("menuitem");
    assert.deepEqual(items.map(item => item.textContent), ["Property settings", "Restaurants", "Rooms", "Tables", "Amenities"]);
    assert.equal(items[4].getAttribute("href"), "/amenities");
});

test("H92: Admin nav and page say Role Assignments", () => {
    render(withAuth(admin, createElement(adminLayout.AdminLayout, null, "content")));
    const link = within(screen.getByRole("navigation", { name: "Admin navigation" })).getByRole("link", { name: "Role Assignments" });
    assert.equal(link.getAttribute("href"), "/users");
    assert.doesNotMatch(document.body.textContent ?? "", /Users & Staff Assignments/);
});

test("H92: Staff profile renders inside the Staff layout with the full navbar", async () => {
    stubApi();
    render(withAuth(staff, createElement(app.App), "/profile"));
    await waitFor(() => assert.ok(screen.getByRole("heading", { name: "Sam Staff" })));
    assert.equal(document.querySelector(".manager-app .customer-logo")?.textContent, "Maison Valment", "Staff logo");
    assert.ok(screen.getByRole("link", { name: "Notifications" }));
    assert.ok(screen.getByRole("button", { name: "Sign out" }));
    assert.ok(document.querySelector(".manager-app .customer-profile-page"), "profile is rendered inside the Staff app shell");
});

test("H92: Staff reservations grid and list views share one header and one tab bar", async () => {
    stubApi();
    render(withAuth(staff, createElement(staffLayout.StaffLayout, null, createElement(app.Reservations)), "/reservations"));
    await waitFor(() => assert.ok(screen.getAllByText("Maison Valment").length > 1));
    const chrome = () => ({
        headings: screen.getAllByRole("heading", { level: 1, name: "Reservations" }),
        tablists: screen.getAllByRole("tablist", { name: "Reservation categories" }),
    });
    const grid = chrome();
    assert.equal(grid.headings.length, 1);
    assert.equal(grid.tablists.length, 1);
    const headerBefore = grid.headings[0].closest(".reservations-heading");
    assert.ok(headerBefore, "the header is the shared reservations heading");
    assert.doesNotMatch(headerBefore?.textContent ?? "", /WORKSPACE/, "the header has no all-caps workspace eyebrow");

    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Table view" })); });
    const list = chrome();
    assert.equal(list.headings.length, 1);
    assert.equal(list.tablists.length, 1);
    assert.ok(screen.getByRole("table"), "only the content switches to the list");
    assert.equal(list.headings[0].closest(".reservations-heading")?.className, headerBefore?.className);
    assert.deepEqual(within(list.tablists[0]).getAllByRole("tab").map(tab => tab.textContent?.replace(/\d+$/, "")), ["Hotel", "Dining", "Combined"]);
    assert.equal(document.querySelector(".staff-manage-tabs"), null, "the old list-only tab style is gone");

    await act(async () => { fireEvent.click(screen.getAllByRole("button", { name: "View" })[0]); });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Card view" })); });
    assert.equal(document.querySelector(".detail"), null, "no stray reservation box after switching back to the grid");
});

test("H92: Admin Reports filters render after the page heading as inventory selects", async () => {
    stubApi();
    render(withAuth(admin, createElement(reportsPage.Reports), "/reports"));
    const heading = screen.getByRole("heading", { level: 1, name: "Reports" });
    const filters = screen.getByRole("form", { name: "Report filters" });
    assert.ok(heading.compareDocumentPosition(filters) & Node.DOCUMENT_POSITION_FOLLOWING, "filters come after the heading");
    assert.ok(filters.classList.contains("admin-crud-toolbar"));
    await waitFor(() => assert.ok(within(filters).getByRole("option", { name: "Le Jardin" })));
    for (const label of ["Hotel", "Restaurant", "Room", "Table"]) assert.equal(within(filters).getByLabelText(label).tagName, "SELECT");
    assert.equal(within(filters).queryByLabelText(/ID$/), null, "no raw ID text boxes once inventory loads");
    assert.ok(within(filters).getByRole("button", { name: "Load report" }).classList.contains("admin-crud-add"));
});

test("H92: Reports falls back to labelled ID inputs when inventory cannot load", async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => String(input).includes("/reports") ? json({ summary: {}, reservations: [] }) : new Response("{}", { status: 500 })) as typeof fetch;
    render(withAuth(admin, createElement(reportsPage.Reports), "/reports"));
    const filters = screen.getByRole("form", { name: "Report filters" });
    await waitFor(() => assert.equal(within(filters).getByLabelText("Hotel").getAttribute("placeholder"), "Hotel ID"));
});

test("H92: login heading is just 'Log in'", () => {
    render(withAuth(null, createElement(app.App), "/login"));
    assert.ok(screen.getByRole("heading", { level: 1, name: "Log in" }));
});

test("H92: the customer hero no longer uses the stayease-hero photo", async () => {
    const css = await readFile(new URL("../src/customer-theme.css", import.meta.url), "utf8");
    const hero = css.match(/\.customer-hero \{[^}]*\}/)?.[0] ?? "";
    assert.ok(hero, "the .customer-hero rule exists");
    assert.doesNotMatch(hero, /stayease-hero\.png/);
    assert.match(hero, /gradient\(/);
    assert.doesNotMatch(css, /stayease-hero/);
});
