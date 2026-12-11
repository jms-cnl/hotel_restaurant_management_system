import { createElement, type ChangeEvent, type ReactNode } from "react";
import { getBookingDateTimeBounds, getCheckOutMin, getDiningDateBounds, getEndTimeMin, getStartTimeMin, validateCombinedBookingDates, validateHotelBookingDates, validateHotelCheckTimes } from "./reservationStats";
import { STANDARD_CHECK_IN_TIME, STANDARD_CHECK_OUT_TIME, withCheckTime } from "./bookingTime";
import type { RestaurantTable, Room } from "./types";
import type { User } from "./types";
import { getResourceAvailability, type AvailabilityState } from "./combinedAvailability";
import { AvailabilityCalendar } from "./components/AvailabilityCalendar";
import { roomPricing, SENIOR_PWD_CHECKBOX_LABEL, formatPeso } from "./mockPayment";

export const shouldSubmitCombinedBooking = (action: "continue" | "submit", step: string, reviewStep: string) => action === "submit" && step === reviewStep;

export type CombinedWizardForm = {
    roomId: string;
    checkIn: string;
    checkOut: string;
    /** H119 room time in / time out, prefilled 14:00 / 12:00. */
    checkInTime: string;
    checkOutTime: string;
    tableId: string;
    date: string;
    startTime: string;
    endTime: string;
};

export const initialCombinedWizardForm: CombinedWizardForm = { roomId: "", checkIn: "", checkOut: "", checkInTime: STANDARD_CHECK_IN_TIME, checkOutTime: STANDARD_CHECK_OUT_TIME, tableId: "", date: "", startTime: "", endTime: "" };

export type CombinedWizardContext = {
    form: CombinedWizardForm;
    rooms: Room[];
    tables: RestaurantTable[];
    user?: User | null;
    update: (field: keyof CombinedWizardForm, value: string) => void;
    availability?: AvailabilityState;
    /** H113: Senior Citizen / PWD discount on the room. */
    seniorPwd?: boolean;
    setSeniorPwd?: (value: boolean) => void;
};

export interface WizardStep {
    readonly id: "room" | "table" | "review";
    readonly position: 1 | 2 | 3;
    readonly title: string;
    canAdvance(form: CombinedWizardForm): boolean;
    next(): WizardStep | null;
    previous(): WizardStep | null;
    render(context: CombinedWizardContext): ReactNode;
}

abstract class WizardStepBase implements WizardStep {
    private nextStep: WizardStep | null = null;
    private previousStep: WizardStep | null = null;

    protected constructor(
        readonly id: WizardStep["id"],
        readonly position: WizardStep["position"],
        readonly title: string,
    ) {}

    connectNext(step: WizardStep) { this.nextStep = step; }
    connectPrevious(step: WizardStep) { this.previousStep = step; }
    next() { return this.nextStep; }
    previous() { return this.previousStep; }
    abstract canAdvance(form: CombinedWizardForm): boolean;
    abstract render(context: CombinedWizardContext): ReactNode;
}

const field = (label: string, input: ReactNode) => createElement("label", { className: "combined-wizard-field" }, label, input);

export const getCombinedWizardStepError = (step: "room" | "table", form: CombinedWizardForm, now = new Date()) => {
    if (step === "room") {
        if (!form.roomId) return "Choose a room.";
        return validateHotelBookingDates(form.checkIn, form.checkOut, now) || validateHotelCheckTimes(form.checkIn, form.checkInTime, form.checkOutTime, now);
    }
    if (!form.tableId) return "Choose a table.";
    return validateCombinedBookingDates(form.checkIn, form.checkOut, form.date, form.startTime, form.endTime, now);
};

export class RoomStep extends WizardStepBase implements WizardStep {
    constructor() { super("room", 1, "Choose one room"); }

    canAdvance(form: CombinedWizardForm) {
        return getCombinedWizardStepError("room", form) === "";
    }

    render({ form, rooms, update, availability, seniorPwd = false, setSeniorPwd }: CombinedWizardContext) {
        const { today, currentTime } = getBookingDateTimeBounds();
        const roomAvailability = getResourceAvailability(rooms, availability?.unavailableRoomIds ?? [], "room");
        return createElement("div", { className: "combined-wizard-fields" },
            field("Room", createElement("select", { required: true, value: form.roomId, onChange: (event: ChangeEvent<HTMLSelectElement>) => update("roomId", event.target.value) },
                createElement("option", { value: "" }, "Choose a room"),
                ...rooms.map((room, index) => createElement("option", { key: room.room_id, value: room.room_id, disabled: roomAvailability[index].disabled }, `${room.hotel?.name ? `${room.hotel.name} · ` : ""}${room.room_type} · ₱${room.price_per_night.toLocaleString()}/night${roomAvailability[index].label ? ` · ${roomAvailability[index].label}` : ""}`)))),
            // H119: the stay dates and times as a 2x2 grid: Check-in + Time in, then Check-out + Time out.
            createElement("div", { className: "combined-wizard-stay-times" },
                field("Check-in", createElement("input", { required: true, type: "date", min: today, value: form.checkIn, onChange: (event: ChangeEvent<HTMLInputElement>) => update("checkIn", event.target.value) })),
                field("Time in", createElement("input", { required: true, type: "time", min: getStartTimeMin(form.checkIn, today, currentTime), value: form.checkInTime ?? STANDARD_CHECK_IN_TIME, onChange: (event: ChangeEvent<HTMLInputElement>) => update("checkInTime", event.target.value) })),
                field("Check-out", createElement("input", { required: true, type: "date", min: getCheckOutMin(form.checkIn, today), value: form.checkOut, onChange: (event: ChangeEvent<HTMLInputElement>) => update("checkOut", event.target.value) })),
                field("Time out", createElement("input", { required: true, type: "time", value: form.checkOutTime ?? STANDARD_CHECK_OUT_TIME, onChange: (event: ChangeEvent<HTMLInputElement>) => update("checkOutTime", event.target.value) }))),
            // H118: the calendar (or its empty note) gets its own full-width row after the dates, so reading and tab order match the layout.
            createElement(AvailabilityCalendar, { roomId: Number(form.roomId) || null, checkIn: form.checkIn, checkOut: form.checkOut, onChange: (dates: { checkIn: string; checkOut: string }) => { update("checkIn", dates.checkIn); update("checkOut", dates.checkOut); } }),
            createElement("label", { className: "senior-pwd-option" },
                createElement("input", { type: "checkbox", checked: seniorPwd, onChange: (event: ChangeEvent<HTMLInputElement>) => setSeniorPwd?.(event.target.checked) }),
                createElement("span", null, SENIOR_PWD_CHECKBOX_LABEL)));
    }
}

