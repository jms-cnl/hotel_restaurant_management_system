export function NotificationsIcon() {
    return <svg aria-hidden="true" focusable="false" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
        <path d="M10 21h4" />
    </svg>;
}

export function ProfileIcon() {
    return <svg aria-hidden="true" focusable="false" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="8" r="4" />
        <path d="M5 21a7 7 0 0 1 14 0" />
    </svg>;
}

const statIconProps = { "aria-hidden": true, focusable: false, width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" } as const;

export function HotelIcon() {
    return <svg {...statIconProps}>
        <path d="M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16" />
        <path d="M16 9h2a2 2 0 0 1 2 2v10" />
        <path d="M3 21h18M8 7h1m3 0h1M8 11h1m3 0h1M8 15h1m3 0h1" />
    </svg>;
}

export function OccupancyIcon() {
    return <svg {...statIconProps}>
        <path d="M4 20V4M4 20h16" />
        <path d="M8 16v-4m4 4V8m4 8v-6" />
    </svg>;
}

export function DiningIcon() {
    return <svg {...statIconProps}>
        <path d="M7 3v8m-3-8v5a3 3 0 0 0 6 0V3M7 11v10" />
        <path d="M17 21V3c-2 1.5-3 4-3 7v3h3" />
    </svg>;
}
