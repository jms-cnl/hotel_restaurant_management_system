import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createElement, type ReactNode } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { rtl, vite } from "./helpers/dom.ts";

const { render, screen, fireEvent, waitFor, within, cleanup, act } = rtl;
const auth = await vite.ssrLoadModule("/src/auth.tsx");
const app = await vite.ssrLoadModule("/src/App.tsx");
const adminLayout = await vite.ssrLoadModule("/src/components/AdminLayout.tsx");
const customerLayout = await vite.ssrLoadModule("/src/components/CustomerLayout.tsx");
const staffLayout = await vite.ssrLoadModule("/src/components/StaffLayout.tsx");
const propertySettings = await vite.ssrLoadModule("/src/components/AdminPropertySettingsPage.tsx");
const mediaManager = await vite.ssrLoadModule("/src/components/MediaManager.tsx");
const confirmationDialog = await vite.ssrLoadModule("/src/components/ConfirmationDialog.tsx");
const dirtyForm = await vite.ssrLoadModule("/src/dirtyForm.ts");

const originalFetch = globalThis.fetch;
test.afterEach(() => { cleanup(); globalThis.fetch = originalFetch; });
test.after(async () => { await vite.close(); });

const authValue = (user: unknown) => ({ user, loading: false, error: "", sessionWarning: false, login: async () => {}, register: async () => true, logout: async () => {}, updateProfile: async () => {} });
const admin = { user_id: 1, first_name: "Alex", last_name: "Admin", role: { role_name: "Admin" } };
const staff = { user_id: 2, first_name: "Sam", last_name: "Staff", role: { role_name: "Staff" } };
const customer = { user_id: 3, first_name: "Casey", last_name: "Guest", role: { role_name: "Customer" } };
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

function LocationProbe() { return createElement("output", { "data-testid": "location" }, useLocation().pathname); }
const withAuth = (user: unknown, children: ReactNode, route = "/dashboard") =>
    createElement(MemoryRouter, { initialEntries: [route] }, createElement(auth.AuthContext.Provider, { value: authValue(user) }, children));
const renderAdmin = (route = "/dashboard", content: ReactNode = createElement(LocationProbe)) =>
    render(withAuth(admin, createElement(Routes, null, createElement(Route, { path: "*", element: createElement(adminLayout.AdminLayout, null, content) })), route));

test("H78: Admin navbar has exactly one notifications bell, on the right, and still shows Reports", () => {
    renderAdmin();
    const nav = screen.getByRole("navigation", { name: "Admin navigation" });
    assert.ok(within(nav).getByRole("link", { name: "Reports" }));
    assert.equal(within(nav).queryAllByRole("link", { name: /notifications/i }).length, 0);
    const bells = screen.getAllByRole("link", { name: "Notifications" });
    assert.equal(bells.length, 1);
    assert.ok(bells[0].closest(".customer-nav-actions"), "the bell is the H75 one in the actions area");
    assert.equal(bells[0].getAttribute("href"), "/notifications");
});

test("H82: Admin Property Settings shows an accessible loading indicator until the hotel loads", async () => {
    let release: (value: Response) => void = () => {};
    globalThis.fetch = (async (input: RequestInfo | URL) => String(input).includes("/media/") ? json([]) : new Promise<Response>(resolve => { release = resolve; })) as typeof fetch;
    renderAdmin("/hotels", createElement(propertySettings.AdminPropertySettingsPage));
    const status = screen.getByRole("status", { name: "Loading property settings…" });
    assert.ok(status.querySelector(".loading-indicator-spinner"), "renders the shared spinner");
    await act(async () => { release(json([{ hotel_id: 8, name: "Maison Valment", address: "1 Main St", contact_number: "555", status: "Active" }])); });
    await waitFor(() => assert.ok(screen.getByRole("heading", { name: "Property settings" })));
    assert.equal(screen.queryByRole("status", { name: "Loading property settings…" }), null);
});

test("H84: login page and every role's navbar show the Maison Valment brand and never StayEase", async () => {
    render(withAuth(null, createElement(app.App), "/login"));
    assert.ok(screen.getByRole("heading", { name: "Log in" }));
    const brand = screen.getByRole("link", { name: "Maison Valment home" });
    assert.equal(brand.textContent, "Maison Valment");
    assert.ok(brand.querySelector("svg.brand-mark"), "logo renders the inline SVG monogram");
    assert.doesNotMatch(document.body.textContent ?? "", /StayEase/);
    cleanup();
    for (const [user, layout] of [[customer, customerLayout.CustomerLayout], [staff, staffLayout.StaffLayout], [admin, adminLayout.AdminLayout]] as const) {
        render(withAuth(user, createElement(layout, null, "content")));
        const logo = document.querySelector(".customer-logo");
        assert.equal(logo?.textContent, "Maison Valment");
        assert.ok(logo?.querySelector("svg.brand-mark"));
        assert.doesNotMatch(document.body.textContent ?? "", /StayEase/);
        cleanup();
    }
    const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
    assert.match(html, /<title>Maison Valment<\/title>/);
    assert.match(html, /<link rel="icon" type="image\/svg\+xml" href="\/favicon.svg" \/>/);
});

