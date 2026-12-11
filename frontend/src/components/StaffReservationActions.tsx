import type { CombinedBooking, Reservation } from "../types";
import { nextReservationStatuses, statusActionLabel } from "../reservationLists";
import { StatusPill } from "./StatusPill";

type StatusItem = Parameters<typeof nextReservationStatuses>[0] & { status: string };

/** The status as a pill with a compact "Change status" menu of the moves still allowed (none for Cancelled, Rejected, Completed). */
export function StatusChange({ item, label, onStatusChange, now }: { item: StatusItem; label: string; onStatusChange: (status: string) => void; now?: Date }) {
    const options = nextReservationStatuses(item, now);
    return <div className="status-change">
        <StatusPill status={item.status} />
        {options.length > 0 && <select className="status-change-select" aria-label={label} value="" onChange={(event) => { if (event.target.value) onStatusChange(event.target.value); }}>
            <option value="" disabled>Change status</option>
            {options.map((value) => <option key={value} value={value}>{statusActionLabel[value] ?? value}</option>)}
        </select>}
    </div>;
}

export function StaffReservationActions({ item, onStatusChange, now }: {
    item: Pick<Reservation, "reservation_id" | "status" | "reservation_type" | "check_out_date" | "reservation_date" | "end_time">;
    onStatusChange: (status: string) => void;
    now?: Date;
}) {
    return <StatusChange item={item} label={`Change status for reservation ${item.reservation_id}`} onStatusChange={onStatusChange} now={now} />;
}

export function CombinedStaffReservationActions({ item, onStatusChange, now, canManage = item.can_manage }: {
    item: Pick<CombinedBooking, "combined_booking_id" | "status" | "can_manage" | "reservation">;
    onStatusChange: (status: string) => void;
    now?: Date;
    canManage?: boolean;
}) {
    if (!canManage) return <div className="status-change"><StatusPill status={item.status} /><small>Dining at another restaurant — view only</small></div>;
    return <StatusChange item={item} label={`Change status for combined booking ${item.combined_booking_id}`} onStatusChange={onStatusChange} now={now} />;
}
