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
test.after(async () => { await vite.close(); });

const staffContext = { user: { user_id: 8, first_name: "Sam", last_name: "Staff", role: { role_name: "Staff" } }, loading: false, error: "", sessionWarning: false, login: async () => {}, register: async () => true, logout: async () => {}, updateProfile: async () => {} };

const renderMergedPage = (initialView = "cards") => renderToStaticMarkup(createElement(auth.AuthContext.Provider, { value: staffContext }, createElement(app.Reservations, { initialView })));

test("Staff Reservations and legacy Manage routes render the same merged workspace", () => {
    for (const path of ["/reservations", "/manage"]) {
        assert.equal(staffBookingRouteTarget(path), "/reservations");
        const markup = renderMergedPage();
        assert.match(markup, /Reservations/);
        assert.match(markup, /Plan a Combined Stay/);
        assert.match(markup, /Filter by reservation status/);
    }
});

test("Staff card view opens the table view from its labeled toggle", () => {
    const markup = renderMergedPage();
    assert.match(markup, /Table view/);
    assert.doesNotMatch(markup, /combined-secondary-button">Manage<\/button>/);
    const nextViews: string[] = [];
    const toggle = app.StaffReservationsViewToggle({ view: "cards", onViewChange: (view: string) => nextViews.push(view) });
    toggle.props.onClick();
    assert.deepEqual(nextViews, ["table"]);
    assert.match(renderMergedPage("table"), /Hotel Reservations[\s\S]*Table Reservations[\s\S]*Combined Stays/);
});

test("Staff table view offers Card view and Back controls that return to cards", () => {
    const markup = renderMergedPage("table");
    assert.match(markup, /Card view/);
    assert.match(markup, /← Back/);
    const nextViews: string[] = [];
    const toggle = app.StaffReservationsViewToggle({ view: "table", onViewChange: (view: string) => nextViews.push(view) });
    const buttons = Array.isArray(toggle.props.children) ? toggle.props.children : [toggle.props.children];
    buttons.find((button: { props: { children: string } }) => button.props.children === "Card view").props.onClick();
    buttons.find((button: { props: { children: string } }) => button.props.children === "← Back").props.onClick();
    assert.deepEqual(nextViews, ["cards", "cards"]);
});

test("Staff reservation card retains its status dropdown and Cancel action", () => {
    const markup = renderToStaticMarkup(createElement(StaffReservationActions, {
        item: { reservation_id: 31, reservation_type: "HOTEL", status: "Pending", check_in_date: "2026-12-01", check_out_date: "2026-12-02", user: { first_name: "Ada", last_name: "Lovelace", email: "ada@example.test" } },
        onStatusChange: () => {}, onCancel: () => {},
    }));
    assert.match(markup, /Status for reservation 31/);
    assert.match(markup, /Cancel/);
});
