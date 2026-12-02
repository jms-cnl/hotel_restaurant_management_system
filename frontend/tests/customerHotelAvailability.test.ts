import assert from "node:assert/strict";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import { createServer } from "vite";

const vite = await createServer({
    configFile: false,
    root: path.resolve(import.meta.dirname, ".."),
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false },
    appType: "custom",
});
const hotelDetails = await vite.ssrLoadModule("/src/components/HotelDetails.tsx");
test.after(async () => { await vite.close(); });

const room = (room_id: number, room_number: string, room_type: string, status: string) => ({
    room_id,
    hotel_id: 8,
    room_number,
    room_type,
    capacity: 2,
    grace_period_minutes: 30,
    price_per_night: 2500,
    status,
});

test("hotel details render the count of Available rooms, not room types or unavailable rooms", () => {
    const rooms = [
        room(9, "101", "Standard", "Available"),
        room(10, "102", "Standard", "Available"),
        room(11, "103", "Standard", "Available"),
        room(12, "201", "Deluxe", "Available"),
        room(13, "202", "Deluxe", "Available"),
        room(14, "301", "Suite", "Available"),
        room(15, "302", "Suite", "Reserved"),
        room(16, "303", "Suite", "Maintenance"),
    ];
    const renderLabel = (roomRows: typeof rooms) => renderToStaticMarkup(createElement(hotelDetails.AvailableRoomsLabel, { rooms: roomRows }));

    assert.equal(renderLabel(rooms), "<span>6 rooms available</span>");
    assert.equal(renderLabel([room(17, "304", "Suite", "Available")]), "<span>1 room available</span>");
    assert.equal(renderLabel([]), "<span>0 rooms available</span>");
});
