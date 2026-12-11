import { useEffect, useId, useRef, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";
import { setLeavePrompt } from "../dirtyForm";

/** What an in-app confirm prompt says: a short title, an optional body and two verb labels. */
export type ConfirmOptions = {
    title: string;
    body?: ReactNode;
    confirmLabel: string;
    cancelLabel: string;
    tone?: "danger" | "default";
};

type PendingPrompt = ConfirmOptions & { id: number; resolve: (confirmed: boolean) => void };

const FOCUSABLE = "button:not([disabled]), [href], [tabindex]:not([tabindex='-1'])";

const PromptIcon = ({ danger }: { danger: boolean }) => <svg className="confirmation-icon" viewBox="0 0 48 48" width="48" height="48" aria-hidden="true" focusable="false">
    <circle cx="24" cy="24" r="22" fill="none" stroke="currentColor" strokeWidth="2.5" />
    {danger ? <path d="M24 13v14" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
        : <path d="M19 19.5a5 5 0 1 1 7.4 4.4c-1.5.8-2.4 1.9-2.4 3.6v.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />}
    <circle cx="24" cy="34" r="1.9" fill="currentColor" />
</svg>;

/** A modal yes/no prompt in the ConfirmationDialog look. Esc and the backdrop cancel; focus starts on the cancel button. */
export function ConfirmDialog({ title, body, confirmLabel, cancelLabel, tone = "default", onConfirm, onCancel }: ConfirmOptions & { onConfirm: () => void; onCancel: () => void }) {
    const titleId = useId();
    const bodyId = useId();
    const dialogRef = useRef<HTMLElement>(null);
    const cancelRef = useRef<HTMLButtonElement>(null);
    const returnTo = useRef(typeof document === "undefined" ? null : document.activeElement as HTMLElement | null);
    const danger = tone === "danger";

    useEffect(() => {
        cancelRef.current?.focus();
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        return () => {
            document.body.style.overflow = previousOverflow;
            const target = returnTo.current;
            if (target && target.isConnected && target !== document.body) target.focus();
        };
    }, []);

    const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
        if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onCancel(); return; }
        if (event.key !== "Tab" || !dialogRef.current) return;
        const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };

    return <div className="confirmation-overlay confirm-prompt-overlay" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) onCancel(); }}>
        <section className={`confirmation-dialog confirm-prompt${danger ? " is-danger" : ""}`} role="alertdialog" aria-modal="true" aria-labelledby={titleId}
            aria-describedby={body ? bodyId : undefined} ref={dialogRef} onKeyDown={onKeyDown} onClick={(event) => event.stopPropagation()}>
            <PromptIcon danger={danger} />
            <h2 id={titleId} className="confirmation-title">{title}</h2>
            {body && <p id={bodyId} className="confirmation-body">{body}</p>}
            <div className="confirmation-actions">
                <button type="button" className="confirm-prompt-cancel" ref={cancelRef} onClick={onCancel}>{cancelLabel}</button>
                <button type="button" className={`confirm-prompt-confirm${danger ? " is-danger" : ""}`} onClick={onConfirm}>{confirmLabel}</button>
            </div>
        </section>
    </div>;
}

// One app-wide queue of prompts, shown one at a time by <ConfirmPromptHost />. Without a mounted host a prompt
// resolves to false, so nothing destructive happens unasked.
let queue: PendingPrompt[] = [];
let nextId = 1;
let hostCount = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const currentPrompt = () => queue[0] ?? null;

/** Opens the in-app prompt and resolves true when the user confirms, false on cancel, Esc or backdrop. */
export function requestConfirm(options: ConfirmOptions): Promise<boolean> {
    if (!hostCount) return Promise.resolve(false);
    return new Promise((resolve) => {
        queue = [...queue, { ...options, id: nextId++, resolve }];
        emit();
    });
}

const settle = (id: number, confirmed: boolean) => {
    const prompt = queue.find((item) => item.id === id);
    if (!prompt) return;
    queue = queue.filter((item) => item.id !== id);
    emit();
    prompt.resolve(confirmed);
};

/** Renders the pending prompt. Mount once near the app root. */
export function ConfirmPromptHost() {
    const prompt = useSyncExternalStore(subscribe, currentPrompt, () => null);
    useEffect(() => {
        hostCount += 1;
        return () => {
            hostCount -= 1;
            if (hostCount) return;
            const pending = queue;
            queue = [];
            pending.forEach((item) => item.resolve(false));
            emit();
        };
    }, []);
    if (!prompt) return null;
    const { id, resolve: _resolve, ...options } = prompt;
    return <ConfirmDialog key={id} {...options} onConfirm={() => settle(id, true)} onCancel={() => settle(id, false)} />;
}

export const UNSAVED_CHANGES_PROMPT: ConfirmOptions = {
    title: "Leave without saving?",
    body: "You have unsaved changes. They will be lost if you leave.",
    confirmLabel: "Leave",
    cancelLabel: "Stay",
    tone: "danger",
};

setLeavePrompt(() => requestConfirm(UNSAVED_CHANGES_PROMPT));
