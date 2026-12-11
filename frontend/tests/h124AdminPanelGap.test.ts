import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createElement } from "react";
import { rtl, vite } from "./helpers/dom.ts";

const { render, cleanup } = rtl;
const { BookingDetails, DiningDateTime } = await vite.ssrLoadModule("/src/components/BookingDateBlock.tsx");
const bookingTime = await vite.ssrLoadModule("/src/bookingTime.ts");
test.afterEach(() => { cleanup(); document.head.querySelectorAll("style[data-h124]").forEach((node) => node.remove()); });
test.after(async () => { await vite.close(); });

const css = (await readFile(new URL("../src/admin-theme.css", import.meta.url), "utf8")).replace(/\r\n/g, "\n");
const rule = (selector: string) => css.split("\n").find((line) => line.startsWith(`${selector} {`));

test("H124 stacked Admin panels are spaced like the stat tiles row above them", () => {
    const tiles = rule(".admin-app .admin-crud-page > .stat-tiles");
    const panels = rule(".admin-app .admin-crud-page > .admin-crud-panel + .admin-crud-panel");
    assert.ok(tiles && panels);
    const gap = (line: string) => /margin-(?:bottom|top):\s*([^;]+);/.exec(line)?.[1];
    assert.equal(gap(panels!), gap(tiles!));
    const style = document.createElement("style");
    style.dataset.h124 = "";
    style.textContent = `${tiles}\n${panels}`;
    document.head.append(style);
    const { container } = render(createElement("main", { className: "admin-app" }, createElement("div", { className: "admin-crud-page" },
        createElement("div", { className: "stat-tiles" }), createElement("div", { className: "admin-crud-panel" }), createElement("div", { className: "admin-crud-panel" }))));
    const [users, assignments] = [...container.querySelectorAll(".admin-crud-panel")] as HTMLElement[];
    assert.equal(getComputedStyle(users).marginTop, "0px");
    assert.equal(getComputedStyle(assignments).marginTop, gap(tiles!));
});

test("H124 dining value: formatted date with the 12-hour time range on its own small line", () => {
    assert.equal(bookingTime.formatClockRange("17:00:00", "19:00"), "5:00 PM – 7:00 PM");
    assert.equal(bookingTime.formatClockRange(null, "19:00"), null);
    render(createElement(BookingDetails, { items: [["Dining", createElement(DiningDateTime, { date: "2026-12-16", startTime: "17:00:00", endTime: "19:00:00" })]] }));
    const value = document.querySelector("dd") as HTMLElement;
    assert.equal(value.firstChild?.textContent, "Wed, 16 Dec 2026");
    assert.equal(value.querySelector(".booking-detail-time")?.textContent, "5:00 PM – 7:00 PM");
    assert.doesNotMatch(value.textContent ?? "", /2026-12-16|17:00/);
});
