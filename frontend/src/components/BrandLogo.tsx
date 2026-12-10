export const BRAND_NAME = "Maison Valment";

export function BrandMark({ size = 36 }: { size?: number }) {
    return <svg className="brand-mark" aria-hidden="true" focusable="false" width={size} height={size} viewBox="0 0 40 40">
        <rect x="1" y="1" width="38" height="38" rx="9" fill="#0f1a2e" stroke="#e4bd70" strokeWidth="1.5" />
        <path d="M8 28V12l5.5 9L19 12v16" fill="none" stroke="#e4bd70" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M21 12l5.5 16L32 12" fill="none" stroke="#f5f0e8" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>;
}

export function BrandLogo({ className = "", size }: { className?: string; size?: number }) {
    return <span className={`brand-logo${className ? ` ${className}` : ""}`}>
        <BrandMark size={size} />
        <span className="brand-wordmark">{BRAND_NAME}</span>
    </span>;
}
