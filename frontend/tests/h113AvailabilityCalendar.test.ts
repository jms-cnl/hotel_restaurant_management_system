import assert from "node:assert/strict";
import test from "node:test";
import { createElement, useState } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { rtl, vite } from "./helpers/dom.ts";
import { manilaToday } from "../../tests/helpers/dates.mjs";

const { render, screen, within, waitFor, cleanup, fireEvent } = rtl;
const auth = await vite.ssrLoadModule("/src/auth.tsx");
const calendar = await vite.ssrLoadModule("/src/components/AvailabilityCalendar.tsx");
const { HotelDetails } = await vite.ssrLoadModule("/src/components/HotelDetails.tsx");
const wizard = await vite.ssrLoadModule("/src/combinedWizardSteps.ts");

const originalFetch = globalThis.fetch;
test.afterEach(() => { cleanup(); globalThis.fetch = originalFetch; calendar.invalidateRoomCalendar(); });
test.after(async () => { await vite.close(); });

const TODAY = "2030-03-10";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const day = (label: RegExp | string) => screen.getByRole("button", { name: label }) as HTMLButtonElement;

/** A controlled calendar the way HotelDetails uses it, with booked nights from a fake loader. */
const Harness = ({ booked = [] as string[], fail = false, roomId = 7 as number | null, loads = [] as unknown[] }) => {
    const [dates, setDates] = useState({ checkIn: "", checkOut: "" });
    const load = async (...args: unknown[]) => { loads.push(args); if (fail) throw new Error("down"); return booked; };
    return createElement("div", null,
        createElement(calendar.AvailabilityCalendar, { roomId, checkIn: dates.checkIn, checkOut: dates.checkOut, onChange: setDates, today: TODAY, load }),
        createElement("output", { "data-testid": "dates" }, `${dates.checkIn}|${dates.checkOut}`));
};
const shown = () => screen.getByTestId("dates").textContent;

test("H113 calendar states: booked nights red, past and out-of-window grey, the rest green", () => {
    const booked = new Set(["2030-03-15", "2030-03-16"]);
    const days = calendar.calendarWeeks("2030-03", TODAY, booked, "", "").flat().filter(Boolean);
    const state = (date: string) => days.find((entry: { date: string }) => entry.date === date).state;
    assert.equal(days.length, 31);
    assert.equal(state("2030-03-09"), "unavailable", "past");
    assert.equal(state("2030-03-10"), "available", "today");
    assert.equal(state("2030-03-15"), "booked");
    assert.equal(state("2030-03-17"), "available");
    const weeks = calendar.calendarWeeks("2030-03", TODAY, booked, "", "");
    assert.equal(weeks[0].findIndex(Boolean), 5, "March 1, 2030 is a Friday: weeks start on Sunday");
    assert.ok(weeks.every((week: unknown[]) => week.length === 7));
    assert.equal(calendar.calendarWindowEnd(TODAY), "2031-03-09");
    const far = calendar.calendarWeeks("2031-03", TODAY, new Set(), "", "").flat().filter(Boolean);
    assert.equal(far.find((entry: { date: string }) => entry.date === "2031-03-09").state, "available");
    assert.equal(far.find((entry: { date: string }) => entry.date === "2031-03-10").state, "unavailable", "outside the 12-month window");
    assert.deepEqual(calendar.calendarFetchRange("2030-03"), { from: "2030-03-01", to: "2030-04-08" }, "visible month plus the first week of the next");
});

test("H113 aria-labels name the full date and the state or selection", () => {
    assert.equal(calendar.calendarDayLabel({ date: "2030-03-14", state: "available", selection: "" }), "Thursday, March 14, 2030, available");
    assert.equal(calendar.calendarDayLabel({ date: "2030-03-16", state: "booked", selection: "" }), "Saturday, March 16, 2030, booked");
    assert.equal(calendar.calendarDayLabel({ date: "2030-03-01", state: "unavailable", selection: "" }), "Friday, March 1, 2030, unavailable");
    assert.equal(calendar.calendarDayLabel({ date: "2030-03-20", state: "available", selection: "check-in" }), "Wednesday, March 20, 2030, selected check-in");
    assert.equal(calendar.calendarDayLabel({ date: "2030-03-22", state: "booked", selection: "check-out" }), "Friday, March 22, 2030, selected check-out");
});