test("H86: clicking a gallery image opens a lightbox that closes on Esc or backdrop, traps focus and returns focus", async () => {
    const media = [1, 2].map(id => ({ media_id: id, image_type: "JPG", file_size: 1, storage_path: `rooms/1/${id}.jpg`, is_primary: id === 1, display_order: id, created_at: "", url: `https://img.test/${id}.jpg` }));
    globalThis.fetch = (async () => json(media)) as typeof fetch;
    render(createElement(mediaManager.MediaManager, { entityType: "room", entityId: 1, manager: true }));
    const thumbs = await screen.findAllByRole("button", { name: /View JPG media full size/ });
    assert.equal(thumbs.length, 2);

    thumbs[0].focus();
    fireEvent.click(thumbs[0]);
    let dialog = screen.getByRole("dialog");
    assert.equal(dialog.getAttribute("aria-modal"), "true");
    assert.equal(within(dialog).getByRole("img").getAttribute("src"), "https://img.test/1.jpg");
    const close = within(dialog).getByRole("button", { name: "Close image viewer" });
    assert.equal(document.activeElement, close);
    fireEvent.click(within(dialog).getByRole("button", { name: "Next image" }));
    assert.equal(within(dialog).getByRole("img").getAttribute("src"), "https://img.test/2.jpg");
    const next = within(dialog).getByRole("button", { name: "Next image" });
    next.focus();
    fireEvent.keyDown(next, { key: "Tab" });
    assert.equal(document.activeElement, close, "Tab from the last control wraps to the first");
    fireEvent.keyDown(close, { key: "Tab", shiftKey: true });
    assert.equal(document.activeElement, next, "Shift+Tab from the first control wraps to the last");
    fireEvent.keyDown(dialog, { key: "Escape" });
    assert.equal(screen.queryByRole("dialog"), null);
    assert.equal(document.activeElement, thumbs[0], "focus returns to the image");

    fireEvent.keyDown(thumbs[1], { key: "Enter" });
    dialog = screen.getByRole("dialog");
    assert.equal(within(dialog).getByRole("img").getAttribute("src"), "https://img.test/2.jpg");
    fireEvent.click(screen.getByTestId("lightbox-backdrop"));
    assert.equal(screen.queryByRole("dialog"), null);
    assert.equal(document.activeElement, thumbs[1]);
});

test("H87: Property dropdown opens with the keyboard, moves with arrows, closes on Esc and shows the active state", () => {
    renderAdmin("/rooms");
    const toggle = screen.getByRole("button", { name: "Property" });
    assert.ok(toggle.classList.contains("active"), "Rooms is open, so Property is active");
    assert.equal(toggle.getAttribute("aria-expanded"), "false");
    assert.equal(screen.queryByRole("menu"), null);

    fireEvent.keyDown(toggle, { key: "Enter" });
    const menu = screen.getByRole("menu", { name: "Property" });
    assert.equal(toggle.getAttribute("aria-expanded"), "true");
    const items = within(menu).getAllByRole("menuitem");
    assert.deepEqual(items.map(item => item.textContent), ["Property settings", "Restaurants", "Rooms", "Tables", "Amenities"]);
    assert.equal(document.activeElement, items[0]);
    fireEvent.keyDown(items[0], { key: "ArrowDown" });
    assert.equal(document.activeElement, items[1]);
    fireEvent.keyDown(items[1], { key: "ArrowUp" });
    fireEvent.keyDown(items[0], { key: "ArrowUp" });
    assert.equal(document.activeElement, items[4], "ArrowUp wraps to the last item");
    assert.ok(items[2].classList.contains("active"), "the open route is marked active in the menu");
    fireEvent.keyDown(items[4], { key: "Escape" });
    assert.equal(screen.queryByRole("menu"), null);
    assert.equal(document.activeElement, toggle);

    fireEvent.keyDown(toggle, { key: " " });
    fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Tables" }));
    assert.equal(screen.getByTestId("location").textContent, "/tables");
    assert.equal(screen.queryByRole("menu"), null, "menu closes after navigating");
});

test("H87/H109: dropdown links still trigger the unsaved-changes prompt, now an in-app dialog", async () => {
    function DirtyPage() { dirtyForm.useDirtyForm(true); return createElement(LocationProbe); }
    const { ConfirmPromptHost } = await vite.ssrLoadModule("/src/components/ConfirmDialog.tsx");
    renderAdmin("/hotels", createElement("div", null, createElement(ConfirmPromptHost), createElement(DirtyPage)));
    const openRooms = () => {
        fireEvent.click(screen.getByRole("button", { name: "Property" }));
        fireEvent.click(screen.getByRole("menuitem", { name: "Rooms" }));
    };
    openRooms();
    const prompt = await screen.findByRole("alertdialog", { name: "Leave without saving?" });
    fireEvent.click(within(prompt).getByRole("button", { name: "Stay" }));
    await waitFor(() => assert.ok(!screen.queryByRole("alertdialog"), "the prompt closed"));
    assert.equal(screen.getByTestId("location").textContent, "/hotels", "Stay keeps the user on the page");
    if (!screen.queryByRole("menuitem", { name: "Rooms" })) openRooms(); else fireEvent.click(screen.getByRole("menuitem", { name: "Rooms" }));
    fireEvent.click(within(await screen.findByRole("alertdialog", { name: "Leave without saving?" })).getByRole("button", { name: "Leave" }));
    await waitFor(() => assert.equal(screen.getByTestId("location").textContent, "/rooms"));
});

test("H90/H105: success messages open a confirmation dialog with a decorative icon and the message, distinct from inline error alerts", () => {
    render(createElement(MemoryRouter, null, createElement("div", null,
        createElement(confirmationDialog.ConfirmationDialog, { title: "Photo replaced", body: "Image replaced", onClose: () => undefined }),
        createElement("div", { className: "alert error", role: "alert" }, "Delete failed"),
    )));
    const success = screen.getByRole("dialog", { name: "Photo replaced" });
    assert.ok(within(success).getByText("Image replaced"));
    assert.equal(success.querySelector("svg")?.getAttribute("aria-hidden"), "true");
    const error = screen.getByRole("alert");
    assert.ok(!success.contains(error), "errors stay inline, outside the dialog");
});
