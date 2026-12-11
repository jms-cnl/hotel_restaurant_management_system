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

type FakeWindow = ReturnType<typeof createFakeEventTarget> & { location: { href: string }; history: { go: (delta: number) => void } };
type FakeDocument = ReturnType<typeof createFakeEventTarget>;
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A registry wired to fake window/document and a scripted in-app prompt (answers are consumed in order). */
function setup(answers: boolean[], href = "https://stayease.test/current") {
    const win = createFakeEventTarget() as FakeWindow;
    const deltas: number[] = [];
    win.location = { href };
    win.history = { go: (delta) => { deltas.push(delta); } };
    const doc = createFakeEventTarget() as FakeDocument;
    let prompts = 0;
    const registry = createDirtyFormRegistry(win as never, doc as never, async () => { prompts += 1; return answers.shift() ?? false; });
    return { win, doc, registry, deltas, prompts: () => prompts };
}

test("H109 navigation: a dirty form holds the link click, asks in the app, Stay keeps and Leave replays the click", async () => {
    const { doc, registry, prompts } = setup([false, true], "https://stayease.test/profile");
    const id = Symbol("profile");
    registry.setDirty(id, true);
    const kept = clickEvent("https://stayease.test/home", doc);
    doc.dispatch("click", kept);
    assert.equal(kept.prevented, true);
    assert.equal(kept.stopped, true);
    await flush();
    assert.equal(prompts(), 1);
    assert.equal(kept.replayed, 0, "Stay does not follow the link");
    const left = clickEvent("https://stayease.test/home", doc);
    doc.dispatch("click", left);
    await flush();
    assert.equal(prompts(), 2);
    assert.equal(left.replayed, 1, "Leave follows the same link once");
    assert.equal(left.replayPrevented, false, "the replayed click is not held again");
    registry.setDirty(id, false);
});

test("clean forms do not prompt or block in-app navigation", async () => {
    const { doc, prompts } = setup([false]);
    const event = clickEvent("https://stayease.test/next", doc);
    doc.dispatch("click", event);
    await flush();
    assert.equal(prompts(), 0);
    assert.equal(event.prevented, false);
});

const formExamples = [
    ["Customer room booking", { checkIn: "", checkOut: "", specialRequest: "", paymentStarted: false }, { checkIn: "2027-01-01", checkOut: "", specialRequest: "", paymentStarted: false }],
    ["Customer table booking", { date: "", startTime: "", endTime: "", specialRequest: "", paymentStarted: false }, { date: "2027-01-01", startTime: "", endTime: "", specialRequest: "", paymentStarted: false }],
    ["Customer combined booking", { roomId: "", checkIn: "", checkOut: "", tableId: "", date: "", startTime: "", endTime: "", paymentStarted: false }, { roomId: "8", checkIn: "", checkOut: "", tableId: "", date: "", startTime: "", endTime: "", paymentStarted: false }],
    ["Staff combined wizard", { room_id: "", check_in_date: "", check_out_date: "", table_id: "", reservation_date: "", start_time: "", end_time: "", guestId: "" }, { room_id: "8", check_in_date: "", check_out_date: "", table_id: "", reservation_date: "", start_time: "", end_time: "", guestId: "" }],
    ["Customer support", { subject: "", message: "" }, { subject: "Booking help", message: "" }],
    ["Profile edit", { first_name: "Ada", last_name: "Lovelace", phone: "" }, { first_name: "Ada B.", last_name: "Lovelace", phone: "" }],
    ["Change Password (boolean only)", false, true],
    ["Payment entry (boolean only)", false, true],
] as const;

for (const [label, initial, edited] of formExamples) {
    test(`${label} blocks navigation until the user chooses Leave`, async () => {
        const tracker = createDirtyFormTracker(initial);
        assert.equal(tracker.isDirty(edited), true);
        const { doc, registry } = setup([false, true]);
        const id = Symbol(label);
        registry.setDirty(id, tracker.isDirty(edited));
        const keep = clickEvent("https://stayease.test/next", doc);
        doc.dispatch("click", keep);
        await flush();
        assert.equal(keep.prevented, true);
        assert.equal(keep.replayed, 0);
        const leave = clickEvent("https://stayease.test/next", doc);
        doc.dispatch("click", leave);
        await flush();
        assert.equal(leave.replayed, 1);
        tracker.markClean(edited);
        registry.setDirty(id, false);
        assert.equal(tracker.isDirty(edited), false);
    });
}

test("beforeunload stays the browser's own prompt and is listened to only while a form is dirty", () => {
    const { win, registry, prompts } = setup([]);
    const id = Symbol("form");
    assert.equal(win.count("beforeunload"), 0);
    registry.setDirty(id, true);
    assert.equal(win.count("beforeunload"), 1);
    const unload = { prevented: false, returnValue: undefined as string | undefined, preventDefault() { this.prevented = true; } };
    win.dispatch("beforeunload", unload);
    assert.equal(unload.prevented, true);
    assert.equal(prompts(), 0, "no in-app prompt for closing the tab");
    registry.setDirty(id, false);
    assert.equal(win.count("beforeunload"), 0);
});

test("H109 browser back: the step is undone at once; Stay keeps the page, Leave goes back once", async () => {
    const { win, registry, deltas, prompts } = setup([false, true], "https://stayease.test/profile");
    const id = Symbol("form");
    registry.setDirty(id, true);
    const back = { stopped: false, stopImmediatePropagation() { this.stopped = true; } };
    win.dispatch("popstate", back);
    assert.equal(back.stopped, true);
    assert.deepEqual(deltas, [1], "the Back step is reverted straight away");
    const revert = { stopped: false, stopImmediatePropagation() { this.stopped = true; } };
    win.dispatch("popstate", revert);
    assert.equal(revert.stopped, false, "the revert itself is not asked about");
    await flush();
    assert.equal(prompts(), 1);
    assert.deepEqual(deltas, [1], "Stay does not go back");

    win.dispatch("popstate", { stopped: false, stopImmediatePropagation() {} });
    win.dispatch("popstate", { stopped: false, stopImmediatePropagation() {} });
    await flush();
    assert.equal(prompts(), 2);
    assert.deepEqual(deltas, [1, 1, -1], "Leave repeats the Back step");
    const repeated = { stopped: false, stopImmediatePropagation() { this.stopped = true; } };
    win.dispatch("popstate", repeated);
    assert.equal(repeated.stopped, false, "the repeated Back step reaches the router");
    assert.equal(prompts(), 2);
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

/** A left click on a same-origin link; clicking the link again (a replay) goes back through the document's listeners. */
function clickEvent(href: string, doc: FakeDocument) {
    const event = {
        button: 0, defaultPrevented: false, prevented: false, stopped: false, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false,
        replayed: 0, replayPrevented: false,
        target: { closest: () => anchor },
        preventDefault() { this.prevented = true; },
        stopImmediatePropagation() { this.stopped = true; },
    };
    const anchor = {
        href, target: "", hasAttribute: () => false,
        click() {
            event.replayed += 1;
            const replay = { ...event, prevented: false, preventDefault() { event.replayPrevented = true; }, stopImmediatePropagation() {} };
            doc.dispatch("click", replay);
        },
    };
    return event;
}
