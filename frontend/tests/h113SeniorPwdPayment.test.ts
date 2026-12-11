import assert from "node:assert/strict";
import test from "node:test";
import { createElement, useState } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { rtl, vite } from "./helpers/dom.ts";
import { manilaDate } from "../../tests/helpers/dates.mjs";

const { render, screen, within, waitFor, cleanup, fireEvent } = rtl;
const auth = await vite.ssrLoadModule("/src/auth.tsx");
const api = await vite.ssrLoadModule("/src/api.ts");
const payment = await vite.ssrLoadModule("/src/mockPayment.ts");
const amounts = await vite.ssrLoadModule("/src/components/BookingAmounts.tsx");
const { MockPaymentStep } = await vite.ssrLoadModule("/src/components/MockPaymentStep.tsx");
const { HotelDetails } = await vite.ssrLoadModule("/src/components/HotelDetails.tsx");
const { ReservationCreateForm } = await vite.ssrLoadModule("/src/components/ReservationCreateForm.tsx");
const { CombinedStayWizard, buildCombinedWizardBookingPayload } = await vite.ssrLoadModule("/src/components/CombinedStayWizard.tsx");
const { CustomerReservations } = await vite.ssrLoadModule("/src/components/CustomerReservations.tsx");
const { Reservations } = await vite.ssrLoadModule("/src/components/StaffReservationsPage.tsx");
const customerData = await vite.ssrLoadModule("/src/customerData.ts");
const wizard = await vite.ssrLoadModule("/src/combinedWizardSteps.ts");

const originalFetch = globalThis.fetch;
test.beforeEach(() => { api.setCsrfToken("token"); });
test.afterEach(() => { cleanup(); globalThis.fetch = originalFetch; api.clearCsrfToken(); });
test.after(async () => { await vite.close(); });

