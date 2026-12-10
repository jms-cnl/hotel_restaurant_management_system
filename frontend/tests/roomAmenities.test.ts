import assert from "node:assert/strict";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import { createServer } from "vite";

const vite = await createServer({ configFile: false, root: path.resolve(import.meta.dirname, ".."), optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false }, appType: "custom" });
const { RoomAmenityChips, loadRoomAmenities } = await vite.ssrLoadModule("/src/components/RoomAmenityChips.tsx");
test.after(async () => { await vite.close(); });

const amenities = ["Wi-Fi", "Air conditioning", "Desk", "Mini fridge", "Balcony"].map((name, index) => ({ amenity_id: index + 1, name }));

test("room card shows four amenity chips and the remaining count", () => {
    const markup = renderToStaticMarkup(createElement(RoomAmenityChips, { amenities, limit: 4 }));
    assert.match(markup, /Wi-Fi/);
    assert.match(markup, /Mini fridge/);
    assert.doesNotMatch(markup, /Balcony/);
    assert.match(markup, /\+1 more/);
});

test("booking modal shows every room amenity and no section for an empty room", () => {
    const full = renderToStaticMarkup(createElement(RoomAmenityChips, { amenities }));
    const empty = renderToStaticMarkup(createElement(RoomAmenityChips, { amenities: [] }));
    assert.match(full, /Balcony/);
    assert.equal(empty, "");
});

test("a failed room amenity request returns empty amenities without affecting other rooms", async () => {
    const results = await Promise.all([1, 2].map((id) => loadRoomAmenities(id, async (roomId) => {
        if (roomId === 1) throw new Error("unavailable");
        return amenities;
    })));
    assert.deepEqual(results, [[], amenities]);
});
