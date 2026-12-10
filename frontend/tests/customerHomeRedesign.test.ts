import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { rtl, vite } from "./helpers/dom.ts";

const { render, screen, within, waitFor, cleanup } = rtl;
const auth = await vite.ssrLoadModule("/src/auth.tsx");
const { CustomerHome } = await vite.ssrLoadModule("/src/components/CustomerHome.tsx");
const { HotelDetails } = await vite.ssrLoadModule("/src/components/HotelDetails.tsx");
const { HotelRestaurantCard } = await vite.ssrLoadModule("/src/components/HotelRestaurantCard.tsx");

const originalFetch = globalThis.fetch;
test.afterEach(() => { cleanup(); globalThis.fetch = originalFetch; });
test.after(async () => { await vite.close(); });

const signedOut = { user: null, loading: false, error: "", sessionWarning: false, login: async () => {}, register: async () => {}, logout: async () => {}, updateProfile: async () => {} };
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

const hotel = { hotel_id: 8, name: "Maison Valment", address: "12 Roxas Blvd, Manila", description: "A quiet bayside hotel.", contact_number: "+63 2 8123 4567", email: "stay@valment.test", status: "Active" };
const room = (room_id: number, room_number: string, room_type: string, price_per_night: number, status = "Available") =>
    ({ room_id, hotel_id: 8, room_number, room_type, capacity: 2, grace_period_minutes: 0, price_per_night, status });
const rooms = [room(1, "301", "Suite", 8000), room(2, "201", "Deluxe", 4000), room(3, "101", "Standard", 2500), room(4, "102", "Standard", 2500), room(5, "202", "Deluxe", 4500), room(6, "103", "Standard", 2500, "Maintenance")];
const restaurant = (restaurant_id: number, name: string) =>
    ({ restaurant_id, name, address: "Ground Floor, Maison Valment, Manila", description: `${name} serves dinner.`, contact_number: "1", email: null, status: "Open" });
const restaurants = [restaurant(1, "Le Jardin"), restaurant(2, "Salt"), restaurant(3, "Ember"), restaurant(4, "Tide")];

const mockApi = () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/amenities") || url.includes("/media/") || url.includes("/availability")) return json([]);
        if (url.includes("/rooms")) return json(rooms);
        if (url.includes("/restaurants")) return json(restaurants);
        if (url.includes("/hotels/8")) return json(hotel);
        if (url.includes("/hotels")) return json([hotel]);
        return json([]);
    }) as typeof fetch;
};
const renderPage = (route: string, element: unknown, path = route) => {
    mockApi();
    return render(createElement(MemoryRouter, { initialEntries: [route] },
        createElement(auth.AuthContext.Provider, { value: signedOut },
            createElement(Routes, null, createElement(Route, { path, element })))));
};
const renderHome = async () => {
    renderPage("/home", createElement(CustomerHome));
    await waitFor(() => assert.ok(screen.getByRole("heading", { level: 1, name: "Maison Valment" })));
    await waitFor(() => assert.ok(screen.getByRole("heading", { level: 3, name: "Le Jardin" })));
};
const renderDetails = async () => {
    renderPage("/hotels/8", createElement(HotelDetails), "/hotels/:hotelId");
    await waitFor(() => assert.ok(screen.getByRole("heading", { level: 1, name: "Maison Valment" })));
};
const anchorTarget = (name: string) => {
    const href = screen.getByRole("link", { name }).getAttribute("href") ?? "";
    assert.match(href, /^#./);
    return document.getElementById(href.slice(1));
};

test("H102a: home hero shows the hotel name, description and address without its status", async () => {
    await renderHome();
    assert.ok(screen.getByText("A quiet bayside hotel."));
    assert.ok(screen.getByText("12 Roxas Blvd, Manila"));
    assert.equal(screen.queryByText(/Active/), null);
    assert.equal(screen.queryByText(/MAISON VALMENT ·/), null);
});

test("H102a: Book a room and Reserve a table point at the rooms and restaurants sections", async () => {
    await renderHome();
    const rooms = anchorTarget("Book a room");
    assert.ok(rooms && within(rooms).getByRole("heading", { level: 2, name: "Stay" }));
    const dining = anchorTarget("Reserve a table");
    assert.ok(dining && within(dining).getByRole("heading", { level: 2, name: "Dine" }));
});

test("H102a: phone and email are tel: and mailto: links", async () => {
    await renderHome();
    assert.equal(screen.getByRole("link", { name: "+63 2 8123 4567" }).getAttribute("href"), "tel:+63281234567");
    assert.equal(screen.getByRole("link", { name: "stay@valment.test" }).getAttribute("href"), "mailto:stay@valment.test");
});

test("H102: home uses Stay and Dine headings with quiet counts and no all-caps eyebrows", async () => {
    await renderHome();
    assert.ok(screen.getByText("6 rooms in 3 types"));
    assert.ok(screen.getByText("4 restaurants"));
    assert.equal(screen.queryByText("FIND YOUR PERFECT STAY"), null);
    assert.equal(screen.queryByText("DINING AT MAISON VALMENT"), null);
});

test("H102b: home rooms are grouped by type in price order", async () => {
    await renderHome();
    await waitFor(() => assert.deepEqual(screen.getAllByRole("heading", { level: 3 }).slice(0, 3).map((heading) => heading.textContent), ["Standard", "Deluxe", "Suite"]));
    assert.ok(screen.getByText("from ₱2,500 / night"));
});

test("H102: hotel details uses Stay and Dine headings and drops the HOTEL eyebrow", async () => {
    await renderDetails();
    assert.ok(screen.getByRole("heading", { level: 2, name: "Stay" }));
    assert.ok(screen.getByRole("heading", { level: 2, name: "Dine" }));
    assert.ok(screen.getByText("6 rooms in 3 types"));
    assert.ok(screen.getByText("4 restaurants"));
    assert.equal(screen.queryByText(/^HOTEL/), null);
    assert.equal(screen.queryByText("FIND YOUR PERFECT STAY"), null);
});

test("H102c: hotel details restaurants use the shared card link", async () => {
    await renderDetails();
    assert.equal(screen.getByRole("link", { name: "Salt" }).getAttribute("href"), "/restaurants/2");
    assert.equal(screen.queryByRole("link", { name: "View restaurant details" }), null);
});

test("H102c: the restaurant card is one link named after the restaurant showing the floor only", () => {
    render(createElement(MemoryRouter, null, createElement(HotelRestaurantCard, { restaurant: restaurant(3, "Ember"), image: "" })));
    const links = screen.getAllByRole("link");
    assert.equal(links.length, 1);
    assert.equal(screen.getByRole("link", { name: "Ember" }).getAttribute("href"), "/restaurants/3");
    assert.ok(screen.getByText("Ground Floor"));
    assert.equal(screen.queryByText(/Maison Valment, Manila/), null);
    assert.equal(screen.queryByText(/Open/), null);
    assert.ok(screen.getByText("Ember serves dinner."));
});
