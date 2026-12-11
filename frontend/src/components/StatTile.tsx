import type { ReactNode } from "react";

/** A row of summary tiles (Staff and Admin dashboards, reservations and inventory pages). */
export function StatTiles({ label, children }: { label: string; children: ReactNode }) {
    return <div className="stat-tiles" role="group" aria-label={label}>{children}</div>;
}

/** One tile: a small inline icon, a sentence-case label, the value and an optional note. */
export function StatTile({ icon, label, value, note, tone }: { icon: ReactNode; label: string; value: ReactNode; note?: ReactNode; tone?: "success" }) {
    return <article className={`stat-tile${tone ? ` is-${tone}` : ""}`}>
        <div className="stat-tile-top"><span className="stat-tile-label">{label}</span><span className="stat-tile-icon">{icon}</span></div>
        <strong className="stat-tile-value">{value}</strong>
        {note && <small className="stat-tile-note">{note}</small>}
    </article>;
}
