import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { rtl, vite } from "./helpers/dom.ts";

const { render, screen, within, waitFor, cleanup, fireEvent } = rtl;
const auth = await vite.ssrLoadModule("/src/auth.tsx");
const { RestaurantDetails } = await vite.ssrLoadModule("/src/components/RestaurantDetails.tsx");
const { HotelDetails } = await vite.ssrLoadModule("/src/components/HotelDetails.tsx");
const { MockPaymentStep } = await vite.ssrLoadModule("/src/components/MockPaymentStep.tsx");

const originalFetch = globalThis.fetch;
const originalConfirm = window.confirm;
let confirmCalls = 0;
test.beforeEach(() => { confirmCalls = 0; window.confirm = () => { confirmCalls += 1; return true; }; });
test.afterEach(() => { cleanup(); globalThis.fetch = originalFetch; window.confirm = originalConfirm; });
test.after(async () => { await vite.close(); });

const session = (user: unknown) => ({ user, loading: false, error: "", sessionWarning: false, login: async () => {}, register: async () => {}, logout: async () => {}, updateProfile: async () => {} });
const customer = { user_id: "c1", role_id: 3, first_name: "Ana", last_name: "Reyes", email: "ana@example.test", role: { role_name: "Customer" } };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const media = (media_id: number, url: string, is_primary = false) => ({ media_id, image_type: "JPG", file_size: 1, storage_path: url, is_primary, display_order: media_id, created_at: "", url });

const hotel = { hotel_id: 8, name: "Maison Valment", address: "12 Roxas Blvd, Manila", description: "A quiet bayside hotel.", contact_number: "+63 2 8123 4567", email: "stay@valment.test", status: "Active" };
const salt = { restaurant_id: 2, name: "Salt", address: "Ground Floor, Maison Valment, Manila", description: "Salt serves dinner.", contact_number: "+63 2 8000 1111", email: "salt@valment.test", status: "Active" };
const table = (table_id: number, table_number: string, capacity: number) => ({ table_id, restaurant_id: 2, table_number, capacity, grace_period_minutes: 15, status: "Available" });
const room = (room_id: number, room_number: string, room_type: string, capacity: number, price_per_night: number) =>
    ({ room_id, hotel_id: 8, room_number, room_type, capacity, grace_period_minutes: 15, price_per_night, status: "Available" });
const rooms = [room(51, "201", "Deluxe", 2, 3500), room(52, "202", "Suite", 4, 6000)];

const mockApi = ({ restaurantMedia = [] as unknown[] } = {}) => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/availability")) return json({ unavailableRoomIds: [], unavailableTableIds: [] });
        if (url.includes("/media/restaurant/2")) return json(restaurantMedia);
        if (url.includes("/media/room/51")) return json([media(7, "https://img.test/deluxe-2.jpg"), media(6, "https://img.test/deluxe-1.jpg", true)]);
        if (url.includes("/media/room/52")) return json([media(8, "https://img.test/suite.jpg", true)]);
        if (url.includes("/media/")) return json([]);
        if (url.includes("/amenities")) return json([]);
        if (url.includes("/tables")) return json([table(22, "3", 4), table(24, "2", 2)]);
        if (url.includes("/restaurants/2")) return json(salt);
        if (url.includes("/restaurants")) return json([salt]);
        if (url.includes("/rooms")) return json(rooms);
        if (url.includes("/hotels/8")) return json(hotel);
        return json([]);
    }) as typeof fetch;
};

const renderAt = (route: string, path: string, element: unknown) => render(createElement(MemoryRouter, { initialEntries: [route] },
    createElement(auth.AuthContext.Provider, { value: session(customer) },
        createElement(Routes, null, createElement(Route, { path, element })))));

const openTableModal = async (restaurantMedia: unknown[] = []) => {
    mockApi({ restaurantMedia });
    renderAt("/restaurants/2", "/restaurants/:restaurantId", createElement(RestaurantDetails));
    fireEvent.click(await screen.findByRole("button", { name: "Table 3, seats 4" }));
    return screen.findByRole("dialog", { name: "Reserve a table" });
};

const openRoomModal = async () => {
    mockApi();
    renderAt("/hotels/8", "/hotels/:hotelId", createElement(HotelDetails));
    fireEvent.click(await screen.findByRole("button", { name: "Room 201" }));
    return screen.findByRole("dialog", { name: "Book a room" });
};

const textOutsideSelects = (element: HTMLElement) => {
    const copy = element.cloneNode(true) as HTMLElement;
    copy.querySelectorAll("select").forEach((select) => select.remove());
    return copy.textContent ?? "";
};

const fieldError = (input: HTMLElement) => {
    assert.equal(input.getAttribute("aria-invalid"), "true");
    const id = input.getAttribute("aria-describedby");
    assert.ok(id, "invalid field points at its error");
    const message = document.getElementById(id)!;
    assert.ok(message.parentElement?.contains(input), "error sits with its field");
    return message.textContent;
};

