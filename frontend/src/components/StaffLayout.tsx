import type { ReactNode } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "../auth";
import { staffAccountLinks, staffNavigationItems } from "../staffNavigation";
import { BrandLogo } from "./BrandLogo";
import { NotificationsIcon, ProfileIcon } from "./NavIcons";
import { AccessibilitySettings, SkipLink } from "./AccessibilitySettings";
import { ThemeToggle } from "./ThemeToggle";

const role = (user: ReturnType<typeof useAuth>["user"]) => user?.role?.role_name ?? "Staff";
const userName = (user: ReturnType<typeof useAuth>["user"]) =>
    [user?.first_name, user?.last_name].filter(Boolean).join(" ").trim() || user?.email || "Staff Member";

export function StaffLayout({ children, warning }: { children: ReactNode; warning?: ReactNode }) {
    const { user, logout } = useAuth();
    const navigate = useNavigate();

    async function signOut() {
        await logout();
        navigate("/login", { replace: true });
    }

    return <div className="manager-app customer-app">
        <SkipLink />
        <header className="customer-navbar">
            <Link to="/dashboard" className="customer-logo">
                <BrandLogo />
            </Link>
            <nav className="customer-nav-links" aria-label="Staff navigation">
                {staffNavigationItems.map((item) => <NavLink key={item.to} to={item.to}>{item.label}</NavLink>)}
            </nav>
            <div className="customer-nav-actions">
                <AccessibilitySettings />
                <ThemeToggle />
                {staffAccountLinks.map(item => <NavLink key={item.to} to={item.to} className={({ isActive }) => `customer-profile-link notification-link${isActive ? " active" : ""}`} aria-label={item.label} title={item.label}><NotificationsIcon /></NavLink>)}
                <NavLink to="/profile" className={({ isActive }) => `customer-profile-link${isActive ? " active" : ""}`} aria-label={`Profile for ${userName(user)} (${role(user)})`} title={`Profile for ${userName(user)} (${role(user)})`}><ProfileIcon /></NavLink>
                <button type="button" className="customer-signout-button" onClick={() => void signOut()}>
                    Sign out
                </button>
            </div>
        </header>
        <main className="customer-main" id="main-content" tabIndex={-1}>{warning}{children}</main>
    </div>;
}
