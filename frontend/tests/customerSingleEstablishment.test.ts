import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = (path: string) => readFile(new URL(path, import.meta.url), "utf8");

test("customer home presents one hotel and removes the multi-hotel directory and location filter", async () => {
    const home = await source("../src/components/CustomerHome.tsx");

    assert.doesNotMatch(home, /Explore Places to Stay/);
    assert.doesNotMatch(home, /Location<select|\[location, setLocation\]|getAddressLocations|\n\s*location,/);
    assert.match(home, /hotel-detail-heading/);
    assert.match(home, /hotel\.name/);
    assert.match(home, /className="hotel-rooms-section"/);
    assert.match(home, /className="hotel-room-card"/);
    assert.match(home, /className="hotel-restaurants-section"/);
    assert.match(home, /className="hotel-restaurant-card"/);
    assert.doesNotMatch(home, /className="sample-card customer-resource-card"/);
    assert.doesNotMatch(home, /filterHotels|BUDGET_TIERS|budgetTier|setAvailability|setSearch/);
});

test("customer home keeps clear loading, empty, and partial-resource failure states", async () => {
    const home = await source("../src/components/CustomerHome.tsx");

    assert.match(home, /Promise\.allSettled/);
    assert.match(home, /Loading hotel details/);
    assert.match(home, /Maison Valment is not available/);
    assert.match(home, /No rooms are listed for this hotel/);
    assert.match(home, /No restaurants are listed for Maison Valment/);
    assert.match(home, /Hotel room information is unavailable/);
    assert.match(home, /Restaurant information is unavailable/);
});

test("hotel catalog routes to the sole hotel detail instead of rendering a hotel list", async () => {
    const discovery = await source("../src/components/HotelDiscovery.tsx");

    assert.match(discovery, /Navigate|useNavigate/);
    assert.match(discovery, /\/hotels\/\$\{[^}]+hotel_id[^}]*\}/);
    assert.doesNotMatch(discovery, /HOTEL DIRECTORY|visibleHotels\.length === 1/);
    assert.doesNotMatch(discovery, /Location<select|\[location, setLocation\]|getAddressLocations/);
});

test("restaurant discovery removes its location filter and directory framing", async () => {
    const discovery = await source("../src/components/RestaurantDiscovery.tsx");

    assert.doesNotMatch(discovery, /RESTAURANT DIRECTORY|Location<select|\[location, setLocation\]|getAddressLocations/);
    assert.match(discovery, /Availability<select/);
    assert.match(discovery, /Search restaurants/);
});

test("customer catalog routes remain behind the existing Protected boundary", async () => {
    const app = await source("../src/App.tsx");

    assert.match(app, /<Route path="\*" element=\{<Protected><AppLayout>/);
    assert.match(app, /<Route path="\/hotels" element=\{<StaffPropertyRedirect><HotelCatalogRoute \/><\/StaffPropertyRedirect>\}/);
});
