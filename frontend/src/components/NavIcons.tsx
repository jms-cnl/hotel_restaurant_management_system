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

export function CalendarIcon() {
    return <svg {...statIconProps}>
        <rect x="3" y="5" width="18" height="16" rx="2" />
        <path d="M3 10h18M8 3v4m8-4v4" />
    </svg>;
}

export function CombinedIcon() {
    return <svg {...statIconProps}>
        <path d="M3 18v-6a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v6M3 15h11M3 18v2m11-2v2" />
        <path d="M18 3v7m-2-7v3a2 2 0 0 0 4 0V3m-2 7v11" />
    </svg>;
}

export function ClockIcon() {
    return <svg {...statIconProps}>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
    </svg>;
}

export function BedIcon() {
    return <svg {...statIconProps}>
        <path d="M3 19V6m0 7h18v6M3 17h18" />
        <path d="M7 13v-2a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v2" />
    </svg>;
}

export function TableIcon() {
    return <svg {...statIconProps}>
        <path d="M3 9h18M5 9v11m14-11v11M8 9V6h8v3" />
    </svg>;
}

export function PaymentIcon() {
    return <svg {...statIconProps}>
        <rect x="3" y="6" width="18" height="13" rx="2" />
        <path d="M3 10h18M7 15h3" />
    </svg>;
}

export function RefundIcon() {
    return <svg {...statIconProps}>
        <path d="M9 14 4 9l5-5" />
        <path d="M4 9h11a5 5 0 0 1 0 10h-3" />
    </svg>;
}

export function MessageIcon() {
    return <svg {...statIconProps}>
        <path d="M4 5h16v11H8l-4 4z" />
    </svg>;
}

export function GuestsIcon() {
    return <svg {...statIconProps}>
        <circle cx="9" cy="8" r="3.5" />
        <path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6" />
    </svg>;
}
