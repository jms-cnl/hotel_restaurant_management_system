import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const sql = await readFile(new URL("../migrations/20261201_n8_mock_payment.sql", import.meta.url), "utf8");

test("mock payment migration adds both columns and the constrained defaults to both booking tables", () => {
    for (const table of ["reservation", "combined_booking"]) {
        const tableAlter = new RegExp(`ALTER TABLE\\s+public\\.${table}[\\s\\S]*?ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'unpaid'[\\s\\S]*?ADD COLUMN IF NOT EXISTS payment_reference text`, "i");
        assert.match(sql, tableAlter);
    }
    assert.match(sql, /CHECK\s*\(payment_status\s+IN\s*\('unpaid',\s*'paid',\s*'refunded'\)\)/i);
});

test("payment guard covers insert restrictions, immutable references, and refund-only status changes", () => {
    assert.match(sql, /BEFORE INSERT OR UPDATE ON public\.reservation/i);
    assert.match(sql, /BEFORE INSERT OR UPDATE ON public\.combined_booking/i);
    assert.match(sql, /NEW\.payment_status\s+NOT IN\s*\('unpaid',\s*'paid'\)/i);
    assert.match(sql, /NEW\.payment_reference\s+IS DISTINCT FROM\s+OLD\.payment_reference/i);
    assert.match(sql, /OLD\.payment_status\s*=\s*'paid'[\s\S]*?NEW\.payment_status\s*=\s*'refunded'/i);
    assert.match(sql, /NEW\.status\s+IN\s*\('Rejected',\s*'Cancelled'\)/i);
    assert.match(sql, /OLD\.payment_status\s*=\s*'paid'[\s\S]*?NEW\.status\s+IN\s*\('Rejected',\s*'Cancelled'\)[\s\S]*?NEW\.payment_status\s*:=\s*'refunded'/i);
});
