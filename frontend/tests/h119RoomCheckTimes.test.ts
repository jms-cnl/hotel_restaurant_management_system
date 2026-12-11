import assert from "node:assert/strict";
import test from "node:test";
import { createElement, useState } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { rtl, vite } from "./helpers/dom.ts";
import { manilaDate } from "../../tests/helpers/dates.mjs";

const { render, screen, within, waitFor, cleanup, fireEvent } = rtl;
const auth = await vite.ssrLoadModule("/src/auth.tsx");
const api = await vite.ssrLoadModule("/src/api.ts");
const bookingTime = await vite.ssrLoadModule("/src/bookingTime.ts");
const stats = await vite.ssrLoadModule("/src/reservationStats.ts");
const fieldErrors = await vite.ssrLoadModule("/src/bookingFieldErrors.ts");
const { HotelDetails } = await vite.ssrLoadModule("/src/components/HotelDetails.tsx");
const { ReservationCreateForm } = await vite.ssrLoadModule("/src/components/ReservationCreateForm.tsx");
const { CombinedStayWizard, CombinedStayReview, buildCombinedWizardBookingPayload } = await vite.ssrLoadModule("/src/components/CombinedStayWizard.tsx");
const { CustomerReservations } = await vite.ssrLoadModule("/src/components/CustomerReservations.tsx");
const { CustomerCombinedBookings } = await vite.ssrLoadModule("/src/components/CustomerCombinedBookings.tsx");
const { Reservations } = await vite.ssrLoadModule("/src/components/StaffReservationsPage.tsx");
const customerData = await vite.ssrLoadModule("/src/customerData.ts");
const wizard = await vite.ssrLoadModule("/src/combinedWizardSteps.ts");

const originalFetch = globalThis.fetch;
test.beforeEach(() => { api.setCsrfToken("token"); });
test.afterEach(() => { cleanup(); globalThis.fetch = originalFetch; api.clearCsrfToken(); });
test.after(async () => { await vite.close(); });

const TODAY = manilaDate(0);
const CHECK_IN = manilaDate(40);
const CHECK_OUT = manilaDate(42);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const person = (role_name: string) => ({ user_id: "u1", role_id: 1, first_name: "Ana", last_name: "Reyes", email: "ana@example.test", role: { role_name } });
const session = (user: unknown) => ({ user, loading: false, error: "", sessionWarning: false, login: async () => {}, register: async () => {}, logout: async () => {}, updateProfile: async () => {} });
const withSession = (roleName: string, element: unknown) => createElement(MemoryRouter, null, createElement(auth.AuthContext.Provider, { value: session(person(roleName)) }, element));
const hotel = { hotel_id: 8, name: "Maison Valment", address: "12 Roxas Blvd, Manila", description: "", contact_number: "", email: "", status: "Active" };
const rooms = [{ room_id: 51, hotel_id: 8, room_number: "201", room_type: "Deluxe", capacity: 2, grace_period_minutes: 15, price_per_night: 2499, status: "Available", hotel }];
const tables = [{ table_id: 22, restaurant_id: 2, table_number: "3", capacity: 4, grace_period_minutes: 15, status: "Available", restaurant: { restaurant_id: 2, name: "Salt", status: "Active" } }];
const timeInput = (scope: HTMLElement | typeof screen, label: string) => (scope as typeof screen).getByLabelText(label) as HTMLInputElement;
const assertPrefilled = (scope: HTMLElement | typeof screen) => {
    for (const [label, value] of [["Time in", "14:00"], ["Time out", "12:00"]]) {
        const input = timeInput(scope, label);
        assert.equal(input.type, "time", label);
        assert.equal(input.value, value, label);
        assert.equal(input.required, true, label);
    }
};

test("H119 helpers: standard times, 12-hour clock, date with time, and the time in check", () => {
    assert.equal(bookingTime.STANDARD_CHECK_IN_TIME, "14:00");
    assert.equal(bookingTime.STANDARD_CHECK_OUT_TIME, "12:00");
    assert.equal(bookingTime.formatClockTime("14:00:00"), "2:00 PM");
    assert.equal(bookingTime.formatClockTime("12:00"), "12:00 PM");
    assert.equal(bookingTime.formatClockTime("00:30"), "12:30 AM");
    assert.equal(bookingTime.formatClockTime(null), null);
    assert.equal(bookingTime.withCheckTime("Mon, 14 Dec 2026", "14:00:00"), "Mon, 14 Dec 2026, 2:00 PM");
    assert.equal(bookingTime.withCheckTime("Mon, 14 Dec 2026", null), "Mon, 14 Dec 2026", "null time shows the date only");
    assert.equal(bookingTime.withCheckTime("—", "14:00"), "—");
    const noon = new Date(`${TODAY}T04:00:00Z`); // 12:00 in Manila
    assert.equal(stats.validateHotelCheckTimes(TODAY, "11:00", "12:00", noon), "Time in must be in the future.");
    assert.equal(stats.validateHotelCheckTimes(TODAY, "13:00", "12:00", noon), "");
    assert.equal(stats.validateHotelCheckTimes(CHECK_IN, "08:00", "12:00", noon), "");
    assert.equal(stats.validateHotelCheckTimes(CHECK_IN, "", "12:00", noon), "Choose a time in and a time out.");
    assert.equal(fieldErrors.stayErrorField("Time in must be in the future."), "timeIn");
});

