import { useTheme } from "../theme";

export function ThemeToggle() {
    const { theme, toggle } = useTheme();
    const next = theme === "dark" ? "light" : "dark";
    const label = `Switch to ${next} mode`;
    return <button type="button" className="customer-signout-button theme-icon-button" aria-label={label} title={label} aria-pressed={theme === "light"} onClick={toggle}>
        <svg aria-hidden="true" focusable="false" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            {theme === "dark"
                ? <path d="M20.5 15.3A8.5 8.5 0 0 1 8.7 3.5 8.6 8.6 0 1 0 20.5 15.3Z" />
                : <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" /></>}
        </svg>
    </button>;
}