test("H113 range rules: a booked night blocks the stay, a booked check-out day is allowed, invalid clicks restart or explain", () => {
    const booked = new Set(["2030-03-15", "2030-03-16"]);
    const pick = (date: string, current = { checkIn: "", checkOut: "" }) => calendar.selectCalendarDay(date, current, booked, TODAY);
    assert.deepEqual(pick("2030-03-12"), { checkIn: "2030-03-12", checkOut: "", message: "" });
    assert.deepEqual(pick("2030-03-15", { checkIn: "2030-03-12", checkOut: "" }), { checkIn: "2030-03-12", checkOut: "2030-03-15", message: "" }, "check out on the morning of a booked night");
    assert.deepEqual(pick("2030-03-18", { checkIn: "2030-03-12", checkOut: "" }), { checkIn: "2030-03-18", checkOut: "", message: "" }, "range over a booked night: a new stay starts at the valid day");
    assert.match(pick("2030-03-16", { checkIn: "2030-03-12", checkOut: "" }).message, /booked night/, "booked day past a booked night: explained");
    assert.deepEqual(pick("2030-03-11", { checkIn: "2030-03-12", checkOut: "" }), { checkIn: "2030-03-11", checkOut: "", message: "" }, "earlier day restarts");
    assert.deepEqual(pick("2030-03-20", { checkIn: "2030-03-12", checkOut: "2030-03-14" }), { checkIn: "2030-03-20", checkOut: "", message: "" }, "third click starts again");
    assert.match(pick("2030-03-15").message, /already booked/);
    assert.match(pick("2030-03-05").message, /can't be booked/);
    assert.equal(calendar.rangeIsFree("2030-03-12", "2030-03-15", booked), true);
    assert.equal(calendar.rangeIsFree("2030-03-12", "2030-03-16", booked), false);
});

test("H113 calendar renders the legend, colour classes, aria-labels and disables booked and past days for check-in", async () => {
    const loads: unknown[] = [];
    render(createElement(Harness, { booked: ["2030-03-15", "2030-03-16"], loads }));
    await waitFor(() => assert.ok(day("Friday, March 15, 2030, booked")));
    const legend = screen.getByRole("list", { name: "Calendar legend" });
    assert.deepEqual(within(legend).getAllByRole("listitem").map((item) => item.textContent), ["Available", "Booked", "Selected", "Unavailable"]);
    assert.ok(screen.getByRole("heading", { name: "March 2030" }));
    assert.equal(day("Friday, March 15, 2030, booked").disabled, true);
    assert.match(day("Friday, March 15, 2030, booked").className, /is-booked/);
    assert.equal(day("Saturday, March 9, 2030, unavailable").disabled, true);
    assert.match(day("Saturday, March 9, 2030, unavailable").className, /is-unavailable/);
    assert.equal(day("Thursday, March 14, 2030, available").disabled, false);
    assert.match(day("Thursday, March 14, 2030, available").className, /is-available/);
    assert.deepEqual(loads, [[7, "2030-03-01", "2030-04-08"]]);
});

test("H113 clicking selects check-in then check-out (booked check-out day allowed) with a distinct selected look", async () => {
    render(createElement(Harness, { booked: ["2030-03-15", "2030-03-16"] }));
    await waitFor(() => assert.ok(day("Friday, March 15, 2030, booked")));
    fireEvent.click(day("Tuesday, March 12, 2030, available"));
    assert.equal(shown(), "2030-03-12|");
    assert.match(day("Tuesday, March 12, 2030, selected check-in").className, /is-selected is-check-in/);
    assert.equal(day("Friday, March 15, 2030, booked").disabled, false, "a booked day can be the check-out");
    fireEvent.click(day("Friday, March 15, 2030, booked"));
    assert.equal(shown(), "2030-03-12|2030-03-15");
    assert.ok(day("Friday, March 15, 2030, selected check-out"));
    assert.match(day("Wednesday, March 13, 2030, selected").className, /is-in-range/);
    fireEvent.click(day("Monday, March 18, 2030, available"));
    assert.equal(shown(), "2030-03-18|", "a third click starts a new stay");
    fireEvent.click(day("Saturday, March 16, 2030, booked"));
    assert.equal(day("Saturday, March 16, 2030, booked").disabled, true, "booked days before check-in stay disabled");
    fireEvent.click(day("Thursday, March 14, 2030, available"));
    assert.equal(shown(), "2030-03-14|");
    fireEvent.click(day("Saturday, March 16, 2030, booked"));
    assert.equal(shown(), "2030-03-14|", "a stay over a booked night is refused");
    assert.match(screen.getByRole("alert").textContent ?? "", /booked night/);
});

test("H113 month navigation stops at the current month and at the end of the 12-month window", async () => {
    render(createElement(Harness, {}));
    const previous = screen.getByRole("button", { name: "Previous month" }) as HTMLButtonElement;
    const next = screen.getByRole("button", { name: "Next month" }) as HTMLButtonElement;
    assert.equal(previous.disabled, true, "no going before the current month");
    for (let step = 0; step < 12; step += 1) fireEvent.click(next);
    assert.ok(screen.getByRole("heading", { name: "March 2031" }));
    assert.equal(next.disabled, true, "no further than the booking window");
    assert.equal(previous.disabled, false);
    fireEvent.click(previous);
    assert.ok(screen.getByRole("heading", { name: "February 2031" }));
});

test("H113 months are cached per room and refetched after invalidateRoomCalendar (after a booking)", async () => {
    const loads: unknown[] = [];
    render(createElement(Harness, { loads }));
    await waitFor(() => assert.equal(loads.length, 1));
    fireEvent.click(screen.getByRole("button", { name: "Next month" }));
    await waitFor(() => assert.equal(loads.length, 2));
    assert.deepEqual(loads[1], [7, "2030-04-01", "2030-05-08"]);
    fireEvent.click(screen.getByRole("button", { name: "Previous month" }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(loads.length, 2, "March came from the cache");
    cleanup();
    render(createElement(Harness, { loads }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(loads.length, 2, "a new calendar for the same room reuses the cache");
    cleanup();
    calendar.invalidateRoomCalendar(7);
    render(createElement(Harness, { loads }));
    await waitFor(() => assert.equal(loads.length, 3), "refetched after a booking");
});

test("H113 calendar error shows the availability note and still lets dates be chosen; no room shows a prompt", async () => {
    render(createElement(Harness, { fail: true }));
    assert.match((await screen.findByText(/Availability could not be checked/)).textContent ?? "", /availability is checked again when booking/);
    fireEvent.click(day("Thursday, March 14, 2030, available"));
    assert.equal(shown(), "2030-03-14|");
    cleanup();
    render(createElement(Harness, { roomId: null }));
    assert.ok(screen.getByText("Select a room to see its availability calendar."));
    assert.equal(screen.queryByRole("list", { name: "Calendar legend" }), null);
});

// HotelDetails: the calendar sits with the existing date inputs and both stay in sync.
const customer = { user_id: "c1", role_id: 3, first_name: "Ana", last_name: "Reyes", email: "ana@example.test", role: { role_name: "Customer" } };
const session = { user: customer, loading: false, error: "", sessionWarning: false, login: async () => {}, register: async () => {}, logout: async () => {}, updateProfile: async () => {} };
const hotel = { hotel_id: 8, name: "Maison Valment", address: "12 Roxas Blvd, Manila", description: "", contact_number: "", email: "", status: "Active" };
const rooms = [{ room_id: 51, hotel_id: 8, room_number: "201", room_type: "Deluxe", capacity: 2, grace_period_minutes: 15, price_per_night: 2499, status: "Available" }];
const nextMonth = (() => { const [year, month] = manilaToday().split("-").map(Number); return `${month === 12 ? year + 1 : year}-${String(month === 12 ? 1 : month + 1).padStart(2, "0")}`; })();
const longDate = (date: string) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(new Date(`${date}T00:00:00Z`));

const openHotelBooking = async (calendarResponse: () => Response) => {
    const requests: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        requests.push(url);
        if (url.includes("/availability/calendar")) return calendarResponse();
        if (url.includes("/availability")) return json({ unavailableRoomIds: [], unavailableTableIds: [] });
        if (url.includes("/rooms")) return json(rooms);
        if (url.includes("/hotels/8")) return json(hotel);
        return json([]);
    }) as typeof fetch;
    render(createElement(MemoryRouter, { initialEntries: ["/hotels/8"] }, createElement(auth.AuthContext.Provider, { value: session },
        createElement(Routes, null, createElement(Route, { path: "/hotels/:hotelId", element: createElement(HotelDetails) })))));
    fireEvent.click(await screen.findByRole("button", { name: "Room 201" }));
    return { dialog: await screen.findByRole("dialog", { name: "Book a room" }), requests };
};

test("H113 HotelDetails shows the selected room's calendar and keeps it in sync with the date inputs both ways", async () => {
    const booked = `${nextMonth}-20`;
    const { dialog, requests } = await openHotelBooking(() => json({ roomId: 51, from: "", to: "", bookedDates: [booked] }));
    await waitFor(() => assert.ok(requests.some((url) => url.includes("/availability/calendar?room_id=51&from="))));
    const checkIn = within(dialog).getByLabelText("Check-in") as HTMLInputElement;
    const checkOut = within(dialog).getByLabelText("Check-out") as HTMLInputElement;
    fireEvent.click(within(dialog).getByRole("button", { name: "Next month" }));
    const inDay = await within(dialog).findByRole("button", { name: `${longDate(`${nextMonth}-10`)}, available` });
    fireEvent.click(inDay);
    assert.equal(checkIn.value, `${nextMonth}-10`, "calendar → input");
    fireEvent.click(within(dialog).getByRole("button", { name: `${longDate(`${nextMonth}-12`)}, available` }));
    assert.equal(checkOut.value, `${nextMonth}-12`);
    fireEvent.change(checkOut, { target: { value: `${nextMonth}-14` } });
    assert.ok(within(dialog).getByRole("button", { name: `${longDate(`${nextMonth}-14`)}, selected check-out` }), "input → calendar");
    assert.ok(within(dialog).getByRole("button", { name: `${longDate(booked)}, booked` }));
});

test("H113 HotelDetails calendar failure falls back to the note and the date inputs keep working", async () => {
    const { dialog } = await openHotelBooking(() => json({ message: "boom" }, 500));
    assert.ok(await within(dialog).findByText(/Availability could not be checked for this room/));
    const checkIn = within(dialog).getByLabelText("Check-in") as HTMLInputElement;
    fireEvent.change(checkIn, { target: { value: `${nextMonth}-10` } });
    assert.equal(checkIn.value, `${nextMonth}-10`);
    assert.ok(within(dialog).getByRole("button", { name: `${longDate(`${nextMonth}-10`)}, selected check-in` }));
});

test("H113 combined wizard room step shows the calendar once a room is chosen, synced to its date fields", async () => {
    globalThis.fetch = (async () => json({ bookedDates: [] })) as typeof fetch;
    const room = { ...rooms[0], hotel: hotel };
    const Wizard = () => {
        const [form, setForm] = useState({ roomId: "", checkIn: "", checkOut: "", tableId: "", date: "", startTime: "", endTime: "" });
        const step = wizard.createCombinedWizardSteps();
        return step.render({ form, rooms: [room], tables: [], update: (field: string, value: string) => setForm((current) => ({ ...current, [field]: value })) });
    };
    render(createElement(Wizard));
    assert.ok(screen.getByText("Select a room to see its availability calendar."));
    fireEvent.change(screen.getByLabelText("Room"), { target: { value: "51" } });
    fireEvent.click(await screen.findByRole("button", { name: "Next month" }));
    fireEvent.click(await screen.findByRole("button", { name: `${longDate(`${nextMonth}-05`)}, available` }));
    fireEvent.click(screen.getByRole("button", { name: `${longDate(`${nextMonth}-07`)}, available` }));
    assert.equal((screen.getByLabelText("Check-in") as HTMLInputElement).value, `${nextMonth}-05`);
    assert.equal((screen.getByLabelText("Check-out") as HTMLInputElement).value, `${nextMonth}-07`);
});
