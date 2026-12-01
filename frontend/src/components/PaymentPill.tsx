import type { PaymentStatus } from "../types";

export const getPaymentPill = (status?: PaymentStatus | null) => {
    const normalized = status?.toLowerCase();
    if (normalized === "paid") return { label: "Paid (mock)", tone: "paid" as const };
    if (normalized === "refunded") return { label: "Refunded (mock)", tone: "refunded" as const };
    return { label: "Unpaid", tone: "unpaid" as const };
};

export function PaymentPill({ status, reference, showReference = false }: { status?: PaymentStatus | null; reference?: string | null; showReference?: boolean }) {
    const pill = getPaymentPill(status);
    return <span className="payment-pill-group"><span className={`reservation-status payment-pill ${pill.tone}`}>{pill.label}</span>{showReference && reference && <small className="payment-pill-reference">Ref {reference}</small>}</span>;
}
