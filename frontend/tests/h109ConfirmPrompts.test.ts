import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { rtl, vite } from "./helpers/dom.ts";

const { render, screen, within, waitFor, cleanup, fireEvent, act } = rtl;
const auth = await vite.ssrLoadModule("/src/auth.tsx");
const api = await vite.ssrLoadModule("/src/api.ts");
const prompts = await vite.ssrLoadModule("/src/components/ConfirmDialog.tsx");
const { CustomerReservations } = await vite.ssrLoadModule("/src/components/CustomerReservations.tsx");
const { AdminAmenitiesPage } = await vite.ssrLoadModule("/src/components/AdminAmenitiesPage.tsx");
const { AdminInventoryPage } = await vite.ssrLoadModule("/src/components/AdminInventoryPage.tsx");
const { MediaManager } = await vite.ssrLoadModule("/src/components/MediaManager.tsx");
const { AdminUsersPage } = await vite.ssrLoadModule("/src/components/AdminUsersPage.tsx");
const { AdminLayout } = await vite.ssrLoadModule("/src/components/AdminLayout.tsx");

const originalFetch = globalThis.fetch;
test.beforeEach(() => { api.setCsrfToken("token"); });
test.afterEach(() => { cleanup(); globalThis.fetch = originalFetch; api.clearCsrfToken(); });
test.after(async () => { await vite.close(); });

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const admin = { user_id: "a1", role_id: 1, first_name: "Alex", last_name: "Admin", email: "alex@valment.test", role: { role_name: "Admin" } };
const customer = { user_id: "c1", role_id: 3, first_name: "Ana", last_name: "Reyes", email: "ana@example.test", role: { role_name: "Customer" } };
type Call = { url: string; method: string };

function LocationProbe() { return createElement("output", { "data-testid": "location" }, useLocation().pathname); }

const renderWithHost = (element: unknown, { user = admin as unknown, logout = async () => {} } = {}) => render(createElement(MemoryRouter, { initialEntries: ["/start"] },
    createElement(auth.AuthContext.Provider, { value: { user, loading: false, error: "", sessionWarning: false, login: async () => {}, register: async () => {}, logout, updateProfile: async () => {} } },
        createElement(prompts.ConfirmPromptHost),
        createElement(LocationProbe),
        createElement(Routes, null,
            createElement(Route, { path: "/start", element }),
            createElement(Route, { path: "/login", element: createElement("h1", null, "Sign in") })))));

const mockFetch = (routes: (url: string, method: string) => unknown, calls: Call[] = []) => {
    globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        calls.push({ url, method });
        const body = routes(url, method);
        return json(body ?? []);
    }) as typeof fetch;
    return calls;
};

const findPrompt = (name: string) => screen.findByRole("alertdialog", { name });
const noPrompt = () => assert.ok(!screen.queryByRole("alertdialog"), "the prompt closed");
const deletes = (calls: Call[]) => calls.filter((call) => call.method === "DELETE").map((call) => call.url.replace(/^.*\/api/, ""));

// The shared dialog.