test("H104: table modal has a sentence-case title, venue name and floor, and no dot-joined meta", async () => {
    const dialog = await openTableModal();
    assert.ok(within(dialog).getByRole("heading", { level: 2, name: "Reserve a table" }));
    assert.ok(within(dialog).getByText("Salt"));
    assert.ok(within(dialog).getByText("Ground Floor"));
    assert.doesNotMatch(textOutsideSelects(dialog), /·|Manila|Special Requests|Confirm Reservation/);
});

test("H104: table modal uses sentence-case labels and names the next step", async () => {
    const dialog = await openTableModal();
    for (const label of ["Table", "Date", "Start time", "End time", "Special requests (optional)"]) assert.ok(within(dialog).getByLabelText(label), label);
    assert.ok(within(dialog).getByRole("button", { name: "Continue to payment" }));
});

test("H104: table preview shows the table, its seats and the deposit charged", async () => {
    const dialog = await openTableModal();
    assert.ok(within(dialog).getByRole("heading", { level: 3, name: "Table 3" }));
    assert.ok(within(dialog).getByText("Seats 4"));
    assert.ok(within(dialog).getByText("Deposit ₱500"));
    fireEvent.change(within(dialog).getByLabelText("Table"), { target: { value: "24" } });
    assert.ok(within(dialog).getByText("Seats 2"));
});

test("H104: a past reservation date is reported under the date field", async () => {
    const dialog = await openTableModal();
    fireEvent.change(within(dialog).getByLabelText("Date"), { target: { value: "2020-01-01" } });
    fireEvent.change(within(dialog).getByLabelText("Start time"), { target: { value: "18:00" } });
    fireEvent.change(within(dialog).getByLabelText("End time"), { target: { value: "20:00" } });
    await waitFor(() => assert.equal((within(dialog).getByRole("button", { name: "Continue to payment" }) as HTMLButtonElement).disabled, false));
    fireEvent.submit(dialog.querySelector("form")!);
    assert.equal(fieldError(within(dialog).getByLabelText("Date")), "Reservation date cannot be in the past.");
    assert.equal(within(dialog).getByLabelText("End time").getAttribute("aria-invalid"), "false");
});

test("H104: close button keeps its name and closes the table modal", async () => {
    const dialog = await openTableModal();
    fireEvent.click(within(dialog).getByRole("button", { name: "Close reservation form" }));
    await waitFor(() => assert.ok(screen.queryByRole("dialog") === null));
});

test("H104: continuing shows the payment step with Back and Pay for the deposit, and Back keeps the form", async () => {
    const dialog = await openTableModal();
    fireEvent.change(within(dialog).getByLabelText("Date"), { target: { value: "2030-03-14" } });
    fireEvent.change(within(dialog).getByLabelText("Start time"), { target: { value: "18:00" } });
    fireEvent.change(within(dialog).getByLabelText("End time"), { target: { value: "20:00" } });
    fireEvent.change(within(dialog).getByLabelText("Special requests (optional)"), { target: { value: "Window seat" } });
    await waitFor(() => assert.equal((within(dialog).getByRole("button", { name: "Continue to payment" }) as HTMLButtonElement).disabled, false));
    fireEvent.click(within(dialog).getByRole("button", { name: "Continue to payment" }));
    const payment = await within(dialog).findByRole("region", { name: "Mock payment" });
    assert.ok(within(payment).getByRole("button", { name: "Pay ₱500" }));
    fireEvent.click(within(payment).getByRole("button", { name: "Back" }));
    assert.equal((within(dialog).getByLabelText("Special requests (optional)") as HTMLTextAreaElement).value, "Window seat");
});

test("H104: room modal has a sentence-case title, hotel name and street, labels and next step", async () => {
    const dialog = await openRoomModal();
    assert.ok(within(dialog).getByRole("heading", { level: 2, name: "Book a room" }));
    assert.ok(within(dialog).getByText("Maison Valment"));
    assert.ok(within(dialog).getByText("12 Roxas Blvd"));
    assert.doesNotMatch(textOutsideSelects(dialog), /·|Special Requests|Confirm Reservation/);
    for (const label of ["Room", "Check-in", "Check-out", "Special requests (optional)"]) assert.ok(within(dialog).getByLabelText(label), label);
    assert.ok(within(dialog).getByRole("button", { name: "Continue to payment" }));
});

test("H104: room preview shows type and number, guests and nightly rate from data", async () => {
    const dialog = await openRoomModal();
    assert.ok(within(dialog).getByRole("heading", { level: 3, name: "Deluxe, room 201" }));
    assert.ok(within(dialog).getByText("Up to 2 guests"));
    assert.ok(within(dialog).getByText("₱3,500 a night"));
});

