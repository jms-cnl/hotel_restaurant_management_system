import type { CSSProperties, ReactNode } from "react";
import hotelBackground from "../assets/auth-collage/hotel-1.webp";
import { ThemeToggle } from "./ThemeToggle";

const backgroundStyle = { "--auth-bg": `url(${hotelBackground})` } as CSSProperties;

/** Shared <main> for every customer auth page; supplies the blurred hotel photo behind the card and a theme toggle. */
export function CustomerAuthPage({ children }: { children: ReactNode }) {
    return <main className="auth-page customer-auth-page" style={backgroundStyle}><div className="auth-theme-toggle"><ThemeToggle /></div>{children}</main>;
}