test("H109 prompt: shows title, body and verbs; focus starts on the safe choice; Esc and the backdrop cancel", async () => {
    render(createElement("div", null, createElement("button", { type: "button" }, "Trigger"), createElement(prompts.ConfirmPromptHost)));
    const trigger = screen.getByRole("button", { name: "Trigger" });
    trigger.focus();
    let answer: Promise<boolean> = Promise.resolve(true);
    act(() => { answer = prompts.requestConfirm({ title: "Delete this image?", body: "It will be removed from the gallery.", confirmLabel: "Delete", cancelLabel: "Keep", tone: "danger" }); });
    const dialog = await findPrompt("Delete this image?");
    assert.equal(dialog.getAttribute("aria-modal"), "true");
    assert.ok(within(dialog).getByText("It will be removed from the gallery."));
    assert.equal(document.activeElement, within(dialog).getByRole("button", { name: "Keep" }));
    assert.equal(document.body.style.overflow, "hidden", "the page behind does not scroll");
    fireEvent.keyDown(dialog, { key: "Escape" });
    assert.equal(await answer, false);
    await waitFor(noPrompt);
    assert.equal(document.activeElement, trigger, "focus returns to what was focused before");
    assert.notEqual(document.body.style.overflow, "hidden");

    act(() => { answer = prompts.requestConfirm({ title: "Sign out?", confirmLabel: "Sign out", cancelLabel: "Stay signed in" }); });
    const second = await findPrompt("Sign out?");
    fireEvent.click(second.parentElement!);
    assert.equal(await answer, false, "a backdrop click cancels");

    act(() => { answer = prompts.requestConfirm({ title: "Sign out?", confirmLabel: "Sign out", cancelLabel: "Stay signed in" }); });
    fireEvent.click(within(await findPrompt("Sign out?")).getByRole("button", { name: "Sign out" }));
    assert.equal(await answer, true);
});

test("H109 prompt: Tab stays inside the dialog", async () => {
    render(createElement(prompts.ConfirmPromptHost));
    act(() => { void prompts.requestConfirm({ title: "Leave without saving?", confirmLabel: "Leave", cancelLabel: "Stay" }); });
    const dialog = await findPrompt("Leave without saving?");
    const leave = within(dialog).getByRole("button", { name: "Leave" });
    leave.focus();
    fireEvent.keyDown(dialog, { key: "Tab" });
    assert.equal(document.activeElement, within(dialog).getByRole("button", { name: "Stay" }));
    fireEvent.keyDown(dialog, { key: "Tab", shiftKey: true });
    assert.equal(document.activeElement, leave);
    fireEvent.keyDown(dialog, { key: "Escape" });
});

// Customer cancellations.

const stay = { reservation_id: 101, user_id: "c1", reservation_type: "HOTEL", room_id: 5, check_in_date: "2030-03-14", check_out_date: "2030-03-16", status: "Confirmed", payment_status: "paid",
    room: { room_id: 5, hotel_id: 8, room_number: "301", room_type: "Deluxe", capacity: 2, grace_period_minutes: 0, price_per_night: 4000, status: "Available", hotel: { hotel_id: 8, name: "Maison Valment" } } };
const comboStay = { ...stay, reservation_id: 201, check_in_date: "2030-04-04", check_out_date: "2030-04-06", combined_booking_id: 7 };
const combined = { combined_booking_id: 7, user_id: "c1", status: "Pending", payment_status: "paid", created_at: "2026-12-01T00:00:00Z", reservation: [comboStay] };
const reservationRoutes = (url: string, method: string) => {
    if (method === "DELETE") return { message: "ok" };
    if (url.includes("/combined-bookings")) return [combined];
    if (url.includes("/reservations")) return [stay, comboStay];
    return [];
};

test("H109 customer: cancelling a reservation asks first; Keep it does nothing, Cancel reservation cancels", async () => {
    const calls = mockFetch(reservationRoutes);
    renderWithHost(createElement(CustomerReservations), { user: customer });
    const cancel = await screen.findByRole("button", { name: "Cancel" });
    fireEvent.click(cancel);
    fireEvent.click(within(await findPrompt("Cancel this reservation?")).getByRole("button", { name: "Keep it" }));
    await waitFor(noPrompt);
    assert.deepEqual(deletes(calls), []);
    fireEvent.click(cancel);
    fireEvent.click(within(await findPrompt("Cancel this reservation?")).getByRole("button", { name: "Cancel reservation" }));
    assert.ok(await screen.findByRole("dialog", { name: "Reservation cancelled" }));
    assert.deepEqual(deletes(calls), ["/reservations/101"]);
});

