import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { rtl, vite } from "./helpers/dom.ts";

const { render, screen, within, waitFor, cleanup, fireEvent } = rtl;
const auth = await vite.ssrLoadModule("/src/auth.tsx");
const { RestaurantDetails } = await vite.ssrLoadModule("/src/components/RestaurantDetails.tsx");
const { HotelDetails } = await vite.ssrLoadModule("/src/components/HotelDetails.tsx");
const { RestaurantDiscovery } = await vite.ssrLoadModule("/src/components/RestaurantDiscovery.tsx");

const originalFetch = globalThis.fetch;
test.afterEach(() => { cleanup(); globalThis.fetch = originalFetch; });
test.after(async () => { await vite.close(); });

const session = (user: unknown) => ({ user, loading: false, error: "", sessionWarning: false, login: async () => {}, register: async () => {}, logout: async () => {}, updateProfile: async () => {} });
const customer = { user_id: "c1", role_id: 3, first_name: "Ana", last_name: "Reyes", email: "ana@example.test", role: { role_name: "Customer" } };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const hotel = { hotel_id: 8, name: "Maison Valment", address: "12 Roxas Blvd, Manila", description: "A quiet bayside hotel.", contact_number: "+63 2 8123 4567", email: "stay@valment.test", status: "Active" };
const restaurant = (restaurant_id: number, name: string, status = "Active") =>
    ({ restaurant_id, name, address: "Ground Floor, Maison Valment, Manila", description: `${name} serves dinner.`, contact_number: "+63 2 8000 1111", email: `${name.toLowerCase()}@valment.test`, status });
const restaurants = [restaurant(1, "Le Jardin"), restaurant(2, "Salt"), restaurant(3, "Ember", "Inactive"), restaurant(4, "Tide")];
const table = (table_id: number, restaurant_id: number, table_number: string, capacity: number, status = "Available") =>
    ({ table_id, restaurant_id, table_number, capacity, grace_period_minutes: 15, status });
const tables = [table(21, 2, "10", 6), table(22, 2, "3", 4), table(23, 2, "1", 2, "Maintenance"), table(24, 2, "2", 2), table(25, 2, "4", 8),
    table(11, 1, "1", 2, "Occupied"), table(31, 3, "1", 4)];
const media = (media_id: number, url: string, is_primary = false) => ({ media_id, image_type: "JPG", file_size: 1, storage_path: url, is_primary, display_order: media_id, created_at: "", url });

type Overrides = { tablesFail?: boolean; restaurantStatus?: string; restaurantMedia?: unknown[]; hotelMedia?: unknown[]; busyTableIds?: number[] };
const mockApi = ({ tablesFail = false, restaurantStatus, restaurantMedia = [], hotelMedia = [], busyTableIds = [] }: Overrides = {}) => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/availability")) return json({ unavailableRoomIds: [], unavailableTableIds: url.includes("reservation_date=") ? busyTableIds : [] });
        if (url.includes("/media/restaurant/2")) return json(restaurantMedia);
        if (url.includes("/media/hotel/8")) return json(hotelMedia);
        if (url.includes("/media/")) return json([]);
        if (url.includes("/restaurants/2/amenities")) return json([{ amenity_id: 1, name: "Outdoor seating" }, { amenity_id: 2, name: "Wine list" }]);
        if (url.includes("/amenities")) return json([]);
        if (url.includes("/tables")) return tablesFail ? json({ message: "down" }, 500) : json(tables);
        if (url.includes("/restaurants/2")) return json(restaurantStatus ? { ...restaurant(2, "Salt"), status: restaurantStatus } : restaurant(2, "Salt"));
        if (url.includes("/restaurants")) return json(restaurants);
        if (url.includes("/rooms")) return json([]);
        if (url.includes("/hotels/8")) return json(hotel);
        if (url.includes("/hotels")) return json([hotel]);
        return json([]);
    }) as typeof fetch;
};

const renderAt = (route: string, path: string, element: unknown, user: unknown = customer, overrides: Overrides = {}) => {
    mockApi(overrides);
    return render(createElement(MemoryRouter, { initialEntries: [route] },
        createElement(auth.AuthContext.Provider, { value: session(user) },
            createElement(Routes, null,
                createElement(Route, { path, element }),
                createElement(Route, { path: "/login", element: createElement("h1", null, "Login page") })))));
};

const renderRestaurant = async (user: unknown = customer, overrides: Overrides = {}) => {
    renderAt("/restaurants/2", "/restaurants/:restaurantId", createElement(RestaurantDetails), user, overrides);
    await waitFor(() => assert.ok(screen.getByRole("heading", { level: 1, name: "Salt" })));
};

