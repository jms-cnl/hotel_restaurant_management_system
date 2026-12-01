import { buildCombinedBookingPayload } from "./customerData";
import { mockPaymentPayload, type MockPaymentResult } from "./mockPayment";

export type CustomerCombinedPaymentFlow = { step: "review" | "payment"; error: string };
export const initialCustomerCombinedPaymentFlow: CustomerCombinedPaymentFlow = { step: "review", error: "" };
export function customerCombinedPaymentFlow(state: CustomerCombinedPaymentFlow, action: { type: "continue" | "back" | "success" } | { type: "failure"; error: string }): CustomerCombinedPaymentFlow {
    if (action.type === "continue") return { step: "payment", error: "" };
    if (action.type === "failure") return { step: "payment", error: action.error };
    return { step: "review", error: "" };
}

export const buildCustomerCombinedPaymentPayload = (input: Parameters<typeof buildCombinedBookingPayload>[0], result: MockPaymentResult) => ({
    ...buildCombinedBookingPayload(input), ...mockPaymentPayload(result),
});