test("H109 customer: cancelling a combined booking asks first and names both parts", async () => {
    const calls = mockFetch(reservationRoutes);
    renderWithHost(createElement(CustomerReservations), { user: customer });
    await screen.findByRole("button", { name: "Cancel" });
    fireEvent.click(screen.getByRole("button", { name: "Combined" }));
    const cancel = await screen.findByRole("button", { name: "Cancel" });
    fireEvent.click(cancel);
    const prompt = await findPrompt("Cancel this combined booking?");
    assert.match(prompt.textContent ?? "", /room and the table/);
    fireEvent.click(within(prompt).getByRole("button", { name: "Keep it" }));
    await waitFor(noPrompt);
    assert.deepEqual(deletes(calls), []);
    fireEvent.click(cancel);
    fireEvent.click(within(await findPrompt("Cancel this combined booking?")).getByRole("button", { name: "Cancel booking" }));
    assert.ok(await screen.findByRole("dialog", { name: "Booking cancelled" }));
    assert.deepEqual(deletes(calls), ["/combined-bookings/7"]);
});

// Admin deletions, role change and sign out.

test("H109 admin: deleting an amenity asks first", async () => {
    const calls = mockFetch((url, method) => method === "DELETE" ? { message: "ok" } : url.includes("/amenities") ? [{ amenity_id: 4, name: "Pool", description: "", hotel_id: 8 }] : url.includes("/hotels") ? [{ hotel_id: 8, name: "Maison Valment" }] : []);
    renderWithHost(createElement(AdminAmenitiesPage));
    const remove = await screen.findByRole("button", { name: /^Delete/ });
    fireEvent.click(remove);
    const prompt = await findPrompt("Delete this amenity?");
    assert.match(prompt.textContent ?? "", /Pool/);
    fireEvent.click(within(prompt).getByRole("button", { name: "Keep" }));
    await waitFor(noPrompt);
    assert.deepEqual(deletes(calls), []);
    fireEvent.click(remove);
    fireEvent.click(within(await findPrompt("Delete this amenity?")).getByRole("button", { name: "Delete" }));
    await waitFor(() => assert.deepEqual(deletes(calls), ["/amenities/4"]));
});

test("H109 admin: deleting a room asks first", async () => {
    const room = { room_id: 51, hotel_id: 8, room_number: "201", room_type: "Deluxe", capacity: 2, grace_period_minutes: 15, price_per_night: 3500, status: "Available" };
    const calls = mockFetch((url, method) => method === "DELETE" ? { message: "ok" } : url.includes("/rooms") ? [room] : url.includes("/hotels") ? [{ hotel_id: 8, name: "Maison Valment" }] : []);
    renderWithHost(createElement(AdminInventoryPage, { kind: "rooms" }));
    const remove = await screen.findByRole("button", { name: /^Delete/ });
    fireEvent.click(remove);
    fireEvent.click(within(await findPrompt("Delete this room?")).getByRole("button", { name: "Keep" }));
    await waitFor(noPrompt);
    assert.deepEqual(deletes(calls), []);
    fireEvent.click(remove);
    fireEvent.click(within(await findPrompt("Delete this room?")).getByRole("button", { name: "Delete" }));
    await waitFor(() => assert.deepEqual(deletes(calls), ["/rooms/51"]));
});

test("H109 admin: deleting an image asks first", async () => {
    const image = { media_id: 9, image_type: "JPG", file_size: 1, storage_path: "a", is_primary: true, display_order: 1, created_at: "", url: "https://img.test/a.jpg" };
    const calls = mockFetch((_url, method) => method === "DELETE" ? { message: "ok" } : [image]);
    renderWithHost(createElement(MediaManager, { entityType: "room", entityId: 51, manager: true }));
    const remove = await screen.findByRole("button", { name: "Delete" });
    fireEvent.click(remove);
    fireEvent.click(within(await findPrompt("Delete this image?")).getByRole("button", { name: "Keep" }));
    await waitFor(noPrompt);
    assert.deepEqual(deletes(calls), []);
    fireEvent.click(remove);
    fireEvent.click(within(await findPrompt("Delete this image?")).getByRole("button", { name: "Delete" }));
    await waitFor(() => assert.deepEqual(deletes(calls), ["/media/9"]));
});

