import { useTheme } from "../theme";

export function ThemeToggle() {
    const { theme, toggle } = useTheme();
    const next = theme === "dark" ? "light" : "dark";
    return <button type="button" className="customer-signout-button" aria-label={`Switch to ${next} mode`} aria-pressed={theme === "light"} onClick={toggle}>
        {theme === "dark" ? "Light mode" : "Dark mode"}
    </button>;
}