test("H103a: restaurant page hero shows name, description, address and contact links without eyebrow or emoji", async () => {
    await renderRestaurant();
    assert.ok(screen.getByText("Salt serves dinner."));
    assert.ok(screen.getByText("Ground Floor, Maison Valment, Manila"));
    assert.equal(screen.getByRole("link", { name: "+63 2 8000 1111" }).getAttribute("href"), "tel:+63280001111");
    assert.equal(screen.getByRole("link", { name: "salt@valment.test" }).getAttribute("href"), "mailto:salt@valment.test");
    assert.equal(screen.getByRole("link", { name: "All restaurants" }).getAttribute("href"), "/restaurants");
    const text = document.body.textContent ?? "";
    assert.doesNotMatch(text, /RESTAURANT|📍|DINING OPTIONS/);
    assert.doesNotMatch(text, /Plan your visit|Make a reservation/i);
    const amenities = screen.getByRole("list", { name: "Restaurant amenities" });
    assert.deepEqual(within(amenities).getAllByRole("listitem").map((item) => item.textContent), ["Outdoor seating", "Wine list"]);
});

test("H103a: Tables section lists one button per table sorted by number with seats and count", async () => {
    await renderRestaurant();
    const section = screen.getByRole("region", { name: "Tables" });
    assert.ok(within(section).getByText("5 tables"));
    const buttons = within(section).getAllByRole("button");
    assert.deepEqual(buttons.map((button) => button.getAttribute("aria-label")), ["Table 1, seats 2, maintenance", "Table 2, seats 2", "Table 3, seats 4", "Table 4, seats 8", "Table 10, seats 6"]);
    assert.ok(within(buttons[2]).getByText("Table 3"));
    assert.ok(within(buttons[2]).getByText("Seats 4"));
    assert.equal((buttons[0] as HTMLButtonElement).disabled, true);
    assert.equal((buttons[1] as HTMLButtonElement).disabled, false);
});

test("H103a: clicking a table opens the booking modal with that table selected", async () => {
    await renderRestaurant();
    fireEvent.click(screen.getByRole("button", { name: "Table 3, seats 4" }));
    const dialog = await screen.findByRole("dialog");
    const select = within(dialog).getByRole("combobox") as HTMLSelectElement;
    assert.equal(select.value, "22");
    assert.ok(within(dialog).getByRole("heading", { level: 3, name: "Table 3" }));
});

test("H103a: Reserve a table in the hero opens the booking modal without a table", async () => {
    await renderRestaurant();
    fireEvent.click(screen.getByRole("button", { name: "Reserve a table" }));
    const dialog = await screen.findByRole("dialog");
    assert.equal((within(dialog).getByRole("combobox") as HTMLSelectElement).value, "");
});

test("H103a: every table is disabled with the venue status when the restaurant is not bookable", async () => {
    await renderRestaurant(customer, { restaurantStatus: "Inactive" });
    const buttons = within(screen.getByRole("region", { name: "Tables" })).getAllByRole("button");
    assert.ok(buttons.every((button) => (button as HTMLButtonElement).disabled));
    assert.equal(buttons[1].getAttribute("aria-label"), "Table 2, seats 2, restaurant inactive");
});

test("H103a: logged-out guests go to login when choosing a table", async () => {
    await renderRestaurant(null);
    fireEvent.click(screen.getByRole("button", { name: "Table 3, seats 4" }));
    await waitFor(() => assert.ok(screen.getByRole("heading", { name: "Login page" })));
});

test("H103a: View photos opens the lightbox at the first photo only when there are several", async () => {
    await renderRestaurant(customer, { restaurantMedia: [media(1, "https://img.test/b.jpg"), media(2, "https://img.test/a.jpg", true)] });
    fireEvent.click(await screen.findByRole("button", { name: "View photos" }));
    const viewer = await screen.findByRole("dialog", { name: /Image viewer/ });
    assert.equal(within(viewer).getByRole("img").getAttribute("src"), "https://img.test/a.jpg");
    assert.ok(within(viewer).getByText("1 of 2"));
});

test("H103a: no View photos button with a single photo", async () => {
    await renderRestaurant(customer, { restaurantMedia: [media(1, "https://img.test/a.jpg", true)] });
    assert.equal(screen.queryByRole("button", { name: "View photos" }), null);
});

test("H103a: hotel page uses the photo hero with scroll actions and View photos", async () => {
    renderAt("/hotels/8", "/hotels/:hotelId", createElement(HotelDetails), customer, { hotelMedia: [media(1, "https://img.test/h1.jpg", true), media(2, "https://img.test/h2.jpg")] });
    await waitFor(() => assert.ok(screen.getByRole("heading", { level: 1, name: "Maison Valment" })));
    assert.ok(screen.getByText("A quiet bayside hotel."));
    assert.ok(screen.getByText("12 Roxas Blvd, Manila"));
    assert.equal(screen.getByRole("link", { name: "stay@valment.test" }).getAttribute("href"), "mailto:stay@valment.test");
    const stayHref = screen.getByRole("link", { name: "Book a room" }).getAttribute("href") ?? "";
    assert.ok(within(document.getElementById(stayHref.slice(1))!).getByRole("heading", { level: 2, name: "Stay" }));
    const dineHref = screen.getByRole("link", { name: "Reserve a table" }).getAttribute("href") ?? "";
    assert.ok(within(document.getElementById(dineHref.slice(1))!).getByRole("heading", { level: 2, name: "Dine" }));
    assert.doesNotMatch(document.body.textContent ?? "", /📍/);
    fireEvent.click(screen.getByRole("button", { name: "View photos" }));
    assert.ok(await screen.findByRole("dialog", { name: /Image viewer/ }));
});