test("H119 customer hotel booking modal: Time in / Time out prefilled, paired with the dates, min now when today, sent with the payment", async () => {
    const posts: Array<Record<string, unknown>> = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        if (init.method === "POST" && url.includes("/reservations")) { const body = JSON.parse(String(init.body)); posts.push(body); return json({ ...body, reservation_id: 9 }, 201); }
        if (url.includes("/availability")) return json({ unavailableRoomIds: [], unavailableTableIds: [], bookedDates: [] });
        if (url.includes("/rooms")) return json(rooms);
        if (url.includes("/hotels/8")) return json(hotel);
        return json([]);
    }) as typeof fetch;
    render(createElement(MemoryRouter, { initialEntries: ["/hotels/8"] }, createElement(auth.AuthContext.Provider, { value: session(person("Customer")) },
        createElement(Routes, null, createElement(Route, { path: "/hotels/:hotelId", element: createElement(HotelDetails) })))));
    fireEvent.click(await screen.findByRole("button", { name: "Room 201" }));
    const dialog = await screen.findByRole("dialog", { name: "Book a room" });
    assertPrefilled(within(dialog) as unknown as typeof screen);
    const rowOf = (label: string) => within(dialog).getByLabelText(label).closest(".booking-form-row");
    assert.equal(rowOf("Check-in"), rowOf("Time in"), "Check-in and Time in share a row");
    assert.equal(rowOf("Check-out"), rowOf("Time out"), "Check-out and Time out share a row");
    assert.notEqual(rowOf("Check-in"), rowOf("Check-out"));
    assert.ok(within(dialog).getByRole("checkbox", { name: /Senior Citizen \/ PWD/ }), "Senior/PWD option kept");
    assert.ok(within(dialog).getByLabelText("Special requests (optional)"), "Special requests kept");

    fireEvent.change(within(dialog).getByLabelText("Check-in"), { target: { value: TODAY } });
    assert.equal(timeInput(within(dialog) as unknown as typeof screen, "Time in").min, stats.getBookingDateTimeBounds().currentTime, "today: min is the current Manila time");
    fireEvent.change(within(dialog).getByLabelText("Check-in"), { target: { value: CHECK_IN } });
    assert.equal(timeInput(within(dialog) as unknown as typeof screen, "Time in").min, "", "a later date has no time minimum");
    fireEvent.change(within(dialog).getByLabelText("Check-out"), { target: { value: CHECK_OUT } });
    fireEvent.change(within(dialog).getByLabelText("Time out"), { target: { value: "11:00" } });
    const next = within(dialog).getByRole("button", { name: "Continue to payment" }) as HTMLButtonElement;
    await waitFor(() => assert.equal(next.disabled, false));
    fireEvent.click(next);
    const step = await within(dialog).findByRole("region", { name: "Mock payment" });
    fireEvent.change(within(step).getByLabelText("Cardholder name"), { target: { value: "Ana Reyes" } });
    fireEvent.change(within(step).getByLabelText("Card number"), { target: { value: "4242424242424242" } });
    fireEvent.change(within(step).getByLabelText("Expiry (MM/YY)"), { target: { value: "12/39" } });
    fireEvent.change(within(step).getByLabelText("CVC"), { target: { value: "123" } });
    fireEvent.click(within(step).getByRole("button", { name: /^Pay / }));
    await waitFor(() => assert.equal(posts.length, 1), { timeout: 4000 });
    assert.equal(posts[0].check_in_time, "14:00");
    assert.equal(posts[0].check_out_time, "11:00");
});

