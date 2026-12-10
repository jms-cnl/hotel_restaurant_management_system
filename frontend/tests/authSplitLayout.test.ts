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

const follows = (later: Element, earlier: Element) => Boolean(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING);

test("H97: on Log in the Sign up switch comes after the submit button and goes to /register", () => {
    renderAt("/login");
    const button = screen.getByRole("button", { name: "Log in" });
    const signUp = within(button.closest("form")!).getByRole("link", { name: "Sign up" });
    assert.equal(signUp.getAttribute("href"), "/register");
    assert.ok(follows(signUp, button), "switch link follows the Log in button");
    assert.match(signUp.parentElement!.textContent ?? "", /^Don't have an account\? Sign up$/);
});

test("H97: on Sign up the Log in switch comes after the submit button and goes to /login", () => {
    renderAt("/register");
    const button = screen.getByRole("button", { name: "Create account" });
    const logIn = within(button.closest("form")!).getByRole("link", { name: "Log in" });
    assert.equal(logIn.getAttribute("href"), "/login");
    assert.ok(follows(logIn, button), "switch link follows the Create account button");
    assert.match(logIn.parentElement!.textContent ?? "", /^Already have an account\? Log in$/);
});

for (const route of ["/login", "/register", "/forgot-password", "/reset-password"]) {
    test(`H97: ${route} puts the blurred hotel photo behind the auth page`, () => {
        renderAt(route);
        const main = document.querySelector("main.customer-auth-page") as HTMLElement | null;
        assert.ok(main);
        assert.match(main.style.getPropertyValue("--auth-bg"), /^url\(.*hotel-1\.webp.*\)$/);
    });
}

for (const route of ["/forgot-password", "/reset-password"]) {
    test(`H97: ${route} still renders a single card without the split layout`, () => {
        renderAt(route);
        assert.equal(document.querySelectorAll(".auth-card").length, 1);
        assert.equal(document.querySelector(".auth-split"), null);
    });
}
