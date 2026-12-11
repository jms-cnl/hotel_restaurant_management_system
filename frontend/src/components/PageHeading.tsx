import type { ReactNode } from "react";

/** One page heading for Staff and Admin pages: sentence-case Playfair title, one quiet description line, optional actions. */
export function PageHeading({ title, description, actions, className = "" }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; className?: string }) {
    return <div className={`reservations-heading page-heading-block${className ? ` ${className}` : ""}`}>
        <div><h1>{title}</h1>{description && <p className="reservations-description">{description}</p>}</div>
        {actions && <div className="reservations-heading-actions">{actions}</div>}
    </div>;
}