test("H104: a past check-in is reported under the check-in field", async () => {
    const dialog = await openRoomModal();
    fireEvent.change(within(dialog).getByLabelText("Check-in"), { target: { value: "2020-01-01" } });
    fireEvent.change(within(dialog).getByLabelText("Check-out"), { target: { value: "2020-01-03" } });
    fireEvent.change(within(dialog).getByLabelText("Room"), { target: { value: "51" } });
    await waitFor(() => assert.equal((within(dialog).getByRole("button", { name: "Continue to payment" }) as HTMLButtonElement).disabled, false));
    fireEvent.submit(dialog.querySelector("form")!);
    assert.equal(fieldError(within(dialog).getByLabelText("Check-in")), "Check-in date cannot be in the past.");
});

test("H104: close button keeps its name and closes the room modal", async () => {
    const dialog = await openRoomModal();
    fireEvent.click(within(dialog).getByRole("button", { name: "Close booking form" }));
    await waitFor(() => assert.ok(screen.queryByRole("dialog") === null));
});

test("H104: payment step shows the amount, a plain mock note, card labels, Back and Pay", () => {
    let back = 0;
    render(createElement(MockPaymentStep, { amount: 3500, value: { cardholderName: "", cardNumber: "", expiry: "", cvc: "" }, error: "", onChange: () => undefined, onPay: async () => undefined, onBack: () => { back += 1; } }));
    const step = screen.getByRole("region", { name: "Mock payment" });
    assert.ok(within(step).getByText("₱3,500"));
    assert.ok(within(step).getByText("Mock payment: no real charge."));
    assert.doesNotMatch(step.textContent ?? "", /·/);
    for (const label of ["Cardholder name", "Card number", "Expiry (MM/YY)", "CVC"]) assert.ok(within(step).getByLabelText(label), label);
    assert.ok(within(step).getByRole("button", { name: "Pay ₱3,500" }));
    fireEvent.click(within(step).getByRole("button", { name: "Back" }));
    assert.equal(back, 1);
});

const twoPhotos = [media(1, "https://img.test/b.jpg"), media(2, "https://img.test/a.jpg", true)];

test("H104 photos: the table preview opens the lightbox with every restaurant photo, starting at the one shown", async () => {
    const dialog = await openTableModal(twoPhotos);
    const preview = within(dialog).getByRole("button", { name: "View photos of Salt" });
    assert.ok(within(preview).getByText("1 / 2"));
    const shown = within(preview).getByRole("img", { hidden: true }).getAttribute("src");
    fireEvent.click(preview);
    const viewer = await screen.findByRole("dialog", { name: /Image viewer/ });
    assert.ok(within(viewer).getByText("1 of 2"));
    assert.equal(within(viewer).getByRole("img").getAttribute("src"), shown);
});

test("H104 photos: Esc closes only the lightbox, keeps typed values and returns focus to the preview", async () => {
    const dialog = await openTableModal(twoPhotos);
    fireEvent.change(within(dialog).getByLabelText("Special requests (optional)"), { target: { value: "Window seat" } });
    const preview = within(dialog).getByRole("button", { name: "View photos of Salt" });
    fireEvent.click(preview);
    const viewer = await screen.findByRole("dialog", { name: /Image viewer/ });
    fireEvent.keyDown(viewer, { key: "Escape" });
    await waitFor(() => assert.ok(screen.queryByRole("dialog", { name: /Image viewer/ }) === null));
    assert.ok(screen.getByRole("dialog", { name: "Reserve a table" }));
    assert.equal((within(dialog).getByLabelText("Special requests (optional)") as HTMLTextAreaElement).value, "Window seat");
    assert.ok(document.activeElement === preview, "focus returns to the preview");
    assert.equal(confirmCalls, 0);
});

test("H104 photos: no restaurant photo means a fallback and no preview button", async () => {
    const dialog = await openTableModal([]);
    assert.ok(within(dialog).queryByRole("button", { name: /View photos/ }) === null);
});

test("H104 photos: the room preview follows the room chosen in the modal", async () => {
    const dialog = await openRoomModal();
    const deluxe = within(dialog).getByRole("button", { name: "View photos of Deluxe, room 201" });
    assert.ok(within(deluxe).getByText("1 / 2"));
    fireEvent.click(deluxe);
    const viewer = await screen.findByRole("dialog", { name: /Image viewer/ });
    assert.ok(within(viewer).getByText("1 of 2"));
    assert.equal(within(viewer).getByRole("img").getAttribute("src"), "https://img.test/deluxe-1.jpg");
    fireEvent.keyDown(viewer, { key: "Escape" });
    fireEvent.change(within(dialog).getByLabelText("Room"), { target: { value: "52" } });
    const suite = await within(dialog).findByRole("button", { name: "View photos of Suite, room 202" });
    assert.equal(within(suite).getByRole("img", { hidden: true }).getAttribute("src"), "https://img.test/suite.jpg");
    assert.ok(within(suite).queryByText(/\d \/ \d/) === null);
});
