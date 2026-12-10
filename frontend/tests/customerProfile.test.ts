import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { deriveCustomerProfileStats } from "../src/customerProfile.ts";
import { countCustomerBookingStats } from "../src/reservationStats.ts";
import type { CombinedBooking, Reservation } from "../src/types.ts";

const reservation = (overrides: Partial<Reservation>): Reservation => ({
    reservation_id: 1,
    user_id: "customer-1",
    reservation_type: "HOTEL",
    status: "Pending",
    ...overrides,
});

test("empty reservation data produces zeroed profile statistics", () => {
    assert.deepEqual(deriveCustomerProfileStats([], countCustomerBookingStats([], []), 0), {
        totalBookings: 0,
        hotelBookings: 0,
        diningBookings: 0,
        upcomingBookings: 0,
        completedBookings: 0,
    });
});

test("profile statistics count upcoming and completed reservations", () => {
    const reservations = [
        reservation({ reservation_id: 1, status: "Confirmed", check_in_date: "2026-12-01" }),
        reservation({ reservation_id: 2, status: "Completed", check_in_date: "2026-11-20" }),
        reservation({ reservation_id: 3, status: "Pending", check_in_date: "2026-11-20" }),
    ];

    assert.deepEqual(deriveCustomerProfileStats(reservations, countCustomerBookingStats(reservations, []), 1), {
        totalBookings: 3,
        hotelBookings: 3,
        diningBookings: 0,
        upcomingBookings: 1,
        completedBookings: 1,
    });
});

test("combined hotel children count toward hotel stats while combined bookings count once", () => {
    const reservations = [
        reservation({ reservation_id: 10, reservation_type: "HOTEL", combined_booking_id: 7, status: "Confirmed", check_in_date: "2026-12-03" }),
        reservation({ reservation_id: 11, reservation_type: "RESTAURANT", combined_booking_id: 7, status: "Confirmed", reservation_date: "2026-12-03" }),
        reservation({ reservation_id: 12, reservation_type: "RESTAURANT", status: "Pending", reservation_date: "2026-12-05" }),
    ];
    const combinedBookings: CombinedBooking[] = [{
        combined_booking_id: 7,
        user_id: "customer-1",
        status: "Confirmed",
        created_at: "2026-11-01T00:00:00Z",
        reservation: reservations.slice(0, 2),
    }];

    assert.deepEqual(deriveCustomerProfileStats(reservations, countCustomerBookingStats(reservations, combinedBookings), 2), {
        totalBookings: 2,
        hotelBookings: 1,
        diningBookings: 2,
        upcomingBookings: 2,
        completedBookings: 0,
    });
});

test("unavailable reservation data is distinct from an empty history", () => {
    assert.equal(deriveCustomerProfileStats(null, countCustomerBookingStats([], []), 0), null);
    assert.equal(deriveCustomerProfileStats([], null, 0), null);
    assert.equal(deriveCustomerProfileStats([], countCustomerBookingStats([], []), null), null);
});

test("customer profile has tabs, a booking summary, and preserves profile APIs and the manager password route", async () => {
    const app = (await Promise.all(["../src/App.tsx", "../src/components/ProfilePage.tsx"].map(path => readFile(new URL(path, import.meta.url), "utf8")))).join("\n");

    assert.match(app, /Profile info/);
    assert.match(app, /Change password/);
    assert.match(app, /upcoming, \$\{profileStats.completedBookings\} completed, \$\{profileStats.totalBookings\} in total/);
    assert.match(app, /Booking counts are unavailable right now\./);
    assert.match(app, /updateProfile\(form\)/);
    assert.match(app, /"\/auth\/change-password"/);
    assert.match(app, /manager \? changePassword : changeCustomerPassword/);
});