test("H109 admin: demoting Staff to Customer asks first; other role changes do not", async () => {
    const people = [{ user_id: "s1", first_name: "Sam", last_name: "Staff", email: "sam@valment.test", role: "Staff" }, { user_id: "c1", first_name: "Ana", last_name: "Reyes", email: "ana@example.test", role: "Customer" }];
    // H120: users are found one at a time by email.
    const calls = mockFetch((url, method) => method === "PATCH" ? { message: "ok" }
        : url.includes("/admin/users/lookup") ? people.find((person) => url.includes(encodeURIComponent(person.email)))
        : url.includes("/admin/users/summary") ? { users: 2, staff: 1 } : []);
    const patches = () => calls.filter((call) => call.method === "PATCH").map((call) => call.url.replace(/^.*\/api/, ""));
    renderWithHost(createElement(AdminUsersPage));
    const find = async (email: string) => {
        fireEvent.change(await screen.findByLabelText("User email"), { target: { value: email } });
        fireEvent.click(screen.getByRole("button", { name: "Find user" }));
    };
    await find("sam@valment.test");
    const samRole = await screen.findByRole("combobox", { name: "Role for sam@valment.test" });
    fireEvent.change(samRole, { target: { value: "Customer" } });
    const prompt = await findPrompt("Demote to Customer?");
    assert.match(prompt.textContent ?? "", /restaurant assignments will be removed/);
    fireEvent.click(within(prompt).getByRole("button", { name: "Keep as Staff" }));
    await waitFor(noPrompt);
    assert.deepEqual(patches(), []);
    fireEvent.change(samRole, { target: { value: "Customer" } });
    fireEvent.click(within(await findPrompt("Demote to Customer?")).getByRole("button", { name: "Demote" }));
    await waitFor(() => assert.deepEqual(patches(), ["/admin/users/s1/role"]));
    await find("ana@example.test");
    fireEvent.change(await screen.findByRole("combobox", { name: "Role for ana@example.test" }), { target: { value: "Staff" } });
    await waitFor(() => assert.equal(patches().length, 2));
    assert.ok(!screen.queryByRole("alertdialog"), "promotion does not ask");
});

test("H109 admin: Sign out asks first; Stay signed in keeps the session", async () => {
    let loggedOut = 0;
    mockFetch(() => []);
    renderWithHost(createElement(AdminLayout, null, createElement("p", null, "Dashboard")), { logout: async () => { loggedOut += 1; } });
    const signOut = screen.getByRole("button", { name: "Sign out" });
    fireEvent.click(signOut);
    fireEvent.click(within(await findPrompt("Sign out?")).getByRole("button", { name: "Stay signed in" }));
    await waitFor(noPrompt);
    assert.equal(loggedOut, 0);
    fireEvent.click(signOut);
    fireEvent.click(within(await findPrompt("Sign out?")).getByRole("button", { name: "Sign out" }));
    await waitFor(() => assert.equal(screen.getByTestId("location").textContent, "/login"));
    assert.equal(loggedOut, 1);
});

// No browser confirm left.

test("H109 source: no window.confirm or bare confirm( calls remain in frontend/src", async () => {
    const root = path.resolve(import.meta.dirname, "../src");
    const files: string[] = [];
    const walk = async (dir: string) => {
        for (const entry of await readdir(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) await walk(full);
            else if (/\.(ts|tsx)$/.test(entry.name)) files.push(full);
        }
    };
    await walk(root);
    const offenders: string[] = [];
    for (const file of files) {
        const text = await readFile(file, "utf8");
        text.split("\n").forEach((line, index) => {
            if (/window\.confirm\b|(^|[^\w.])confirm\(/.test(line)) offenders.push(`${path.relative(root, file)}:${index + 1}`);
        });
    }
    assert.deepEqual(offenders, []);
});