const CHECKBOX = "Senior Citizen / PWD (20% off the room total; valid ID required at check-in)";
const NOTICE = (down: string, balance: string) => `Down payment notice: You are paying a 50% down payment of ${down} today. The remaining balance of ${balance} is due at check-in. If the booking is cancelled or rejected, the down payment is refunded.`;
const SENIOR_NOTICE = "Senior Citizen / PWD discount applied. Please present a valid Senior Citizen or PWD ID at check-in, or the discount will be removed and the full rate charged.";
const CHECK_IN = manilaDate(40);
const CHECK_OUT = manilaDate(43); // 3 nights
const emptyCard = { cardholderName: "", cardNumber: "", expiry: "", cvc: "" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const person = (role_name: string) => ({ user_id: "u1", role_id: 1, first_name: "Ana", last_name: "Reyes", email: "ana@example.test", role: { role_name } });
const session = (user: unknown) => ({ user, loading: false, error: "", sessionWarning: false, login: async () => {}, register: async () => {}, logout: async () => {}, updateProfile: async () => {} });
const withSession = (roleName: string, element: unknown) => createElement(MemoryRouter, null, createElement(auth.AuthContext.Provider, { value: session(person(roleName)) }, element));
const lines = (step: HTMLElement) => [...step.querySelectorAll(".mock-payment-breakdown > div")].map((row) => [row.querySelector("dt")?.textContent, row.querySelector("dd")?.textContent]);

test("H113 roomPricing gives the same numbers as the backend examples", () => {
    assert.deepEqual(payment.roomPricing(CHECK_IN, CHECK_OUT, 2499, true), { subtotal: 7497, discount: 1499.4, total: 5997.6, downPayment: 2998.8, balance: 2998.8 });
    assert.deepEqual(payment.roomPricing(CHECK_IN, CHECK_OUT, 2499, false), { subtotal: 7497, discount: 0, total: 7497, downPayment: 3748.5, balance: 3748.5 });
    // Odd centavos: 1 night x 1,999.99 (same as tests/h113-booking-amounts.test.mjs).
    assert.deepEqual(payment.roomPricing(CHECK_IN, manilaDate(41), 1999.99, true), { subtotal: 1999.99, discount: 400, total: 1599.99, downPayment: 800, balance: 799.99 });
    assert.deepEqual(payment.roomPricing(CHECK_IN, manilaDate(41), 1999.99, false), { subtotal: 1999.99, discount: 0, total: 1999.99, downPayment: 1000, balance: 999.99 });
    assert.equal(payment.round2(2998.805), 2998.81);
    assert.equal(payment.TABLE_DEPOSIT, 500);
    assert.equal(payment.tableBookingAmount(), payment.TABLE_DEPOSIT);
    assert.equal(payment.combinedPaymentBreakdown(CHECK_IN, CHECK_OUT, 2499, true).dueNow, 3498.8, "room down payment + table deposit");
    assert.equal(payment.formatPeso(2998.8), "₱2,998.80");
});

const renderStep = (breakdown: unknown) => {
    render(createElement(MockPaymentStep, { breakdown, value: emptyCard, error: "", onChange: () => undefined, onPay: async () => undefined, onBack: () => undefined }));
    return screen.getByRole("region", { name: "Mock payment" });
};

test("H113 hotel payment lists room total, total, 50% down payment and balance; no discount line unless ticked", () => {
    const step = renderStep(payment.hotelPaymentBreakdown(CHECK_IN, CHECK_OUT, 2499, false));
    assert.deepEqual(lines(step), [["Room total", "₱7,497.00"], ["Total", "₱7,497.00"], ["Down payment due now (50%)", "₱3,748.50"], ["Balance due at check-in", "₱3,748.50"]]);
    assert.ok(within(step).getByRole("button", { name: "Pay ₱3,748.50" }));
    const note = within(step).getByRole("note");
    assert.deepEqual([...note.querySelectorAll("p")].map((p) => p.textContent), [NOTICE("₱3,748.50", "₱3,748.50")]);
    assert.doesNotMatch(step.textContent ?? "", /Senior Citizen \/ PWD discount applied/);
});

test("H113 Senior/PWD hotel payment shows the discount as a minus line and the extra ID line", () => {
    const step = renderStep(payment.hotelPaymentBreakdown(CHECK_IN, CHECK_OUT, 2499, true));
    assert.deepEqual(lines(step), [["Room total", "₱7,497.00"], ["Senior/PWD discount", "−₱1,499.40"], ["Total", "₱5,997.60"], ["Down payment due now (50%)", "₱2,998.80"], ["Balance due at check-in", "₱2,998.80"]]);
    assert.ok(within(step).getByRole("button", { name: "Pay ₱2,998.80" }));
    const note = within(step).getByRole("note");
    assert.deepEqual([...note.querySelectorAll("p")].map((p) => p.textContent), [NOTICE("₱2,998.80", "₱2,998.80"), SENIOR_NOTICE]);
    const actions = note.nextElementSibling as HTMLElement;
    assert.ok(actions.classList.contains("booking-actions"), "the notice sits directly above the Pay button");
    assert.ok(within(actions).getByRole("button", { name: "Pay ₱2,998.80" }));
});

test("H113 combined payment adds the table deposit and pays down payment + deposit now", () => {
    const step = renderStep(payment.combinedPaymentBreakdown(CHECK_IN, CHECK_OUT, 2499, true));
    assert.deepEqual(lines(step), [["Room total", "₱7,497.00"], ["Senior/PWD discount", "−₱1,499.40"], ["Total", "₱5,997.60"], ["Table deposit", "₱500.00"], ["Down payment due now (50%)", "₱2,998.80"], ["Balance due at check-in", "₱2,998.80"]]);
    assert.ok(within(step).getByRole("button", { name: "Pay ₱3,498.80" }));
    assert.equal(within(step).getByRole("note").querySelector("p")?.textContent, NOTICE("₱2,998.80", "₱2,998.80"));
});

test("H113 restaurant-only payment keeps the deposit wording and shows no down payment notice", () => {
    const step = renderStep(payment.restaurantPaymentBreakdown());
    assert.equal(within(step).queryByRole("note"), null);
    assert.equal(step.querySelector(".mock-payment-breakdown"), null);
    assert.match(step.querySelector(".mock-payment-amount")?.textContent ?? "", /Amount due₱500/);
    assert.ok(within(step).getByRole("button", { name: "Pay ₱500" }));
    assert.deepEqual(payment.downPaymentNotice(payment.restaurantPaymentBreakdown()), []);
});

// Customer hotel booking form
const hotel = { hotel_id: 8, name: "Maison Valment", address: "12 Roxas Blvd, Manila", description: "", contact_number: "", email: "", status: "Active" };
const rooms = [{ room_id: 51, hotel_id: 8, room_number: "201", room_type: "Deluxe", capacity: 2, grace_period_minutes: 15, price_per_night: 2499, status: "Available", hotel }];
const tables = [{ table_id: 22, restaurant_id: 2, table_number: "3", capacity: 4, grace_period_minutes: 15, status: "Available", restaurant: { restaurant_id: 2, name: "Salt", status: "Active" } }];

test("H113 customer hotel booking: checkbox, Senior/PWD breakdown, and senior_pwd_discount sent with the payment", async () => {
    const posts: Array<Record<string, unknown>> = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        if (init.method === "POST" && url.includes("/reservations")) {
            const body = JSON.parse(String(init.body));
            posts.push(body);
            return json({ ...body, reservation_id: 9, senior_pwd_discount: true, total_amount: 5997.6, amount_paid: 2998.8, balance_due: 2998.8 }, 201);
        }
        if (url.includes("/availability")) return json({ unavailableRoomIds: [], unavailableTableIds: [], bookedDates: [] });
        if (url.includes("/rooms")) return json(rooms);
        if (url.includes("/hotels/8")) return json(hotel);
        return json([]);
    }) as typeof fetch;
    render(createElement(MemoryRouter, { initialEntries: ["/hotels/8"] }, createElement(auth.AuthContext.Provider, { value: session(person("Customer")) },
        createElement(Routes, null, createElement(Route, { path: "/hotels/:hotelId", element: createElement(HotelDetails) })))));
    fireEvent.click(await screen.findByRole("button", { name: "Room 201" }));
    const dialog = await screen.findByRole("dialog", { name: "Book a room" });
    const checkbox = within(dialog).getByRole("checkbox", { name: CHECKBOX }) as HTMLInputElement;
    assert.equal(checkbox.checked, false);
    fireEvent.click(checkbox);
    fireEvent.change(within(dialog).getByLabelText("Check-in"), { target: { value: CHECK_IN } });
    fireEvent.change(within(dialog).getByLabelText("Check-out"), { target: { value: CHECK_OUT } });
    const next = within(dialog).getByRole("button", { name: "Continue to payment" }) as HTMLButtonElement;
    await waitFor(() => assert.equal(next.disabled, false));
    fireEvent.click(next);
    const step = await within(dialog).findByRole("region", { name: "Mock payment" });
    assert.deepEqual(lines(step).map(([label]) => label), ["Room total", "Senior/PWD discount", "Total", "Down payment due now (50%)", "Balance due at check-in"]);
    assert.ok(within(step).getByText(SENIOR_NOTICE));
    fireEvent.change(within(step).getByLabelText("Cardholder name"), { target: { value: "Ana Reyes" } });
    fireEvent.change(within(step).getByLabelText("Card number"), { target: { value: "4242424242424242" } });
    fireEvent.change(within(step).getByLabelText("Expiry (MM/YY)"), { target: { value: "12/39" } });
    fireEvent.change(within(step).getByLabelText("CVC"), { target: { value: "123" } });
    fireEvent.click(within(step).getByRole("button", { name: "Pay ₱2,998.80" }));
    await waitFor(() => assert.equal(posts.length, 1), { timeout: 4000 });
    assert.equal(posts[0].senior_pwd_discount, true);
    assert.equal(posts[0].total_amount, undefined, "amounts are never sent");
    const done = await screen.findByRole("dialog", { name: "Booking requested" });
    assert.match(done.textContent ?? "", /Total ₱5,997\.60, paid ₱2,998\.80, balance due at check-in ₱2,998\.80\./, "after payment: Total, Paid, Balance");
});

