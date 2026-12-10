import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { rtl, vite } from "./helpers/dom.ts";

const { render, screen, fireEvent, cleanup, waitFor } = rtl;
const auth = await vite.ssrLoadModule("/src/auth.tsx");
const app = await vite.ssrLoadModule("/src/App.tsx");
const { Profile } = await vite.ssrLoadModule("/src/components/ProfilePage.tsx");
const { PasswordRequirements } = await vite.ssrLoadModule("/src/components/PasswordRequirements.tsx");

const PHONE_MESSAGE = "Enter a valid phone number (7–15 digits; spaces, dashes, brackets and a leading + are allowed).";
const originalFetch = globalThis.fetch;
globalThis.fetch = (async () => new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } })) as typeof fetch;

test.afterEach(() => { cleanup(); });
test.after(async () => { globalThis.fetch = originalFetch; await vite.close(); });

const authValue = (overrides: Record<string, unknown> = {}) => ({ user: null, loading: false, error: "", sessionWarning: false, login: async () => {}, register: async () => true, logout: async () => {}, updateProfile: async () => {}, ...overrides });
const renderAt = (route: string, value = authValue()) =>
    render(createElement(MemoryRouter, { initialEntries: [route] }, createElement(auth.AuthContext.Provider, { value }, createElement(app.App))));

for (const route of ["/login", "/register", "/forgot-password", "/reset-password"]) {
    test(`H100: ${route} shows a theme toggle that switches the theme`, async () => {
        renderAt(route);
        const toggle = await screen.findByRole("button", { name: /^Switch to (light|dark) mode$/ });
        const next = toggle.getAttribute("aria-label") === "Switch to light mode" ? "light" : "dark";
        fireEvent.click(toggle);
        assert.equal(document.documentElement.dataset.theme, next);
        assert.ok(screen.getByRole("button", { name: `Switch to ${next === "light" ? "dark" : "light"} mode` }));
    });
}

const fillSignUp = (phone: string) => {
    fireEvent.change(screen.getByLabelText("First name"), { target: { value: "Ada" } });
    fireEvent.change(screen.getByLabelText("Last name"), { target: { value: "Lovelace" } });
    fireEvent.change(screen.getByLabelText("Phone"), { target: { value: phone } });
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "ada@example.test" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "ValidPass1!" } });
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
};

test("H100: Sign up phone field is a tel input", () => {
    renderAt("/register");
    const phone = screen.getByLabelText("Phone");
    assert.equal(phone.getAttribute("type"), "tel");
    assert.equal(phone.getAttribute("inputmode"), "tel");
    assert.equal(phone.getAttribute("autocomplete"), "tel");
});

test("H100: an invalid phone blocks Sign up and shows the message", async () => {
    const calls: unknown[] = [];
    renderAt("/register", authValue({ register: async (form: unknown) => { calls.push(form); return true; } }));
    fillSignUp("call me 12");
    assert.equal((await screen.findByRole("alert")).textContent, PHONE_MESSAGE);
    assert.equal(calls.length, 0);
});

for (const phone of ["+63 (917) 555-0100", ""]) {
    test(`H100: Sign up submits with phone ${JSON.stringify(phone)}`, async () => {
        const calls: unknown[] = [];
        renderAt("/register", authValue({ register: async (form: unknown) => { calls.push(form); return true; } }));
        fillSignUp(phone);
        await waitFor(() => assert.equal(calls.length, 1));
        assert.equal(screen.queryByText(PHONE_MESSAGE), null);
    });
}

const customer = { user_id: "c-1", email: "ada@example.test", first_name: "Ada", last_name: "Lovelace", phone: "", role: { role_name: "Customer" } };
const renderProfile = (updates: unknown[]) => {
    render(createElement(MemoryRouter, null, createElement(auth.AuthContext.Provider, { value: authValue({ user: customer, updateProfile: async (form: unknown) => { updates.push(form); } }) }, createElement(Profile))));
    fireEvent.click(screen.getByRole("button", { name: "Edit Profile" }));
    return screen.getByLabelText("Phone Number");
};

test("H100: Profile phone is a tel input and an invalid phone blocks saving", async () => {
    const updates: unknown[] = [];
    const phone = renderProfile(updates);
    assert.equal(phone.getAttribute("type"), "tel");
    assert.equal(phone.getAttribute("inputmode"), "tel");
    assert.equal(phone.getAttribute("autocomplete"), "tel");
    fireEvent.change(phone, { target: { value: "12-ab" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    assert.equal((await screen.findByRole("alert")).textContent, PHONE_MESSAGE);
    assert.equal(updates.length, 0);
});

test("H100: Profile saves a valid phone", async () => {
    const updates: unknown[] = [];
    fireEvent.change(renderProfile(updates), { target: { value: " 0917 555 0100 " } });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    await waitFor(() => assert.equal(updates.length, 1));
    assert.equal(screen.queryByText(PHONE_MESSAGE), null);
});

const marker = (text: string) => screen.getByText(text).closest("li")!.querySelector('[aria-hidden="true"]')?.textContent?.trim();

test("H100: every password rule has one marker per state", () => {
    const { rerender } = render(createElement(PasswordRequirements, { password: "" }));
    for (const item of document.querySelectorAll(".password-guidance li")) {
        assert.equal(item.querySelectorAll('[aria-hidden="true"]').length, 1);
        assert.equal(item.querySelector('[aria-hidden="true"]')!.textContent!.trim(), "•");
    }
    rerender(createElement(PasswordRequirements, { password: "abc" }));
    assert.equal(marker("At least one lowercase letter"), "✓");
    assert.equal(marker("At least 8 characters"), "!");
    assert.match(screen.getByText("At least 8 characters").closest("li")!.textContent ?? "", /\(not met\)/);
    assert.match(screen.getByText("At least one lowercase letter").closest("li")!.textContent ?? "", /\(met\)/);
});
