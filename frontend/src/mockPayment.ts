export type MockPaymentValue = { cardholderName: string; cardNumber: string; expiry: string; cvc: string };
export const emptyMockPayment: MockPaymentValue = { cardholderName: "", cardNumber: "", expiry: "", cvc: "" };
export type MockPaymentResult = "success" | "failed";

export const mockPaymentErrors = (value: MockPaymentValue, now = new Date()) => {
    const digits = value.cardNumber.replaceAll(" ", "");
    const [monthText, yearText] = value.expiry.split("/");
    const month = Number(monthText);
    const year = Number(yearText) + 2000;
    const parts = new Intl.DateTimeFormat("en", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit" }).formatToParts(now);
    const currentYear = Number(parts.find((part) => part.type === "year")?.value);
    const currentMonth = Number(parts.find((part) => part.type === "month")?.value);
    return {
        cardholderName: value.cardholderName.trim() ? "" : "Enter the cardholder name.",
        cardNumber: /^\d{16}$/.test(digits) ? "" : "Enter a 16-digit card number.",
        expiry: !/^\d{2}\/\d{2}$/.test(value.expiry) || month < 1 || month > 12
            ? "Enter a valid expiry in MM/YY format."
            : year < currentYear || (year === currentYear && month < currentMonth) ? "Card expiry cannot be in the past." : "",
        cvc: /^\d{3}$/.test(value.cvc) ? "" : "Enter a 3-digit CVC.",
    };
};
export const validateMockPayment = (value: MockPaymentValue, now?: Date) => Object.values(mockPaymentErrors(value, now)).find(Boolean) ?? "";
export const mockPaymentResult = (cardNumber: string): MockPaymentResult => cardNumber.replaceAll(" ", "") === "4000000000000002" ? "failed" : "success";
export const mockPaymentPayload = (result: MockPaymentResult) => ({ mock_payment: { result } });
/** Room total before any discount: price per night x nights. */
export const roomBookingAmount = (checkIn: string, checkOut: string, rate: number) => {
    const nights = Math.max(0, (Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / 86_400_000);
    return nights * Number(rate);
};
/** Fixed restaurant table deposit; keep in step with TABLE_DEPOSIT in src/services/booking-pricing.ts. */
export const TABLE_DEPOSIT = 500;
export const SENIOR_PWD_DISCOUNT_RATE = 0.2;
export const tableBookingAmount = () => TABLE_DEPOSIT;
export const combinedBookingAmount = (checkIn: string, checkOut: string, rate: number) => roomBookingAmount(checkIn, checkOut, rate) + tableBookingAmount();

/** Rounds half up to centavos (same as round2 in src/services/booking-pricing.ts). */
export const round2 = (value: number) => Math.round(Number((value * 100).toFixed(6))) / 100;

export type RoomPricing = { subtotal: number; discount: number; total: number; downPayment: number; balance: number };

/**
 * H113: the backend rule (src/services/booking-pricing.ts), mirrored so the payment step shows the same numbers.
 * subtotal = rate x nights; discount = Senior/PWD ? 20% : 0; total = subtotal - discount; down payment = half (half up); balance = the rest.
 */
export const roomPricing = (checkIn: string, checkOut: string, rate: number, seniorPwd = false): RoomPricing => {
    const subtotal = round2(roomBookingAmount(checkIn, checkOut, rate));
    const discount = seniorPwd ? round2(subtotal * SENIOR_PWD_DISCOUNT_RATE) : 0;
    const total = round2(subtotal - discount);
    const downPayment = round2(total / 2);
    return { subtotal, discount, total, downPayment, balance: round2(total - downPayment) };
};

/** What the payment step lists: room lines for hotel and combined bookings, the table deposit for combined and restaurant ones. */
export type PaymentBreakdown =
    | { kind: "hotel"; room: RoomPricing; seniorPwd: boolean; tableDeposit: 0; dueNow: number }
    | { kind: "combined"; room: RoomPricing; seniorPwd: boolean; tableDeposit: number; dueNow: number }
    | { kind: "restaurant"; tableDeposit: number; dueNow: number };

export const hotelPaymentBreakdown = (checkIn: string, checkOut: string, rate: number, seniorPwd: boolean): PaymentBreakdown => {
    const room = roomPricing(checkIn, checkOut, rate, seniorPwd);
    return { kind: "hotel", room, seniorPwd, tableDeposit: 0, dueNow: room.downPayment };
};
/** Combined booking: due now = room down payment + table deposit. */
export const combinedPaymentBreakdown = (checkIn: string, checkOut: string, rate: number, seniorPwd: boolean): PaymentBreakdown => {
    const room = roomPricing(checkIn, checkOut, rate, seniorPwd);
    return { kind: "combined", room, seniorPwd, tableDeposit: TABLE_DEPOSIT, dueNow: round2(room.downPayment + TABLE_DEPOSIT) };
};
export const restaurantPaymentBreakdown = (amount = tableBookingAmount()): PaymentBreakdown => ({ kind: "restaurant", tableDeposit: amount, dueNow: amount });

/** Peso amount with centavos: 2998.8 as "₱2,998.80". */
export const formatPeso = (amount: number) => `₱${Number(amount).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const SENIOR_PWD_CHECKBOX_LABEL = "Senior Citizen / PWD (20% off the room total; valid ID required at check-in)";

/** The disclosure shown right above the Pay button for hotel and combined bookings (none for restaurant-only). */
export const downPaymentNotice = (breakdown: PaymentBreakdown): string[] => breakdown.kind === "restaurant" ? [] : [
    `Down payment notice: You are paying a 50% down payment of ${formatPeso(breakdown.room.downPayment)} today. The remaining balance of ${formatPeso(breakdown.room.balance)} is due at check-in. If the booking is cancelled or rejected, the down payment is refunded.`,
    ...(breakdown.seniorPwd ? ["Senior Citizen / PWD discount applied. Please present a valid Senior Citizen or PWD ID at check-in, or the discount will be removed and the full rate charged."] : []),
];
/** Digits only, at most 16: what the card number field stores and sends. */
export const cardNumberDigits = (text: string) => text.replace(/\D/g, "").slice(0, 16);
/** "4242424242424242" shown as "4242 4242 4242 4242". */
export const formatCardNumber = (text: string) => cardNumberDigits(text).replace(/(\d{4})(?=\d)/g, "$1 ");
