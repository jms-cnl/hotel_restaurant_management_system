import type { CSSProperties, ReactNode } from "react";
import hotelBackground from "../assets/auth-collage/hotel-1.webp";
import { AccessibilitySettings, SkipLink } from "./AccessibilitySettings";
import { ThemeToggle } from "./ThemeToggle";

const backgroundStyle = { "--auth-bg": `url(${hotelBackground})` } as CSSProperties;

/** Shared <main> for every customer auth page; supplies the blurred hotel photo behind the card, a skip link, accessibility settings and a theme toggle. */
export function CustomerAuthPage({ children }: { children: ReactNode }) {
    return <>
        <SkipLink />
        <main className="auth-page customer-auth-page" id="main-content" tabIndex={-1} style={backgroundStyle}><div className="auth-theme-toggle"><AccessibilitySettings /><ThemeToggle /></div>{children}</main>
    </>;
}
