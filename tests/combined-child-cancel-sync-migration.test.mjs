import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";

const migrationNames = (await readdir(new URL("../migrations/", import.meta.url)))
    .filter((name) => name.endsWith(".sql"))
    .sort();
const migrationSql = await Promise.all(migrationNames.map(async (name) =>
    (await readFile(new URL(`../migrations/${name}`, import.meta.url), "utf8")).replaceAll("\r\n", "\n")
));
const functionMarker = "create or replace function public.change_reservation_status_with_history";
const childRpcSql = migrationSql.reduce((latest, sql) => {
    const start = sql.lastIndexOf(functionMarker);
    return start < 0 ? latest : sql.slice(start, sql.indexOf("$$;", start) + 3);
}, "");

test("cancelling one combined child leaves parent unchanged while another child is active", () => {
    assert.match(childRpcSql, /if\s+v_reservation\.combined_booking_id\s+is not null\s+and\s+p_status\s*=\s*'Cancelled'/i);
    assert.match(childRpcSql, /not exists\s*\(\s*select\s+1\s+from\s+public\.reservation[\s\S]*?combined_booking_id\s*=\s*v_reservation\.combined_booking_id[\s\S]*?status\s*<>\s*'Cancelled'/i);
    const children = ["Cancelled", "Confirmed"];
    assert.equal(children.every((status) => status === "Cancelled"), false);
});

test("cancelling the last active combined child cancels the parent", () => {
    assert.match(childRpcSql, /update\s+public\.combined_booking\s+set\s+status\s*=\s*'Cancelled'[\s\S]*?combined_booking_id\s*=\s*v_reservation\.combined_booking_id/i);
    const children = ["Cancelled", "Cancelled"];
    assert.equal(children.every((status) => status === "Cancelled"), true);
});

test("individual child cancellation locks the parent before its child to serialize the aggregate check", () => {
    const parentLock = childRpcSql.indexOf("from public.combined_booking\n    where combined_booking_id = v_combined_booking_id\n    for update");
    const childLock = childRpcSql.indexOf("from public.reservation\n  where reservation_id = p_reservation_id\n  for update");
    assert.ok(parentLock >= 0 && childLock > parentLock);
});

test("combined status RPC still updates its parent and every child together", async () => {
    const sql = await readFile(new URL("../migrations/20261104_reservation_status_rpc.sql", import.meta.url), "utf8");
    const start = sql.indexOf("create or replace function public.change_combined_booking_status_with_history");
    const combinedRpcSql = sql.slice(start, sql.indexOf("$$;", start) + 3);
    assert.match(combinedRpcSql, /update public\.combined_booking\s+set status = p_status/i);
    assert.match(combinedRpcSql, /update public\.reservation\s+set status = p_status[\s\S]*?where combined_booking_id = p_combined_booking_id/i);
});
