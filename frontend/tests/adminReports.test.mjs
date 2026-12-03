import assert from "node:assert/strict";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import { createServer } from "vite";

const vite = await createServer({ configFile: false, root: path.resolve(import.meta.dirname, ".."), optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false }, appType: "custom" });
const { AdminReportsView } = await vite.ssrLoadModule("/src/components/BookingDisplayPages.tsx");
test.after(async () => { await vite.close(); });

const reservation = {
    reservation_id: 14,
    reservation_type: "HOTEL",
    status: "Confirmed",
    check_in_date: "2026-12-10",
    check_out_date: "2026-12-12",
    room: { room_number: "101", room_type: "Standard" },
    user: { user_id: "private-user-id", first_name: "Private", email: "private@example.test", phone_number: "09171234567" },
};

test("Admin reservation report renders summary cards and a privacy-filtered table", () => {
    const markup = renderToStaticMarkup(createElement(AdminReportsView, {
        report: "reservations",
        data: { summary: { totalReservations: 1, hotelReservations: 1, restaurantReservations: 0, combinedChildReservations: 0, statusBreakdown: { Confirmed: 1 } }, reservations: [reservation] },
    }));
    assert.match(markup, /Reservation summary/);
    assert.match(markup, /Total reservations/);
    assert.match(markup, /Hotel reservations/);
    assert.match(markup, /<table/);
    assert.match(markup, /Room 101/);
    assert.match(markup, /2026-12-10/);
    for (const privateValue of ["private-user-id", "private@example.test", "09171234567", "Private"]) assert.doesNotMatch(markup, new RegExp(privateValue));
});

test("Admin table report renders reservation totals, status summary and table details", () => {
    const markup = renderToStaticMarkup(createElement(AdminReportsView, {
        report: "tables",
        data: { summary: { totalTableReservations: 1, statusBreakdown: { Pending: 1 } }, reservations: [{ reservation_type: "RESTAURANT", status: "Pending", reservation_date: "2026-12-11", start_time: "18:00", end_time: "20:00", restaurant_table: { table_number: "3", restaurant: { name: "Pirate Cove" } } }] },
    }));
    assert.match(markup, /Table reservations/);
    assert.match(markup, /Total table reservations/);
    assert.match(markup, /Table 3/);
    assert.match(markup, /Pirate Cove/);
});

test("Admin revenue report keeps revenue metrics and reservation rows", () => {
    const markup = renderToStaticMarkup(createElement(AdminReportsView, {
        report: "revenue",
        data: { totalRevenue: 5000, hotelRevenue: 5000, restaurantRevenue: 0, reservations: [reservation] },
    }));
    assert.match(markup, /Revenue report/);
    assert.match(markup, /Total revenue/);
    assert.match(markup, /₱5,000/);
    assert.match(markup, /<table/);
});

test("Admin occupancy report renders room summary cards and utilization rows", () => {
    const markup = renderToStaticMarkup(createElement(AdminReportsView, {
        report: "occupancy",
        data: { totalRooms: 2, occupiedRooms: 1, availableRooms: 1, occupancyRate: 0.5, roomUtilization: [{ room: { room_number: "101", room_type: "Standard" }, occupied: true, reservations: [reservation] }, { room: { room_number: "102", room_type: "Standard" }, occupied: false, reservations: [] }] },
    }));
    assert.match(markup, /Room occupancy/);
    assert.match(markup, /Occupancy rate/);
    assert.match(markup, /Room 101/);
    assert.match(markup, /Room 102/);
});

test("Admin reports render loading, empty and error states", () => {
    assert.match(renderToStaticMarkup(createElement(AdminReportsView, { report: "reservations", loading: true })), /Loading report/);
    assert.match(renderToStaticMarkup(createElement(AdminReportsView, { report: "reservations", data: { summary: {}, reservations: [] } })), /No matching records/);
    assert.match(renderToStaticMarkup(createElement(AdminReportsView, { report: "reservations", error: "Report unavailable" })), /Report unavailable/);
});

test("each Admin report type renders an empty state when its result set is empty", () => {
    const emptyData = {
        reservations: { summary: {}, reservations: [] },
        revenue: { totalRevenue: 0, hotelRevenue: 0, restaurantRevenue: 0, reservations: [] },
        occupancy: { totalRooms: 0, occupiedRooms: 0, availableRooms: 0, occupancyRate: 0, roomUtilization: [] },
        tables: { summary: {}, reservations: [] },
    };
    for (const report of Object.keys(emptyData)) {
        const markup = renderToStaticMarkup(createElement(AdminReportsView, { report, data: emptyData[report] }));
        assert.match(markup, /No matching records/, `${report} should show an empty state`);
    }
});
