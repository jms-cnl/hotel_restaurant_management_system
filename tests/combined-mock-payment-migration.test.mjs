import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const sql = await readFile(new URL("../migrations/20261201_n8b_combined_mock_payment.sql", import.meta.url), "utf8");

test("combined payment migration retains the H49 RPC security contract and existing checks", () => {
    assert.match(sql, /CREATE OR REPLACE FUNCTION public\.create_combined_booking\(p_reservations jsonb, p_user_id uuid\)/i);
    assert.match(sql, /SECURITY DEFINER[\s\S]*?SET search_path = pg_catalog, public, pg_temp/i);
    assert.match(sql, /auth\.uid\(\)/i);
    assert.match(sql, /v_target_role IS DISTINCT FROM 'Customer'/i);
    assert.match(sql, /v_actor_role = 'Customer' AND p_user_id IS DISTINCT FROM v_actor/i);
    assert.match(sql, /jsonb_typeof\(p_reservations\) IS DISTINCT FROM 'array'[\s\S]*?jsonb_array_length\(p_reservations\) <> 2/i);
    assert.match(sql, /Combined booking requires exactly 1 room and 1 table/i);
    assert.match(sql, /'Pending'/i);
    assert.match(sql, /Reservation created through combined booking/i);
    assert.match(sql, /REVOKE ALL ON FUNCTION public\.create_combined_booking\(jsonb, uuid\) FROM public, anon/i);
    assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.create_combined_booking\(jsonb, uuid\) TO authenticated/i);
});

test("combined payment migration validates the reference and writes matching payment fields to parent and children", () => {
    assert.match(sql, /p_reservations\s*->\s*0\s*->>\s*'payment_status'/i);
    assert.match(sql, /p_reservations\s*->\s*0\s*->>\s*'payment_reference'/i);
    assert.match(sql, /\^MOCK-\[A-Z0-9\]\{8\}\$/i);
    assert.match(sql, /INSERT INTO public\.combined_booking\s*\(user_id, status, payment_status, payment_reference\)/i);
    assert.match(sql, /INSERT INTO public\.reservation[\s\S]*?payment_status,[\s\S]*?payment_reference/i);
});
