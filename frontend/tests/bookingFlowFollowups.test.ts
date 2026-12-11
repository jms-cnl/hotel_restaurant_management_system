import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { rtl, vite } from "./helpers/dom.ts";

const { render, screen, within, waitFor, cleanup, fireEvent } = rtl;
const auth = await vite.ssrLoadModule("/src/auth.tsx");
const api = await vite.ssrLoadModule("/src/api.ts");
const { CustomerHome } = await vite.ssrLoadModule("/src/components/CustomerHome.tsx");
const { HotelDetails } = await vite.ssrLoadModule("/src/components/HotelDetails.tsx");
const { RestaurantDetails } = await vite.ssrLoadModule("/src/components/RestaurantDetails.tsx");
const { CustomerCombinedBookings } = await vite.ssrLoadModule("/src/components/CustomerCombinedBookings.tsx");

const originalFetch = globalThis.fetch;
const originalConfirm = window.confirm;
test.beforeEach(() => { window.confirm = () => true; api.setCsrfToken("token"); });
test.afterEach(() => { cleanup(); globalThis.fetch = originalFetch; window.confirm = originalConfirm; api.clearCsrfToken(); });
test.after(async () => { await vite.close(); });

const session = (user: unknown) => ({ user, loading: false, error: "", sessionWarning: false, login: async () => {}, register: async () => {}, logout: async () => {}, updateProfile: async () => {} });
const customer = { user_id: "c1", role_id: 3, first_name: "Ana", last_name: "Reyes", email: "ana@example.test", role: { role_name: "Customer" } };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const media = (media_id: number, url: string, is_primary = false) => ({ media_id, image_type: "JPG", file_size: 1, storage_path: url, is_primary, display_order: media_id, created_at: "", url });

const hotel = { hotel_id: 8, name: "Maison Valment", address: "12 Roxas Blvd, Manila", description: "A quiet bayside hotel.", contact_number: "+63 2 8123 4567", email: "stay@valment.test", status: "Active" };
const salt = { restaurant_id: 2, name: "Salt", address: "Ground Floor, Maison Valment, Manila", description: "Salt serves dinner.", contact_number: "+63 2 8000 1111", email: "salt@valment.test", status: "Active" };
const room = (room_id: number, room_number: string, room_type: string, status = "Available") =>
    ({ room_id, hotel_id: 8, room_number, room_type, capacity: 2, grace_period_minutes: 15, price_per_night: 3500, status, hotel });
const rooms = [room(51, "201", "Deluxe"), room(52, "102", "Standard"), room(53, "103", "Standard", "Maintenance")];
const table = (table_id: number, table_number: string, capacity: number) => ({ table_id, restaurant_id: 2, table_number, capacity, grace_period_minutes: 15, status: "Available", restaurant: salt });
const tables = [table(22, "3", 4), table(24, "2", 2)];

type Post = { url: string; body: string };
const mockApi = ({ tableMedia = {} as Record<number, unknown[]>, restaurantMedia = [] as unknown[], posts = [] as Post[] } = {}) => {
    globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        if (init.method === "POST") {
            posts.push({ url, body: String(init.body) });
            return json(url.includes("/combined-bookings") ? { combined_booking_id: 41, status: "Pending" } : { reservation_id: 900 }, 201);
        }
        if (url.includes("/availability")) return json({ unavailableRoomIds: [], unavailableTableIds: [] });
        const tableMediaMatch = url.match(/\/media\/table\/(\d+)/);
        if (tableMediaMatch) return json(tableMedia[Number(tableMediaMatch[1])] ?? []);
        if (url.includes("/media/restaurant/2")) return json(restaurantMedia);
        if (url.includes("/media/")) return json([]);
        if (url.includes("/amenities")) return json([]);
        if (url.includes("/combined-bookings")) return json([]);
        if (url.includes("/tables")) return json(tables);
        if (url.includes("/restaurants/2")) return json(salt);
        if (url.includes("/restaurants")) return json([salt]);
        if (url.includes("/rooms")) return json(rooms);
        if (url.includes("/hotels/8")) return json(hotel);
        if (url.includes("/hotels")) return json([hotel]);
        return json([]);
    }) as typeof fetch;
};

