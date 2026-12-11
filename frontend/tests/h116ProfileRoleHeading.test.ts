import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { rtl, vite } from "./helpers/dom.ts";

const { render, screen, within, waitFor, cleanup, fireEvent } = rtl;
const auth = await vite.ssrLoadModule("/src/auth.tsx");
const api = await vite.ssrLoadModule("/src/api.ts");
const { App } = await vite.ssrLoadModule("/src/App.tsx");
const { PageHeading } = await vite.ssrLoadModule("/src/components/PageHeading.tsx");
const { StaffInventoryPage } = await vite.ssrLoadModule("/src/components/StaffInventoryPage.tsx");

const originalFetch = globalThis.fetch;
test.afterEach(() => { cleanup(); globalThis.fetch = originalFetch; api.clearCsrfToken(); document.head.querySelectorAll("style[data-h116]").forEach((node) => node.remove()); });
test.after(async () => { await vite.close(); });

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const person = (roleName: string, firstName = "Ana") => ({ user_id: "u1", role_id: roleName === "Admin" ? 1 : 2, first_name: firstName, last_name: "Reyes", email: "ana@example.test", phone: "", role: { role_name: roleName } });

// Bug 1: profile save must never drop the role.

test("H116 mergeUpdatedProfile keeps the current role when the response has none", () => {
    const admin = person("Admin");
    const { role: _role, ...withoutRole } = person("Admin", "Maria");
    assert.deepEqual(auth.mergeUpdatedProfile(admin, withoutRole).role, { role_name: "Admin" });
    assert.equal(auth.mergeUpdatedProfile(admin, withoutRole).first_name, "Maria");
    assert.deepEqual(auth.mergeUpdatedProfile(admin, { ...withoutRole, role: null }).role, { role_name: "Admin" });
    assert.deepEqual(auth.mergeUpdatedProfile(admin, person("Staff", "Maria")).role, { role_name: "Staff" }, "a returned role wins");
    assert.equal(auth.mergeUpdatedProfile(null, withoutRole).role, undefined);
});

const renderProfileApp = (roleName: string, putResponse: (body: Record<string, unknown>) => unknown) => {
    const puts: Array<Record<string, unknown>> = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = (init.method ?? "GET").toUpperCase();
        if (url.endsWith("/auth/session")) return json({ user: { id: "u1" }, profile: { role_name: roleName }, session: { last_activity_at: new Date().toISOString() } });
        if (url.endsWith("/auth/csrf")) return json({ csrf_token: "csrf" });
        if (url.endsWith("/users/me") && method === "PUT") {
            const body = JSON.parse(String(init.body));
            puts.push(body);
            return json(putResponse(body));
        }
        if (url.endsWith("/users/me")) return json(person(roleName));
        return json([]);
    }) as typeof fetch;
    render(createElement(MemoryRouter, { initialEntries: ["/profile"] }, createElement(auth.AuthProvider, null, createElement(App))));
    return puts;
};

const accountType = () => {
    const term = screen.getByText("Account type", { selector: "dt" });
    return term.nextElementSibling?.textContent;
};

