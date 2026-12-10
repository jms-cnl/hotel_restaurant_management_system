import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { rtl, vite } from "./helpers/dom.ts";

const { render, screen, within, cleanup } = rtl;
const auth = await vite.ssrLoadModule("/src/auth.tsx");
const layout = await vite.ssrLoadModule("/src/components/CustomerLayout.tsx");

test.afterEach(() => { cleanup(); });
test.after(async () => { await vite.close(); });

const session = (user: unknown) => ({ user, loading: false, error: "", sessionWarning: false, login: async () => {}, register: async () => true, logout: async () => {}, updateProfile: async () => {} });
const renderLayout = (route: string, user: unknown = null) =>
    render(createElement(MemoryRouter, { initialEntries: [route] }, createElement(auth.AuthContext.Provider, { value: session(user) }, createElement(layout.CustomerLayout, null, "page"))));
const navbar = () => within(document.querySelector("header.customer-navbar") as HTMLElement);

test("H98: logged out, the navbar shows a styled Login link and a Sign-out-styled Register link", () => {
    renderLayout("/home");
    const login = navbar().getByRole("link", { name: "Login" });
    const register = navbar().getByRole("link", { name: "Register" });
    assert.equal(login.getAttribute("href"), "/login");
    assert.equal(register.getAttribute("href"), "/register");
    assert.ok(login.classList.contains("customer-nav-auth-link"));
    assert.ok(register.classList.contains("customer-signout-button"));
    assert.ok(register.classList.contains("customer-nav-register"));
    assert.equal(login.getAttribute("aria-current"), null);
    assert.equal(register.getAttribute("aria-current"), null);
});

test("H98: on /login the Login link is the active page", () => {
    renderLayout("/login");
    assert.equal(navbar().getByRole("link", { name: "Login" }).getAttribute("aria-current"), "page");
    assert.equal(navbar().getByRole("link", { name: "Register" }).getAttribute("aria-current"), null);
});

test("H98: on /register the Register link is the active page", () => {
    renderLayout("/register");
    assert.equal(navbar().getByRole("link", { name: "Register" }).getAttribute("aria-current"), "page");
    assert.equal(navbar().getByRole("link", { name: "Login" }).getAttribute("aria-current"), null);
});

test("H98: logged in, Login and Register are gone and Sign out remains", () => {
    renderLayout("/home", { user_id: 1, first_name: "Ana", last_name: "Cruz", email: "ana@example.com", role: { role_name: "Customer" } });
    assert.equal(navbar().queryByRole("link", { name: "Login" }), null);
    assert.equal(navbar().queryByRole("link", { name: "Register" }), null);
    assert.ok(navbar().getByRole("button", { name: "Sign out" }));
});
