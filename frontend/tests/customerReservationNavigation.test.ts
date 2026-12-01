import assert from "node:assert/strict";
import test from "node:test";
import { getHomeRoomBookingNavigation, getRoomRequestedForBooking, getCombinedBookingTargetId, activateCombinedBookingTag } from "../src/customerReservationNavigation.ts";

test("selecting a Customer Home room opens its matching room booking from navigation state", () => {
    let navigation: unknown;
    const target = getHomeRoomBookingNavigation(3, 17);
    const navigate = (path: string, options: unknown) => { navigation = { path, options }; };
    navigate(target.pathname, { state: target.state });
    assert.deepEqual(navigation, { path: "/hotels/3", options: { state: { openBookingRoomId: 17 } } });
    const selectedRoom = getRoomRequestedForBooking(target.state, [{ room_id: 17, status: "Available" }], true);
    assert.equal(selectedRoom?.room_id, 17);
});

test("activating a combined booking tag selects Combined and targets its booking", () => {
    let category = "Hotel";
    let targetId: number | null = null;
    activateCombinedBookingTag(42, () => { category = "Combined"; }, (id) => { targetId = id; });
    assert.equal(category, "Combined");
    assert.equal(targetId, 42);
    assert.equal(getCombinedBookingTargetId(targetId!), "combined-booking-42");
});
