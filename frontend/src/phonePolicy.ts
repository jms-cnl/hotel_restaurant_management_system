export const PHONE_ERROR_MESSAGE = "Enter a valid phone number (7–15 digits; spaces, dashes, brackets and a leading + are allowed).";

/** Optional phone: empty is fine; otherwise digits, spaces, dashes, brackets, one leading "+", and 7–15 digits. Mirrors src/services/phone-policy.ts. */
export const isValidPhone = (value: string) => {
    const phone = value.trim();
    if (!phone) return true;
    if (!/^\+?[\d\s()-]+$/.test(phone)) return false;
    const digits = phone.replace(/\D/g, "").length;
    return digits >= 7 && digits <= 15;
};
