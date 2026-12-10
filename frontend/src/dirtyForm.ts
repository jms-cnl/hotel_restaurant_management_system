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
type DirtyWindow = EventHost & { confirm: (message: string) => boolean; location: { href: string }; history: { go: (delta: number) => void } };
type DirtyDocument = EventHost;

export function createDirtyFormRegistry(win?: DirtyWindow, doc?: DirtyDocument) {
    const entries = new Set<symbol>();
    const subscribers = new Set<() => void>();
    let installed = false;
    let revertingPop = false;
    const browserWindow = () => win ?? (typeof window === "undefined" ? undefined : window as unknown as DirtyWindow);
    const browserDocument = () => doc ?? (typeof document === "undefined" ? undefined : document as unknown as DirtyDocument);
    const hasDirty = () => entries.size > 0;
    const notify = () => subscribers.forEach((subscriber) => subscriber());
    const onBeforeUnload = (event: EventLike) => {
        if (!hasDirty()) return;
        event.preventDefault?.();
        event.returnValue = "";
    };
    const onClick = (event: EventLike) => {
        const currentWindow = browserWindow();
        if (!hasDirty() || !currentWindow || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        const target = event.target as { closest?: (selector: string) => { href?: string; target?: string; hasAttribute?: (name: string) => boolean } | null } | null;
        const anchor = target?.closest?.("a[href]");
        if (!anchor?.href || anchor.target === "_blank" || anchor.hasAttribute?.("download")) return;
        try {
            const destination = new URL(anchor.href, currentWindow.location.href);
            const current = new URL(currentWindow.location.href);
            if (destination.origin !== current.origin || destination.href === current.href) return;
        } catch { return; }
        if (!currentWindow.confirm(UNSAVED_CHANGES_MESSAGE)) {
            event.preventDefault?.();
            event.stopImmediatePropagation?.();
        }
    };
    const onPopState = (event: EventLike) => {
        const currentWindow = browserWindow();
        if (revertingPop) { revertingPop = false; return; }
        if (!hasDirty() || !currentWindow || currentWindow.confirm(UNSAVED_CHANGES_MESSAGE)) return;
        event.stopImmediatePropagation?.();
        revertingPop = true;
        currentWindow.history.go(1);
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

const registry = createDirtyFormRegistry();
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
        confirmDiscard: () => !dirty || typeof window === "undefined" || window.confirm(UNSAVED_CHANGES_MESSAGE),
        reset: (nextValue: unknown = value) => { baseline.current = serialize(nextValue); refresh(); },
    };
}

export const useAnyDirtyForm = () => useSyncExternalStore(registry.subscribe, registry.hasDirty, registry.hasDirty);
