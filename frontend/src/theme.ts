import { useEffect, useState } from "react";

export type Theme = "dark" | "light";
export const THEME_STORAGE_KEY = "hrm-theme";
type ThemeStorage = Pick<Storage, "getItem" | "setItem">;
type ThemeRoot = { dataset: DOMStringMap | Record<string, string> };

function getStorage(): ThemeStorage | undefined {
    try { return typeof localStorage === "undefined" ? undefined : localStorage; }
    catch { return undefined; }
}

export function readStoredTheme(storage?: Pick<Storage, "getItem">): Theme {
    try { return (storage ?? getStorage())?.getItem(THEME_STORAGE_KEY) === "light" ? "light" : "dark"; }
    catch { return "dark"; }
}

export function storeTheme(theme: Theme, storage?: Pick<Storage, "setItem">): void {
    try { (storage ?? getStorage())?.setItem(THEME_STORAGE_KEY, theme); } catch { /* Storage is optional. */ }
}

export function applyTheme(theme: Theme, root?: ThemeRoot): void {
    try {
        const target = root ?? (typeof document === "undefined" ? undefined : document.documentElement);
        if (target) target.dataset.theme = theme;
    } catch { /* The document may be unavailable during server rendering. */ }
}

type Listener = (theme: Theme) => void;
const listeners = new Set<Listener>();
let activeTheme: Theme | undefined;

function setActiveTheme(theme: Theme): void {
    activeTheme = theme;
    applyTheme(theme);
    listeners.forEach(listener => listener(theme));
}

export function nextTheme(current: Theme, storage?: Pick<Storage, "setItem">): Theme {
    const next = current === "dark" ? "light" : "dark";
    storeTheme(next, storage);
    setActiveTheme(next);
    return next;
}

export function useTheme() {
    const [theme, setTheme] = useState<Theme>(() => activeTheme ?? (activeTheme = readStoredTheme()));
    useEffect(() => {
        listeners.add(setTheme);
        const onStorage = (event: StorageEvent) => {
            if (event.key === THEME_STORAGE_KEY) setActiveTheme(event.newValue === "light" ? "light" : "dark");
        };
        window.addEventListener("storage", onStorage);
        return () => { listeners.delete(setTheme); window.removeEventListener("storage", onStorage); };
    }, []);
    return {
        theme,
        toggle() {
            nextTheme(theme);
        },
    };
}