function LocationProbe() {
    const location = useLocation();
    return createElement("output", { "data-testid": "location" }, `${location.pathname} ${JSON.stringify(location.state ?? null)}`);
}

const renderRoutes = (initialEntry: unknown) => render(createElement(MemoryRouter, { initialEntries: [initialEntry as string] },
    createElement(auth.AuthContext.Provider, { value: session(customer) },
        createElement(LocationProbe),
        createElement(Routes, null,
            createElement(Route, { path: "/home", element: createElement(CustomerHome) }),
            createElement(Route, { path: "/hotels/:hotelId", element: createElement(HotelDetails) }),
            createElement(Route, { path: "/restaurants/:restaurantId", element: createElement(RestaurantDetails) }),
            createElement(Route, { path: "/combined-bookings", element: createElement(CustomerCombinedBookings, { user: customer }) }),
            createElement(Route, { path: "/reservations", element: createElement("h1", null, "My reservations") })))));

// Item 1: /home room buttons open the room booking form on /hotels/:id.

test("H105 home rooms: clicking a room on /home opens the room modal with that room selected", async () => {
    mockApi();
    renderRoutes("/home");
    fireEvent.click(await screen.findByRole("button", { name: "Room 102" }));
    const dialog = await screen.findByRole("dialog", { name: "Book a room" });
    assert.equal((within(dialog).getByLabelText("Room") as HTMLSelectElement).value, "52");
    assert.ok(within(dialog).getByRole("heading", { level: 3, name: "Standard, room 102" }));
    await waitFor(() => assert.equal(screen.getByTestId("location").textContent, "/hotels/8 null"), "navigation state is cleared");
    assert.ok(screen.getByRole("dialog", { name: "Book a room" }), "clearing the state keeps the modal open");
});

test("H105 home rooms: /hotels/:id without a requested room (refresh or Back) does not open the modal", async () => {
    mockApi();
    renderRoutes("/hotels/8");
    await screen.findByRole("button", { name: "Room 102" });
    assert.equal(screen.queryByRole("dialog"), null);
});

test("H105 home rooms: a requested room that is no longer bookable shows a note and no modal", async () => {
    mockApi();
    renderRoutes({ pathname: "/hotels/8", state: { openBookingRoomId: 53 } });
    assert.ok(await screen.findByText("Room 103 isn't available right now. Choose another room."));
    assert.equal(screen.queryByRole("dialog"), null);
});

// Item 2: booking flows end in a confirmation dialog.

const pay = async (dialog: HTMLElement) => {
    const payment = await within(dialog).findByRole("region", { name: "Mock payment" });
    fireEvent.change(within(payment).getByLabelText("Cardholder name"), { target: { value: "Ana Reyes" } });
    fireEvent.change(within(payment).getByLabelText("Card number"), { target: { value: "4242 4242 4242 4242" } });
    fireEvent.change(within(payment).getByLabelText("Expiry (MM/YY)"), { target: { value: "12/39" } });
    fireEvent.change(within(payment).getByLabelText("CVC"), { target: { value: "123" } });
    fireEvent.click(within(payment).getByRole("button", { name: /^Pay / }));
};

const expectBookingConfirmation = async () => {
    const confirmation = await screen.findByRole("dialog", { name: "Booking requested" }, { timeout: 4000 });
    assert.equal(confirmation.getAttribute("aria-modal"), "true");
    assert.ok(within(confirmation).getByText("Payment successful (mock). Booking pending approval."));
    assert.equal(screen.getAllByRole("dialog").length, 1, "the booking modal closed before the confirmation opened");
    assert.equal(screen.queryByRole("status", { name: /Payment successful/ }), null);
    return confirmation;
};