test("H113 combined wizard room step has the checkbox; the payload carries it on the room only when ticked", () => {
    const Wizard = () => {
        const [form, setForm] = useState({ roomId: "51", checkIn: CHECK_IN, checkOut: CHECK_OUT, tableId: "", date: "", startTime: "", endTime: "" });
        const [seniorPwd, setSeniorPwd] = useState(false);
        return createElement("div", null, wizard.createCombinedWizardSteps().render({ form, rooms, tables: [], update: (field: string, value: string) => setForm((current) => ({ ...current, [field]: value })), seniorPwd, setSeniorPwd }),
            createElement("output", null, String(seniorPwd)));
    };
    globalThis.fetch = (async () => json({ bookedDates: [] })) as typeof fetch;
    render(createElement(Wizard));
    const checkbox = screen.getByRole("checkbox", { name: CHECKBOX }) as HTMLInputElement;
    fireEvent.click(checkbox);
    assert.equal(checkbox.checked, true);
    const base = { roomId: 51, checkIn: CHECK_IN, checkOut: CHECK_OUT, tableId: 22, date: CHECK_IN, startTime: "18:00", endTime: "19:00" };
    assert.equal(customerData.buildCombinedBookingPayload({ ...base, seniorPwd: true }).hotel_reservation.senior_pwd_discount, true);
    assert.equal("senior_pwd_discount" in customerData.buildCombinedBookingPayload(base).hotel_reservation, false);
    assert.equal("senior_pwd_discount" in customerData.buildCombinedBookingPayload({ ...base, seniorPwd: true }).restaurant_reservation, false);
});

