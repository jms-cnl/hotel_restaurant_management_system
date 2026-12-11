import type { ReactNode } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "../auth";
import { customerSupportNavigationLink } from "../customerSupportForm";
import { BrandLogo } from "./BrandLogo";
import { NotificationsIcon, ProfileIcon } from "./NavIcons";
import { AccessibilitySettings, SkipLink } from "./AccessibilitySettings";
import { ThemeToggle } from "./ThemeToggle";

const customerLinks = [
    ["Hotel & Restaurant", "/home"],
] as const;

export function CustomerLayout({ children }: { children: ReactNode }) {
    const { user, logout } = useAuth();
    const navigate = useNavigate();
    const supportLink = user ? customerSupportNavigationLink(user.role?.role_name) : null;

    const signOut = async () => {
        await logout();
        navigate("/login", { replace: true });
    };

    return <div className="customer-app">
        <SkipLink />
        <header className="customer-navbar">
            <Link className="customer-logo" to="/home"><BrandLogo /></Link>
            <nav className="customer-nav-links" aria-label="Customer navigation">
                {customerLinks.map(([label, path]) => <NavLink key={path} to={path} end>{label}</NavLink>)}
                {user && <NavLink to="/reservations">My Reservations</NavLink>}
                {supportLink && <NavLink key={supportLink.path} to={supportLink.path}>{supportLink.label}</NavLink>}
            </nav>
            <div className="customer-nav-actions">
                <AccessibilitySettings />
                <ThemeToggle />
                {user ? <>
                    <NavLink className={({ isActive }) => `customer-profile-link notification-link${isActive ? " active" : ""}`} to="/notifications" aria-label="Notifications" title="Notifications"><NotificationsIcon /></NavLink>
                    <NavLink className={({ isActive }) => `customer-profile-link${isActive ? " active" : ""}`} to="/profile" aria-label="My Profile" title="My Profile"><ProfileIcon /></NavLink>
                    <button className="customer-signout-button" type="button" onClick={() => void signOut()}>Sign out</button>
                </> : <>
                    <NavLink className="customer-nav-auth-link" to="/login">Login</NavLink>
                    <NavLink className="customer-signout-button customer-nav-register" to="/register">Register</NavLink>
                </>}
            </div>
        </header>
        <main className="customer-main" id="main-content" tabIndex={-1}>{children}</main>
    </div>;
}
