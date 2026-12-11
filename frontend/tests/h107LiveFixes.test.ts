import assert from "node:assert/strict";
import test from "node:test";
import { createElement, useState } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { rtl, vite } from "./helpers/dom.ts";

const { render, screen, within, waitFor, cleanup, fireEvent } = rtl;
const auth = await vite.ssrLoadModule("/src/auth.tsx");
const api = await vite.ssrLoadModule("/src/api.ts");
const { HotelDetails } = await vite.ssrLoadModule("/src/components/HotelDetails.tsx");
const { RestaurantDetails } = await vite.ssrLoadModule("/src/components/RestaurantDetails.tsx");
const { Profile } = await vite.ssrLoadModule("/src/components/ProfilePage.tsx");
const { MockPaymentStep } = await vite.ssrLoadModule("/src/components/MockPaymentStep.tsx");
const { emptyMockPayment } = await vite.ssrLoadModule("/src/mockPayment.ts");
const notifications = await vite.ssrLoadModule("/src/components/NotificationsPage.tsx");
const { AdminNotifications } = await vite.ssrLoadModule("/src/components/AdminPages.tsx");
const { ConfirmPromptHost } = await vite.ssrLoadModule("/src/components/ConfirmDialog.tsx");

const originalFetch = globalThis.fetch;
test.beforeEach(() => { api.setCsrfToken("token"); });
test.afterEach(() => { cleanup(); globalThis.fetch = originalFetch; api.clearCsrfToken(); });
test.after(async () => { await vite.close(); });

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const session = (user: unknown) => ({ user, loading: false, error: "", sessionWarning: false, login: async () => {}, register: async () => {}, logout: async () => {}, updateProfile: async () => {} });
const customer = { user_id: "c1", role_id: 3, first_name: "Ana", last_name: "Reyes", email: "ana@example.test", phone: null, role: { role_name: "Customer" } };
const hotel = { hotel_id: 8, name: "Maison Valment", address: "12 Roxas Blvd, Manila", description: "Bayside.", contact_number: "+63 2 8123 4567", email: "stay@valment.test", status: "Active" };
const salt = { restaurant_id: 2, name: "Salt", address: "Manila", description: "Dinner.", contact_number: "+63 2 8000 1111", email: "salt@valment.test", status: "Active" };
const room = (room_id: number, room_number: string) => ({ room_id, hotel_id: 8, room_number, room_type: "Standard", capacity: 2, grace_period_minutes: 15, price_per_night: 3500, status: "Available", hotel });
const table = (table_id: number, table_number: string) => ({ table_id, restaurant_id: 2, table_number, capacity: 4, grace_period_minutes: 15, status: "Available", restaurant: salt });

const mockVenues = (availability: () => unknown = () => ({ unavailableRoomIds: [], unavailableTableIds: [] })) => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/availability")) return json(availability());
        if (url.includes("/media/") || url.includes("/amenities")) return json([]);
        if (url.includes("/tables")) return json([table(22, "3"), table(24, "2")]);
        if (url.includes("/restaurants/2")) return json(salt);
        if (url.includes("/restaurants")) return json([salt]);
        if (url.includes("/rooms")) return json([room(51, "201"), room(52, "102")]);
        if (url.includes("/hotels/8")) return json(hotel);
        return json([]);
    }) as typeof fetch;
};

const renderAt = (path: string, user: unknown = customer) => render(createElement(MemoryRouter, { initialEntries: [path] },
    createElement(auth.AuthContext.Provider, { value: session(user) },
        createElement(ConfirmPromptHost),
        createElement(Routes, null,
            createElement(Route, { path: "/hotels/:hotelId", element: createElement(HotelDetails) }),
            createElement(Route, { path: "/restaurants/:restaurantId", element: createElement(RestaurantDetails) }),
            createElement(Route, { path: "/profile", element: createElement(Profile) })))));

const leavePrompt = () => screen.queryByRole("alertdialog", { name: "Leave without saving?" });

// Part 1.1: the room stays selected when dates change.

test("H107 room: the chosen room stays selected after check-in and check-out are set", async () => {
    mockVenues();
    renderAt("/hotels/8");
    fireEvent.click(await screen.findByRole("button", { name: "Room 102" }));
    const dialog = await screen.findByRole("dialog", { name: "Book a room" });
    fireEvent.change(within(dialog).getByLabelText("Check-in"), { target: { value: "2030-03-14" } });
    fireEvent.change(within(dialog).getByLabelText("Check-out"), { target: { value: "2030-03-16" } });
    await waitFor(() => assert.equal((within(dialog).getByRole("button", { name: "Continue to payment" }) as HTMLButtonElement).disabled, false));
    assert.equal((within(dialog).getByLabelText("Room") as HTMLSelectElement).value, "52");
});

