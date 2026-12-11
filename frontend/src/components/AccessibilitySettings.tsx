import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { useAccessibility, type ReduceMotionPreference, type TextSize } from "../accessibility";
import { useTheme, type Theme } from "../theme";

const FOCUSABLE = "button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])";

const TEXT_SIZE_OPTIONS: readonly [TextSize, string][] = [["default", "Default"], ["large", "Large"], ["xlarge", "Extra large"]];
const MOTION_OPTIONS: readonly [ReduceMotionPreference, string][] = [["system", "Follow my device"], ["on", "Always reduce"]];
const THEME_OPTIONS: readonly [Theme, string][] = [["dark", "Dark"], ["light", "Light"]];

const AccessibilityIcon = () => <svg aria-hidden="true" focusable="false" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="10" />
    <circle cx="12" cy="7.2" r="1.3" fill="currentColor" stroke="none" />
    <path d="M7.5 10h9M12 10v4m0 0-2.5 4.5M12 14l2.5 4.5" />
</svg>;

/** Moves focus to the page's main region, so keyboard users can skip the navigation. */
export function SkipLink() {
    const skip = (event: MouseEvent<HTMLAnchorElement>) => {
        const target = document.getElementById("main-content");
        if (!target) return;
        event.preventDefault();
        target.focus();
    };
    return <a className="skip-link" href="#main-content" onClick={skip}>Skip to main content</a>;
}

/** The "Accessibility settings" button placed next to the theme toggle; opens the settings dialog. */
export function AccessibilitySettings() {
    const [open, setOpen] = useState(false);
    const buttonRef = useRef<HTMLButtonElement>(null);
    const close = () => {
        setOpen(false);
        buttonRef.current?.focus();
    };
    return <>
        <button type="button" ref={buttonRef} className="theme-icon-button a11y-settings-button" aria-label="Accessibility settings" title="Accessibility settings"
            aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
            <AccessibilityIcon /><span className="a11y-settings-label">Accessibility</span>
        </button>
        {open && typeof document !== "undefined" && createPortal(<AccessibilityDialog onClose={close} />, document.body)}
    </>;
}

function RadioGroup<T extends string>({ legend, name, options, value, onChange }: { legend: string; name: string; options: readonly [T, string][]; value: T; onChange: (value: T) => void }) {
    return <fieldset className="a11y-group">
        <legend>{legend}</legend>
        <div className="a11y-options">
            {options.map(([option, label]) => <label key={option} className="a11y-option">
                <input type="radio" name={name} value={option} checked={value === option} onChange={() => onChange(option)} />
                <span>{label}</span>
            </label>)}
        </div>
    </fieldset>;
}

function Switch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
    return <label className="a11y-switch">
        <span>{label}</span>
        <input type="checkbox" role="switch" checked={checked} aria-checked={checked} onChange={(event) => onChange(event.target.checked)} />
    </label>;
}

export function AccessibilityDialog({ onClose }: { onClose: () => void }) {
    const { settings, update, reset } = useAccessibility();
    const { theme, toggle } = useTheme();
    const titleId = useId();
    const name = useId();
    const dialogRef = useRef<HTMLElement>(null);
    const closeRef = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        closeRef.current?.focus();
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
        const active = document.activeElement;
        if (!dialogRef.current.contains(active)) { event.preventDefault(); first.focus(); }
        else if (event.shiftKey && active === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && active === last) { event.preventDefault(); first.focus(); }
    };

    return <div className="a11y-overlay" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
        <section className="a11y-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} ref={dialogRef} onKeyDown={onKeyDown}>
            <header className="a11y-dialog-header">
                <h2 id={titleId}>Accessibility</h2>
                <button type="button" className="a11y-close" ref={closeRef} onClick={onClose}>Close</button>
            </header>
            <RadioGroup legend="Text size" name={`${name}-text`} options={TEXT_SIZE_OPTIONS} value={settings.textSize} onChange={(textSize) => update({ textSize })} />
            <p className="a11y-preview" aria-hidden="true">Aa</p>
            <Switch label="High contrast" checked={settings.highContrast} onChange={(highContrast) => update({ highContrast })} />
            <RadioGroup legend="Reduce motion" name={`${name}-motion`} options={MOTION_OPTIONS} value={settings.reduceMotion} onChange={(reduceMotion) => update({ reduceMotion })} />
            <Switch label="Underline links" checked={settings.underlineLinks} onChange={(underlineLinks) => update({ underlineLinks })} />
            <RadioGroup legend="Theme" name={`${name}-theme`} options={THEME_OPTIONS} value={theme} onChange={(next) => { if (next !== theme) toggle(); }} />
            <div className="a11y-actions">
                <button type="button" className="a11y-reset" onClick={() => reset()}>Reset to defaults</button>
            </div>
        </section>
    </div>;
}
