import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { rtl, vite } from "./helpers/dom.ts";

const { render, screen, cleanup, fireEvent, act } = rtl;
const a11y = await vite.ssrLoadModule("/src/accessibility.ts");
const theme = await vite.ssrLoadModule("/src/theme.ts");
const auth = await vite.ssrLoadModule("/src/auth.tsx");
const { CustomerLayout } = await vite.ssrLoadModule("/src/components/CustomerLayout.tsx");
const { StaffLayout } = await vite.ssrLoadModule("/src/components/StaffLayout.tsx");
const { AdminLayout } = await vite.ssrLoadModule("/src/components/AdminLayout.tsx");
const { CustomerAuthPage } = await vite.ssrLoadModule("/src/components/CustomerAuthPage.tsx");

const html = document.documentElement;
const originalFetch = globalThis.fetch;
const originalMatchMedia = window.matchMedia;
const stored = () => JSON.parse(localStorage.getItem(a11y.A11Y_STORAGE_KEY) ?? "null");

test.beforeEach(() => {
    globalThis.fetch = (async () => new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } })) as typeof fetch;
    localStorage.clear();
    a11y.resetA11y();
    theme.nextTheme("light"); // Always lands on dark.
    localStorage.clear();
});
test.afterEach(() => {
    cleanup();
    globalThis.fetch = originalFetch;
    Object.defineProperty(window, "matchMedia", { value: originalMatchMedia, configurable: true, writable: true });
});
test.after(async () => { await vite.close(); });

/** A controllable (prefers-reduced-motion: reduce) query. */
function fakeMotionQuery(initial: boolean) {
    const listeners = new Set<() => void>();
    const query = {
        matches: initial,
        media: a11y.REDUCED_MOTION_QUERY,
        addEventListener: (_type: string, listener: () => void) => { listeners.add(listener); },
        removeEventListener: (_type: string, listener: () => void) => { listeners.delete(listener); },
    };
    Object.defineProperty(window, "matchMedia", { value: () => query, configurable: true, writable: true });
    return { query, listeners, set(matches: boolean) { query.matches = matches; listeners.forEach((listener) => listener()); } };
}

// accessibility.ts

test("H114 settings: defaults when nothing is stored", () => {
    assert.deepEqual(a11y.DEFAULT_A11Y_SETTINGS, { textSize: "default", highContrast: false, reduceMotion: "system", underlineLinks: false });
    assert.deepEqual(a11y.parseA11ySettings(null), a11y.DEFAULT_A11Y_SETTINGS);
    assert.deepEqual(a11y.readStoredA11y({ getItem: () => null }), a11y.DEFAULT_A11Y_SETTINGS);
    assert.equal(a11y.A11Y_STORAGE_KEY, "hrm-a11y");
});

test("H114 settings: bad JSON falls back to defaults and partial JSON keeps only the valid fields", () => {
    for (const raw of ["{oops", "[]", "42", "\"large\"", "null", ""]) assert.deepEqual(a11y.parseA11ySettings(raw), a11y.DEFAULT_A11Y_SETTINGS, raw);
    assert.deepEqual(a11y.parseA11ySettings(JSON.stringify({ textSize: "large", highContrast: "yes", underlineLinks: true })),
        { textSize: "large", highContrast: false, reduceMotion: "system", underlineLinks: true });
    assert.deepEqual(a11y.parseA11ySettings(JSON.stringify({ textSize: "huge", highContrast: true, reduceMotion: "off" })),
        { textSize: "default", highContrast: true, reduceMotion: "system", underlineLinks: false });
    assert.deepEqual(a11y.parseA11ySettings(JSON.stringify({ textSize: "xlarge", reduceMotion: "on" })),
        { textSize: "xlarge", highContrast: false, reduceMotion: "on", underlineLinks: false });
});

test("H114 settings: storage failures are ignored and the settings still apply", () => {
    const blocked = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
    assert.deepEqual(a11y.readStoredA11y(blocked), a11y.DEFAULT_A11Y_SETTINGS);
    assert.doesNotThrow(() => a11y.storeA11y({ ...a11y.DEFAULT_A11Y_SETTINGS, highContrast: true }, blocked));
    assert.equal(a11y.updateA11y({ highContrast: true }, blocked).highContrast, true);
    assert.equal(html.dataset.contrast, "high");
});

test("H114 settings: one JSON value is stored under hrm-a11y", () => {
    const writes: [string, string][] = [];
    a11y.updateA11y({ textSize: "large", underlineLinks: true }, { setItem: (key: string, value: string) => writes.push([key, value]) });
    assert.equal(writes.length, 1);
    assert.equal(writes[0][0], "hrm-a11y");
    assert.deepEqual(JSON.parse(writes[0][1]), { textSize: "large", highContrast: false, reduceMotion: "system", underlineLinks: true });
});

