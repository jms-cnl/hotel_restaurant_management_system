import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import * as bookingDates from "../src/reservationStats.ts";

const source = (path: string) => readFile(new URL(path, import.meta.url), "utf8");

test("shared booking bounds follow Manila midnight and calendar changes", () => {
    assert.equal(typeof bookingDates.getBookingDateTimeBounds, "function");
    const beforeMidnight = bookingDates.getBookingDateTimeBounds(new Date("2026-12-31T15:59:00.000Z"));
    const afterMidnight = bookingDates.getBookingDateTimeBounds(new Date("2026-12-31T16:00:00.000Z"));
    assert.deepEqual(beforeMidnight, { today: "2026-12-31", currentTime: "23:59" });
    assert.deepEqual(afterMidnight, { today: "2027-01-01", currentTime: "00:00" });
    assert.equal(bookingDates.getCheckOutMin("2026-12-31", "2026-12-30"), "2027-01-01");
    assert.equal(bookingDates.getCheckOutMin("", "2026-12-31"), "2027-01-01");
    assert.equal(bookingDates.getCheckOutMin("2027-01-01", "2026-12-31"), "2027-01-02");
    assert.deepEqual(bookingDates.getDiningDateBounds("2027-01-02", "2027-01-04", "2027-01-01"), {
        min: "2027-01-02", max: "2027-01-04",
    });
    assert.equal(bookingDates.getStartTimeMin("2027-01-01", "2027-01-01", "00:00"), "00:00");
    assert.equal(bookingDates.getStartTimeMin("2027-01-02", "2027-01-01", "00:00"), undefined);
    assert.equal(bookingDates.getEndTimeMin("18:30"), "18:30");
});

test("shared booking validators reject past dates, invalid stay ranges, and invalid dining times", () => {
    const now = new Date("2026-12-31T16:00:00.000Z");
    assert.equal(bookingDates.validateHotelBookingDates("2027-01-01", "2027-01-02", now), "");
    assert.equal(bookingDates.validateHotelBookingDates("2026-12-30", "2027-01-01", now), "Check-in date cannot be in the past.");
    assert.equal(bookingDates.validateHotelBookingDates("2027-01-01", "2027-01-01", now), "Check-out must be at least one day after check-in.");
    assert.equal(bookingDates.validateDiningBooking("2026-12-30", "18:00", "19:00", now), "Reservation date cannot be in the past.");
    assert.equal(bookingDates.validateDiningBooking("2027-01-01", "00:00", "01:00", now), "Start time must be in the future.");
    assert.equal(bookingDates.validateDiningBooking("2027-01-01", "18:00", "18:00", now), "End time must be after start time.");
    assert.equal(bookingDates.validateCombinedBookingDates("2027-01-02", "2027-01-04", "2027-01-01", "18:00", "19:00", now), "Dining date must be within the hotel stay.");
});

test("all standalone and combined booking forms use shared bounds and validation", async () => {
    const [hotel, restaurant, app, customerCombined, staffCombined, customerSteps] = await Promise.all([
        source("../src/components/HotelDetails.tsx"),
        source("../src/components/RestaurantDetails.tsx"),
        Promise.all(["../src/App.tsx", "../src/components/StaffReservationsPage.tsx"].map(source)).then(parts => parts.join("\n")),
        source("../src/components/CustomerCombinedBookings.tsx"),
        source("../src/components/CombinedStayWizard.tsx"),
        source("../src/combinedWizardSteps.ts"),
    ]);
    const all = `${hotel}\n${restaurant}\n${app}\n${customerCombined}\n${staffCombined}\n${customerSteps}`;

    assert.match(all, /getCheckOutMin/);
    assert.match(all, /getDiningDateBounds/);
    assert.match(all, /getStartTimeMin/);
    assert.match(all, /getEndTimeMin/);
    assert.match(hotel, /validateHotelBookingDates/);
    assert.match(restaurant, /validateDiningBooking/);
    assert.match(app, /validateHotelBookingDates[\s\S]*validateDiningBooking/);
    assert.match(customerCombined, /validateCombinedBookingDates/);
    assert.match(staffCombined, /validateCombinedBookingDates/);
    assert.match(customerSteps, /getDiningDateBounds/);
});
