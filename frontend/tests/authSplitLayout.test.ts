import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { rtl, vite } from "./helpers/dom.ts";

const { render, screen, fireEvent, within, cleanup } = rtl;
const auth = await vite.ssrLoadModule("/src/auth.tsx");
const app = await vite.ssrLoadModule("/src/App.tsx");

test.afterEach(() => { cleanup(); });
test.after(async () => { await vite.close(); });

const signedOut = { user: null, loading: false, error: "", sessionWarning: false, login: async () => {}, register: async () => true, logout: async () => {}, updateProfile: async () => {} };
const renderAt = (route: string) =>
    render(createElement(MemoryRouter, { initialEntries: [route] }, createElement(auth.AuthContext.Provider, { value: signedOut }, createElement(app.App))));

test("H95: Log in keeps its heading, fields, forgot link and submit button", () => {
    renderAt("/login");
    assert.ok(screen.getByRole("heading", { level: 1, name: "Log in" }));
    assert.equal(screen.getByLabelText("Email address").getAttribute("type"), "email");
    assert.equal(screen.getByLabelText("Password").getAttribute("autocomplete"), "current-password");
    assert.equal(screen.getByRole("link", { name: "Forgot password?" }).getAttribute("href"), "/forgot-password");
    assert.equal(screen.getByRole("button", { name: "Log in" }).getAttribute("type"), "submit");
    assert.ok(screen.getByRole("link", { name: "Maison Valment home" }), "brand logo stays above the title");
});

test("H95: Sign up keeps its heading, fields, password requirements and submit button", () => {
    renderAt("/register");
    assert.ok(screen.getByRole("heading", { level: 1, name: "Create your account" }));
    for (const label of ["First name", "Last name", "Phone", "Email address"]) assert.ok(screen.getByLabelText(label));
    assert.equal(screen.getByLabelText("Password").getAttribute("autocomplete"), "new-password");
    assert.ok(screen.getByText("Password must contain:"));
    assert.equal(screen.getByRole("button", { name: "Create account" }).getAttribute("type"), "submit");
});

test("H95: the photo collage is decorative and shows the property stats", () => {
    renderAt("/login");
    const collage = document.querySelector(".auth-collage");
    assert.ok(collage);
    assert.equal(collage.getAttribute("aria-hidden"), "true");
    const images = collage.querySelectorAll("img");
    assert.equal(images.length, 10);
    for (const image of images) assert.equal(image.getAttribute("alt"), "");
    assert.match(collage.textContent ?? "", /4\s*restaurants on property/);
    assert.match(collage.textContent ?? "", /6\s*rooms: Standard, Deluxe & Suite/);
});

test("H95: the Sign up and Log in links switch between the two pages", () => {
    renderAt("/login");
    fireEvent.click(screen.getByRole("link", { name: "Sign up" }));
    assert.ok(screen.getByRole("heading", { level: 1, name: "Create your account" }));
    const form = screen.getByRole("button", { name: "Create account" }).closest("form")!;
    fireEvent.click(within(form).getByRole("link", { name: "Log in" }));
    assert.ok(screen.getByRole("heading", { level: 1, name: "Log in" }));
});
