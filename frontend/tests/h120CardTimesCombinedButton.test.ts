import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { rtl, vite } from "./helpers/dom.ts";

const { render, screen, waitFor, cleanup } = rtl;
const auth = await vite.ssrLoadModule("/src/auth.tsx");
const { BookingDetails, StayDateTime } = await vite.ssrLoadModule("/src/components/BookingDateBlock.tsx");
const { Reservations } = await vite.ssrLoadModule("/src/components/StaffReservationsPage.tsx");

const originalFetch = globalThis.fetch;
test.afterEach(() => { cleanup(); globalThis.fetch = originalFetch; });
test.after(async () => { await vite.close(); });

test("H120 card stay value: the time is its own line under the date and the value wraps, never clips", async () => {
    render(createElement(BookingDetails, { items: [
        ["Check-in", createElement(StayDateTime, { date: "2026-12-16", time: "14:00:00" })],
        ["Check-out", createElement(StayDateTime, { date: "2026-12-18", time: null })],
    ] }));
    const [checkIn, checkOut] = [...document.querySelectorAll("dd")] as HTMLElement[];
    assert.equal(checkIn.querySelector(".booking-detail-time")?.textContent, "2:00 PM");
    assert.match(checkIn.firstChild?.textContent ?? "", /16 Dec 2026$/);
    assert.equal(checkOut.querySelector(".booking-detail-time"), null, "legacy rows show the date only");
    const css = await readFile(new URL("../src/customer-theme.css", import.meta.url), "utf8");
    const rules = css.split(/\r?\n/).filter((line) => line.startsWith(".booking-details dd"));
    assert.ok(rules.some((line) => /\.booking-detail-time \{[^}]*display: block/.test(line)));
    assert.ok(rules.every((line) => !/nowrap|overflow:\s*hidden|text-overflow/.test(line)));
});

test("H123 Plan a combined stay: hidden for Admin, still shown for Staff", async () => {
    globalThis.fetch = (async () => new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } })) as typeof fetch;
    for (const [roleName, shown] of [["Admin", false], ["Staff", true]] as const) {
        const session = { user: { user_id: "u1", role_id: 1, first_name: "A", last_name: "B", email: "a@example.test", role: { role_name: roleName } }, loading: false, error: "", sessionWarning: false, login: async () => {}, register: async () => {}, logout: async () => {}, updateProfile: async () => {} };
        render(createElement(MemoryRouter, null, createElement(auth.AuthContext.Provider, { value: session }, createElement(Reservations))));
        await waitFor(() => assert.ok(screen.getByRole("heading", { level: 1 })));
        assert.equal(Boolean(screen.queryByRole("button", { name: "Plan a combined stay" })), shown, roleName);
        cleanup();
    }
});