const renderDiscovery = async (overrides: Overrides = {}) => {
    renderAt("/restaurants", "/restaurants", createElement(RestaurantDiscovery), null, overrides);
    await waitFor(() => assert.ok(screen.getByRole("link", { name: "Salt" })));
};

test("H103a: /restaurants shows Dine with the real count and shared cards with table counts", async () => {
    await renderDiscovery();
    assert.ok(screen.getByRole("heading", { level: 1, name: "Dine" }));
    assert.ok(screen.getByText("Four restaurants inside Maison Valment. Choose one to see its tables."));
    assert.doesNotMatch(document.body.textContent ?? "", /DINING AT|RESTAURANT ·|MAISON VALMENT/);
    const salt = screen.getByRole("link", { name: "Salt" });
    assert.equal(salt.getAttribute("href"), "/restaurants/2");
    assert.ok(within(salt).getByText("5 tables"));
    assert.ok(within(screen.getByRole("link", { name: "Le Jardin" })).getByText("1 table"));
});

test("H103a: /restaurants search filters live with a plain empty message", async () => {
    await renderDiscovery();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search restaurants" }), { target: { value: "emb" } });
    await waitFor(() => assert.equal(screen.queryByRole("link", { name: "Salt" }), null));
    assert.ok(screen.getByRole("link", { name: "Ember" }));
    fireEvent.change(screen.getByRole("searchbox", { name: "Search restaurants" }), { target: { value: "zzz" } });
    assert.ok(await screen.findByText("No restaurants match “zzz”. Clear the search to see all."));
});

test("H103a: Has free tables toggle keeps only restaurants with a free table", async () => {
    await renderDiscovery();
    const all = screen.getByRole("button", { name: "All" });
    const free = screen.getByRole("button", { name: "Has free tables" });
    assert.equal(all.getAttribute("aria-pressed"), "true");
    assert.equal(free.getAttribute("aria-pressed"), "false");
    fireEvent.click(free);
    assert.equal(free.getAttribute("aria-pressed"), "true");
    await waitFor(() => assert.equal(screen.queryByRole("link", { name: "Le Jardin" }), null));
    assert.ok(screen.getByRole("link", { name: "Salt" }));
    assert.equal(screen.queryByRole("link", { name: "Ember" }), null);
});

test("H103a: availability toggles are disabled with a note when table data is unavailable", async () => {
    await renderDiscovery({ tablesFail: true });
    await waitFor(() => assert.equal((screen.getByRole("button", { name: "Has free tables" }) as HTMLButtonElement).disabled, true));
    assert.ok(screen.getByText(/Table counts and availability are unavailable right now/));
});

const pickDateAndTimes = (dialog: HTMLElement) => {
    fireEvent.change(within(dialog).getByLabelText("Reservation date"), { target: { value: "2030-03-14" } });
    fireEvent.change(within(dialog).getByLabelText("Reservation time"), { target: { value: "18:00" } });
    fireEvent.change(within(dialog).getByLabelText("End time"), { target: { value: "20:00" } });
};

test("H103 fix: a table chosen from the Tables section stays selected after picking a free date and time", async () => {
    await renderRestaurant();
    fireEvent.click(screen.getByRole("button", { name: "Table 3, seats 4" }));
    const dialog = await screen.findByRole("dialog");
    pickDateAndTimes(dialog);
    await waitFor(() => assert.equal((within(dialog).getByRole("button", { name: "Confirm Reservation" }) as HTMLButtonElement).disabled, false));
    assert.equal((within(dialog).getByRole("combobox") as HTMLSelectElement).value, "22");
    assert.equal(within(dialog).queryByText(/no longer available/), null);
});

test("H103 fix: a chosen table that is busy at the new date and time is cleared with the existing message", async () => {
    await renderRestaurant(customer, { busyTableIds: [22] });
    fireEvent.click(screen.getByRole("button", { name: "Table 3, seats 4" }));
    const dialog = await screen.findByRole("dialog");
    pickDateAndTimes(dialog);
    assert.ok(await within(dialog).findByText("Your selected table is no longer available for this time. Choose another table."));
    assert.equal((within(dialog).getByRole("combobox") as HTMLSelectElement).value, "");
});
