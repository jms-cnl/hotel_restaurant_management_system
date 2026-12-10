export function LoadingIndicator({ label = "Loading…", className = "" }: { label?: string; className?: string }) {
    return <span className={`loading-indicator${className ? ` ${className}` : ""}`} role="status" aria-live="polite" aria-label={label}>
        <span className="loading-indicator-spinner" aria-hidden="true" />
        <span className="loading-indicator-label">{label}</span>
    </span>;
}
