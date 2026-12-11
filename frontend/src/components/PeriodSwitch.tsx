import type { BookingPeriod } from "../reservationLists";

/** Active (Pending, Confirmed) or History (Cancelled, Rejected, Completed). */
export function PeriodSwitch({ value, onChange }: { value: BookingPeriod; onChange: (period: BookingPeriod) => void }) {
    return <div className="period-switch" role="group" aria-label="Bookings to show">
        <button type="button" aria-pressed={value === "active"} className={value === "active" ? "active" : ""} onClick={() => onChange("active")}>Active</button>
        <button type="button" aria-pressed={value === "history"} className={value === "history" ? "active" : ""} onClick={() => onChange("history")}>History</button>
    </div>;
}

/** The list a status filter belongs to, so choosing "Cancelled" shows History. */
export const periodForStatus = (status: string): BookingPeriod | null => !status ? null : ["Pending", "Confirmed"].includes(status) ? "active" : "history";
