import assert from "node:assert/strict";
import test from "node:test";
import { createElement, useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { rtl, vite } from "./helpers/dom.ts";

const { render, screen, fireEvent, cleanup } = rtl;
const auth = await vite.ssrLoadModule("/src/auth.tsx");
const app = await vite.ssrLoadModule("/src/App.tsx");
const { PasswordRequirements } = await vite.ssrLoadModule("/src/components/PasswordRequirements.tsx");

test.afterEach(() => { cleanup(); });
test.after(async () => { await vite.close(); });

const signedOut = { user: null, loading: false, error: "", sessionWarning: false, login: async () => {}, register: async () => true, logout: async () => {}, updateProfile: async () => {} };
const renderAt = (route: string) =>
    render(createElement(MemoryRouter, { initialEntries: [route] }, createElement(auth.AuthContext.Provider, { value: signedOut }, createElement(app.App))));
const follows = (later: Element, earlier: Element) => Boolean(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING);
const ruleState = (text: string) => screen.getByText(text).closest("li")!.getAttribute("data-state");

test("H99: Forgot password sits between the email field and the submit button, outside the password label", () => {
    renderAt("/login");
    const email = screen.getByLabelText("Email address");
    const password = screen.getByLabelText("Password");
    assert.equal(password.getAttribute("type"), "password");
    const forgot = screen.getByRole("link", { name: "Forgot password?" });
    assert.equal(forgot.getAttribute("href"), "/forgot-password");
    assert.ok(follows(forgot, email), "link comes after the email input");
    assert.ok(follows(screen.getByRole("button", { name: "Log in" }), forgot), "link comes before the submit button");
    assert.equal(forgot.closest("label"), null, "link is not part of the password label");
});

test("H99: Log in shows the guest access eyebrow and keeps its description", () => {
    renderAt("/login");
    assert.ok(screen.getByText("GUEST ACCESS"));
    assert.ok(screen.getByText("Access your reservations and account."));
    assert.equal(screen.queryByText("WELCOME BACK"), null);
});

test("H99: Sign up shows the new eyebrow and description, no forgot link, and name fields by label", () => {
    renderAt("/register");
    assert.ok(screen.getByText("JOIN MAISON VALMENT"));
    assert.ok(screen.getByText("Book rooms and tables, and keep every stay in one place."));
    assert.equal(screen.queryByText("START YOUR NEXT GETAWAY"), null);
    assert.equal(screen.queryByRole("link", { name: "Forgot password?" }), null);
    assert.equal(screen.getByLabelText("First name").getAttribute("autocomplete"), "given-name");
    assert.equal(screen.getByLabelText("Last name").getAttribute("autocomplete"), "family-name");
});

test("H99: password rules stay idle until something is typed", () => {
    render(createElement(PasswordRequirements, { password: "" }));
    for (const item of document.querySelectorAll(".password-guidance li")) {
        assert.equal(item.getAttribute("data-state"), "idle");
        assert.doesNotMatch(item.textContent ?? "", /not met/);
    }
});

test("H99: typing marks met and unmet rules on Sign up", () => {
    renderAt("/register");
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "abc" } });
    assert.equal(ruleState("At least one lowercase letter"), "met");
    assert.equal(ruleState("At least 8 characters"), "unmet");
    assert.match(screen.getByText("At least 8 characters").closest("li")!.textContent ?? "", /not met/);
});

test("H99: the reset page uses the same idle-then-live rules", () => {
    function Harness() {
        const [value, setValue] = useState("");
        return createElement("div", null, createElement("input", { "aria-label": "pw", value, onChange: (e: { target: { value: string } }) => setValue(e.target.value) }), createElement(PasswordRequirements, { password: value }));
    }
    render(createElement(Harness));
    assert.equal(ruleState("At least 8 characters"), "idle");
    fireEvent.change(screen.getByLabelText("pw"), { target: { value: "abcdefgh" } });
    assert.equal(ruleState("At least 8 characters"), "met");
});
