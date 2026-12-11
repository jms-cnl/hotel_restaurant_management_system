import assert from "node:assert/strict";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import { createServer } from "vite";
import { staffBookingRouteTarget } from "../src/staffNavigation.ts";

const vite = await createServer({ configFile: false, root: path.resolve(import.meta.dirname, ".."), optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false }, appType: "custom" });
const app = await vite.ssrLoadModule("/src/App.tsx");
const auth = await vite.ssrLoadModule("/src/auth.tsx");
const { StaffReservationActions } = await vite.ssrLoadModule("/src/components/StaffReservationActions.tsx");
const { CombinedStaffReservationActions } = await vite.ssrLoadModule("/src/components/StaffReservationActions.tsx");
test.after(async () => { await vite.close(); });

const staffContext = { user: { user_id: 8, first_name: "Sam", last_name: "Staff", role: { role_name: "Staff" } }, loading: false, error: "", sessionWarning: false, login: async () => {}, register: async () => true, logout: async () => {}, updateProfile: async () => {} };

const renderMergedPage = (initialView = "cards") => renderToStaticMarkup(createElement(auth.AuthContext.Provider, { value: staffContext }, createElement(app.Reservations, { initialView })));
const toggleButtons = (view: "cards" | "table", onViewChange: (view: "cards" | "table") => void) => {
    const toggle = app.StaffReservationsViewToggle({ view, onViewChange });
    const children = toggle.props.children;
    return Array.isArray(children) ? children : [children];
};
const getByRole = (buttons: Array<{ type: string; props: Record<string, unknown> }>, role: string, name: string) =>
    buttons.find(button => button.type === "button" && (role === "button") && button.props["aria-label"] === name);

test("Staff Reservations and legacy Manage routes render the same merged workspace", () => {
    for (const path of ["/reservations", "/manage"]) {
        assert.equal(staffBookingRouteTarget(path), "/reservations");
        const markup = renderMergedPage();
        assert.match(markup, /Reservations/);
        assert.match(markup, /Plan a combined stay/);
        assert.match(markup, /Filter by reservation status/);
    }
});

test("Staff card view exposes accessible view icons and opens the table", () => {
    const markup = renderMergedPage("cards");
    const buttons = toggleButtons("cards", () => {});
    const tableView = getByRole(buttons, "button", "Table view");
    const cardView = getByRole(buttons, "button", "Card view");
    assert.ok(tableView);
    assert.ok(cardView);
    assert.equal(tableView.props.title, "Table view");
    assert.equal(tableView.props["aria-pressed"], false);
    assert.equal(cardView.props.title, "Card view");
    assert.equal(cardView.props["aria-pressed"], true);
    assert.match(markup, /Plan a combined stay/);
    assert.doesNotMatch(markup, /aria-label="Back"|>← Back</);
    const nextViews: string[] = [];
    const clickableButtons = toggleButtons("cards", view => nextViews.push(view));
    getByRole(clickableButtons, "button", "Table view").props.onClick();
    assert.deepEqual(nextViews, ["table"]);
    const tableMarkup = renderMergedPage("table");
    assert.match(tableMarkup, /role="tablist" aria-label="Reservation categories"[\s\S]*>Hotel<[\s\S]*>Dining<[\s\S]*>Combined</, "the list view uses the shared category tabs");
    assert.doesNotMatch(tableMarkup, /staff-manage-tabs/);
});

test("Staff table view returns to cards with its accessible icon and has no Back button", () => {
    const markup = renderMergedPage("table");
    const nextViews: string[] = [];
    const buttons = toggleButtons("table", view => nextViews.push(view));
    const cardView = getByRole(buttons, "button", "Card view");
    assert.ok(cardView);
    assert.equal(cardView.props.title, "Card view");
    assert.equal(cardView.props["aria-pressed"], false);
    assert.equal(getByRole(buttons, "button", "Table view").props["aria-pressed"], true);
    cardView.props.onClick();
    assert.deepEqual(nextViews, ["cards"]);
    assert.doesNotMatch(markup, /aria-label="Back"|>← Back</);
    const cardMarkup = renderMergedPage("cards");
    assert.match(cardMarkup, /role="tablist" aria-label="Reservation categories"/, "the grid view uses the same tab bar");
    assert.match(cardMarkup, /Filter by reservation status/);
});

test("H106 Staff reservation card shows the status pill and a Change status menu of allowed moves (Cancel included)", () => {
    const markup = renderToStaticMarkup(createElement(StaffReservationActions, {
        item: { reservation_id: 31, reservation_type: "HOTEL", status: "Pending", check_in_date: "2026-12-01", check_out_date: "2026-12-02", user: { first_name: "Ada", last_name: "Lovelace", email: "ada@example.test" } },
        onStatusChange: () => {},
    }));
    assert.match(markup, /class="reservation-status status-pill pending">Pending</);
    assert.match(markup, /aria-label="Change status for reservation 31"/);
    assert.match(markup, />Change status</);
    assert.match(markup, /value="Confirmed">Confirm<[\s\S]*value="Rejected">Reject<[\s\S]*value="Cancelled">Cancel</);
});

test("future Staff Hotel and combined status controls omit Completed", () => {
    const futureHotel = renderToStaticMarkup(createElement(StaffReservationActions, {
        item: { reservation_id: 44, reservation_type: "HOTEL", status: "Confirmed", check_out_date: "2026-12-20" },
        now: new Date("2026-12-19T15:59:00.000Z"), onStatusChange: () => {},
    }));
    assert.doesNotMatch(futureHotel, /value="Completed"/);
    const futureCombined = renderToStaticMarkup(createElement(CombinedStaffReservationActions, {
        item: { combined_booking_id: 45, status: "Confirmed", can_manage: true, reservation: [
            { reservation_type: "HOTEL", check_out_date: "2026-12-20" },
            { reservation_type: "RESTAURANT", reservation_date: "2026-12-20", end_time: "18:00:00" },
        ] },
        now: new Date("2026-12-20T09:59:00.000Z"), onStatusChange: () => {},
    }));
    assert.doesNotMatch(futureCombined, /value="Completed"/);
    const legacyCompleted = renderToStaticMarkup(createElement(StaffReservationActions, {
        item: { reservation_id: 46, reservation_type: "HOTEL", status: "Completed", check_out_date: "2026-12-20" },
        now: new Date("2026-12-19T15:59:00.000Z"), onStatusChange: () => {},
    }));
    assert.match(legacyCompleted, /status-pill completed">Completed</);
    assert.doesNotMatch(legacyCompleted, /<select/, "Completed has no further moves, so no menu");
});

test("combined Staff cards render view-only note without controls and keep controls when manageable", () => {
    const viewOnly = renderToStaticMarkup(createElement(CombinedStaffReservationActions, { item: { combined_booking_id: 50, status: "Pending", can_manage: false }, onStatusChange: () => {} }));
    assert.match(viewOnly, /Dining at another restaurant — view only/);
    assert.doesNotMatch(viewOnly, /<select/);
    const manageable = renderToStaticMarkup(createElement(CombinedStaffReservationActions, { item: { combined_booking_id: 51, status: "Pending", can_manage: true }, onStatusChange: () => {} }));
    assert.match(manageable, /Change status for combined booking 51/);
    assert.match(manageable, /value="Cancelled">Cancel</);
});
