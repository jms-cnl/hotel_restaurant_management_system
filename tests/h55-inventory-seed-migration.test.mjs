import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migration = await readFile(new URL("../migrations/20261130_h55_demo_inventory.sql", import.meta.url), "utf8").catch((error) => {
    if (error?.code === "ENOENT") return "";
    throw error;
});

test("inventory seed adds the five requested rooms idempotently by hotel and room number", () => {
    assert.match(migration, /insert\s+into\s+public\.room\s*\(\s*hotel_id\s*,\s*room_number\s*,\s*room_type\s*,\s*capacity\s*,\s*price_per_night\s*,\s*status\s*\)/i);
    for (const [number, type, capacity, price] of [
        ["102", "Standard", 2, 2500], ["103", "Standard", 2, 2500],
        ["201", "Deluxe", 3, 4000], ["202", "Deluxe", 3, 4000], ["301", "Suite", 4, 6500],
    ]) {
        assert.match(migration, new RegExp(`\\('${number}',\\s*'${type}',\\s*${capacity},\\s*${price}\\)`));
    }
    assert.match(migration, /where\s+not\s+exists\s*\([\s\S]*?from\s+public\.room\s+existing[\s\S]*?existing\.hotel_id\s*=\s*v_hotel_id[\s\S]*?existing\.room_number\s*=\s*seed\.room_number/i);
});

test("inventory seed adds both tables for matching restaurants and skips missing restaurants", () => {
    assert.match(migration, /insert\s+into\s+public\.restaurant_table\s*\(\s*restaurant_id\s*,\s*table_number\s*,\s*capacity\s*,\s*status\s*\)/i);
    assert.match(migration, /'The Grand Dutchess'[\s\S]*?'Pirate Cove Inc\.'/i);
    assert.match(migration, /\('The Grand Dutchess',\s*'1',\s*4\),\s*\('The Grand Dutchess',\s*'2',\s*6\)/i);
    assert.match(migration, /\('Pirate Cove Inc\.',\s*'1',\s*4\),\s*\('Pirate Cove Inc\.',\s*'2',\s*6\)/i);
    assert.match(migration, /join\s+public\.restaurant\s+r\s+on\s+r\.name\s*=\s*seed\.restaurant_name/i);
    assert.match(migration, /where\s+not\s+exists\s*\([\s\S]*?from\s+public\.restaurant_table\s+existing[\s\S]*?existing\.restaurant_id\s*=\s*r\.restaurant_id[\s\S]*?existing\.table_number\s*=\s*seed\.table_number/i);
});

test("inventory seed fails clearly when the singleton hotel is missing", () => {
    assert.match(migration, /select\s+hotel_id\s+into\s+v_hotel_id\s+from\s+public\.hotel/i);
    assert.match(migration, /if\s+not\s+found\s+then[\s\S]*?raise\s+exception[^;]*hotel[^;]*;[\s\S]*?end\s+if/i);
});

test("inventory seed uses only valid Available statuses and database-default grace periods", () => {
    assert.match(migration, /'Available'/i);
    assert.doesNotMatch(migration, /'Reserved'|'Occupied'|'Maintenance'|'Inactive'|'Suspended'/i);
    assert.doesNotMatch(migration, /grace_period_minutes\s*,|grace_period_minutes\s*=/i);
});
