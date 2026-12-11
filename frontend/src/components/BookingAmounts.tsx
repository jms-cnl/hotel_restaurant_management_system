import type { ReactNode } from "react";
import { formatPeso, round2 } from "../mockPayment";
import type { Reservation } from "../types";

type AmountRow = Pick<Reservation, "reservation_type" | "senior_pwd_discount" | "total_amount" | "amount_paid" | "balance_due">;

const present = (value: unknown) => value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value));

/**
 * H113 Total, Paid and Balance due at check-in for one reservation or the rows of a combined booking (summed).
 * Legacy rows without stored amounts return no lines, so they look exactly as before.
 */
export const bookingAmountTotals = (rows: Array<AmountRow | null | undefined>) => {
    const stored = rows.filter((row): row is AmountRow => Boolean(row));
    // Restaurant-only bookings keep their deposit wording: no amount lines.
    if (stored.every((row) => String(row.reservation_type).toUpperCase() === "RESTAURANT")) return null;
    if (!stored.length || !stored.every((row) => present(row.total_amount) && present(row.amount_paid) && present(row.balance_due))) return null;
    const sum = (key: "total_amount" | "amount_paid" | "balance_due") => round2(stored.reduce((total, row) => total + Number(row[key]), 0));
    return { total: sum("total_amount"), paid: sum("amount_paid"), balance: sum("balance_due") };
};

export const bookingAmountItems = (rows: Array<AmountRow | null | undefined>): Array<[string, ReactNode]> => {
    const totals = bookingAmountTotals(rows);
    return totals ? [["Total", formatPeso(totals.total)], ["Paid", formatPeso(totals.paid)], ["Balance due at check-in", formatPeso(totals.balance)]] : [];
};

export const hasSeniorPwdDiscount = (rows: Array<AmountRow | null | undefined>) => rows.some((row) => row?.senior_pwd_discount === true);

/** Staff and Admin are reminded to check the ID; the guest sees that the discount was applied. */
export function SeniorPwdBadge({ rows, audience }: { rows: Array<AmountRow | null | undefined>; audience: "customer" | "staff" }) {
    if (!hasSeniorPwdDiscount(rows)) return null;
    return <span className="senior-pwd-badge">{audience === "staff" ? "Senior/PWD discount: check ID at check-in" : "Senior/PWD discount applied"}</span>;
}

/** The success message after paying, with the stored Total, Paid and Balance when the server returned them. */
export const paidConfirmationBody = (rows: Array<AmountRow | null | undefined>, base = "Payment successful. Booking pending approval.") => {
    const totals = bookingAmountTotals(rows);
    return totals ? `${base} Total ${formatPeso(totals.total)}, paid ${formatPeso(totals.paid)}, balance due at check-in ${formatPeso(totals.balance)}.` : base;
};
