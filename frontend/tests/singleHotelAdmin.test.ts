import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = (path: string) => readFile(new URL(path, import.meta.url), "utf8");

test("Admin /properties redirects to single-hotel settings instead of rendering a catalog", async () => {
    const app = await source("../src/App.tsx");

    assert.match(app, /<Route path="\/properties" element=\{<StaffPropertyRedirect><RoleRoute roles=\{\["Admin"\]\}><Navigate to="\/hotels" replace \/>/);
    assert.doesNotMatch(app, /function Properties\(/);
});

test("amenity creation has no hotel selector and submits the singleton hotel's ID", async () => {
    const amenities = await source("../src/components/AdminAmenitiesPage.tsx");

    assert.doesNotMatch(amenities, /<select[^>]*hotel|Select hotel/i);
    assert.match(amenities, /if \(hotels\.length === 0\)[\s\S]*No hotel is available/i);
    assert.match(amenities, /hotel_id:\s*hotels\[0\]\.hotel_id/);
    assert.doesNotMatch(amenities, /Number\(form\.hotel_id\)/);
});

test("staff dashboard copy describes activity at the single hotel", async () => {
    const dashboard = await source("../src/components/StaffDashboardPage.tsx");

    assert.doesNotMatch(dashboard, /across your properties/i);
    assert.match(dashboard, /at the hotel/i);
});
