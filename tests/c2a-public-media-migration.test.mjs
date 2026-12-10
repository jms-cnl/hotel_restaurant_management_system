import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const sql = await readFile(new URL("../migrations/20261210_c2a_public_media_read.sql", import.meta.url), "utf8");

test("C2a migration grants only anonymous media and bucket reads and includes rollback", () => {
    assert.match(sql, /create policy[\s\S]*?on public\.media for select to anon\s+using \(true\)/i);
    assert.match(sql, /create policy[\s\S]*?on storage\.objects for select to anon\s+using \(bucket_id\s*=\s*'reservation-media'\)/i);
    assert.doesNotMatch(sql, /create policy[^;]*\b(?:insert|update|delete|all)\b/i);
    assert.match(sql, /manual rollback[\s\S]*?drop policy if exists[\s\S]*?on public\.media[\s\S]*?drop policy if exists[\s\S]*?on storage\.objects/i);
    assert.match(sql, /begin\s*;/i);
    assert.match(sql, /commit\s*;/i);
    assert.match(sql, /pg_policies/i);
});
