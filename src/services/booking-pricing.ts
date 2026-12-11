/**
 * H113 booking amounts. One rule, computed and stored by the backend (amounts from the client are never trusted).
 * Keep in step with roomPricing() and TABLE_DEPOSIT in frontend/src/mockPayment.ts: same numbers front and back.
 *
 *   subtotal = price_per_night x nights
 *   discount = Senior Citizen / PWD ? round2(subtotal x 0.20) : 0
 *   total = subtotal - discount
 *   down payment = round2(total / 2), half up to centavos
 *   balance = total - down payment
 */

/** Mock table deposit; keep in step with TABLE_DEPOSIT / tableBookingAmount() in frontend/src/mockPayment.ts. */
export const TABLE_DEPOSIT = 500;
export const SENIOR_PWD_DISCOUNT_RATE = 0.2;

/** Rounds half up to centavos, working in whole centavos so 0.005 steps are not lost to binary fractions. */
export const round2 = (value: number) => Math.round(Number((value * 100).toFixed(6))) / 100;

const DAY_MS = 86_400_000;

export const nightsBetween = (checkIn: string, checkOut: string) =>
    Math.max(0, Math.round((Date.parse(`${checkOut.slice(0, 10)}T00:00:00Z`) - Date.parse(`${checkIn.slice(0, 10)}T00:00:00Z`)) / DAY_MS));

export type RoomPricing = { subtotal: number; discount: number; total: number; downPayment: number; balance: number };

export const roomPricing = (checkIn: string, checkOut: string, rate: number, seniorPwd: boolean): RoomPricing => {
    const subtotal = round2(Number(rate) * nightsBetween(checkIn, checkOut));
    const discount = seniorPwd ? round2(subtotal * SENIOR_PWD_DISCOUNT_RATE) : 0;
    const total = round2(subtotal - discount);
    const downPayment = round2(total / 2);
    return { subtotal, discount, total, downPayment, balance: round2(total - downPayment) };
};

export type StoredBookingAmounts = {
    senior_pwd_discount: boolean;
    subtotal_amount: number;
    discount_amount: number;
    total_amount: number;
    amount_paid: number;
    balance_due: number;
};

/** HOTEL row: 50% down payment when paid now, nothing when unpaid (Staff/Admin bookings). */
export const hotelBookingAmounts = (pricing: RoomPricing, seniorPwd: boolean, paid: boolean): StoredBookingAmounts => {
    const amountPaid = paid ? pricing.downPayment : 0;
    return {
        senior_pwd_discount: seniorPwd,
        subtotal_amount: pricing.subtotal,
        discount_amount: pricing.discount,
        total_amount: pricing.total,
        amount_paid: amountPaid,
        balance_due: round2(pricing.total - amountPaid),
    };
};

/** RESTAURANT row: the fixed table deposit, no discount and no split. */
export const tableBookingAmounts = (paid: boolean): StoredBookingAmounts => ({
    senior_pwd_discount: false,
    subtotal_amount: TABLE_DEPOSIT,
    discount_amount: 0,
    total_amount: TABLE_DEPOSIT,
    amount_paid: paid ? TABLE_DEPOSIT : 0,
    balance_due: paid ? 0 : TABLE_DEPOSIT,
});

/** Columns only the server writes: a create or update that names any of them is refused. */
export const PROTECTED_AMOUNT_FIELDS = ["subtotal_amount", "discount_amount", "total_amount", "amount_paid", "balance_due"] as const;