test("H114 settings: every setting is applied as an attribute on the root", () => {
    const root = { dataset: {} as Record<string, string> };
    a11y.applyA11y(a11y.DEFAULT_A11Y_SETTINGS, root, false);
    assert.deepEqual(root.dataset, { textSize: "default" });
    a11y.applyA11y({ textSize: "xlarge", highContrast: true, reduceMotion: "on", underlineLinks: true }, root, false);
    assert.deepEqual(root.dataset, { textSize: "xlarge", contrast: "high", reduceMotion: "on", underlineLinks: "on" });
    a11y.applyA11y({ textSize: "large", highContrast: false, reduceMotion: "system", underlineLinks: false }, root, false);
    assert.deepEqual(root.dataset, { textSize: "large" });
    a11y.applyA11y({ ...a11y.DEFAULT_A11Y_SETTINGS }, root, true);
    assert.equal(root.dataset.reduceMotion, "on", "system + an OS preference for reduced motion turns it on");
    assert.doesNotThrow(() => a11y.applyA11y(a11y.DEFAULT_A11Y_SETTINGS, { get dataset(): Record<string, string> { throw new Error("no document"); } }));
});

test("H114 settings: initAccessibility applies stored values before render and follows the OS reduced-motion setting", () => {
    const motion = fakeMotionQuery(false);
    a11y.initAccessibility({ getItem: () => JSON.stringify({ textSize: "large", underlineLinks: true }) });
    assert.equal(html.dataset.textSize, "large");
    assert.equal(html.dataset.underlineLinks, "on");
    assert.equal(html.dataset.reduceMotion, undefined);
    assert.equal(a11y.prefersReducedMotion(), false);
    assert.equal(a11y.scrollBehavior(), "smooth");
    motion.set(true);
    assert.equal(html.dataset.reduceMotion, "on");
    assert.equal(a11y.scrollBehavior(), "auto");
    motion.set(false);
    assert.equal(html.dataset.reduceMotion, undefined);
    a11y.updateA11y({ reduceMotion: "on" }, { setItem() {} });
    assert.equal(html.dataset.reduceMotion, "on", "Always reduce wins over the device");
    assert.equal(a11y.prefersReducedMotion(), true);
    a11y.initAccessibility({ getItem: () => null });
    assert.equal(motion.listeners.size, 1, "re-initialising replaces the listener");
});

test("H114 settings: main.tsx applies the settings with the theme before React renders", () => {
    const main = readFileSync(path.resolve(import.meta.dirname, "../src/main.tsx"), "utf8");
    assert.ok(main.indexOf("initAccessibility();") > main.indexOf("applyTheme(readStoredTheme());"));
    assert.ok(main.indexOf("initAccessibility();") < main.indexOf("createRoot("));
    for (const file of ["components/PhotoHero.tsx", "components/CustomerReservations.tsx"]) {
        const source = readFileSync(path.resolve(import.meta.dirname, "../src", file), "utf8");
        assert.doesNotMatch(source, /prefers-reduced-motion/, `${file} uses the shared helper`);
        assert.match(source, /scrollBehavior\(\)/);
    }
});

// The settings panel, in every layout and the auth page.

const user = (role: string) => ({ user_id: `${role}-1`, first_name: "Sam", last_name: role, email: `${role}@example.test`, role: { role_name: role } });
const shell = (child: unknown, signedIn: unknown) => createElement(MemoryRouter, { initialEntries: ["/home"] },
    createElement(auth.AuthContext.Provider, { value: { user: signedIn, loading: false, error: "", sessionWarning: false, login: async () => {}, register: async () => true, logout: async () => {}, updateProfile: async () => {} } }, child));
const places = [
    { name: "Customer layout", element: () => shell(createElement(CustomerLayout, null, createElement("h1", null, "Page")), user("Customer")) },
    { name: "signed-out Customer layout", element: () => shell(createElement(CustomerLayout, null, createElement("h1", null, "Page")), null) },
    { name: "Staff layout", element: () => shell(createElement(StaffLayout, null, createElement("h1", null, "Page")), user("Staff")) },
    { name: "Admin layout", element: () => shell(createElement(AdminLayout, null, createElement("h1", null, "Page")), user("Admin")) },
    { name: "auth page", element: () => shell(createElement(CustomerAuthPage, null, createElement("form", { className: "auth-card" }, createElement("label", null, "Email", createElement("input", { type: "email" })))), null) },
];

const openPanel = () => {
    const button = screen.getByRole("button", { name: "Accessibility settings" });
    button.focus();
    fireEvent.click(button);
    return { button, dialog: screen.getByRole("dialog", { name: "Accessibility" }) };
};