test("H113 Staff/Admin create forms: checkbox on hotel (not restaurant) and on the combined wizard room step", async () => {
    const Form = ({ initialType }: { initialType: string }) => {
        const [type, setType] = useState(initialType);
        const [form, setForm] = useState<Record<string, string>>({});
        return createElement(ReservationCreateForm, { user: person("Admin"), type, setType, form, setForm, rooms, tables, bookingBounds: { today: manilaDate(0), currentTime: "08:00" }, submit: () => undefined });
    };
    render(createElement(Form, { initialType: "HOTEL" }));
    assert.ok(screen.getByRole("checkbox", { name: CHECKBOX }));
    cleanup();
    render(createElement(Form, { initialType: "RESTAURANT" }));
    assert.equal(screen.queryByRole("checkbox", { name: CHECKBOX }), null);
    cleanup();
    globalThis.fetch = (async (input: RequestInfo | URL) => json(String(input).includes("/rooms") ? rooms : String(input).includes("/tables") ? tables : { unavailableRoomIds: [], unavailableTableIds: [] })) as typeof fetch;
    render(withSession("Admin", createElement(CombinedStayWizard, { user: person("Admin"), onCreated: () => undefined })));
    assert.ok(await screen.findByRole("checkbox", { name: CHECKBOX }));
    const payload = buildCombinedWizardBookingPayload({ room_id: "51", check_in_date: CHECK_IN, check_out_date: CHECK_OUT, table_id: "22", reservation_date: CHECK_IN, start_time: "18:00", end_time: "19:00" }, "guest-1", true);
    assert.equal(payload.hotel_reservation.senior_pwd_discount, true);
    assert.equal(payload.user_id, "guest-1");
});

test("H113 Admin walk-in hotel booking sends senior_pwd_discount as a boolean, never the text value", async () => {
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
    fireEvent.click(within(form).getByRole("checkbox", { name: CHECKBOX }));
    fireEvent.submit(form);
    await waitFor(() => assert.equal(posts.length, 1));
    assert.equal(posts[0].senior_pwd_discount, true);
    assert.equal(posts[0].reservation_type, "HOTEL");
});

// Details and badges
const stored = { reservation_id: 5, user_id: "u1", reservation_type: "HOTEL", room_id: 51, check_in_date: CHECK_IN, check_out_date: CHECK_OUT, status: "Pending", payment_status: "paid", payment_reference: "MOCK-AB12CD34",
    room: rooms[0], senior_pwd_discount: true, subtotal_amount: "7497.00", discount_amount: "1499.40", total_amount: "5997.60", amount_paid: "2998.80", balance_due: "2998.80", user: person("Customer") };
const legacy = { ...stored, reservation_id: 6, senior_pwd_discount: false, subtotal_amount: null, discount_amount: 0, total_amount: null, amount_paid: null, balance_due: null };

