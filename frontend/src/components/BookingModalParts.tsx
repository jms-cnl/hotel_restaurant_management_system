import { useEffect, useId, useRef, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";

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

const DIALOG_FOCUSABLE = "button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])";

/**
 * Focus handling for a booking-look modal: focus moves into the dialog, Tab stays inside it, Esc asks to close,
 * the page behind does not scroll, and focus returns to the opener when the dialog goes away.
 */
export function useDialogFocus(onEscape: () => void) {
    const dialogRef = useRef<HTMLElement>(null);
    const returnTo = useRef(typeof document === "undefined" ? null : document.activeElement as HTMLElement | null);
    useEffect(() => {
        const dialog = dialogRef.current;
        dialog?.querySelector<HTMLElement>(DIALOG_FOCUSABLE)?.focus();
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        return () => {
            document.body.style.overflow = previousOverflow;
            const target = returnTo.current;
            if (target && target.isConnected && target !== document.body) target.focus();
        };
    }, []);
    const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
        if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onEscape(); return; }
        if (event.key !== "Tab" || !dialogRef.current) return;
        const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(DIALOG_FOCUSABLE));
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    return { dialogRef, onKeyDown };
}

/** The booking-look modal shell: overlay (click = close), dialog card, header with close button. */
export function BookingModal({ titleId, title, venue, address, closeLabel, onClose, className = "", children }: {
    titleId: string; title: string; venue: string; address?: string | null; closeLabel: string; onClose: () => void; className?: string; children: ReactNode;
}) {
    const { dialogRef, onKeyDown } = useDialogFocus(onClose);
    return <div className="booking-overlay" role="presentation" onClick={onClose}>
        <section className={`booking-modal${className ? ` ${className}` : ""}`} role="dialog" aria-modal="true" aria-labelledby={titleId} ref={dialogRef} onKeyDown={onKeyDown} onClick={(event) => event.stopPropagation()}>
            <BookingModalHeader titleId={titleId} title={title} venue={venue} address={address} onClose={onClose} closeLabel={closeLabel} />
            {children}
        </section>
    </div>;
}
