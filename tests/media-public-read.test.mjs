import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import { createServer, request as httpRequest } from "node:http";

process.env.SUPABASE_URL = "https://example.supabase.co";
process.env.SUPABASE_KEY = "sb_publishable_test-business-data";

const [{ default: mediaRouter }, authMiddleware] = await Promise.all([
    import("../dist/routes/media.routes.js"),
    import("../dist/middleware/auth.middleware.js"),
]);
const app = express();
app.use("/api/media", mediaRouter);
const server = createServer(app);
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const baseUrl = `http://127.0.0.1:${server.address().port}/api/media`;
test.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
const request = (path, method = "GET") => new Promise((resolve, reject) => {
    const req = httpRequest(`${baseUrl}${path}`, { method }, (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => resolve({ status: res.statusCode, json: async () => JSON.parse(Buffer.concat(chunks).toString() || "null") }));
    });
    req.on("error", reject);
    req.end();
});

const entityIds = { hotel: ["hotel", 7], room: ["room", 12], restaurant: ["restaurant", 5] };
const jsonResponse = (body) => new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json", "Content-Range": "0-0/1" } });
const withMockSupabase = async (run) => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (input, init = {}) => {
        const url = new URL(String(input));
        if (url.pathname.startsWith("/rest/v1/") && url.searchParams.has("select")) {
            const table = url.pathname.split("/").at(-1);
            if (table === "media") {
                const entity = Object.entries(entityIds).find(([type]) => url.searchParams.has(`${type}_id`));
                const [type, id] = entity ?? ["hotel", 7];
                return jsonResponse([{ media_id: 2, [`${type}_id`]: id, image_type: "JPG", storage_bucket: "reservation-media", storage_path: `${type}s/${id}/photo.jpg`, file_size: 20, is_primary: true, display_order: 0 }]);
            }
            const [type, id] = Object.entries(entityIds).find(([type]) => table === (type === "table" ? "restaurant_table" : type)) ?? ["hotel", 7];
            return jsonResponse([{ [`${type}_id`]: id }]);
        }
        if (url.pathname.startsWith("/storage/v1/object/sign/")) return jsonResponse({ signedURL: "/signed/photo?token=ok" });
        throw new Error(`Unexpected ${init.method ?? "GET"} ${url.pathname}`);
    };
    try { await run(); } finally { globalThis.fetch = originalFetch; }
};

for (const type of ["hotel", "room", "restaurant"]) {
    test(`logged-out GET media for ${type} returns signed media without storage fields`, async () => {
        await withMockSupabase(async () => {
            const response = await request(`/${type}/${entityIds[type][1]}`);
            assert.equal(response.status, 200);
            const [media] = await response.json();
            assert.match(media.url, /token=ok/);
            assert.equal(Object.hasOwn(media, "storage_bucket"), false);
            assert.equal(Object.hasOwn(media, "storage_path"), false);
        });
    });
}

test("GET media route uses optional authentication for logged-in requests", async () => {
    const route = mediaRouter.stack.find((layer) => layer.route?.path === "/:entityType/:entityId" && layer.route.methods.get)?.route;
    assert.ok(route);
    assert.equal(route.stack[0].handle, authMiddleware.optionalAuthenticate);
    await withMockSupabase(async () => {
        const req = { headers: {}, method: "GET", params: { entityType: "hotel", entityId: "7" }, auth: { roleName: "Customer", accessToken: "verified-user-token" } };
        let finish;
        const responseDone = new Promise((resolve) => { finish = resolve; });
        const res = { statusCode: 200, body: undefined, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; finish(); return this; } };
        await route.stack[0].handle(req, res, () => route.stack[1].handle(req, res, () => undefined));
        await responseDone;
        assert.equal(res.statusCode, 200);
        assert.equal(res.body[0].media_id, 2);
        assert.match(res.body[0].url, /token=ok/);
    });
});

test("logged-out media writes remain unauthorized and Customer/Staff remain forbidden", async () => {
    const routes = [
        ["/:entityType/:entityId", "post"], ["/:id/file", "put"], ["/:id/primary", "patch"], ["/:id/order", "patch"], ["/:id", "delete"],
    ];
    for (const [path, method] of routes) {
        const response = await request(path === "/:entityType/:entityId" ? "/hotel/7" : path === "/:id/file" ? "/2/file" : path === "/:id/primary" ? "/2/primary" : path === "/:id/order" ? "/2/order" : "/2", method.toUpperCase());
        assert.equal(response.status, 401, `${method} ${path}`);
        const route = mediaRouter.stack.find((layer) => layer.route?.path === path && layer.route.methods[method])?.route;
        assert.ok(route);
        assert.equal(route.stack[0].handle, authMiddleware.authenticate);
        for (const roleName of ["Customer", "Staff"]) {
            const res = { statusCode: 200, body: undefined, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
            let nextCalled = false;
            route.stack[1].handle({ auth: { roleName } }, res, () => { nextCalled = true; });
            assert.equal(res.statusCode, 403, `${roleName} ${method} ${path}`);
            assert.equal(nextCalled, false);
        }
        const adminRes = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json() {} };
        let adminNext = false;
        route.stack[1].handle({ auth: { roleName: "Admin" } }, adminRes, () => { adminNext = true; });
        assert.equal(adminNext, true, `Admin ${method} ${path}`);
    }
});

test("invalid media entity type and id still return 400", async () => {
    const invalidType = await request("/amenity/1");
    const invalidId = await request("/hotel/0");
    assert.equal(invalidType.status, 400);
    assert.equal(invalidId.status, 400);
});