for (const place of places) {
    test(`H114 panel (${place.name}): opens next to the theme toggle, traps focus, closes with Escape and Close, returns focus`, () => {
        render(place.element());
        const button = screen.getByRole("button", { name: "Accessibility settings" });
        assert.equal(button.nextElementSibling, screen.getByRole("button", { name: "Switch to light mode" }), "sits right before ThemeToggle");
        assert.equal(button.getAttribute("aria-haspopup"), "dialog");
        assert.ok(button.querySelector("svg[aria-hidden='true']"));
        assert.equal(button.querySelector(".a11y-settings-label")?.textContent, "Accessibility");

        const { dialog } = openPanel();
        assert.equal(dialog.getAttribute("aria-modal"), "true");
        assert.equal(button.getAttribute("aria-expanded"), "true");
        const close = screen.getByRole("button", { name: "Close" });
        const reset = screen.getByRole("button", { name: "Reset to defaults" });
        assert.equal(document.activeElement, close);
        reset.focus();
        fireEvent.keyDown(reset, { key: "Tab" });
        assert.equal(document.activeElement, close, "Tab from the last control wraps to the first");
        fireEvent.keyDown(close, { key: "Tab", shiftKey: true });
        assert.equal(document.activeElement, reset, "Shift+Tab from the first control wraps to the last");

        fireEvent.keyDown(dialog, { key: "Escape" });
        assert.equal(screen.queryByRole("dialog"), null);
        assert.equal(document.activeElement, button);
        assert.equal(button.getAttribute("aria-expanded"), "false");

        openPanel();
        fireEvent.click(screen.getByRole("button", { name: "Close" }));
        assert.equal(screen.queryByRole("dialog"), null);
        assert.equal(document.activeElement, button);
    });
}

test("H114 panel: each control changes the html attribute and storage at once; reset restores the defaults", () => {
    fakeMotionQuery(false);
    render(places[0].element());
    openPanel();
    const group = (name: string) => screen.getByRole("group", { name });
    assert.ok(group("Text size") && group("Reduce motion") && group("Theme"));
    assert.equal(document.querySelector(".a11y-preview")?.textContent, "Aa");
    assert.equal((screen.getByRole("radio", { name: "Default" }) as HTMLInputElement).checked, true);

    fireEvent.click(screen.getByRole("radio", { name: "Large" }));
    assert.equal(html.dataset.textSize, "large");
    assert.equal(stored().textSize, "large");
    fireEvent.click(screen.getByRole("radio", { name: "Extra large" }));
    assert.equal(html.dataset.textSize, "xlarge");
    assert.equal(stored().textSize, "xlarge");

    const contrast = screen.getByRole("switch", { name: "High contrast" }) as HTMLInputElement;
    fireEvent.click(contrast);
    assert.equal(html.dataset.contrast, "high");
    assert.equal(contrast.getAttribute("aria-checked"), "true");
    assert.equal(stored().highContrast, true);

    fireEvent.click(screen.getByRole("radio", { name: "Always reduce" }));
    assert.equal(html.dataset.reduceMotion, "on");
    assert.equal(stored().reduceMotion, "on");
    fireEvent.click(screen.getByRole("radio", { name: "Follow my device" }));
    assert.equal(html.dataset.reduceMotion, undefined);
    assert.equal(stored().reduceMotion, "system");

    fireEvent.click(screen.getByRole("switch", { name: "Underline links" }));
    assert.equal(html.dataset.underlineLinks, "on");
    assert.equal(stored().underlineLinks, true);

    fireEvent.click(screen.getByRole("button", { name: "Reset to defaults" }));
    assert.deepEqual(stored(), a11y.DEFAULT_A11Y_SETTINGS);
    assert.equal(html.dataset.textSize, "default");
    assert.equal(html.dataset.contrast, undefined);
    assert.equal(html.dataset.reduceMotion, undefined);
    assert.equal(html.dataset.underlineLinks, undefined);
    assert.equal((screen.getByRole("radio", { name: "Default" }) as HTMLInputElement).checked, true);
    assert.equal((screen.getByRole("switch", { name: "High contrast" }) as HTMLInputElement).checked, false);
});

test("H114 panel: the theme choice and ThemeToggle stay in sync both ways", () => {
    render(places[2].element());
    openPanel();
    const light = screen.getByRole("radio", { name: "Light" }) as HTMLInputElement;
    const dark = screen.getByRole("radio", { name: "Dark" }) as HTMLInputElement;
    assert.equal(dark.checked, true);
    fireEvent.click(light);
    assert.equal(html.dataset.theme, "light");
    assert.equal(localStorage.getItem(theme.THEME_STORAGE_KEY), "light");
    const toggle = screen.getByRole("button", { name: "Switch to dark mode" });
    fireEvent.click(toggle);
    assert.equal(html.dataset.theme, "dark");
    assert.equal(dark.checked, true, "the dialog follows ThemeToggle");
    assert.ok(screen.getByRole("button", { name: "Switch to light mode" }));
});

