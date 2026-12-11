import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import path from "node:path";

const vite = await createServer({ configFile: false, root: path.resolve(import.meta.dirname, ".."), optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false }, appType: "custom" });
const { getPaymentPill, PaymentPill } = await vite.ssrLoadModule("/src/components/PaymentPill.tsx");
test.after(async () => { await vite.close(); });

test("shared payment pills map all statuses and render an optional reference", () => {
    assert.deepEqual(getPaymentPill("paid"), { label: "Paid", tone: "paid" });
    assert.deepEqual(getPaymentPill("refunded"), { label: "Refunded", tone: "refunded" });
    assert.deepEqual(getPaymentPill("unpaid"), { label: "Unpaid", tone: "unpaid" });
    const withReference = renderToStaticMarkup(createElement(PaymentPill, { status: "paid", reference: "MOCK-AB12CD34", showReference: true }));
    const withoutReference = renderToStaticMarkup(createElement(PaymentPill, { status: "unpaid", showReference: true }));
    assert.match(withReference, /Paid/);
    assert.doesNotMatch(withReference, /\(mock\)/);
    assert.match(withReference, /Ref MOCK-AB12CD34/);
    assert.match(withoutReference, /Unpaid/);
    assert.doesNotMatch(withoutReference, /Ref/);
});