test("H119 customer combined wizard room step: Time in / Time out prefilled in a 2x2 stay grid; review shows 2:00 PM; payload carries the times", () => {
    const Wizard = ({ start }: { start: "room" | "review" }) => {
        const [form, setForm] = useState({ ...wizard.initialCombinedWizardForm, roomId: "51", checkIn: CHECK_IN, checkOut: CHECK_OUT, tableId: "22", date: CHECK_IN, startTime: "18:00", endTime: "19:00" });
        const steps = wizard.createCombinedWizardSteps();
        const step = start === "room" ? steps : steps.next().next();
        return step.render({ form, rooms, tables, user: person("Customer"), update: (field: string, value: string) => setForm((current) => ({ ...current, [field]: value })) });
    };
    globalThis.fetch = (async () => json({ bookedDates: [] })) as typeof fetch;
    render(createElement(Wizard, { start: "room" }));
    assertPrefilled(screen);
    const grid = screen.getByLabelText("Check-in").closest(".combined-wizard-stay-times") as HTMLElement;
    assert.deepEqual([...grid.children].map((child) => child.firstChild?.textContent), ["Check-in", "Time in", "Check-out", "Time out"]);
    fireEvent.change(screen.getByLabelText("Check-in"), { target: { value: TODAY } });
    assert.equal(timeInput(screen, "Time in").min, stats.getBookingDateTimeBounds().currentTime);
    cleanup();
    render(createElement(Wizard, { start: "review" }));
    const stay = screen.getByRole("heading", { name: "Hotel stay" }).closest("section") as HTMLElement;
    assert.match(stay.textContent ?? "", new RegExp(`${CHECK_IN}, 2:00 PM – ${CHECK_OUT}, 12:00 PM`));
    const payload = customerData.buildCombinedBookingPayload({ roomId: 51, checkIn: CHECK_IN, checkOut: CHECK_OUT, checkInTime: "15:00", checkOutTime: "11:00", tableId: 22, date: CHECK_IN, startTime: "18:00", endTime: "19:00" });
    assert.equal(payload.hotel_reservation.check_in_time, "15:00");
    assert.equal(payload.hotel_reservation.check_out_time, "11:00");
    assert.equal("check_in_time" in payload.restaurant_reservation, false);
    assert.equal(wizard.getCombinedWizardStepError("room", { ...wizard.initialCombinedWizardForm, roomId: "51", checkIn: CHECK_IN, checkOut: CHECK_OUT, checkInTime: "" }), "Choose a time in and a time out.");
});

test("H119 customer combined booking pays with the room times", async () => {
    const posts: Array<Record<string, any>> = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        if (init.method === "POST") { const body = JSON.parse(String(init.body)); posts.push(body); return json({ combined_booking_id: 4, reservations: [] }, 201); }
        if (url.includes("/availability")) return json({ unavailableRoomIds: [], unavailableTableIds: [] });
        if (url.includes("/rooms")) return json(rooms);
        if (url.includes("/tables")) return json(tables);
        if (url.includes("/room-calendar") || url.includes("booked")) return json({ bookedDates: [] });
        return json([]);
    }) as typeof fetch;
    render(withSession("Customer", createElement(CustomerCombinedBookings, { user: person("Customer") })));
    const roomSelect = await screen.findByLabelText("Room") as HTMLSelectElement;
    await waitFor(() => assert.ok(roomSelect.querySelector('option[value="51"]')));
    fireEvent.change(roomSelect, { target: { value: "51" } });
    fireEvent.change(screen.getByLabelText("Check-in"), { target: { value: CHECK_IN } });
    fireEvent.change(screen.getByLabelText("Check-out"), { target: { value: CHECK_OUT } });
    fireEvent.change(screen.getByLabelText("Time in"), { target: { value: "16:00" } });
    const continueButton = () => screen.getByRole("button", { name: /^Continue/ }) as HTMLButtonElement;
    await waitFor(() => assert.equal(continueButton().disabled, false));
    fireEvent.click(continueButton());
    fireEvent.change(await screen.findByLabelText("Table"), { target: { value: "22" } });
    fireEvent.change(screen.getByLabelText("Dining date"), { target: { value: CHECK_IN } });
    fireEvent.change(screen.getByLabelText("Start time"), { target: { value: "18:00" } });
    fireEvent.change(screen.getByLabelText("End time"), { target: { value: "19:00" } });
    await waitFor(() => assert.equal(continueButton().disabled, false));
    fireEvent.click(continueButton());
    const review = (await screen.findByRole("heading", { name: "Hotel stay" })).closest("section") as HTMLElement;
    assert.match(review.textContent ?? "", /4:00 PM/);
    fireEvent.click(screen.getByRole("button", { name: "Continue to payment" }));
    const step = await screen.findByRole("region", { name: "Mock payment" });
    fireEvent.change(within(step).getByLabelText("Cardholder name"), { target: { value: "Ana Reyes" } });
    fireEvent.change(within(step).getByLabelText("Card number"), { target: { value: "4242424242424242" } });
    fireEvent.change(within(step).getByLabelText("Expiry (MM/YY)"), { target: { value: "12/39" } });
    fireEvent.change(within(step).getByLabelText("CVC"), { target: { value: "123" } });
    fireEvent.click(within(step).getByRole("button", { name: /^Pay / }));
    await waitFor(() => assert.equal(posts.length, 1), { timeout: 4000 });
    assert.equal(posts[0].hotel_reservation.check_in_time, "16:00");
    assert.equal(posts[0].hotel_reservation.check_out_time, "12:00");
    assert.equal(posts[0].restaurant_reservation.check_in_time, undefined);
    assert.ok(posts[0].mock_payment);
});

