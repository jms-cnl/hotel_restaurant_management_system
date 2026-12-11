import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createElement, useState } from "react";
import { rtl, vite } from "./helpers/dom.ts";

const { render, screen, cleanup, fireEvent } = rtl;
const calendar = await vite.ssrLoadModule("/src/components/AvailabilityCalendar.tsx");
const wizard = await vite.ssrLoadModule("/src/combinedWizardSteps.ts");
const { SENIOR_PWD_CHECKBOX_LABEL } = await vite.ssrLoadModule("/src/mockPayment.ts");

const originalFetch = globalThis.fetch;
test.afterEach(() => {
    cleanup();
    globalThis.fetch = originalFetch;
    calendar.invalidateRoomCalendar();
    document.head.querySelectorAll("style[data-h118]").forEach((node) => node.remove());
});
test.after(async () => { await vite.close(); });

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
const hotel = { hotel_id: 8, name: "Maison Valment", address: "12 Roxas Blvd, Manila", description: "", contact_number: "", email: "", status: "Active" };
const room = { room_id: 51, hotel_id: 8, room_number: "201", room_type: "Deluxe", capacity: 2, grace_period_minutes: 15, price_per_night: 2499, status: "Available", hotel };

const RoomStep = () => {
    const [form, setForm] = useState({ roomId: "", checkIn: "", checkOut: "", tableId: "", date: "", startTime: "", endTime: "" });
    const [seniorPwd, setSeniorPwd] = useState(false);
    const step = wizard.createCombinedWizardSteps();
    return step.render({ form, rooms: [room], tables: [], seniorPwd, setSeniorPwd, update: (field: string, value: string) => setForm((current) => ({ ...current, [field]: value })) });
};

/** The room step's direct grid children, named by what they hold. */
const gridOrder = () => {
    const fields = document.querySelector(".combined-wizard-fields") as HTMLElement;
    return [...fields.children].map((child) => {
        if (child.classList.contains("availability-calendar")) return "calendar";
        if (child.classList.contains("availability-calendar-empty")) return "calendar-empty";
        if (child.classList.contains("senior-pwd-option")) return "senior";
        return child.firstChild?.textContent ?? "";
    });
};

test("H118 room step: Room, Check-in, Check-out, then the calendar empty note, then Senior/PWD", () => {
    render(createElement(RoomStep));
    assert.deepEqual(gridOrder(), ["Room", "Check-in", "Check-out", "calendar-empty", "senior"]);
    assert.ok(screen.getByText("Select a room to see its availability calendar."));
});

test("H118 room step: once a room is chosen the calendar sits after Check-out and before Senior/PWD, in tab order too", async () => {
    globalThis.fetch = (async () => json({ bookedDates: [] })) as typeof fetch;
    render(createElement(RoomStep));
    fireEvent.change(screen.getByLabelText("Room"), { target: { value: "51" } });
    await screen.findByRole("button", { name: "Next month" });
    assert.deepEqual(gridOrder(), ["Room", "Check-in", "Check-out", "calendar", "senior"]);
    const checkOut = screen.getByLabelText("Check-out");
    const previousMonth = screen.getByRole("button", { name: "Previous month" });
    const senior = screen.getByRole("checkbox", { name: SENIOR_PWD_CHECKBOX_LABEL });
    assert.ok(checkOut.compareDocumentPosition(previousMonth) & Node.DOCUMENT_POSITION_FOLLOWING, "calendar follows Check-out");
    assert.ok(previousMonth.compareDocumentPosition(senior) & Node.DOCUMENT_POSITION_FOLLOWING, "Senior/PWD follows the calendar");
});

const css = await readFile(new URL("../src/customer-theme.css", import.meta.url), "utf8");
const rule = (selector: string) => {
    const line = css.split("\n").find((entry) => entry.startsWith(`${selector} {`));
    assert.ok(line, `${selector} rule exists`);
    return line!;
};

test("H118 CSS: the wizard grid does not stretch its fields and the calendar spans the full row at a capped width", () => {
    assert.match(rule(".combined-wizard-fields"), /display:\s*grid;[^}]*align-items:\s*start/);
    const calendarRule = rule(".combined-wizard-fields > :is(.availability-calendar, .availability-calendar-empty)");
    assert.match(calendarRule, /grid-column:\s*1 \/ -1/);
    assert.match(calendarRule, /max-width:\s*32rem/, "capped in rem so day cells keep their size at xlarge text");
    assert.doesNotMatch(calendarRule, /\d+px/, "no px sizes in the calendar row rule");
});

test("H118 DOM: with the stylesheet applied, the calendar and its empty note take the full row and fields align to the start", async () => {
    const style = document.createElement("style");
    style.dataset.h118 = "";
    style.textContent = [rule(".combined-wizard-fields"), rule(".combined-wizard-fields > :is(.availability-calendar, .availability-calendar-empty)")].join("\n");
    document.head.append(style);
    globalThis.fetch = (async () => json({ bookedDates: [] })) as typeof fetch;
    render(createElement(RoomStep));
    const fields = document.querySelector(".combined-wizard-fields") as HTMLElement;
    assert.equal(getComputedStyle(fields).alignItems, "start");
    const empty = fields.querySelector(".availability-calendar-empty") as HTMLElement;
    assert.equal(getComputedStyle(empty).gridColumn, "1 / -1");
    fireEvent.change(screen.getByLabelText("Room"), { target: { value: "51" } });
    await screen.findByRole("button", { name: "Next month" });
    const month = fields.querySelector(".availability-calendar") as HTMLElement;
    assert.equal(getComputedStyle(month).gridColumn, "1 / -1");
    for (const label of ["Room", "Check-in", "Check-out"]) {
        const field = screen.getByLabelText(label).closest("label") as HTMLElement;
        assert.notEqual(getComputedStyle(field).gridColumn, "1 / -1", `${label} stays in its own column`);
    }
});
