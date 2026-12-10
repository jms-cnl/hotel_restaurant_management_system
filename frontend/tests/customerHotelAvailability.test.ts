import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { createServer } from "vite";

const vite = await createServer({
    configFile: false,
    root: path.resolve(import.meta.dirname, ".."),
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false },
    appType: "custom",
});
const { roomCountLabel } = await vite.ssrLoadModule("/src/components/HotelRoomList.tsx");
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

test("hotel rooms are counted as rooms and room types, including rooms that are not available", () => {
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

    assert.equal(roomCountLabel(rooms), "8 rooms in 3 types");
    assert.equal(roomCountLabel([room(17, "304", "Suite", "Available")]), "1 room in 1 type");
    assert.equal(roomCountLabel([]), "0 rooms in 0 types");
});