test("H105 confirmation: a paid room booking closes the modal and opens the confirmation dialog", async () => {
    mockApi();
    renderRoutes("/hotels/8");
    fireEvent.click(await screen.findByRole("button", { name: "Room 201" }));
    const dialog = await screen.findByRole("dialog", { name: "Book a room" });
    fireEvent.change(within(dialog).getByLabelText("Check-in"), { target: { value: "2030-03-14" } });
    fireEvent.change(within(dialog).getByLabelText("Check-out"), { target: { value: "2030-03-16" } });
    fireEvent.change(within(dialog).getByLabelText("Room"), { target: { value: "51" } });
    await waitFor(() => assert.equal((within(dialog).getByRole("button", { name: "Continue to payment" }) as HTMLButtonElement).disabled, false));
    fireEvent.click(within(dialog).getByRole("button", { name: "Continue to payment" }));
    await pay(dialog);
    const confirmation = await expectBookingConfirmation();
    assert.equal(within(confirmation).getByRole("link", { name: "View my reservations" }).getAttribute("href"), "/reservations");
    fireEvent.click(within(confirmation).getByRole("button", { name: "Done" }));
    await waitFor(() => assert.equal(screen.queryByRole("dialog"), null));
    assert.equal(document.activeElement, screen.getByRole("heading", { level: 1, name: "Maison Valment" }), "focus falls back to the page heading");
    assert.doesNotMatch(document.body.textContent ?? "", /Payment successful/, "no success banner remains");
});

test("H105 confirmation: a paid table booking closes the modal and opens the confirmation dialog", async () => {
    mockApi();
    renderRoutes("/restaurants/2");
    fireEvent.click(await screen.findByRole("button", { name: "Table 3, seats 4" }));
    const dialog = await screen.findByRole("dialog", { name: "Reserve a table" });
    fireEvent.change(within(dialog).getByLabelText("Date"), { target: { value: "2030-03-14" } });
    fireEvent.change(within(dialog).getByLabelText("Start time"), { target: { value: "18:00" } });
    fireEvent.change(within(dialog).getByLabelText("End time"), { target: { value: "20:00" } });
    await waitFor(() => assert.equal((within(dialog).getByRole("button", { name: "Continue to payment" }) as HTMLButtonElement).disabled, false));
    fireEvent.click(within(dialog).getByRole("button", { name: "Continue to payment" }));
    await pay(dialog);
    const confirmation = await expectBookingConfirmation();
    fireEvent.keyDown(confirmation, { key: "Escape" });
    await waitFor(() => assert.equal(screen.queryByRole("dialog"), null));
    assert.doesNotMatch(document.body.textContent ?? "", /Payment successful/);
});

test("H105 confirmation: a paid combined booking opens the dialog with a link to that combined booking", async () => {
    mockApi();
    renderRoutes("/combined-bookings");
    const room = await screen.findByLabelText("Room");
    await waitFor(() => assert.ok((room as HTMLSelectElement).querySelector('option[value="51"]')));
    fireEvent.change(room, { target: { value: "51" } });
    fireEvent.change(screen.getByLabelText("Check-in"), { target: { value: "2030-03-14" } });
    fireEvent.change(screen.getByLabelText("Check-out"), { target: { value: "2030-03-16" } });
    const continueButton = () => screen.getByRole("button", { name: /^Continue/ }) as HTMLButtonElement;
    await waitFor(() => assert.equal(continueButton().disabled, false));
    fireEvent.click(continueButton());
    fireEvent.change(await screen.findByLabelText("Table"), { target: { value: "22" } });
    fireEvent.change(screen.getByLabelText("Dining date"), { target: { value: "2030-03-15" } });
    fireEvent.change(screen.getByLabelText("Start time"), { target: { value: "18:00" } });
    fireEvent.change(screen.getByLabelText("End time"), { target: { value: "20:00" } });
    await waitFor(() => assert.equal(continueButton().disabled, false));
    fireEvent.click(continueButton());
    await waitFor(() => assert.equal(continueButton().disabled, false));
    fireEvent.click(continueButton());
    await pay(document.body);
    const confirmation = await expectBookingConfirmation();
    const link = within(confirmation).getByRole("link", { name: "View combined booking" });
    assert.equal(link.getAttribute("href"), "/reservations");
    fireEvent.click(link);
    await waitFor(() => assert.equal(screen.getByTestId("location").textContent, '/reservations {"openCombinedBookingId":41}'));
    assert.equal(screen.queryByRole("dialog"), null);
});

