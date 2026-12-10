import assert from "node:assert/strict";
import test from "node:test";
import { createDirtyFormTracker, createDirtyFormRegistry } from "../src/dirtyForm.ts";

test("dirty tracker detects edits, reverts, and successful-submit reset", () => {
    const tracker = createDirtyFormTracker({ name: "Initial", phone: "" });
    assert.equal(tracker.isDirty({ name: "Changed", phone: "" }), true);
    assert.equal(tracker.isDirty({ name: "Initial", phone: "" }), false);
    tracker.markClean({ name: "Saved", phone: "123" });
    assert.equal(tracker.isDirty({ name: "Saved", phone: "123" }), false);
});

test("navigation asks once while dirty, keep blocks and leave allows", () => {
    const win = createFakeEventTarget() as ReturnType<typeof createFakeEventTarget> & { confirm: (message: string) => boolean; location: { href: string }; history: { go: () => void } };
    win.confirm = () => false;
    win.location = { href: "https://stayease.test/profile" };
    win.history = { go() {} };
    const doc = createFakeEventTarget() as ReturnType<typeof createFakeEventTarget> & { defaultView: typeof win };
    doc.defaultView = win;
    const registry = createDirtyFormRegistry(win as never, doc as never);
    const id = Symbol("profile");
    registry.setDirty(id, true);
    const event = clickEvent("https://stayease.test/home");
    doc.dispatch("click", event);
    assert.equal(event.prevented, true);
    assert.equal(event.stopped, true);
    win.confirm = () => true;
    const allowed = clickEvent("https://stayease.test/home");
    doc.dispatch("click", allowed);
    assert.equal(allowed.prevented, false);
    registry.setDirty(id, false);
});

test("clean forms do not prompt or block in-app navigation", () => {
    const win = createFakeEventTarget() as ReturnType<typeof createFakeEventTarget> & { confirm: () => boolean; location: { href: string }; history: { go: () => void } };
    let confirmations = 0;
    win.confirm = () => { confirmations++; return false; };
    win.location = { href: "https://stayease.test/current" };
    win.history = { go() {} };
    const doc = createFakeEventTarget() as ReturnType<typeof createFakeEventTarget> & { defaultView: typeof win };
    doc.defaultView = win;
    const registry = createDirtyFormRegistry(win as never, doc as never);
    const event = clickEvent("https://stayease.test/next");
    doc.dispatch("click", event);
    assert.equal(confirmations, 0);
    assert.equal(event.prevented, false);
});

const formExamples = [
    ["Customer room booking", { checkIn: "", checkOut: "", specialRequest: "", paymentStarted: false }, { checkIn: "2027-01-01", checkOut: "", specialRequest: "", paymentStarted: false }],
    ["Customer table booking", { tableId: "", date: "", startTime: "", endTime: "", specialRequest: "", paymentStarted: false }, { tableId: "4", date: "", startTime: "", endTime: "", specialRequest: "", paymentStarted: false }],
    ["Customer combined booking", { roomId: "", checkIn: "", checkOut: "", tableId: "", date: "", startTime: "", endTime: "", paymentStarted: false }, { roomId: "8", checkIn: "", checkOut: "", tableId: "", date: "", startTime: "", endTime: "", paymentStarted: false }],
    ["Staff combined wizard", { room_id: "", check_in_date: "", check_out_date: "", table_id: "", reservation_date: "", start_time: "", end_time: "", guestId: "" }, { room_id: "8", check_in_date: "", check_out_date: "", table_id: "", reservation_date: "", start_time: "", end_time: "", guestId: "" }],
    ["Customer support", { subject: "", message: "" }, { subject: "Booking help", message: "" }],
    ["Profile edit", { first_name: "Ada", last_name: "Lovelace", phone: "" }, { first_name: "Ada B.", last_name: "Lovelace", phone: "" }],
    ["Change Password (boolean only)", false, true],
    ["Payment entry (boolean only)", false, true],
] as const;

