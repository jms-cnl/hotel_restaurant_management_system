import { useEffect, useReducer, useRef, useSyncExternalStore } from "react";

export const UNSAVED_CHANGES_MESSAGE = "You have unsaved changes. Leave without saving?";
const serialize = (value: unknown) => JSON.stringify(value);

export const isDirtyForm = (initial: unknown, current: unknown) => serialize(initial) !== serialize(current);

export function createDirtyFormTracker<T>(initial: T) {
    let baseline = serialize(initial);
    return {
        isDirty: (current: T) => serialize(current) !== baseline,
        markClean: (current: T) => { baseline = serialize(current); },
    };
}

type EventLike = { preventDefault?: () => void; stopImmediatePropagation?: () => void; defaultPrevented?: boolean; [key: string]: unknown };
type EventHost = { addEventListener: (type: string, listener: (event: EventLike) => void, options?: boolean) => void; removeEventListener: (type: string, listener: (event: EventLike) => void, options?: boolean) => void };
type DirtyWindow = EventHost & { location: { href: string }; history: { go: (delta: number) => void } };
type DirtyDocument = EventHost;
type LinkLike = { href?: string; target?: string; isConnected?: boolean; hasAttribute?: (name: string) => boolean; click?: () => void };
/** Asks "Leave without saving?" in the app and resolves true to leave. */
export type LeavePrompt = () => Promise<boolean>;

export function createDirtyFormRegistry(win?: DirtyWindow, doc?: DirtyDocument, prompt: LeavePrompt = () => Promise.resolve(false)) {
    const entries = new Set<symbol>();
    const subscribers = new Set<() => void>();
    let installed = false;
    let revertingPop = false;
    let allowPop = false;
    let allowClick = false;
    let asking = false;
    const browserWindow = () => win ?? (typeof window === "undefined" ? undefined : window as unknown as DirtyWindow);
    const browserDocument = () => doc ?? (typeof document === "undefined" ? undefined : document as unknown as DirtyDocument);
    const hasDirty = () => entries.size > 0;
    const notify = () => subscribers.forEach((subscriber) => subscriber());
    const ask = () => {
        if (asking) return Promise.resolve(false);
        asking = true;
        return prompt().finally(() => { asking = false; });
    };
    const onBeforeUnload = (event: EventLike) => {
        // Closing the tab or reloading keeps the browser's own prompt: browsers do not allow styling it.
        if (!hasDirty()) return;
        event.preventDefault?.();
        event.returnValue = "";
    };
    const onClick = (event: EventLike) => {
        const currentWindow = browserWindow();
        if (allowClick || !hasDirty() || !currentWindow || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        const target = event.target as { closest?: (selector: string) => LinkLike | null } | null;
        const anchor = target?.closest?.("a[href]");
        if (!anchor?.href || anchor.target === "_blank" || anchor.hasAttribute?.("download")) return;
        try {
            const destination = new URL(anchor.href, currentWindow.location.href);
            const current = new URL(currentWindow.location.href);
            if (destination.origin !== current.origin || destination.href === current.href) return;
        } catch { return; }
        // Hold the navigation, ask in the app, and replay the same link click when the user chooses Leave.
        event.preventDefault?.();
        event.stopImmediatePropagation?.();
        void ask().then((leave) => {
            if (!leave) return;
            allowClick = true;
            // A link that closed meanwhile (a dropdown, say) is followed with a plain page load instead.
            try { if (anchor.isConnected === false) currentWindow.location.href = anchor.href!; else anchor.click?.(); } finally { allowClick = false; }
        });
    };
    const onPopState = (event: EventLike) => {
        const currentWindow = browserWindow();
        if (revertingPop) { revertingPop = false; return; }
        if (allowPop) { allowPop = false; return; }
        if (!hasDirty() || !currentWindow) return;
        // Undo the Back/Forward step at once, then repeat it only if the user chooses Leave.
        event.stopImmediatePropagation?.();
        revertingPop = true;
        currentWindow.history.go(1);
        void ask().then((leave) => {
            if (!leave) return;
            allowPop = true;
            currentWindow.history.go(-1);
        });
    };
    const install = () => {
        if (installed) return;
        const currentWindow = browserWindow();
        const currentDocument = browserDocument();
        if (!currentWindow || !currentDocument) return;
        installed = true;
        currentWindow.addEventListener("beforeunload", onBeforeUnload);
        currentWindow.addEventListener("popstate", onPopState, true);
        currentDocument.addEventListener("click", onClick, true);
    };
    const uninstall = () => {
        if (!installed) return;
        const currentWindow = browserWindow();
        const currentDocument = browserDocument();
        installed = false;
        currentWindow?.removeEventListener("beforeunload", onBeforeUnload);
        currentWindow?.removeEventListener("popstate", onPopState, true);
        currentDocument?.removeEventListener("click", onClick, true);
    };
    const setDirty = (id: symbol, dirty: boolean) => {
        const wasDirty = entries.has(id);
        if (dirty) entries.add(id); else entries.delete(id);
        if (wasDirty === dirty) return;
        if (entries.size) install(); else uninstall();
        notify();
    };
    return {
        setDirty,
        hasDirty,
        subscribe: (subscriber: () => void) => { subscribers.add(subscriber); return () => subscribers.delete(subscriber); },
        listenerCount: () => entries.size,
    };
}

let leavePrompt: LeavePrompt = () => Promise.resolve(false);
/** Sets the app's in-app "Leave without saving?" prompt (done once by ConfirmDialog.tsx). */
export const setLeavePrompt = (next: LeavePrompt) => { leavePrompt = next; };
const askToLeave: LeavePrompt = () => leavePrompt();

const registry = createDirtyFormRegistry(undefined, undefined, askToLeave);
export const hasDirtyForms = registry.hasDirty;
export const setDirtyForm = registry.setDirty;

export function useDirtyForm(value: unknown) {
    const id = useRef(Symbol("dirty-form")).current;
    const baseline = useRef(serialize(value));
    const [, refresh] = useReducer((version: number) => version + 1, 0);
    const dirty = typeof value === "boolean" ? value : serialize(value) !== baseline.current;
    useEffect(() => { registry.setDirty(id, dirty); }, [id, dirty]);
    useEffect(() => () => registry.setDirty(id, false), [id]);
    return {
        dirty,
        /** Resolves true when there is nothing to lose, or when the user chooses Leave in the in-app prompt. */
        confirmDiscard: () => dirty ? askToLeave() : Promise.resolve(true),
        reset: (nextValue: unknown = value) => { baseline.current = serialize(nextValue); refresh(); },
    };
}

export const useAnyDirtyForm = () => useSyncExternalStore(registry.subscribe, registry.hasDirty, registry.hasDirty);
