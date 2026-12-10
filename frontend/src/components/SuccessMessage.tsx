import type { ReactNode } from "react";

export function SuccessMessage({ children, className = "", as: Tag = "div" }: { children: ReactNode; className?: string; as?: "div" | "p" }) {
    return <Tag className={`alert success${className ? ` ${className}` : ""}`} role="status">
        <svg className="alert-icon" aria-hidden="true" focusable="false" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="m8 12.5 2.6 2.6L16 9.7" /></svg>
        <span className="alert-text">{children}</span>
    </Tag>;
}
