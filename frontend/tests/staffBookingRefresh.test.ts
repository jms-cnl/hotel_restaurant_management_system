import assert from "node:assert/strict";
import test from "node:test";
import { refreshStaffReservationLists } from "../src/staffBookingRefresh.ts";

test("successful combined creation reloads Hotel and Dining reservations plus Combined bookings", async () => {
    let reservationsReloads = 0;
    let combinedReloads = 0;
    await refreshStaffReservationLists(
        async () => { reservationsReloads += 1; },
        async () => { combinedReloads += 1; },
    );
    assert.equal(reservationsReloads, 1); // The reservations endpoint refreshes both Hotel and Dining lists and their stats.
    assert.equal(combinedReloads, 1);
});
