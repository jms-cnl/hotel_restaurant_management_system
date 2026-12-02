import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migration = await readFile(new URL("../migrations/20261202_h61_demo_data.sql", import.meta.url), "utf8").catch((error) => {
    if (error?.code === "ENOENT") return "";
    throw error;
});

test("H61 data updates are narrow, guarded, and transactional", () => {
    assert.match(migration, /^\s*(?:--[^\n]*\n\s*)*begin;/i);
    assert.match(migration, /commit;\s*$/i);
    assert.match(migration, /update\s+public\.room[\s\S]*?set\s+price_per_night\s*=\s*2500(?:\.00)?[\s\S]*?where[\s\S]*?room_id\s*=\s*9[\s\S]*?hotel_id\s*=\s*8[\s\S]*?room_number\s*=\s*'101'[\s\S]*?price_per_night\s*=\s*1000(?:\.00)?/i);
    assert.match(migration, /update\s+public\.hotel[\s\S]*?set\s+contact_number\s*=\s*'\(046\) 123 4567'[\s\S]*?where[\s\S]*?hotel_id\s*=\s*8[\s\S]*?contact_number\s*=\s*'To be updated'/i);
    assert.match(migration, /update\s+public\.restaurant[\s\S]*?set\s+address\s*=\s*'Silang, Cavite'[\s\S]*?where[\s\S]*?restaurant_id\s*=\s*3[\s\S]*?address\s*=\s*'Riego De Dios, Tanza, Cavite'/i);
    assert.doesNotMatch(migration, /\b(?:alter|create|drop|truncate)\s+(?:table|policy|trigger|function|index|schema)\b/i);
});

test("H61 removes only the unreferenced Grand Dutchess table 69", () => {
    assert.match(migration, /delete\s+from\s+public\.restaurant_table[\s\S]*?where[\s\S]*?table_id\s*=\s*7[\s\S]*?restaurant_id\s*=\s*3[\s\S]*?table_number\s*=\s*'69'[\s\S]*?capacity\s*=\s*21[\s\S]*?status\s*=\s*'Available'[\s\S]*?grace_period_minutes\s*=\s*30[\s\S]*?not\s+exists\s*\([\s\S]*?from\s+public\.reservation[\s\S]*?table_id\s*=\s*target\.table_id[\s\S]*?not\s+exists\s*\([\s\S]*?from\s+public\.media[\s\S]*?table_id\s*=\s*target\.table_id[\s\S]*?not\s+exists\s*\([\s\S]*?from\s+public\.table_amenity[\s\S]*?table_id\s*=\s*target\.table_id/i);
});

test("H61 renumbers Pirate Cove table 67 without changing its referenced ID", () => {
    assert.match(migration, /update\s+public\.restaurant_table\s+as\s+target[\s\S]*?set\s+table_number\s*=\s*'3'\s*,\s*capacity\s*=\s*8[\s\S]*?where[\s\S]*?target\.table_id\s*=\s*6[\s\S]*?target\.restaurant_id\s*=\s*6[\s\S]*?target\.table_number\s*=\s*'67'[\s\S]*?target\.capacity\s*=\s*69[\s\S]*?not\s+exists\s*\([\s\S]*?from\s+public\.restaurant_table\s+as\s+other_table[\s\S]*?other_table\.restaurant_id\s*=\s*target\.restaurant_id[\s\S]*?other_table\.table_number\s*=\s*'3'[\s\S]*?other_table\.table_id\s*<>\s*target\.table_id/i);
    assert.match(migration, /reservation_id\s*=\s*32[\s\S]*?table_id\s*=\s*6[\s\S]*?combined_booking_id\s*=\s*7/i);
});

test("H61 migration documents exact rollback values and verifies affected records", () => {
    const rollback = migration.slice(migration.toLowerCase().indexOf("-- rollback"));
    assert.match(rollback, /set\s+table_number\s*=\s*'67'\s*,\s*capacity\s*=\s*69[\s\S]*?table_number\s*=\s*'3'[\s\S]*?capacity\s*=\s*8/i);
    assert.match(rollback, /values\s*\(\s*7\s*,\s*3\s*,\s*'69'\s*,\s*21\s*,\s*'Available'\s*,\s*30\s*\)/i);
    assert.match(rollback, /set\s+address\s*=\s*'Riego De Dios, Tanza, Cavite'[\s\S]*?address\s*=\s*'Silang, Cavite'/i);
    assert.match(rollback, /set\s+contact_number\s*=\s*'To be updated'[\s\S]*?contact_number\s*=\s*'\(046\) 123 4567'/i);
    assert.match(rollback, /set\s+price_per_night\s*=\s*1000(?:\.00)?[\s\S]*?price_per_night\s*=\s*2500(?:\.00)?/i);
    assert.match(migration, /select[\s\S]*?reservation_id\s*=\s*32[\s\S]*?combined_booking_id\s*=\s*7/i);
});
