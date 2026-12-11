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
export const roomBookingAmount = (checkIn: string, checkOut: string, rate: number) => {
    const nights = Math.max(0, (Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / 86_400_000);
    return nights * Number(rate);
};
export const tableBookingAmount = () => 500;
export const combinedBookingAmount = (checkIn: string, checkOut: string, rate: number) => roomBookingAmount(checkIn, checkOut, rate) + tableBookingAmount();
/** Digits only, at most 16: what the card number field stores and sends. */
export const cardNumberDigits = (text: string) => text.replace(/\D/g, "").slice(0, 16);
/** "4242424242424242" shown as "4242 4242 4242 4242". */
export const formatCardNumber = (text: string) => cardNumberDigits(text).replace(/(\d{4})(?=\d)/g, "$1 ");
