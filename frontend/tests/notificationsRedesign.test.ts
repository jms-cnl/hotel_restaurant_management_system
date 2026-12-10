import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { rtl, vite } from "./helpers/dom.ts";

const { render, screen, within, waitFor, cleanup, fireEvent } = rtl;
const auth = await vite.ssrLoadModule("/src/auth.tsx");
const pages = await vite.ssrLoadModule("/src/components/NotificationsPage.tsx");
const { AdminNotifications } = await vite.ssrLoadModule("/src/components/AdminPages.tsx");

const originalFetch = globalThis.fetch;
test.afterEach(() => { cleanup(); globalThis.fetch = originalFetch; });
test.after(async () => { await vite.close(); });

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const session = (role: string) => ({ user: { user_id: "u1", role_id: 1, first_name: "Ana", last_name: "Reyes", email: "ana@example.test", role: { role_name: role } }, loading: false, error: "", sessionWarning: false, login: async () => {}, register: async () => {}, logout: async () => {}, updateProfile: async () => {} });

const now = new Date();
const todayAt = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 5).toISOString();
const lastYear = new Date(now.getFullYear() - 1, 2, 3, 17, 30).toISOString();
const seed = () => [
    { notification_id: 1, title: "Reservation created", message: "Your table at Salt is pending approval.", created_at: todayAt, is_read: false },
    { notification_id: 2, title: "Payment received", message: "We received your mock payment.", created_at: lastYear, is_read: true },
];

const mockApi = (items: ReturnType<typeof seed>) => {
    const patched: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes("/csrf")) return json({ csrf_token: "test-token" });
        const match = url.match(/\/notifications\/(\d+)\/read/);
        if (match && init?.method === "PATCH") {
            patched.push(match[1]);
            const item = items.find((row) => row.notification_id === Number(match[1]));
            if (item) item.is_read = true;
            return json(item);
        }
        if (url.includes("/notifications")) return json(items);
        return json([]);
    }) as typeof fetch;
    return patched;
};

const renderPage = (role: string, element: unknown) => render(createElement(MemoryRouter, null,
    createElement(auth.AuthContext.Provider, { value: session(role) }, element)));

const rowFor = (title: string) => screen.getByRole("heading", { name: title }).closest("li") as HTMLElement;

test("H104 notifications: time reads as Today or a full readable local date", () => {
    const reference = new Date(2026, 11, 11, 12, 0);
    assert.equal(pages.formatNotificationTime(new Date(2026, 11, 11, 5, 9).toISOString(), reference), "Today, 5:09 AM");
    assert.equal(pages.formatNotificationTime(new Date(2026, 11, 10, 17, 30).toISOString(), reference), "Thu, 10 Dec 2026, 5:30 PM");
    assert.equal(pages.formatNotificationTime("", reference), "Date unavailable");
});

test("H104 notifications: customer page has no eyebrow and shows title, message and readable time per row", async () => {
    mockApi(seed());
    renderPage("Customer", createElement(pages.CustomerNotifications));
    await screen.findByRole("heading", { name: "Reservation created" });
    assert.ok(screen.getByRole("heading", { level: 1, name: "Notifications" }));
    assert.doesNotMatch(document.body.textContent ?? "", /YOUR ACCOUNT/i);
    const unread = rowFor("Reservation created");
    assert.ok(within(unread).getByText("Your table at Salt is pending approval."));
    assert.match(within(unread).getByText(/^Today, /).textContent ?? "", /^Today, \d{1,2}:\d{2} (AM|PM)$/);
    const read = rowFor("Payment received");
    assert.match(read.querySelector("time")?.textContent ?? "", /^\w{3}, \d{1,2} \w{3} \d{4}, \d{1,2}:\d{2} (AM|PM)$/);
});

test("H104 notifications: unread rows say Unread accessibly and read rows do not", async () => {
    mockApi(seed());
    renderPage("Customer", createElement(pages.CustomerNotifications));
    await screen.findByRole("heading", { name: "Reservation created" });
    assert.ok(within(rowFor("Reservation created")).getByText("Unread"));
    assert.ok(within(rowFor("Payment received")).queryByText("Unread") === null);
    assert.ok(screen.getByRole("heading", { name: "Today" }));
    assert.ok(screen.getByRole("heading", { name: "Earlier" }));
});

test("H104 notifications: Mark as read updates the row to read", async () => {
    const patched = mockApi(seed());
    renderPage("Customer", createElement(pages.CustomerNotifications));
    await screen.findByRole("heading", { name: "Reservation created" });
    fireEvent.click(within(rowFor("Reservation created")).getByRole("button", { name: "Mark as read" }));
    await waitFor(() => assert.ok(within(rowFor("Reservation created")).queryByText("Unread") === null));
    assert.deepEqual(patched, ["1"]);
    assert.ok(within(rowFor("Reservation created")).queryByRole("button", { name: "Mark as read" }) === null);
});

test("H104 notifications: empty state is plain and useful", async () => {
    mockApi([]);
    renderPage("Customer", createElement(pages.CustomerNotifications));
    assert.ok(await screen.findByText("No notifications yet. Updates about your bookings will show here."));
});

for (const [role, element] of [["Staff", () => createElement(pages.ManagerNotifications)], ["Admin", () => createElement(AdminNotifications)]] as const) {
    test(`H104 notifications: ${role} renders the same row structure`, async () => {
        mockApi(seed());
        renderPage(role, element());
        await screen.findByRole("heading", { name: "Reservation created" });
        assert.ok(screen.getByRole("heading", { level: 1, name: "Notifications" }));
        assert.doesNotMatch(document.body.textContent ?? "", /YOUR ACCOUNT|MAISON VALMENT &|DATE/);
        const unread = rowFor("Reservation created");
        assert.ok(within(unread).getByText("Unread"));
        assert.ok(within(unread).getByText(/^Today, /));
        if (role === "Staff") assert.ok(within(unread).getByRole("button", { name: "Mark as read" }));
        else assert.ok(screen.getByRole("button", { name: "Mark displayed as read" }));
        assert.ok(within(rowFor("Payment received")).queryByText("Unread") === null);
    });
}
