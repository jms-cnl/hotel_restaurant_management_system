import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migration = await readFile(new URL("../migrations/20261210_h68_availability.sql", import.meta.url), "utf8").catch((error) => {
    if (error?.code === "ENOENT") return "";
    throw error;
});

test("H68 availability function returns only busy resource identifiers", () => {
    assert.match(migration, /returns\s+table\s*\(\s*resource_type\s+text\s*,\s*resource_id\s+bigint\s*\)/i);
    assert.match(migration, /return\s+query\s+select\s+distinct\s+'room'::text\s*,\s*reservation_row\.room_id::bigint/i);
    assert.match(migration, /return\s+query\s+select\s+distinct\s+'table'::text\s*,\s*reservation_row\.table_id::bigint/i);
    assert.match(migration, /daterange\(\s*reservation_row\.check_in_date\s*,\s*reservation_row\.check_out_date\s*,\s*'\[\)'\s*\)\s*&&\s*daterange\(\s*p_check_in\s*,\s*p_check_out\s*,\s*'\[\)'\s*\)/i);
    assert.match(migration, /tsrange\(\s*reservation_row\.reservation_date\s*\+\s*reservation_row\.start_time\s*,\s*reservation_row\.reservation_date\s*\+\s*reservation_row\.end_time\s*,\s*'\[\)'\s*\)\s*&&\s*tsrange\(\s*p_reservation_date\s*\+\s*p_start_time\s*,\s*p_reservation_date\s*\+\s*p_end_time\s*,\s*'\[\)'\s*\)/i);
    assert.match(migration, /reservation_row\.reservation_date\s*=\s*p_reservation_date/i);
    assert.doesNotMatch(migration, /returns\s+table\s*\([^)]*(?:user|customer|reservation_id|payment|name)/i);
});

test("H68 availability function is authenticated, stable, and safely executable", () => {
    assert.match(migration, /language\s+plpgsql[\s\S]*?stable[\s\S]*?security\s+definer[\s\S]*?set\s+search_path\s*=\s*public\s*,\s*pg_temp/i);
    assert.match(migration, /auth\.uid\(\)\s+is\s+null[\s\S]*?errcode\s*=\s*'42501'/i);
    assert.match(migration, /revoke\s+all\s+on\s+function\s+public\.get_unavailable_resources\([\s\S]*?\)\s+from\s+public\s*;/i);
    assert.match(migration, /revoke\s+all\s+on\s+function\s+public\.get_unavailable_resources\([\s\S]*?\)\s+from\s+anon\s*;/i);
    assert.match(migration, /grant\s+execute\s+on\s+function\s+public\.get_unavailable_resources\([\s\S]*?\)\s+to\s+authenticated\s*;/i);
});

test("H68 validates ranges and requires at least one availability query", () => {
    assert.match(migration, /p_check_out\s*<=\s*p_check_in[\s\S]*?p_end_time\s*<=\s*p_start_time[\s\S]*?raise\s+exception[\s\S]*?errcode\s*=\s*'22023'/i);
    assert.match(migration, /p_check_in\s+is\s+null[\s\S]*?p_check_out\s+is\s+null[\s\S]*?p_reservation_date\s+is\s+null[\s\S]*?p_start_time\s+is\s+null[\s\S]*?p_end_time\s+is\s+null/i);
    assert.match(migration, /status\s+in\s*\(\s*'Pending'\s*,\s*'Confirmed'\s*\)/i);
    assert.doesNotMatch(migration, /status\s+in\s*\([^)]*'(?:Rejected|Cancelled|Completed)'/i);
    assert.match(migration, /if\s+p_check_in\s+is\s+not\s+null\s+and\s+p_check_out\s+is\s+not\s+null\s+then[\s\S]*?if\s+p_reservation_date\s+is\s+not\s+null\s+and\s+p_start_time\s+is\s+not\s+null\s+and\s+p_end_time\s+is\s+not\s+null\s+then/i);
});

test("H68 migration is transactional and documents verification and manual rollback", () => {
    assert.match(migration, /^\s*(?:--[^\n]*\n\s*)*begin\s*;/i);
    assert.match(migration, /commit\s*;\s*$/i);
    assert.match(migration, /post-apply verification[\s\S]*to_regprocedure[\s\S]*has_function_privilege/i);
    assert.match(migration, /--\s*rollback[\s\S]*--\s*drop\s+function\s+public\.get_unavailable_resources/i);
});
