import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (name) => readFile(new URL(`../migrations/${name}`, import.meta.url), "utf8").catch((error) => {
    if (error?.code === "ENOENT") return "";
    throw error;
});
const calendar = await read("20261211_h113_room_calendar.sql");
const amounts = await read("20261211_h113_booking_amounts.sql");
const code = (sql) => sql.split("\n").filter((line) => !line.trim().startsWith("--")).join("\n");

test("H113 migrations are manual, transactional and LF only", () => {
    for (const sql of [calendar, amounts]) {
        assert.ok(sql.length > 0);
        assert.match(sql, /^--[^\n]*\n--[^\n]*Supabase SQL Editor/i, "header says it is applied by hand in the SQL Editor");
        assert.match(sql, /^\s*(?:--[^\n]*\n\s*)*begin\s*;/i);
        assert.match(code(sql), /commit\s*;\s*$/i);
        assert.doesNotMatch(sql, /\r/);
    }
    assert.match(calendar, /before\s+20261211_h113_booking_amounts\.sql/i);
    assert.match(amounts, /after\s+20261211_h113_room_calendar\.sql/i);
});

test("H113 room calendar function returns only dates, with the H68 security pattern", () => {
    assert.match(calendar, /create\s+or\s+replace\s+function\s+public\.get_room_booked_dates\(\s*p_room_id\s+bigint\s*,\s*p_from\s+date\s*,\s*p_to\s+date\s*\)/i);
    assert.match(calendar, /returns\s+table\s*\(\s*booked_date\s+date\s*\)/i);
    assert.match(calendar, /language\s+plpgsql[\s\S]*?stable[\s\S]*?security\s+definer[\s\S]*?set\s+search_path\s*=\s*public\s*,\s*pg_temp/i);
    assert.match(calendar, /auth\.uid\(\)\s+is\s+null[\s\S]*?errcode\s*=\s*'42501'/i);
    assert.match(calendar, /p_to\s*<=\s*p_from[\s\S]*?p_to\s*-\s*p_from\s*>\s*93[\s\S]*?errcode\s*=\s*'22023'/i);
    assert.match(calendar, /revoke\s+all\s+on\s+function\s+public\.get_room_booked_dates\(bigint, date, date\)\s+from\s+public\s*;/i);
    assert.match(calendar, /revoke\s+all\s+on\s+function\s+public\.get_room_booked_dates\(bigint, date, date\)\s+from\s+anon\s*;/i);
    assert.match(calendar, /grant\s+execute\s+on\s+function\s+public\.get_room_booked_dates\(bigint, date, date\)\s+to\s+authenticated\s*;/i);
    assert.doesNotMatch(calendar, /returns\s+table\s*\([^)]*(?:user|customer|reservation_id|payment|name)/i);
});

test("H113 room calendar covers nights from <= d < to inside each HOTEL Pending/Confirmed stay", () => {
    assert.match(calendar, /reservation_type\s*=\s*'HOTEL'/i);
    assert.match(calendar, /room_id\s*=\s*p_room_id/i);
    assert.match(calendar, /status\s+in\s*\(\s*'Pending'\s*,\s*'Confirmed'\s*\)/i);
    assert.doesNotMatch(calendar, /status\s+in\s*\([^)]*'(?:Rejected|Cancelled|Completed)'/i);
    assert.match(calendar, /generate_series\(\s*greatest\(\s*reservation_row\.check_in_date\s*,\s*p_from\s*\)\s*,\s*least\(\s*reservation_row\.check_out_date\s*,\s*p_to\s*\)\s*-\s*1/i, "check-out night excluded");
    assert.match(calendar, /check_in_date\s*<\s*p_to[\s\S]*?check_out_date\s*>\s*p_from/i);
});

test("H113 booking amounts add the six columns idempotently with non-negative and hotel-only checks", () => {
    assert.match(amounts, /add\s+column\s+if\s+not\s+exists\s+senior_pwd_discount\s+boolean\s+not\s+null\s+default\s+false/i);
    assert.match(amounts, /add\s+column\s+if\s+not\s+exists\s+subtotal_amount\s+numeric\(12,2\)\s*,/i);
    assert.match(amounts, /add\s+column\s+if\s+not\s+exists\s+discount_amount\s+numeric\(12,2\)\s+not\s+null\s+default\s+0/i);
    for (const column of ["total_amount", "amount_paid", "balance_due"]) {
        assert.match(amounts, new RegExp(`add\\s+column\\s+if\\s+not\\s+exists\\s+${column}\\s+numeric\\(12,2\\)\\s*[,;]`, "i"), `${column} nullable for legacy rows`);
    }
    assert.match(amounts, /drop\s+constraint\s+if\s+exists\s+reservation_amounts_non_negative[\s\S]*?add\s+constraint\s+reservation_amounts_non_negative\s+check/i);
    for (const column of ["subtotal_amount", "total_amount", "amount_paid", "balance_due"]) assert.match(amounts, new RegExp(`${column}\\s+is\\s+null\\s+or\\s+${column}\\s*>=\\s*0`, "i"));
    assert.match(amounts, /discount_amount\s*>=\s*0/i);
    assert.match(amounts, /drop\s+constraint\s+if\s+exists\s+reservation_senior_pwd_hotel_only[\s\S]*?not\s+senior_pwd_discount\s+or\s+reservation_type\s*=\s*'HOTEL'/i);
});

test("H113 booking amounts keep the mock payment guard and pass amounts through create_combined_booking", () => {
    assert.doesNotMatch(code(amounts), /guard_mock_payment_fields|reservation_mock_payment_guard\s+on|create\s+trigger|drop\s+trigger/i);
    assert.match(amounts, /create\s+or\s+replace\s+function\s+public\.create_combined_booking\(p_reservations jsonb, p_user_id uuid\)/i);
    assert.match(amounts, /security\s+definer[\s\S]*?set\s+search_path\s*=\s*pg_catalog,\s*public,\s*pg_temp/i);
    assert.match(amounts, /v_actor_role = 'Customer' AND p_user_id IS DISTINCT FROM v_actor/);
    assert.match(amounts, /\^MOCK-\[A-Z0-9\]\{8\}\$/);
    assert.match(amounts, /insert\s+into\s+public\.reservation\s*\([^)]*payment_reference,\s*senior_pwd_discount,\s*subtotal_amount,\s*discount_amount,\s*total_amount,\s*amount_paid,\s*balance_due\)/i);
    assert.match(amounts, /senior_pwd_discount\s+boolean,\s*subtotal_amount\s+numeric,\s*discount_amount\s+numeric,\s*total_amount\s+numeric,\s*amount_paid\s+numeric,\s*balance_due\s+numeric\)/i);
    assert.match(amounts, /revoke\s+all\s+on\s+function\s+public\.create_combined_booking\(jsonb, uuid\)\s+from\s+public,\s*anon/i);
    assert.match(amounts, /grant\s+execute\s+on\s+function\s+public\.create_combined_booking\(jsonb, uuid\)\s+to\s+authenticated/i);
});
