import { useId, type MouseEvent, type ReactNode } from "react";

/** The part of an address before its first comma: the floor or street line. */
export const addressFirstLine = (address?: string | null) => (address ?? "").split(",")[0].trim();

export function BookingModalHeader({ titleId, title, venue, address, onClose, closeLabel }: {
    titleId: string; title: string; venue: string; address?: string | null; onClose: () => void; closeLabel: string;
}) {
    const firstLine = addressFirstLine(address);
    return <header className="booking-modal-header">
        <h2 id={titleId}>{title}</h2>
        <p className="booking-modal-subtitle">{venue}</p>
        {firstLine && <p className="booking-modal-floor">{firstLine}</p>}
        <button type="button" className="booking-modal-close" aria-label={closeLabel} onClick={onClose}>×</button>
    </header>;
}

export function BookingPreview({ photo, alt, photoCount, viewLabel, onView, onPhotoError, fallback, title, lines, amount }: {
    photo?: string; alt: string; photoCount: number; viewLabel: string; onView: (event: MouseEvent<HTMLElement>) => void; onPhotoError: () => void;
    fallback: ReactNode; title: string; lines: string[]; amount?: string;
}) {
    return <div className="booking-room-preview">
        {photo ? <button type="button" className="booking-preview-photo" aria-label={viewLabel} aria-haspopup="dialog" onClick={onView}>
            <img src={photo} alt={alt} onError={onPhotoError} />
            {photoCount > 1 && <span className="booking-preview-count" aria-hidden="true">1 / {photoCount}</span>}
        </button> : fallback}
        <div className="booking-preview-text">
            <h3>{title}</h3>
            {lines.map((line) => <p key={line}>{line}</p>)}
            {amount && <p className="booking-preview-amount">{amount}</p>}
        </div>
    </div>;
}

export type FieldControlProps = { id: string; "aria-invalid": boolean; "aria-describedby"?: string };

/** A labelled field whose error, when present, sits under the control and is linked to it. */
export function BookingField({ label, error, note, children }: { label: string; error?: string; note?: ReactNode; children: (props: FieldControlProps) => ReactNode }) {
    const id = useId();
    const errorId = `${id}-error`;
    return <div className="booking-field">
        <label htmlFor={id}>{label}</label>
        {children({ id, "aria-invalid": Boolean(error), "aria-describedby": error ? errorId : undefined })}
        {error && <small id={errorId} className="booking-field-error" role="alert">{error}</small>}
        {note}
    </div>;
}
