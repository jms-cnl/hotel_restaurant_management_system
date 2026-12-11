import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import { createServer } from "vite";
import path from "node:path";

const vite = await createServer({ configFile: false, root: path.resolve(import.meta.dirname, ".."), optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false }, appType: "custom" });
const { AdminPanelFeedback } = await vite.ssrLoadModule("/src/components/AdminUsersPage.tsx");
test.after(async () => { await vite.close(); });

test("assignment errors render in Staff Assignments while load errors remain in Users (success notices are dialogs since H105)", () => {
    const markup = renderToStaticMarkup(createElement("main", null,
        createElement("section", null,
            createElement("h2", null, "Users"),
            createElement(AdminPanelFeedback, { label: "Users messages", error: "Unable to load users." })),
        createElement("section", null,
            createElement("h2", null, "Staff Assignments"),
            createElement(AdminPanelFeedback, { label: "Staff Assignments messages", error: "Unable to add staff assignment." }))));
    const groupMarkup = (label: string) => {
        const start = markup.indexOf(`<div role="group" aria-label="${label}">`);
        const next = markup.indexOf('<div role="group"', start + 1);
        return start < 0 ? "" : markup.slice(start, next < 0 ? markup.length : next);
    };
    const usersMarkup = groupMarkup("Users messages");
    const assignmentsMarkup = groupMarkup("Staff Assignments messages");
    assert.match(usersMarkup, /Unable to load users\./);
    assert.doesNotMatch(usersMarkup, /Unable to add staff assignment\./);
    assert.match(assignmentsMarkup, /Unable to add staff assignment\./);
    assert.doesNotMatch(assignmentsMarkup, /Unable to load users\./);
});