test("H119 Staff/Admin combined wizard: Time in / Time out prefilled beside the dates; review and payload carry them", async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => json(String(input).includes("/rooms") ? rooms : String(input).includes("/tables") ? tables : { unavailableRoomIds: [], unavailableTableIds: [] })) as typeof fetch;
    render(withSession("Admin", createElement(CombinedStayWizard, { user: person("Admin"), onCreated: () => undefined })));
    await screen.findByLabelText("Time in");
    assertPrefilled(screen);
    const grid = screen.getByLabelText("Check-in").closest(".combined-field-grid") as HTMLElement;
    assert.deepEqual([...grid.querySelectorAll("label")].map((label) => label.firstChild?.textContent), ["Check-in", "Time in", "Check-out", "Time out"]);
    fireEvent.change(screen.getByLabelText("Check-in"), { target: { value: TODAY } });
    assert.equal(timeInput(screen, "Time in").min, stats.getBookingDateTimeBounds().currentTime);
    const payload = buildCombinedWizardBookingPayload({ room_id: "51", check_in_date: CHECK_IN, check_out_date: CHECK_OUT, check_in_time: "14:00", check_out_time: "12:00", table_id: "22", reservation_date: CHECK_IN, start_time: "18:00", end_time: "19:00" }, "guest-1");
    assert.equal(payload.hotel_reservation.check_in_time, "14:00");
    assert.equal(payload.hotel_reservation.check_out_time, "12:00");
    cleanup();
    render(createElement(CombinedStayReview, { hotelName: "Maison Valment", roomType: "Deluxe", roomNumber: "201", checkIn: CHECK_IN, checkOut: CHECK_OUT, checkInTime: "14:00", checkOutTime: "12:00", restaurantName: "Salt", tableNumber: "3", diningDate: CHECK_IN, startTime: "18:00", endTime: "19:00" }));
    assert.ok(screen.getByText(`${CHECK_IN}, 2:00 PM → ${CHECK_OUT}, 12:00 PM`));
});

test("H119 Admin walk-in hotel form: Time in / Time out prefilled, min when today, sent; none on a restaurant booking", async () => {
    const Form = ({ initialType, today }: { initialType: string; today: string }) => {
        const [type, setType] = useState(initialType);
        const [form, setForm] = useState<Record<string, string>>({ check_in_date: today });
        return createElement(ReservationCreateForm, { user: person("Admin"), type, setType, form, setForm, rooms, tables, bookingBounds: { today, currentTime: "08:30" }, submit: () => undefined });
    };
    render(createElement(Form, { initialType: "HOTEL", today: TODAY }));
    assertPrefilled(screen);
    assert.equal(timeInput(screen, "Time in").min, "08:30");
    cleanup();
    render(createElement(Form, { initialType: "RESTAURANT", today: TODAY }));
    assert.equal(screen.queryByLabelText("Time in"), null);
    cleanup();

    const posts: Array<Record<string, unknown>> = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        if (init.method === "POST") { posts.push(JSON.parse(String(init.body))); return json({ reservation_id: 1 }, 201); }
        if (url.includes("/rooms")) return json(rooms);
        if (url.includes("/tables")) return json(tables);
        return json([]);
    }) as typeof fetch;
    render(withSession("Admin", createElement(Reservations)));
    const form = (await screen.findByRole("heading", { name: "New reservation" })).closest("form") as HTMLFormElement;
    await waitFor(() => assert.ok(within(form).getByRole("option", { name: "201 (Available)" })));
    fireEvent.change(within(form).getByLabelText("Room"), { target: { value: "51" } });
    fireEvent.change(within(form).getByLabelText("Check in"), { target: { value: CHECK_IN } });
    fireEvent.change(within(form).getByLabelText("Check out"), { target: { value: CHECK_OUT } });
    fireEvent.submit(form);
    await waitFor(() => assert.equal(posts.length, 1));
    assert.equal(posts[0].check_in_time, "14:00");
    assert.equal(posts[0].check_out_time, "12:00");
});