test("H107 room: a room the availability check marks booked is cleared with a message", async () => {
    mockVenues(() => ({ unavailableRoomIds: [52], unavailableTableIds: [] }));
    renderAt("/hotels/8");
    fireEvent.click(await screen.findByRole("button", { name: "Room 102" }));
    const dialog = await screen.findByRole("dialog", { name: "Book a room" });
    fireEvent.change(within(dialog).getByLabelText("Check-in"), { target: { value: "2030-03-14" } });
    fireEvent.change(within(dialog).getByLabelText("Check-out"), { target: { value: "2030-03-16" } });
    assert.ok(await within(dialog).findByText("Your selected room is no longer available for these dates. Choose another room."));
    assert.equal((within(dialog).getByLabelText("Room") as HTMLSelectElement).value, "");
});

// Part 1.2a: choosing a table alone is not unsaved work.

test("H107 tables: switching tables and closing does not ask about unsaved changes", async () => {
    mockVenues();
    renderAt("/restaurants/2");
    fireEvent.click(await screen.findByRole("button", { name: "Table 3, seats 4" }));
    const dialog = await screen.findByRole("dialog", { name: "Reserve a table" });
    fireEvent.change(within(dialog).getByLabelText("Table"), { target: { value: "24" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Close reservation form" }));
    await waitFor(() => assert.ok(!screen.queryByRole("dialog", { name: "Reserve a table" }), "the form closed"));
    assert.equal(leavePrompt(), null);
});

test("H107 tables: a chosen date is unsaved work and closing asks first", async () => {
    mockVenues();
    renderAt("/restaurants/2");
    fireEvent.click(await screen.findByRole("button", { name: "Table 3, seats 4" }));
    const dialog = await screen.findByRole("dialog", { name: "Reserve a table" });
    fireEvent.change(within(dialog).getByLabelText("Date"), { target: { value: "2030-03-14" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Close reservation form" }));
    const prompt = await screen.findByRole("alertdialog", { name: "Leave without saving?" });
    fireEvent.click(within(prompt).getByRole("button", { name: "Stay" }));
    await waitFor(() => assert.ok(!leavePrompt(), "the prompt closed"));
    assert.ok(screen.getByRole("dialog", { name: "Reserve a table" }), "Stay keeps the form open");
});

// Part 1.2b: opening the profile editor without changes is not unsaved work.

test("H107 profile: opening Edit and cancelling without changes does not prompt", async () => {
    globalThis.fetch = (async () => json([])) as typeof fetch;
    renderAt("/profile");
    fireEvent.click(screen.getByRole("button", { name: "Edit profile" }));
    assert.ok(screen.getByRole("button", { name: "Save changes" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => assert.ok(screen.getByRole("button", { name: "Edit profile" })));
    assert.equal(leavePrompt(), null);
});

test("H107 profile: a changed field and Cancel asks before discarding", async () => {
    globalThis.fetch = (async () => json([])) as typeof fetch;
    renderAt("/profile");
    fireEvent.click(screen.getByRole("button", { name: "Edit profile" }));
    fireEvent.change(screen.getByLabelText("First name"), { target: { value: "Anna" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    const prompt = await screen.findByRole("alertdialog", { name: "Leave without saving?" });
    fireEvent.click(within(prompt).getByRole("button", { name: "Leave" }));
    await waitFor(() => assert.ok(screen.getByRole("button", { name: "Edit profile" })));
});

test("H107 profile: whitespace-only differences and a missing phone are not unsaved changes", async () => {
    globalThis.fetch = (async () => json([])) as typeof fetch;
    renderAt("/profile", { ...customer, first_name: "Ana ", phone: undefined });
    fireEvent.click(screen.getByRole("button", { name: "Edit profile" }));
    fireEvent.change(screen.getByLabelText("First name"), { target: { value: "Ana" } });
    fireEvent.change(screen.getByLabelText("Phone number"), { target: { value: " " } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => assert.ok(screen.getByRole("button", { name: "Edit profile" })));
    assert.equal(leavePrompt(), null);
});

// Part 1.6: payment labels drop "(mock)".

test("H107 payment pill: Paid and Refunded without the mock suffix, reference kept", async () => {
    const { PaymentPill } = await vite.ssrLoadModule("/src/components/PaymentPill.tsx");
    render(createElement("div", null,
        createElement(PaymentPill, { status: "Paid", reference: "MOCK-1A2B", showReference: true }),
        createElement(PaymentPill, { status: "Refunded" })));
    assert.ok(screen.getByText("Paid"));
    assert.ok(screen.getByText("Refunded"));
    assert.ok(screen.getByText("Ref MOCK-1A2B"));
    assert.doesNotMatch(document.body.textContent ?? "", /\(mock\)/);
});

// Part 1.8: card number grouped in fours.

function PaymentHarness({ onPay, seen }: { onPay: (result: string) => Promise<void>; seen: string[] }) {
    const [value, setValue] = useState(emptyMockPayment);
    return createElement(MockPaymentStep, { amount: 500, value, error: "", onChange: (next: typeof value) => { seen.push(next.cardNumber); setValue(next); }, onPay });
}

test("H107 card number: typed digits show in groups of four, non-digits dropped, at most 16 digits", () => {
    const seen: string[] = [];
    render(createElement(PaymentHarness, { onPay: async () => {}, seen }));
    const input = screen.getByLabelText("Card number") as HTMLInputElement;
    assert.equal(input.getAttribute("inputmode"), "numeric");
    fireEvent.change(input, { target: { value: "42424a242" } });
    assert.equal(input.value, "4242 4242");
    fireEvent.change(input, { target: { value: "4242 4242 4242 424299" } });
    assert.equal(input.value, "4242 4242 4242 4242");
    assert.equal(seen.at(-1), "4242424242424242", "the stored value is digits only");
});

test("H107 card number: the failure card still fails when typed with spaces", async () => {
    const results: string[] = [];
    render(createElement(PaymentHarness, { onPay: async (result: string) => { results.push(result); }, seen: [] }));
    fireEvent.change(screen.getByLabelText("Cardholder name"), { target: { value: "Ana Reyes" } });
    fireEvent.change(screen.getByLabelText("Card number"), { target: { value: "4000000000000002" } });
    assert.equal((screen.getByLabelText("Card number") as HTMLInputElement).value, "4000 0000 0000 0002");
    fireEvent.change(screen.getByLabelText("Expiry (MM/YY)"), { target: { value: "12/39" } });
    fireEvent.change(screen.getByLabelText("CVC"), { target: { value: "123" } });
    fireEvent.click(screen.getByRole("button", { name: /^Pay / }));
    await waitFor(() => assert.deepEqual(results, ["failed"]), { timeout: 3000 });
});

// Part 1.9: Mark all as read for every role.

const seedNotifications = () => [
    { notification_id: 1, title: "Reservation created", message: "Pending.", created_at: new Date().toISOString(), is_read: false },
    { notification_id: 2, title: "Reservation confirmed", message: "Confirmed.", created_at: new Date().toISOString(), is_read: false },
    { notification_id: 3, title: "Payment received", message: "Paid.", created_at: new Date().toISOString(), is_read: true },
];
const mockNotifications = (items: ReturnType<typeof seedNotifications>) => {
    const patched: number[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const match = url.match(/\/notifications\/(\d+)\/read/);
        if (match && init?.method === "PATCH") {
            patched.push(Number(match[1]));
            const item = items.find((row) => row.notification_id === Number(match[1]));
            if (item) item.is_read = true;
            return json(item);
        }
        return json(items);
    }) as typeof fetch;
    return patched;
};

for (const [role, page] of [["Customer", "CustomerNotifications"], ["Staff", "ManagerNotifications"]] as const) {
    test(`H107 notifications: ${role} marks every unread item and the button goes away`, async () => {
        const patched = mockNotifications(seedNotifications());
        render(createElement(MemoryRouter, null, createElement(auth.AuthContext.Provider, { value: session({ ...customer, role: { role_name: role } }) }, createElement(notifications[page]))));
        const button = await screen.findByRole("button", { name: "Mark all as read" });
        fireEvent.click(button);
        await waitFor(() => assert.ok(!screen.queryByRole("button", { name: "Mark all as read" }), "the button is gone"));
        assert.deepEqual(patched.sort(), [1, 2]);
        assert.equal(screen.queryByText("Unread"), null);
    });

    test(`H107 notifications: ${role} shows no Mark all as read when everything is read`, async () => {
        mockNotifications(seedNotifications().map((item) => ({ ...item, is_read: true })));
        render(createElement(MemoryRouter, null, createElement(auth.AuthContext.Provider, { value: session({ ...customer, role: { role_name: role } }) }, createElement(notifications[page]))));
        await screen.findByRole("heading", { name: "Reservation created" });
        assert.equal(screen.queryByRole("button", { name: "Mark all as read" }), null);
    });
}

test("H107 notifications: Admin's button is called Mark all as read", async () => {
    mockNotifications(seedNotifications());
    render(createElement(MemoryRouter, null, createElement(auth.AuthContext.Provider, { value: session({ ...customer, role: { role_name: "Admin" } }) }, createElement(AdminNotifications))));
    assert.ok(await screen.findByRole("button", { name: "Mark all as read" }));
    assert.equal(screen.queryByRole("button", { name: "Mark displayed as read" }), null);
});