const saveName = async (firstName: string) => {
    fireEvent.click(await screen.findByRole("button", { name: "Edit profile" }));
    fireEvent.change(screen.getByLabelText("First name"), { target: { value: firstName } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
};

for (const [roleName, layoutClass] of [["Admin", "admin-app"], ["Staff", "manager-app"]] as const) {
    test(`H116 ${roleName} saves their name and keeps the ${roleName} layout and account type`, async () => {
        // Response with the role, as the fixed backend returns it.
        const puts = renderProfileApp(roleName, (body) => ({ ...person(roleName), ...body }));
        await waitFor(() => assert.equal(accountType(), roleName));
        assert.ok(document.querySelector(`.${layoutClass}`), `${roleName} layout before saving`);
        await saveName("Maria");
        await waitFor(() => assert.equal(puts.length, 1));
        assert.ok(await screen.findByRole("dialog", { name: "Profile saved" }));
        assert.equal(accountType(), roleName);
        assert.ok(document.querySelector(`.${layoutClass}`), `${roleName} layout after saving`);
        assert.ok(screen.getAllByText(/Maria/).length > 0, "the new name is shown");
    });

    test(`H116 ${roleName}: a profile response without role keeps the previous role`, async () => {
        // The old backend shape (no role): the frontend must still keep the interface.
        renderProfileApp(roleName, (body) => { const { role: _role, ...user } = { ...person(roleName), ...body }; return user; });
        await waitFor(() => assert.equal(accountType(), roleName));
        await saveName("Maria");
        assert.ok(await screen.findByRole("dialog", { name: "Profile saved" }));
        assert.equal(accountType(), roleName);
        assert.ok(document.querySelector(`.${layoutClass}`));
        assert.equal(document.querySelector(".customer-app:not(.admin-app):not(.manager-app)"), null, "never the Customer layout");
    });
}

// Bug 2: the Staff heading rule styles only the actions container, never the title block.

const styles = await readFile(new URL("../src/styles.css", import.meta.url), "utf8");
const managerHeadingRules = styles.split("\n").filter((line) => line.startsWith(".manager-app .reservations-heading"));

test("H116 the Staff heading flex rule targets only the actions container", () => {
    assert.doesNotMatch(styles, /\.manager-app \.reservations-heading > div:last-child/);
    assert.ok(managerHeadingRules.some((line) => line.startsWith(".manager-app .reservations-heading > .reservations-heading-actions {")));
});

const staffHeading = (props: Record<string, unknown>) => {
    const host = document.createElement("div");
    host.className = "manager-app customer-app";
    document.body.append(host);
    render(createElement(PageHeading, props), { container: host });
    const style = document.createElement("style");
    style.dataset.h116 = "";
    style.textContent = managerHeadingRules.join("\n");
    document.head.append(style);
    return host.querySelector(".reservations-heading") as HTMLElement;
};

test("H116 without actions the title block is not matched, so the title and description stack", () => {
    const heading = staffHeading({ title: "Rooms", description: "Rooms at the hotel with their rates and current status." });
    const textBlock = heading.firstElementChild as HTMLElement;
    assert.equal(heading.children.length, 1, "no actions container");
    for (const line of managerHeadingRules) {
        const selector = line.slice(0, line.indexOf("{")).trim();
        assert.equal(textBlock.matches(selector), false, `${selector} must not match the text block`);
    }
    assert.notEqual(getComputedStyle(textBlock).display, "flex");
});

test("H116 with actions only the actions container is laid out in a row", () => {
    const heading = staffHeading({ title: "Dashboard", description: "Today at a glance.", actions: createElement("span", null, "Staff") });
    const [textBlock, actions] = [...heading.children] as HTMLElement[];
    assert.notEqual(getComputedStyle(textBlock).display, "flex");
    assert.equal(getComputedStyle(actions).display, "flex");
    assert.ok(actions.classList.contains("reservations-heading-actions"));
});

test("H116 Staff Rooms and Tables headings have no actions and keep h1 and description in one text block", async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/staff-assignments")) return json([]);
        return json([]);
    }) as typeof fetch;
    for (const kind of ["rooms", "tables"] as const) {
        render(createElement(MemoryRouter, null, createElement(auth.AuthContext.Provider, { value: { user: person("Staff"), loading: false, error: "", sessionWarning: false, login: async () => {}, register: async () => {}, logout: async () => {}, updateProfile: async () => {} } }, createElement(StaffInventoryPage, { kind }))));
        const title = await screen.findByRole("heading", { level: 1, name: kind === "rooms" ? "Rooms" : "Tables" });
        const heading = title.closest(".reservations-heading") as HTMLElement;
        assert.equal(heading.querySelector(".reservations-heading-actions"), null);
        assert.equal(title.parentElement, heading.firstElementChild);
        assert.ok(within(title.parentElement as HTMLElement).getByText(/at the/), "description sits under the title in the same block");
        cleanup();
    }
});

// Bug 3: the Dine page search box is a <label>; it must undo the global label column and semibold weight.

const customerTheme = await readFile(new URL("../src/customer-theme.css", import.meta.url), "utf8");
const ruleBody = (css: string, selector: string) => {
    const match = new RegExp(`(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`).exec(css);
    assert.ok(match, `${selector} rule exists`);
    return match![1];
};

test("H116 .dine-search is a row with no gap and regular weight; the icon is vertically centred inside the field", () => {
    const search = ruleBody(customerTheme, ".dine-search");
    assert.match(search, /display:\s*flex/);
    assert.match(search, /flex-direction:\s*row/);
    assert.match(search, /gap:\s*0/);
    assert.match(search, /font-weight:\s*var\(--font-weight-regular, 400\)/);
    const icon = ruleBody(customerTheme, ".dine-search-icon");
    assert.match(icon, /position:\s*absolute/);
    assert.match(icon, /top:\s*50%/);
    assert.match(icon, /transform:\s*translateY\(-50%\)/);
    assert.match(icon, /left:\s*14px/);
    const input = ruleBody(customerTheme, ".dine-search input");
    assert.match(input, /padding:\s*0 14px 0 42px/, "the icon stays inside the input's left padding");
    assert.match(input, /font-weight:\s*var\(--font-weight-regular, 400\)/);
});

test("H116 in the DOM the Dine search label lays out as a row and beats the global label rule", async () => {
    const globalLabel = /(?:^|\n)(label \{[^}]*\})/.exec(styles)?.[1];
    assert.ok(globalLabel, "the global label rule still exists");
    const style = document.createElement("style");
    style.dataset.h116 = "";
    // Same order as the app: styles.css, then customer-theme.css.
    style.textContent = [globalLabel,
        `.dine-search {${ruleBody(customerTheme, ".dine-search")}}`,
        `.dine-search-icon {${ruleBody(customerTheme, ".dine-search-icon")}}`].join("\n");
    document.head.append(style);
    const { RestaurantDiscovery } = await vite.ssrLoadModule("/src/components/RestaurantDiscovery.tsx");
    globalThis.fetch = (async () => json([])) as typeof fetch;
    render(createElement(MemoryRouter, null, createElement(auth.AuthContext.Provider, { value: { user: null, loading: false, error: "", sessionWarning: false, login: async () => {}, register: async () => {}, logout: async () => {}, updateProfile: async () => {} } }, createElement(RestaurantDiscovery))));
    const input = await screen.findByRole("searchbox", { name: "Search restaurants" });
    const label = input.closest("label") as HTMLElement;
    assert.ok(label.classList.contains("dine-search"));
    const icon = label.querySelector(".dine-search-icon") as Element;
    assert.equal(getComputedStyle(label).flexDirection, "row");
    assert.equal(getComputedStyle(label).gap, "0px");
    assert.equal(getComputedStyle(icon).top, "50%");
    assert.equal(getComputedStyle(icon).transform, "translateY(-50%)");
});