for (const [label, initial, edited] of formExamples) {
    test(`${label} blocks navigation until the user confirms leaving`, () => {
        const tracker = createDirtyFormTracker(initial);
        assert.equal(tracker.isDirty(edited), true);
        const win = createFakeEventTarget() as ReturnType<typeof createFakeEventTarget> & { confirm: () => boolean; location: { href: string }; history: { go: () => void } };
        win.confirm = () => false;
        win.location = { href: "https://stayease.test/current" };
        win.history = { go() {} };
        const doc = createFakeEventTarget() as ReturnType<typeof createFakeEventTarget> & { defaultView: typeof win };
        doc.defaultView = win;
        const registry = createDirtyFormRegistry(win as never, doc as never);
        const id = Symbol(label);
        registry.setDirty(id, tracker.isDirty(edited));
        const keep = clickEvent("https://stayease.test/next");
        doc.dispatch("click", keep);
        assert.equal(keep.prevented, true);
        assert.equal(tracker.isDirty(edited), true);
        win.confirm = () => true;
        const leave = clickEvent("https://stayease.test/next");
        doc.dispatch("click", leave);
        assert.equal(leave.prevented, false);
        tracker.markClean(edited);
        registry.setDirty(id, false);
        assert.equal(tracker.isDirty(edited), false);
    });
}

test("beforeunload listener exists only while at least one form is dirty", () => {
    const win = createFakeEventTarget() as ReturnType<typeof createFakeEventTarget> & { confirm: () => boolean; location: { href: string }; history: { go: () => void } };
    win.confirm = () => true;
    win.location = { href: "https://stayease.test/profile" };
    win.history = { go() {} };
    const doc = createFakeEventTarget() as ReturnType<typeof createFakeEventTarget> & { defaultView: typeof win };
    doc.defaultView = win;
    const registry = createDirtyFormRegistry(win as never, doc as never);
    const id = Symbol("form");
    assert.equal(win.count("beforeunload"), 0);
    registry.setDirty(id, true);
    assert.equal(win.count("beforeunload"), 1);
    const unload = { prevented: false, returnValue: undefined as string | undefined, preventDefault() { this.prevented = true; } };
    win.dispatch("beforeunload", unload);
    assert.equal(unload.prevented, true);
    registry.setDirty(id, false);
    assert.equal(win.count("beforeunload"), 0);
});

test("browser back can be kept without triggering a second confirmation", () => {
    const win = createFakeEventTarget() as ReturnType<typeof createFakeEventTarget> & { confirm: () => boolean; location: { href: string }; history: { go: (delta: number) => void } };
    let confirmations = 0;
    let reverseDelta = 0;
    win.confirm = () => { confirmations++; return false; };
    win.location = { href: "https://stayease.test/profile" };
    win.history = { go: (delta) => { reverseDelta = delta; } };
    const doc = createFakeEventTarget() as ReturnType<typeof createFakeEventTarget> & { defaultView: typeof win };
    doc.defaultView = win;
    const registry = createDirtyFormRegistry(win as never, doc as never);
    const id = Symbol("form");
    registry.setDirty(id, true);
    const back = { stopped: false, stopImmediatePropagation() { this.stopped = true; } };
    win.dispatch("popstate", back);
    assert.equal(back.stopped, true);
    assert.equal(reverseDelta, 1);
    win.dispatch("popstate", { stopped: false });
    assert.equal(confirmations, 1);
    registry.setDirty(id, false);
});

test("SessionWarning adds the unsaved line only when any form is dirty", async () => {
    const path = await import("path");
    const { createServer } = await import("vite");
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const vite = await createServer({ configFile: false, root: path.resolve(import.meta.dirname, ".."), optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false }, appType: "custom" });
    try {
        const [{ SessionWarning }, dirtyModule] = await Promise.all([vite.ssrLoadModule("/src/components/SessionWarning.tsx"), vite.ssrLoadModule("/src/dirtyForm.ts")]);
        assert.doesNotMatch(renderToStaticMarkup(createElement(SessionWarning)), /Unsaved changes will be lost/);
        const id = Symbol("support");
        dirtyModule.setDirtyForm(id, true);
        assert.match(renderToStaticMarkup(createElement(SessionWarning)), /Unsaved changes will be lost/);
        dirtyModule.setDirtyForm(id, false);
    } finally { await vite.close(); }
});

function createFakeEventTarget() {
    const listeners = new Map<string, Set<(event: never) => void>>();
    return {
        addEventListener(type: string, handler: (event: never) => void) { const list = listeners.get(type) ?? new Set(); list.add(handler); listeners.set(type, list); },
        removeEventListener(type: string, handler: (event: never) => void) { listeners.get(type)?.delete(handler); },
        count(type: string) { return listeners.get(type)?.size ?? 0; },
        dispatch(type: string, event: object) { for (const handler of listeners.get(type) ?? []) handler(event as never); },
    };
}

function clickEvent(href: string) {
    return {
        button: 0, defaultPrevented: false, prevented: false, stopped: false, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false,
        target: { closest: () => ({ href, target: "", hasAttribute: () => false }) },
        preventDefault() { this.prevented = true; },
        stopImmediatePropagation() { this.stopped = true; },
    };
}
