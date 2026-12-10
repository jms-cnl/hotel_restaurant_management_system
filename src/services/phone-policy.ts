export const PHONE_ERROR_MESSAGE = "Enter a valid phone number (7–15 digits; spaces, dashes, brackets and a leading + are allowed).";

/** Optional phone: empty is fine; otherwise digits, spaces, dashes, brackets, one leading "+", and 7–15 digits. */
export const isValidPhone = (value: string) => {
    const phone = value.trim();
    if (!phone) return true;
    if (!/^\+?[\d\s()-]+$/.test(phone)) return false;
    const digits = phone.replace(/\D/g, "").length;
    return digits >= 7 && digits <= 15;
};

export const assertPhonePolicy = (phone: unknown) => {
    if (phone === undefined || phone === null) return;
    if (typeof phone !== "string" || !isValidPhone(phone)) throw new Error(PHONE_ERROR_MESSAGE);
};