// Item 3: tables show their own photo.

const tablePhotos = { 22: [media(31, "https://img.test/table-3-b.jpg"), media(30, "https://img.test/table-3.jpg", true)] };
const restaurantPhotos = [media(1, "https://img.test/salt.jpg", true), media(2, "https://img.test/salt-2.jpg")];

test("H105 tables: each table button shows its own photo thumbnail, or a numbered fallback", async () => {
    mockApi({ tableMedia: tablePhotos, restaurantMedia: restaurantPhotos });
    renderRoutes("/restaurants/2");
    const three = await screen.findByRole("button", { name: "Table 3, seats 4" });
    await waitFor(() => assert.equal(three.querySelector("img")?.getAttribute("src"), "https://img.test/table-3.jpg"));
    const two = screen.getByRole("button", { name: "Table 2, seats 2" });
    assert.equal(two.querySelector("img"), null);
    assert.ok(within(two).getByText("2", { selector: "[aria-hidden='true']" }), "fallback shows the table number");
});

test("H105 tables: the modal preview shows the chosen table's photos and switches with the table", async () => {
    mockApi({ tableMedia: tablePhotos, restaurantMedia: restaurantPhotos });
    renderRoutes("/restaurants/2");
    const three = await screen.findByRole("button", { name: "Table 3, seats 4" });
    await waitFor(() => assert.ok(three.querySelector("img")));
    fireEvent.click(three);
    const dialog = await screen.findByRole("dialog", { name: "Reserve a table" });
    const preview = within(dialog).getByRole("button", { name: "View photos of Table 3" });
    assert.equal(within(preview).getByRole("img", { hidden: true }).getAttribute("src"), "https://img.test/table-3.jpg");
    assert.ok(within(preview).getByText("1 / 2"));
    fireEvent.click(preview);
    const viewer = await screen.findByRole("dialog", { name: /Image viewer/ });
    assert.equal(within(viewer).getByRole("img").getAttribute("src"), "https://img.test/table-3.jpg");
    assert.ok(within(viewer).getByText("1 of 2"));
    fireEvent.keyDown(viewer, { key: "Escape" });
    fireEvent.change(within(dialog).getByLabelText("Table"), { target: { value: "24" } });
    const fallback = await within(dialog).findByRole("button", { name: "View photos of Salt" });
    assert.equal(within(fallback).getByRole("img", { hidden: true }).getAttribute("src"), "https://img.test/salt.jpg", "a table with no photo falls back to the restaurant's photos");
});

test("H105 confirmation: My reservations opened from the combined-booking link shows that combined booking", async () => {
    const { CustomerReservations } = await vite.ssrLoadModule("/src/components/CustomerReservations.tsx");
    const stay = { reservation_id: 201, user_id: "c1", reservation_type: "HOTEL", room_id: 51, check_in_date: "2030-03-14", check_out_date: "2030-03-16", status: "Pending", combined_booking_id: 41 };
    globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/combined-bookings")) return json([{ combined_booking_id: 41, user_id: "c1", status: "Pending", reservation: [stay] }]);
        if (url.includes("/reservations")) return json([stay]);
        return json([]);
    }) as typeof fetch;
    render(createElement(MemoryRouter, { initialEntries: [{ pathname: "/reservations", state: { openCombinedBookingId: 41 } } as unknown as string] },
        createElement(auth.AuthContext.Provider, { value: session(customer) }, createElement(CustomerReservations))));
    await waitFor(() => assert.equal(screen.getByRole("button", { name: "Combined" }).getAttribute("aria-pressed"), "true"));
    assert.ok(await screen.findByText("Combined booking #41"));
});
