import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";

export type ConfirmationLink = { label: string; to: string; state?: unknown };
export type Confirmation = { title: string; body: ReactNode; link?: ConfirmationLink };

const FOCUSABLE = "button:not([disabled]), [href], [tabindex]:not([tabindex='-1'])";

const CheckIcon = () => <svg className="confirmation-icon" viewBox="0 0 48 48" width="48" height="48" aria-hidden="true" focusable="false">
    <circle cx="24" cy="24" r="22" fill="none" stroke="currentColor" strokeWidth="2.5" />
    <path d="m15 24.5 6.2 6.2L33.5 18" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
</svg>;

/** Puts focus back on the element that started the action, or on the page heading when that element is gone. */
const restoreFocus = (target: HTMLElement | null) => {
    if (target && target.isConnected && target !== document.body && !(target as HTMLButtonElement).disabled) { target.focus(); return; }
    const heading = document.querySelector<HTMLElement>("h1");
    if (!heading) return;
    if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1");
    heading.focus();
};

/** A modal success confirmation: gold check, title, body text, Done and an optional secondary link. */
export function ConfirmationDialog({ title, body, link, onClose }: Confirmation & { onClose: () => void }) {
    const titleId = useId();
    const dialogRef = useRef<HTMLElement>(null);
    const doneRef = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        doneRef.current?.focus();
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        return () => { document.body.style.overflow = previousOverflow; };
    }, []);

    const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
        if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); return; }
        if (event.key !== "Tab" || !dialogRef.current) return;
        const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };

    return <div className="confirmation-overlay" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
        <section className="confirmation-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} ref={dialogRef} onKeyDown={onKeyDown}>
            <CheckIcon />
            <h2 id={titleId} className="confirmation-title">{title}</h2>
            <p className="confirmation-body">{body}</p>
            <div className="confirmation-actions">
                {link && <Link className="confirmation-link" to={link.to} state={link.state} onClick={onClose}>{link.label}</Link>}
                <button type="button" className="confirmation-done" ref={doneRef} onClick={onClose}>Done</button>
            </div>
        </section>
    </div>;
}

/** Holds one pending confirmation; `show` remembers the focused element so closing can return focus to it. */
export function useConfirmation() {
    const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
    const returnFocus = useRef<HTMLElement | null>(null);
    const restorePending = useRef(false);

    const show = useCallback((next: Confirmation) => {
        if (!restorePending.current) returnFocus.current = document.activeElement as HTMLElement | null;
        restorePending.current = true;
        setConfirmation(next);
    }, []);
    const close = useCallback(() => setConfirmation(null), []);

    useEffect(() => {
        if (confirmation || !restorePending.current) return;
        restorePending.current = false;
        restoreFocus(returnFocus.current);
        returnFocus.current = null;
    }, [confirmation]);

    const dialog = confirmation ? <ConfirmationDialog {...confirmation} onClose={close} /> : null;
    return { show, close, dialog, open: confirmation !== null };
}