test("H114 panel: settings changed in another tab are picked up", () => {
    render(places[0].element());
    openPanel();
    act(() => { window.dispatchEvent(new window.StorageEvent("storage", { key: "hrm-a11y", newValue: JSON.stringify({ textSize: "large", highContrast: true }) })); });
    assert.equal(html.dataset.textSize, "large");
    assert.equal((screen.getByRole("radio", { name: "Large" }) as HTMLInputElement).checked, true);
    assert.equal((screen.getByRole("switch", { name: "High contrast" }) as HTMLInputElement).checked, true);
});

// Skip link.

for (const place of places) {
    test(`H114 skip link (${place.name}): first focusable element, moves focus to the main region`, () => {
        const { container } = render(place.element());
        const first = container.querySelector<HTMLElement>("a[href], button, input, select, textarea, [tabindex]:not([tabindex='-1'])");
        assert.equal(first?.textContent, "Skip to main content");
        assert.equal(first?.getAttribute("href"), "#main-content");
        const main = container.querySelector("main#main-content");
        assert.ok(main, "the main region is the target");
        assert.equal(main.getAttribute("tabindex"), "-1");
        fireEvent.click(first!);
        assert.equal(document.activeElement, main);
    });
}

// CSS.

const src = path.resolve(import.meta.dirname, "../src");
const css = Object.fromEntries(readdirSync(src).filter((name) => name.endsWith(".css")).map((name) => [name, readFileSync(path.join(src, name), "utf8")]));
const squash = (text: string) => text.replace(/\s+/g, " ");

test("H114 CSS: text size, reduce motion, underline and high-contrast rules exist", () => {
    const dark = squash(css["customer-theme.css"]);
    assert.ok(dark.includes('html[data-text-size="large"] { font-size: 112.5%; }'));
    assert.ok(dark.includes('html[data-text-size="xlarge"] { font-size: 125%; }'));
    assert.ok(dark.includes('html[data-reduce-motion="on"] *, html[data-reduce-motion="on"] *::before, html[data-reduce-motion="on"] *::after { animation: none !important; transition: none !important; scroll-behavior: auto !important; }'));
    assert.ok(dark.includes("html[data-underline-links] a { text-decoration: underline;"));
    assert.match(dark, /html\[data-contrast="high"\] :focus-visible \{ outline: 2px solid/);
    assert.match(dark, /html\[data-contrast="high"\]:not\(\[data-theme="light"\]\) \.reservation-status/);
    assert.match(dark, /html\[data-contrast="high"\]:not\(\[data-theme="light"\]\) \.availability-day\.is-available/);
    assert.match(dark, /\.skip-link:focus/);
    const light = squash(css["light-shared.css"]);
    assert.match(light, /html\[data-theme="light"\]\[data-contrast="high"\] \{[^}]*--light-text: #000000;/);
    assert.match(light, /html\[data-theme="light"\]\[data-contrast="high"\] :focus-visible \{ outline: 2px solid var\(--light-hc-focus\)/);
});

test("H114 CSS: light high-contrast rules live only in light-*.css and use --light-* tokens", () => {
    for (const [name, text] of Object.entries(css)) {
        const hasLightContrast = /data-theme="light"\]\[data-contrast="high"\]|data-contrast="high"\]\[data-theme="light"\]/.test(text);
        if (!name.startsWith("light-")) assert.equal(hasLightContrast, false, `${name} has no light high-contrast rules`);
    }
    const rules = [...squash(css["light-shared.css"]).matchAll(/(html\[data-theme="light"\]\[data-contrast="high"\][^{]*)\{([^}]*)\}/g)];
    assert.ok(rules.length >= 5);
    for (const [, selector, body] of rules) {
        if (selector.trim() === 'html[data-theme="light"][data-contrast="high"]') continue; // The token block itself.
        assert.doesNotMatch(body, /#[0-9a-f]{3,8}\b|rgb\(/i, `${selector} uses tokens only`);
    }
    for (const [name, text] of Object.entries(css)) {
        if (name.startsWith("light-")) continue;
        assert.doesNotMatch(text, /html\[data-theme="light"\][^{]*\[data-contrast/, `${name} keeps light colours out`);
    }
});

test("H114 CSS: font sizes scale; only SVG chart labels and one decorative glyph stay in px", () => {
    const leftovers = Object.entries(css).flatMap(([name, text]) => [...text.matchAll(/^.*font-size:\s*[^;]*\dpx[^;]*;.*$/gm)].map((match) => `${name}: ${match[0].trim()}`));
    assert.ok(leftovers.length > 0);
    for (const line of leftovers) assert.match(line, /dashboard-chart|^admin-theme\.css: font-size:40px;/, line);
});
