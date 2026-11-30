import assert from "node:assert/strict";
import test from "node:test";
import { combinedBookingCountDisplay, loadCombinedBookingCountWithState } from "../src/adminBookings.ts";

test("Combined Stays count shows loading, success count, and unavailable states", () => {
    assert.equal(combinedBookingCountDisplay([], true, ""), "…");
    assert.equal(combinedBookingCountDisplay([{ combined_booking_id: 1 }, { combined_booking_id: 2 }], false, ""), "2");
    assert.equal(combinedBookingCountDisplay([], false, "request failed"), "—");
});

test("Combined Stays count loading clears after both successful and failed requests", async () => {
    for (const load of [async () => [{ combined_booking_id: 1 }], async () => { throw new Error("request failed"); }]) {
        const transitions: boolean[] = [];
        try { await loadCombinedBookingCountWithState(load, value => transitions.push(value)); } catch {}
        assert.deepEqual(transitions, [true, false]);
    }
});