export class TableStep extends WizardStepBase implements WizardStep {
    constructor() { super("table", 2, "Choose one restaurant table"); }

    canAdvance(form: CombinedWizardForm) {
        return getCombinedWizardStepError("table", form) === "";
    }

    render({ form, tables, update, availability }: CombinedWizardContext) {
        const { today, currentTime } = getBookingDateTimeBounds();
        const diningDateBounds = getDiningDateBounds(form.checkIn, form.checkOut, today);
        const tableAvailability = getResourceAvailability(tables, availability?.unavailableTableIds ?? [], "table");
        return createElement("div", { className: "combined-wizard-fields" },
            field("Table", createElement("select", { required: true, value: form.tableId, onChange: (event: ChangeEvent<HTMLSelectElement>) => update("tableId", event.target.value) },
                createElement("option", { value: "" }, "Choose a table"),
                ...tables.map((table, index) => createElement("option", { key: table.table_id, value: table.table_id, disabled: tableAvailability[index].disabled }, `${table.restaurant?.name ? `${table.restaurant.name} · ` : ""}Table ${table.table_number} · seats ${table.capacity}${tableAvailability[index].label ? ` · ${tableAvailability[index].label}` : ""}`)))),
            field("Dining date", createElement("input", { required: true, type: "date", min: diningDateBounds.min, max: diningDateBounds.max, value: form.date, onChange: (event: ChangeEvent<HTMLInputElement>) => update("date", event.target.value) })),
            field("Start time", createElement("input", { required: true, type: "time", min: getStartTimeMin(form.date, today, currentTime), value: form.startTime, onChange: (event: ChangeEvent<HTMLInputElement>) => update("startTime", event.target.value) })),
            field("End time", createElement("input", { required: true, type: "time", min: getEndTimeMin(form.startTime), value: form.endTime, onChange: (event: ChangeEvent<HTMLInputElement>) => update("endTime", event.target.value) })));
    }
}

export class ReviewStep extends WizardStepBase implements WizardStep {
    constructor() { super("review", 3, "Review your stay and meal"); }

    canAdvance() { return false; }

    render({ form, rooms, tables, user, seniorPwd = false }: CombinedWizardContext) {
        const room = rooms.find((item) => item.room_id === Number(form.roomId));
        const table = tables.find((item) => item.table_id === Number(form.tableId));
        const nights = form.checkIn && form.checkOut ? Math.max(0, (Date.parse(`${form.checkOut}T00:00:00Z`) - Date.parse(`${form.checkIn}T00:00:00Z`)) / 86_400_000) : 0;
        const rate = room ? Number(room.price_per_night) : undefined;
        return createElement("div", { className: "combined-wizard-review" },
            createElement("section", null, createElement("h3", null, "Guest"), createElement("p", null, user ? `${user.first_name} ${user.last_name}`.trim() : ""), createElement("p", null, user?.email ?? "")),
            createElement("section", null, createElement("h3", null, "Hotel stay"), createElement("p", null, room ? `${room.room_type} · Room ${room.room_number}` : "Room not selected"), createElement("small", null, `${withCheckTime(form.checkIn, form.checkInTime)} – ${withCheckTime(form.checkOut, form.checkOutTime)}`), createElement("p", null, `${nights} ${nights === 1 ? "night" : "nights"}${rate === undefined ? "" : ` × ₱${rate.toLocaleString("en-PH")}/night`}`), rate === undefined ? null : createElement("strong", null, `₱${(nights * rate).toLocaleString("en-PH")} total`), rate !== undefined && seniorPwd ? createElement("p", { className: "senior-pwd-review" }, `Senior/PWD discount applied: ${formatPeso(roomPricing(form.checkIn, form.checkOut, rate, true).total)} after 20% off`) : null),
            createElement("section", null, createElement("h3", null, "Restaurant table"), createElement("p", null, table ? `${table.restaurant?.name ? `${table.restaurant.name} · ` : ""}Table ${table.table_number}` : "Table not selected"), createElement("small", null, `${form.date} · ${form.startTime}–${form.endTime}`)));
    }
}

export const createCombinedWizardSteps = (): WizardStep => {
    const room = new RoomStep();
    const table = new TableStep();
    const review = new ReviewStep();
    room.connectNext(table);
    table.connectPrevious(room);
    table.connectNext(review);
    review.connectPrevious(table);
    return room;
};
