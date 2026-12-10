import type { ReactNode } from "react";

export const RESERVATION_CATEGORIES = ["Hotel", "Dining", "Combined"] as const;
export type ReservationCategory = typeof RESERVATION_CATEGORIES[number];

/** Shared Reservations page header for Staff and Admin: sentence-case title, description and actions. */
export function ReservationsHeader({ title = "Reservations", description, actions }: { title?: string; description: string; actions?: ReactNode }) {
    return <div className="reservations-heading">
        <div><h1>{title}</h1><p className="reservations-description">{description}</p></div>
        {actions && <div className="reservations-heading-actions">{actions}</div>}
    </div>;
}

/** Shared category tabs (Hotel / Dining / Combined) with counts, used by the grid and the list view. */
export function ReservationsTabs({ active, counts, onChange }: { active: ReservationCategory; counts: Record<ReservationCategory, ReactNode>; onChange: (category: ReservationCategory) => void }) {
    return <div className="reservation-tabs" role="tablist" aria-label="Reservation categories">
        {RESERVATION_CATEGORIES.map(tab => <button type="button" role="tab" aria-selected={active === tab} className={active === tab ? "active" : ""} key={tab} onClick={() => onChange(tab)}>
            {tab}<span className="reservation-tab-count">{counts[tab]}</span>
        </button>)}
    </div>;
}