const stored = { reservation_id: 5, user_id: "u1", reservation_type: "HOTEL", room_id: 51, check_in_date: CHECK_IN, check_out_date: CHECK_OUT, check_in_time: "14:00:00", check_out_time: "12:00:00", status: "Pending", payment_status: "paid", room: rooms[0], user: person("Customer") };
const legacy = { ...stored, reservation_id: 6, check_in_time: null, check_out_time: null };
const value = (card: HTMLElement, label: string) => within(card).getByText(label, { selector: "dt" }).nextElementSibling?.textContent ?? "";
// H120: on cards the time sits on its own small line under the date.
const timeLine = (card: HTMLElement, label: string) => within(card).getByText(label, { selector: "dt" }).nextElementSibling?.querySelector(".booking-detail-time")?.textContent;

test("H119 Customer My Reservations shows 2:00 PM / 12:00 PM beside the dates; legacy rows show the date only", async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => json(String(input).includes("/reservations") ? [stored, legacy] : [])) as typeof fetch;
    render(withSession("Customer", createElement(CustomerReservations)));
    const cards = await waitFor(() => { const found = [...document.querySelectorAll(".reservation-card")] as HTMLElement[]; assert.equal(found.length, 2); return found; });
    const storedCard = cards.find((card) => card.textContent!.includes("#5"))!;
    const legacyCard = cards.find((card) => card !== storedCard)!;
    assert.equal(timeLine(storedCard, "Check-in"), "2:00 PM");
    assert.equal(timeLine(storedCard, "Check-out"), "12:00 PM");
    assert.doesNotMatch(value(legacyCard, "Check-in"), /PM|AM/);
    assert.doesNotMatch(value(legacyCard, "Check-out"), /PM|AM/);
});

test("H119 Customer combined bookings list shows the room times beside the dates", async () => {
    const booking = { combined_booking_id: 3, user_id: "u1", status: "Pending", payment_status: "paid", reservation: [{ ...stored, combined_booking_id: 3 }, { reservation_id: 7, reservation_type: "RESTAURANT", table_id: 22, reservation_date: CHECK_IN, start_time: "18:00", end_time: "19:00", status: "Pending" }] };
    globalThis.fetch = (async (input: RequestInfo | URL) => json(String(input).includes("/combined-bookings") ? [booking] : [])) as typeof fetch;
    render(withSession("Customer", createElement(CustomerCombinedBookings, { user: person("Customer") })));
    const card = await waitFor(() => { const found = document.querySelector(".combined-booking-list .reservation-card") as HTMLElement; assert.ok(found); return found; });
    assert.equal(timeLine(card, "Check-in"), "2:00 PM");
    assert.equal(timeLine(card, "Check-out"), "12:00 PM");
});

test("H119 Staff Reservations cards, table and details show the times; legacy rows show dates only", async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => json(String(input).includes("/reservations") && !String(input).includes("/history") ? [stored, legacy] : [])) as typeof fetch;
    render(withSession("Staff", createElement(Reservations)));
    await waitFor(() => assert.equal(document.querySelectorAll(".reservation-card").length, 2));
    const text = document.body.textContent ?? "";
    assert.match(text, /2:00 PM/);
    assert.match(text, /12:00 PM/);
    cleanup();
    render(withSession("Staff", createElement(Reservations, { initialView: "table" })));
    const rows = await waitFor(() => { const found = [...document.querySelectorAll("tbody tr")] as HTMLElement[]; assert.equal(found.length, 2); return found; });
    const storedRow = rows.find((row) => row.textContent!.includes("#5"))!;
    const legacyRow = rows.find((row) => row !== storedRow)!;
    assert.match(storedRow.textContent ?? "", /2:00 PM/);
    assert.doesNotMatch(legacyRow.textContent ?? "", /PM|AM/);
    fireEvent.click(within(storedRow).getByRole("button", { name: "View" }));
    const panel = (await screen.findByRole("heading", { name: "Reservation #5" })).closest("section") as HTMLElement;
    assert.match(panel.textContent ?? "", /Date: [^]*?, 2:00 PM/);
    assert.match(panel.textContent ?? "", /Check-out: [^]*?, 12:00 PM/);
});
