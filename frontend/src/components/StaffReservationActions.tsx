import type { CombinedBooking, Reservation } from "../types";
import { canCompleteReservation, statusOptionsForCompletion } from "../reservationStats";

export function StaffReservationActions({ item, onStatusChange, onCancel }: {
    item: Pick<Reservation, "reservation_id" | "status" | "reservation_type" | "check_out_date" | "reservation_date" | "end_time">;
    onStatusChange: (status: string) => void;
    onCancel: () => void;
}) {
    return <div className="staff-reservation-actions">
        <select aria-label={`Status for reservation ${item.reservation_id}`} className={`staff-status-select ${item.status.toLowerCase()}`} value={item.status} onChange={event => onStatusChange(event.target.value)}>
            {statusOptionsForCompletion(item).map(value => <option key={value} disabled={value === "Completed" && !canCompleteReservation(item)}>{value}</option>)}
        </select>
        {!(["cancelled", "completed"].includes(item.status.toLowerCase())) && <button type="button" className="cancel-reservation-button" onClick={onCancel}>Cancel</button>}
    </div>;
}

export function CombinedStaffReservationActions({ item, onStatusChange, onCancel }: {
    item: Pick<CombinedBooking, "combined_booking_id" | "status" | "can_manage" | "reservation">;
    onStatusChange: (status: string) => void;
    onCancel: () => void;
}) {
    if (!item.can_manage) return <small>Dining at another restaurant — view only</small>;
    return <div className="staff-reservation-actions">
        <select aria-label={`Status for combined booking ${item.combined_booking_id}`} className={`staff-status-select ${item.status.toLowerCase()}`} value={item.status} onChange={event => onStatusChange(event.target.value)}>
            {statusOptionsForCompletion(item).map(value => <option key={value} disabled={value === "Completed" && !canCompleteReservation(item)}>{value}</option>)}
        </select>
        {!(["cancelled", "completed"].includes(item.status.toLowerCase())) && <button type="button" className="cancel-reservation-button" onClick={onCancel}>Cancel</button>}
    </div>;
}
