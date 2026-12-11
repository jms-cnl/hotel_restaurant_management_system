// Maps the messages the existing booking validators return to the field they describe,
// so the modals can show them under that field. Messages not listed stay general.
export type DiningField = "table" | "date" | "startTime" | "endTime";
export type StayField = "checkIn" | "checkOut" | "timeIn" | "timeOut";

const diningFields: Record<string, DiningField> = {
    "Choose a table first.": "table",
    "Choose a reservation date.": "date",
    "Reservation date cannot be in the past.": "date",
    "Start time must be in the future.": "startTime",
    "End time must be after start time.": "endTime",
};

const stayFields: Record<string, StayField> = {
    "Check-in date cannot be in the past.": "checkIn",
    "Check-out date cannot be in the past.": "checkOut",
    "Check-out must be at least one day after check-in.": "checkOut",
    "Time in must be in the future.": "timeIn",
};

export const diningErrorField = (message: string): DiningField | undefined => diningFields[message];
export const stayErrorField = (message: string): StayField | undefined => stayFields[message];
