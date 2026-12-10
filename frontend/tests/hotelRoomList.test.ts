import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { rtl, vite } from "./helpers/dom.ts";

const { render, screen, fireEvent, within, cleanup } = rtl;
const { HotelRoomList, sortRoomsByNumber } = await vite.ssrLoadModule("/src/components/HotelRoomList.tsx");
test.afterEach(() => { cleanup(); });
test.after(async () => { await vite.close(); });

type TestRoom = { room_id: number; hotel_id: number; room_number: string; room_type: string; capacity: number; grace_period_minutes: number; price_per_night: number; status: string };
const room = (room_id: number, room_number: string, room_type: string, price_per_night: number, status = "Available"): TestRoom =>
    ({ room_id, hotel_id: 1, room_number, room_type, capacity: 2, grace_period_minutes: 0, price_per_night, status });
const rooms = [
    room(1, "301", "Suite", 8000),
    room(2, "202", "Deluxe", 4500),
    room(3, "102", "Standard", 2500),
    room(4, "103", "Standard", 2500, "Maintenance"),
    room(5, "201", "Deluxe", 4000),
    room(6, "101", "Standard", 2500),
];
const amenities: Record<number, { amenity_id: number; name: string }[]> = {
    6: [{ amenity_id: 1, name: "Wi-Fi" }, { amenity_id: 2, name: "Desk" }],
    3: [{ amenity_id: 1, name: "Wi-Fi" }, { amenity_id: 3, name: "Air conditioning" }, { amenity_id: 4, name: "Mini fridge" }, { amenity_id: 5, name: "Balcony" }, { amenity_id: 6, name: "Bathtub" }],
};
const photos: Record<number, string[]> = { 6: ["/std-101.jpg"], 3: ["/std-102a.jpg", "/std-102b.jpg"], 1: ["/suite.jpg"] };

function renderList(props: Record<string, unknown> = {}) {
    const booked: TestRoom[] = [];
    render(createElement(HotelRoomList, { rooms, amenities, photos: (item: TestRoom) => photos[item.room_id] ?? [], onBook: (item: TestRoom) => booked.push(item), ...props }));
    return booked;
}
const row = (type: string) => screen.getByRole("heading", { level: 3, name: type }).closest("article") as HTMLElement;

test("sortRoomsByNumber stays exported and orders numerically", () => {
    assert.deepEqual(sortRoomsByNumber(rooms).map((item: TestRoom) => item.room_number), ["101", "102", "103", "201", "202", "301"]);
});

test("rooms are grouped into one row per type, cheapest type first", () => {
    renderList();
    assert.deepEqual(screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent), ["Standard", "Deluxe", "Suite"]);
    assert.equal(screen.getAllByRole("article").length, 3);
});

test("each row shows the lowest price in its group as a from price", () => {
    renderList();
    assert.ok(within(row("Standard")).getByText("from ₱2,500 / night"));
    assert.ok(within(row("Deluxe")).getByText("from ₱4,000 / night"));
    assert.ok(within(row("Suite")).getByText("from ₱8,000 / night"));
});

test("each row lists one button per room in room-number order", () => {
    renderList();
    const names = within(row("Standard")).getAllByRole("button", { name: /^Room / }).map((button) => button.getAttribute("aria-label") ?? button.textContent);
    assert.deepEqual(names, ["Room 101", "Room 102", "Room 103, maintenance"]);
    assert.deepEqual(within(row("Deluxe")).getAllByRole("button", { name: /^Room / }).map((button) => button.textContent), ["Room 201", "Room 202"]);
    assert.ok(within(row("Standard")).getByText("Choose a room"));
});

test("the row shows the union of its rooms' amenities with no overflow count", () => {
    renderList();
    const chips = within(row("Standard")).getByLabelText("Room amenities");
    for (const name of ["Wi-Fi", "Desk", "Air conditioning", "Mini fridge", "Balcony", "Bathtub"]) assert.ok(within(chips).getByText(name));
    assert.equal(within(chips).getAllByText("Wi-Fi").length, 1);
    assert.equal(screen.queryByText(/\+\d+ more/), null);
});

test("per-room status pills are gone", () => {
    renderList();
    assert.equal(screen.queryByText("Available"), null);
});

test("a non-available room's button is disabled and names its status", () => {
    renderList();
    const button = screen.getByRole("button", { name: "Room 103, maintenance" }) as HTMLButtonElement;
    assert.equal(button.disabled, true);
    assert.equal((screen.getByRole("button", { name: "Room 101" }) as HTMLButtonElement).disabled, false);
});

test("clicking a room button calls onBook with that room", () => {
    const booked = renderList();
    fireEvent.click(screen.getByRole("button", { name: "Room 202" }));
    assert.equal(booked.length, 1);
    assert.equal(booked[0].room_id, 2);
});

test("bookingOpen=false disables every room button", () => {
    renderList({ bookingOpen: false });
    for (const button of screen.getAllByRole("button", { name: /^Room / })) assert.equal((button as HTMLButtonElement).disabled, true);
});

test("a type with several photos cycles them with previous/next and shows a counter", () => {
    renderList();
    const standard = row("Standard");
    const image = () => within(standard).getByRole("img").getAttribute("src");
    assert.equal(image(), "/std-101.jpg");
    assert.ok(within(standard).getByText("1 / 3"));
    fireEvent.click(within(standard).getByRole("button", { name: "Next photo" }));
    assert.equal(image(), "/std-102a.jpg");
    assert.ok(within(standard).getByText("2 / 3"));
    fireEvent.click(within(standard).getByRole("button", { name: "Previous photo" }));
    fireEvent.click(within(standard).getByRole("button", { name: "Previous photo" }));
    assert.equal(image(), "/std-102b.jpg");
    assert.ok(within(standard).getByText("3 / 3"));
});

test("a type with one photo or none has no photo controls", () => {
    renderList();
    assert.equal(within(row("Suite")).queryByRole("button", { name: "Next photo" }), null);
    assert.equal(within(row("Deluxe")).queryByRole("button", { name: "Next photo" }), null);
    assert.equal(within(row("Deluxe")).queryByRole("img", { name: "Deluxe" }), null);
});
