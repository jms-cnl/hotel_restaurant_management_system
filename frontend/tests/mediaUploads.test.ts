import assert from "node:assert/strict";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import { createServer } from "vite";

const vite = await createServer({ configFile: false, root: path.resolve(import.meta.dirname, ".."), optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false }, appType: "custom" });
const { prepareMediaUploads, uploadMediaSequentially, MAX_MEDIA_BYTES } = await vite.ssrLoadModule("/src/mediaUploads.ts");
const { MediaManager } = await vite.ssrLoadModule("/src/components/MediaManager.tsx");
test.after(async () => { await vite.close(); });

const image = (name: string, type = "image/jpeg", size = 1024) => new File([new Uint8Array(size)], name, { type });

test("valid files are sorted by name with numeric awareness so _1 goes first", () => {
    const { valid } = prepareMediaUploads([image("room_101_10.jpg"), image("room_101_2.png", "image/png"), image("room_101_1.webp", "image/webp"), image("room_101_3.jpg")]);
    assert.deepEqual(valid.map((file: File) => file.name), ["room_101_1.webp", "room_101_2.png", "room_101_3.jpg", "room_101_10.jpg"]);
});

test("files with a wrong type or over 5 MB are skipped and listed with a reason", () => {
    const { valid, skipped } = prepareMediaUploads([image("notes.pdf", "application/pdf"), image("huge.jpg", "image/jpeg", MAX_MEDIA_BYTES + 1), image("ok.jpg"), image("edge.jpg", "image/jpeg", MAX_MEDIA_BYTES)]);
    assert.deepEqual(valid.map((file: File) => file.name), ["edge.jpg", "ok.jpg"]);
    assert.equal(skipped.length, 2);
    assert.equal(skipped[0].name, "notes.pdf");
    assert.match(skipped[0].reason, /JPG, PNG or WebP/);
    assert.equal(skipped[1].name, "huge.jpg");
    assert.match(skipped[1].reason, /5 MB/);
});

test("files upload one at a time in the given order with progress", async () => {
    const events: string[] = [];
    let active = 0;
    const result = await uploadMediaSequentially([image("a_1.jpg"), image("a_2.jpg"), image("a_3.jpg")], async (file: File) => {
        active += 1;
        assert.equal(active, 1, "uploads must not overlap");
        events.push(`start ${file.name}`);
        await new Promise((resolve) => setTimeout(resolve, 5));
        events.push(`end ${file.name}`);
        active -= 1;
    }, (current: number, total: number) => events.push(`progress ${current}/${total}`));
    assert.deepEqual(events, ["progress 1/3", "start a_1.jpg", "end a_1.jpg", "progress 2/3", "start a_2.jpg", "end a_2.jpg", "progress 3/3", "start a_3.jpg", "end a_3.jpg"]);
    assert.deepEqual(result, { uploaded: 3, failed: [] });
});

test("a failed file does not stop the rest and is reported with the server message", async () => {
    const attempted: string[] = [];
    const result = await uploadMediaSequentially([image("a_1.jpg"), image("a_2.jpg"), image("a_3.jpg")], async (file: File) => {
        attempted.push(file.name);
        if (file.name === "a_2.jpg") throw new Error("Image upload failed: storage unavailable");
    });
    assert.deepEqual(attempted, ["a_1.jpg", "a_2.jpg", "a_3.jpg"]);
    assert.deepEqual(result, { uploaded: 2, failed: [{ name: "a_2.jpg", message: "Image upload failed: storage unavailable" }] });
});

test("managers see a keyboard-accessible multi-file drop zone; read-only views do not", () => {
    const managed = renderToStaticMarkup(createElement(MediaManager, { entityType: "room", entityId: 1, manager: true }));
    const readOnly = renderToStaticMarkup(createElement(MediaManager, { entityType: "room", entityId: 1, manager: false }));
    assert.match(managed, /<button[^>]*aria-label="Upload images[^"]*"/);
    assert.match(managed, /<input[^>]*type="file"[^>]*multiple/);
    assert.doesNotMatch(readOnly, /Upload images/);
    assert.doesNotMatch(readOnly, /type="file"/);
});
