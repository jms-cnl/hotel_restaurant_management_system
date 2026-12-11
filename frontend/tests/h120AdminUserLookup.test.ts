import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { rtl, vite } from "./helpers/dom.ts";

const { render, screen, within, waitFor, cleanup, fireEvent } = rtl;
const auth = await vite.ssrLoadModule("/src/auth.tsx");
const api = await vite.ssrLoadModule("/src/api.ts");
const { AdminUsersPage, NOT_FOUND_MESSAGE, NOT_STAFF_MESSAGE } = await vite.ssrLoadModule("/src/components/AdminUsersPage.tsx");

const originalFetch = globalThis.fetch;
test.beforeEach(() => { api.setCsrfToken("token"); });
test.afterEach(() => { cleanup(); globalThis.fetch = originalFetch; api.clearCsrfToken(); });
test.after(async () => { await vite.close(); });

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const admin = { user_id: "admin-1", role_id: 1, first_name: "Ada", last_name: "Admin", email: "admin@example.test", role: { role_name: "Admin" } };
const session = { user: admin, loading: false, error: "", sessionWarning: false, login: async () => {}, register: async () => {}, logout: async () => {}, updateProfile: async () => {} };
const people = [
    { user_id: "u-1", first_name: "Carla", last_name: "Cruz", email: "carla@example.test", role: "Customer" },
    { user_id: "u-2", first_name: "Sam", last_name: "Staff", email: "sam@example.test", role: "Staff" },
];

const mockApi = () => {
    const calls: Array<{ url: string; method: string; body?: unknown }> = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = (init.method ?? "GET").toUpperCase();
        calls.push({ url, method, body: init.body ? JSON.parse(String(init.body)) : undefined });
        if (url.includes("/admin/users/lookup")) {
            const email = decodeURIComponent(new URL(url, "http://localhost").searchParams.get("email") ?? "").trim().toLowerCase();
            const match = people.find((person) => person.email === email);
            return match ? json(match) : json({ message: "No registered user with that email." }, 404);
        }
        if (url.includes("/admin/users/summary")) return json({ users: 120, staff: 4 });
        if (url.includes("/restaurants")) return json([{ restaurant_id: 2, name: "Salt" }]);
        if (url.includes("/staff-assignments") && method === "POST") return json({ ok: true }, 201);
        if (url.includes("/staff-assignments")) return json([]);
        return json([]);
    }) as typeof fetch;
    return calls;
};

const renderPage = async () => {
    render(createElement(MemoryRouter, null, createElement(auth.AuthContext.Provider, { value: session }, createElement(AdminUsersPage))));
    await screen.findByRole("option", { name: "Salt" });
};
const usersPanel = () => screen.getByRole("heading", { name: "Users" }).closest(".admin-crud-panel") as HTMLElement;

test("H120 Users section: no list by default; counts come from the summary", async () => {
    const calls = mockApi();
    await renderPage();
    assert.equal(within(usersPanel()).queryByRole("table"), null, "no user table until a lookup");
    assert.equal(calls.some((call) => /\/admin\/users(\?|$)/.test(call.url)), false, "the full user list is never fetched");
    assert.ok(screen.getByText("120"));
    assert.ok(screen.getByText("4"));
});

test("H120 lookup: found shows one row with the role select; not found and invalid show messages", async () => {
    mockApi();
    await renderPage();
    const panel = usersPanel();
    fireEvent.change(within(panel).getByLabelText("User email"), { target: { value: "  CARLA@example.test " } });
    fireEvent.click(within(panel).getByRole("button", { name: "Find user" }));
    const row = await within(panel).findByRole("row", { name: /carla@example\.test/ });
    assert.equal(within(panel).getAllByRole("row").length, 2, "header + the one user");
    assert.equal((within(row).getByLabelText("Role for carla@example.test") as HTMLSelectElement).value, "Customer");

    fireEvent.change(within(panel).getByLabelText("User email"), { target: { value: "ghost@example.test" } });
    fireEvent.submit(within(panel).getByRole("search"));
    assert.ok(await within(panel).findByText(NOT_FOUND_MESSAGE));
    assert.equal(within(panel).queryByRole("table"), null);

    for (const value of ["", "not-an-email"]) {
        fireEvent.change(within(panel).getByLabelText("User email"), { target: { value } });
        fireEvent.submit(within(panel).getByRole("search"));
        assert.equal((await within(panel).findByRole("alert")).textContent, "Enter a valid email address.");
    }
});

test("H120 Staff assignment by email: a non-Staff email is a field error; a Staff email posts the assignment", async () => {
    const calls = mockApi();
    await renderPage();
    const form = screen.getByLabelText("Staff email").closest("form") as HTMLFormElement;
    fireEvent.change(within(form).getByLabelText("Restaurant"), { target: { value: "2" } });
    for (const email of ["carla@example.test", "ghost@example.test"]) {
        fireEvent.change(within(form).getByLabelText("Staff email"), { target: { value: email } });
        fireEvent.submit(form);
        assert.equal((await within(form).findByRole("alert")).textContent, NOT_STAFF_MESSAGE, email);
    }
    assert.equal(calls.some((call) => call.method === "POST"), false);
    fireEvent.change(within(form).getByLabelText("Staff email"), { target: { value: "Sam@example.test" } });
    fireEvent.submit(form);
    await waitFor(() => assert.ok(calls.some((call) => call.method === "POST")));
    assert.deepEqual(calls.find((call) => call.method === "POST")?.body, { user_id: "u-2", restaurant_id: 2 });
});
