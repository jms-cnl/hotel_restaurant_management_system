import assert from "node:assert/strict";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import { createServer } from "vite";

const vite = await createServer({ configFile: false, root: path.resolve(import.meta.dirname, ".."), optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false }, appType: "custom" });
const page = await vite.ssrLoadModule("/src/components/AdminPropertySettingsPage.tsx");
const media = await vite.ssrLoadModule("/src/components/MediaManager.tsx");
test.after(async () => { await vite.close(); });

const hotel = { hotel_id: 8, name: "Maison Valment", address: "1 Main St", description: "", contact_number: "555", email: "", status: "Active" };
const props = { hotel, onSave: () => {}, saving: false, error: "", notice: "" };

test("Admin Property Settings renders the hotel Images panel with a drop zone below the settings form", () => {
    const markup = renderToStaticMarkup(createElement(page.LoadedPropertySettings, props));
    const section = markup.match(/^<section class="admin-crud-page property-settings-page">([\s\S]*)<\/section>$/);
    assert.ok(section, "the media panel sits inside the Property settings section");
    const body = section[1];
    assert.ok(body.indexOf("Save changes") < body.indexOf('class="media-manager"'), "Images panel comes after the settings form");
    assert.match(body, /<div class="media-manager"><h3>Images<\/h3>/);
    assert.match(body, /<div class="media-dropzone"><button[^>]*aria-label="Upload images[^"]*"/);
    assert.match(body, /<input[^>]*type="file"[^>]*multiple/);
});

test("Admin Property Settings manages media for the loaded hotel", () => {
    const tree = page.LoadedPropertySettings(props);
    const manager = tree.props.children;
    assert.equal(manager.type, media.MediaManager);
    assert.deepEqual(manager.props, { entityType: "hotel", entityId: 8, manager: true });
});