test("H113 amount lines: Total, Paid, Balance for stored rows; nothing for legacy or restaurant-only rows; combined rows are summed", () => {
    assert.deepEqual(amounts.bookingAmountItems([stored]), [["Total", "₱5,997.60"], ["Paid", "₱2,998.80"], ["Balance due at check-in", "₱2,998.80"]]);
    assert.deepEqual(amounts.bookingAmountItems([legacy]), []);
    const table = { reservation_type: "RESTAURANT", total_amount: 500, amount_paid: 500, balance_due: 0, senior_pwd_discount: false };
    assert.deepEqual(amounts.bookingAmountItems([table]), [], "restaurant deposit wording unchanged");
    assert.deepEqual(amounts.bookingAmountItems([stored, table]), [["Total", "₱6,497.60"], ["Paid", "₱3,498.80"], ["Balance due at check-in", "₱2,998.80"]]);
    assert.equal(amounts.paidConfirmationBody([legacy]), "Payment successful. Booking pending approval.");
});

test("H113 Customer My Reservations shows Total, Paid, Balance and 'Senior/PWD discount applied'; legacy rows look as before", async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => json(String(input).includes("/reservations") ? [stored, legacy] : [])) as typeof fetch;
    render(withSession("Customer", createElement(CustomerReservations)));
    const [storedCard, legacyCard] = await waitFor(() => { const cards = [...document.querySelectorAll(".reservation-card")] as HTMLElement[]; assert.equal(cards.length, 2); return cards.sort((a, b) => a.textContent!.includes("#5") ? -1 : b.textContent!.includes("#5") ? 1 : 0); });
    for (const [label, value] of [["Total", "₱5,997.60"], ["Paid", "₱2,998.80"], ["Balance due at check-in", "₱2,998.80"]]) {
        const term = within(storedCard).getByText(label, { selector: "dt" });
        assert.equal(term.nextElementSibling?.textContent, value);
    }
    assert.ok(within(storedCard).getByText("Senior/PWD discount applied"));
    assert.equal(within(storedCard).queryByText("Senior/PWD discount: check ID at check-in"), null);
    assert.equal(within(legacyCard).queryByText("Total", { selector: "dt" }), null);
    assert.equal(within(legacyCard).queryByText(/Senior\/PWD/), null);
    assert.deepEqual([...legacyCard.querySelectorAll("dt")].map((term) => term.textContent), ["Check-in", "Check-out", "Room"]);
});

test("H113 Staff and Admin see the amounts and the 'check ID at check-in' badge; legacy rows unchanged", async () => {
    for (const roleName of ["Staff", "Admin"]) {
        globalThis.fetch = (async (input: RequestInfo | URL) => json(String(input).includes("/reservations") ? [stored, legacy] : [])) as typeof fetch;
        render(withSession(roleName, createElement(Reservations)));
        await screen.findByText("Senior/PWD discount: check ID at check-in");
        const cards = [...document.querySelectorAll(".reservation-card")] as HTMLElement[];
        const storedCard = cards.find((card) => within(card).queryByText("Senior/PWD discount: check ID at check-in"))!;
        const legacyCard = cards.find((card) => card !== storedCard)!;
        assert.equal(within(storedCard).getByText("Balance due at check-in", { selector: "dt" }).nextElementSibling?.textContent, "₱2,998.80");
        assert.equal(within(legacyCard).queryByText("Total", { selector: "dt" }), null);
        assert.equal(within(legacyCard).queryByText(/Senior\/PWD/), null);
        cleanup();
    }
});

test("H113 Staff reservation details panel lists Total, Paid, Balance and the badge", async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => json(String(input).includes("/reservations") && !String(input).includes("/history") ? [stored] : [])) as typeof fetch;
    render(withSession("Staff", createElement(Reservations, { initialView: "table" })));
    fireEvent.click(await screen.findByRole("button", { name: "View" }));
    const panel = (await screen.findByRole("heading", { name: "Reservation #5" })).closest("section") as HTMLElement;
    assert.match(panel.textContent ?? "", /Total: ₱5,997\.60/);
    assert.match(panel.textContent ?? "", /Paid: ₱2,998\.80/);
    assert.match(panel.textContent ?? "", /Balance due at check-in: ₱2,998\.80/);
    assert.ok(within(panel).getByText("Senior/PWD discount: check ID at check-in"));
});
