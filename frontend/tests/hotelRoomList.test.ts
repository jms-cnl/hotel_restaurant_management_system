import assert from "node:assert/strict";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import { createServer } from "vite";

const vite = await createServer({ configFile: false, root: path.resolve(import.meta.dirname, ".."), optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false }, appType: "custom" });
const { HotelRoomList } = await vite.ssrLoadModule("/src/components/HotelRoomList.tsx");
test.after(async () => { await vite.close(); });

const room = (room_id: number, room_number: string) => ({ room_id, hotel_id: 1, room_number, room_type: "Deluxe", capacity: 2, grace_period_minutes: 0, price_per_night: 2500, status: "Available" });
const rooms = [room(1, "202"), room(2, "102"), room(3, "301"), room(4, "101"), room(5, "201"), room(6, "103")];
const amenityNames = ["Wi-Fi", "Air conditioning", "Desk", "Mini fridge", "Balcony", "Bathtub"];
const amenities = Object.fromEntries(rooms.map((item) => [item.room_id, amenityNames.map((name, index) => ({ amenity_id: index + 1, name }))]));

function renderList() {
    return renderToStaticMarkup(createElement(HotelRoomList, { rooms, amenities, bookLabel: "Book Room", renderImage: () => null, onBook: () => undefined }));
}

function cards(markup: string) {
    return markup.split("<article").slice(1);
}

test("rooms render in room-number order regardless of input order", () => {
    const numbers = [...renderList().matchAll(/Room (\d+)<\/p>/g)].map((match) => match[1]);
    assert.deepEqual(numbers, ["101", "102", "103", "201", "202", "301"]);
});

test("amenity chips sit inside the room info block, under the room number", () => {
    for (const card of cards(renderList())) {
        const info = card.match(/<div class="hotel-room-info">([\s\S]*?)<div class="hotel-room-booking">/)?.[1] ?? "";
        assert.match(info, /Room \d+<\/p>[\s\S]*aria-label="Room amenities"/);
    }
});

test("each card keeps its booking block with status, price and book button", () => {
    const list = cards(renderList());
    assert.equal(list.length, 6);
    for (const card of list) {
        assert.match(card, /class="hotel-room-booking"/);
        assert.match(card, /Available/);
        assert.match(card, /₱2,500/);
        assert.match(card, /<button[^>]*>Book Room<\/button>/);
    }
});

test("each card shows at most four amenity chips plus the remaining count", () => {
    for (const card of cards(renderList())) {
        assert.match(card, /Mini fridge/);
        assert.doesNotMatch(card, /Balcony|Bathtub/);
        assert.match(card, /\+2 more/);
    }
});

test("booking is disabled for unavailable rooms and when booking is closed", () => {
    const booked = renderToStaticMarkup(createElement(HotelRoomList, { rooms: [{ ...room(7, "401"), status: "Booked" }], amenities: {}, bookLabel: "Book Room", renderImage: () => null, onBook: () => undefined }));
    const closed = renderToStaticMarkup(createElement(HotelRoomList, { rooms: [room(8, "402")], amenities: {}, bookLabel: "Book Room", bookingOpen: false, renderImage: () => null, onBook: () => undefined }));
    assert.match(booked, /<button[^>]*disabled/);
    assert.match(closed, /<button[^>]*disabled/);
});
