import type { Reservation } from "../types";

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
