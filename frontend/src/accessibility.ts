import { useEffect, useState } from "react";

export type TextSize = "default" | "large" | "xlarge";
export type ReduceMotionPreference = "system" | "on";
export type A11ySettings = {
    textSize: TextSize;
    highContrast: boolean;
    reduceMotion: ReduceMotionPreference;
    underlineLinks: boolean;
};

export const A11Y_STORAGE_KEY = "hrm-a11y";
export const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
export const DEFAULT_A11Y_SETTINGS: Readonly<A11ySettings> = Object.freeze({
    textSize: "default",
    highContrast: false,
    reduceMotion: "system",
    underlineLinks: false,
});

const TEXT_SIZES: readonly TextSize[] = ["default", "large", "xlarge"];
type A11yRoot = { dataset: DOMStringMap | Record<string, string | undefined> };
type MotionQuery = Pick<MediaQueryList, "matches"> & Partial<Pick<MediaQueryList, "addEventListener" | "removeEventListener">>;

function getStorage(): Pick<Storage, "getItem" | "setItem"> | undefined {
    try { return typeof localStorage === "undefined" ? undefined : localStorage; }
    catch { return undefined; }
}

function getRoot(): A11yRoot | undefined {
    try { return typeof document === "undefined" ? undefined : document.documentElement; }
    catch { return undefined; }
}

function getMotionQuery(): MotionQuery | undefined {
    try { return typeof window === "undefined" ? undefined : window.matchMedia?.(REDUCED_MOTION_QUERY) ?? undefined; }
    catch { return undefined; }
}

/** Reads one stored JSON value; every field that is missing or invalid falls back to its own default. */
export function parseA11ySettings(raw: string | null | undefined): A11ySettings {
    let value: unknown;
    try { value = raw ? JSON.parse(raw) : undefined; } catch { value = undefined; }
    const source = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
    return {
        textSize: TEXT_SIZES.includes(source.textSize as TextSize) ? source.textSize as TextSize : DEFAULT_A11Y_SETTINGS.textSize,
        highContrast: typeof source.highContrast === "boolean" ? source.highContrast : DEFAULT_A11Y_SETTINGS.highContrast,
        reduceMotion: source.reduceMotion === "on" || source.reduceMotion === "system" ? source.reduceMotion : DEFAULT_A11Y_SETTINGS.reduceMotion,
        underlineLinks: typeof source.underlineLinks === "boolean" ? source.underlineLinks : DEFAULT_A11Y_SETTINGS.underlineLinks,
    };
}

export function readStoredA11y(storage?: Pick<Storage, "getItem">): A11ySettings {
    try { return parseA11ySettings((storage ?? getStorage())?.getItem(A11Y_STORAGE_KEY)); }
    catch { return { ...DEFAULT_A11Y_SETTINGS }; }
}

export function storeA11y(settings: A11ySettings, storage?: Pick<Storage, "setItem">): void {
    try { (storage ?? getStorage())?.setItem(A11Y_STORAGE_KEY, JSON.stringify(settings)); } catch { /* Storage is optional. */ }
}

export function systemPrefersReducedMotion(): boolean {
    return getMotionQuery()?.matches === true;
}

/** Writes the settings to <html> as data attributes; contrast, motion and underline are present only when on. */
export function applyA11y(settings: A11ySettings, root?: A11yRoot, systemReduced = systemPrefersReducedMotion()): void {
    try {
        const target = root ?? getRoot();
        if (!target) return;
        const data = target.dataset as Record<string, string | undefined>;
        data.textSize = settings.textSize;
        if (settings.highContrast) data.contrast = "high"; else delete data.contrast;
        if (settings.reduceMotion === "on" || systemReduced) data.reduceMotion = "on"; else delete data.reduceMotion;
        if (settings.underlineLinks) data.underlineLinks = "on"; else delete data.underlineLinks;
    } catch { /* The document may be unavailable during server rendering. */ }
}

/** Shared check for script-driven motion (smooth scrolling): the in-app setting or the device preference. */
export function prefersReducedMotion(): boolean {
    const root = getRoot();
    return (root?.dataset as Record<string, string | undefined> | undefined)?.reduceMotion === "on" || systemPrefersReducedMotion();
}

/** "smooth" unless motion should be reduced. */
export const scrollBehavior = (): ScrollBehavior => prefersReducedMotion() ? "auto" : "smooth";

type Listener = (settings: A11ySettings) => void;
const listeners = new Set<Listener>();
let activeSettings: A11ySettings | undefined;
let detachSystemListener: (() => void) | undefined;

function setActive(settings: A11ySettings): void {
    activeSettings = settings;
    applyA11y(settings);
    listeners.forEach(listener => listener(settings));
}

export function getA11ySettings(): A11ySettings {
    return activeSettings ?? (activeSettings = readStoredA11y());
}

/** Merges a change into the current settings, then stores, applies and announces the result. */
export function updateA11y(change: Partial<A11ySettings>, storage?: Pick<Storage, "setItem">): A11ySettings {
    const next = parseA11ySettings(JSON.stringify({ ...getA11ySettings(), ...change }));
    storeA11y(next, storage);
    setActive(next);
    return next;
}

export function resetA11y(storage?: Pick<Storage, "setItem">): A11ySettings {
    return updateA11y({ ...DEFAULT_A11Y_SETTINGS }, storage);
}

/** Applies the stored settings before React renders and follows OS reduced-motion changes. */
export function initAccessibility(storage?: Pick<Storage, "getItem">): A11ySettings {
    activeSettings = readStoredA11y(storage);
    applyA11y(activeSettings);
    detachSystemListener?.();
    detachSystemListener = undefined;
    const query = getMotionQuery();
    if (query?.addEventListener) {
        const onChange = () => applyA11y(getA11ySettings());
        query.addEventListener("change", onChange);
        detachSystemListener = () => query.removeEventListener?.("change", onChange);
    }
    return activeSettings;
}

export function useAccessibility() {
    const [settings, setSettings] = useState<A11ySettings>(getA11ySettings);
    useEffect(() => {
        listeners.add(setSettings);
        const onStorage = (event: StorageEvent) => {
            if (event.key === A11Y_STORAGE_KEY) setActive(parseA11ySettings(event.newValue));
        };
        window.addEventListener("storage", onStorage);
        return () => { listeners.delete(setSettings); window.removeEventListener("storage", onStorage); };
    }, []);
    return {
        settings,
        update: (change: Partial<A11ySettings>) => updateA11y(change),
        reset: () => resetA11y(),
    };
}
