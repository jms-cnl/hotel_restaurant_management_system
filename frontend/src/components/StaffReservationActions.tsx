import type { CombinedBooking, Reservation } from "../types";

export function StaffReservationActions({ item, onStatusChange, onCancel }: {
    item: Pick<Reservation, "reservation_id" | "status">;
    onStatusChange: (status: string) => void;
    onCancel: () => void;
}) {
    return <div className="staff-reservation-actions">
        <select aria-label={`Status for reservation ${item.reservation_id}`} className={`staff-status-select ${item.status.toLowerCase()}`} value={item.status} onChange={event => onStatusChange(event.target.value)}>
            {["Pending", "Confirmed", "Rejected", "Cancelled", "Completed"].map(value => <option key={value}>{value}</option>)}
        </select>
        {!(["cancelled", "completed"].includes(item.status.toLowerCase())) && <button type="button" className="cancel-reservation-button" onClick={onCancel}>Cancel</button>}
    </div>;
}

export function CombinedStaffReservationActions({ item, onStatusChange, onCancel }: {
    item: Pick<CombinedBooking, "combined_booking_id" | "status" | "can_manage">;
    onStatusChange: (status: string) => void;
    onCancel: () => void;
}) {
    if (!item.can_manage) return <small>Dining at another restaurant — view only</small>;
    return <div className="staff-reservation-actions">
        <select aria-label={`Status for combined booking ${item.combined_booking_id}`} className={`staff-status-select ${item.status.toLowerCase()}`} value={item.status} onChange={event => onStatusChange(event.target.value)}>
            {["Pending", "Confirmed", "Rejected", "Cancelled", "Completed"].map(value => <option key={value}>{value}</option>)}
        </select>
        {!(["cancelled", "completed"].includes(item.status.toLowerCase())) && <button type="button" className="cancel-reservation-button" onClick={onCancel}>Cancel</button>}
    </div>;
}
