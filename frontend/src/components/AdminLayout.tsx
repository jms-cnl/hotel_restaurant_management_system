import type { ReactNode } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "../auth";
import { AdminTabGroup, adminTabs } from "../adminTabs";
import { AdminNavDropdown } from "./AdminNavDropdown";
import { BrandLogo } from "./BrandLogo";
import { NotificationsIcon, ProfileIcon } from "./NavIcons";
import { AccessibilitySettings, SkipLink } from "./AccessibilitySettings";
import { ThemeToggle } from "./ThemeToggle";
import "../admin-theme.css";
import "../light-admin.css";
import { requestConfirm } from "./ConfirmDialog";

const role = (user: ReturnType<typeof useAuth>["user"]) => user?.role?.role_name ?? "Staff";
const userName = (user: ReturnType<typeof useAuth>["user"]) =>
    [user?.first_name, user?.last_name].filter(Boolean).join(" ").trim() || user?.email || "Administrator";

export function AdminLayout({ children, warning }: { children: ReactNode; warning?: ReactNode }) {
    const { user, logout } = useAuth();
    const navigate = useNavigate();

    async function signOut() {
        if (!(await requestConfirm({ title: "Sign out?", body: "You will need to sign in again to manage the hotel.", confirmLabel: "Sign out", cancelLabel: "Stay signed in" }))) return;
        await logout();
        navigate("/login", { replace: true });
    }

    return (
        <div className="customer-app admin-app">
            <SkipLink />
            <header className="customer-navbar">
                <Link to="/dashboard" className="customer-logo">
                    <BrandLogo />
                </Link>

                <nav className="customer-nav-links admin-nav-links" aria-label="Admin navigation">
                    {adminTabs.map(tab => tab instanceof AdminTabGroup
                        ? <AdminNavDropdown key={`group:${tab.label}`} label={tab.label} items={tab.tabs} />
                        : tab.render())}
                </nav>

                <div className="customer-nav-actions">
                    <AccessibilitySettings />
                    <ThemeToggle />
                    <NavLink to="/notifications" className={({ isActive }) => `customer-profile-link notification-link${isActive ? " active" : ""}`} aria-label="Notifications" title="Notifications"><NotificationsIcon /></NavLink>
                    <NavLink to="/profile" className={({ isActive }) => `customer-profile-link${isActive ? " active" : ""}`} aria-label={`Profile for ${userName(user)} (${role(user)})`} title={`Profile for ${userName(user)} (${role(user)})`}><ProfileIcon /></NavLink>
                    <button type="button" className="customer-signout-button" onClick={() => void signOut()}>
                        Sign out
                    </button>
                </div>
            </header>

            <main className="customer-main" id="main-content" tabIndex={-1}>{warning}{children}</main>
        </div>
    );
}
