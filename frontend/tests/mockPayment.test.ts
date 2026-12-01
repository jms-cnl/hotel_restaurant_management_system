import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import path from "node:path";

const vite = await createServer({ configFile: false, root: path.resolve(import.meta.dirname, ".."), optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false }, appType: "custom" });
const payment = await vite.ssrLoadModule("/src/mockPayment.ts");
const { MockPaymentStep } = await vite.ssrLoadModule("/src/components/MockPaymentStep.tsx");
test.after(async () => { await vite.close(); });

const valid = { cardholderName: "Alex Guest", cardNumber: "4000 0000 0000 0002", expiry: "12/30", cvc: "123" };

test("mock card validation requires name, 16 digits, future Manila expiry, and 3 digit CVC", () => {
    assert.equal(payment.validateMockPayment(valid, new Date("2026-01-01T00:00:00Z")), "");
    for (const [field, value] of [["cardholderName", " "], ["cardNumber", "1234"], ["expiry", "00/30"], ["expiry", "01/25"], ["cvc", "12"]]) {
        assert.notEqual(payment.validateMockPayment({ ...valid, [field]: value }, new Date("2026-01-01T00:00:00Z")), "");
    }
});

test("mock card outcomes and displayed room, table, and combined amounts are calculated", () => {
    assert.equal(payment.mockPaymentResult(valid.cardNumber), "failed");
    assert.equal(payment.mockPaymentResult("4111 1111 1111 1111"), "success");
    assert.equal(payment.roomBookingAmount("2026-12-01", "2026-12-04", 1000), 3000);
    assert.equal(payment.tableBookingAmount(), 500);
    assert.equal(payment.combinedBookingAmount("2026-12-01", "2026-12-04", 1000), 3500);
    assert.deepEqual(payment.mockPaymentPayload("success"), { mock_payment: { result: "success" } });
});

test("payment step labels the mock charge and submits only the mock result", () => {
    const sent: unknown[] = [];
    const markup = renderToStaticMarkup(createElement(MockPaymentStep, { amount: 500, value: valid, error: "", onChange: () => undefined, onPay: (result: string) => sent.push(result) }));
    assert.match(markup, /Mock payment: no real charge/);
    assert.match(markup, /Pay ₱500/);
    assert.deepEqual(sent, []);
    const payload = payment.mockPaymentPayload(payment.mockPaymentResult(valid.cardNumber));
    assert.deepEqual(payload, { mock_payment: { result: "failed" } });
    assert.equal(JSON.stringify(payload).includes("cardNumber"), false);
    assert.equal(JSON.stringify(payload).includes("cvc"), false);
});
