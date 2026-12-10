import { Navigate } from "react-router-dom";
import type { ReactNode } from "react";
import { useAuth } from "../auth";
import { isAdmin, isManager, landingPath } from "../appAccess";
import type { User } from "../types";
import { CustomerLayout } from "./CustomerLayout";
import { SessionWarning } from "./SessionWarning";
import { AdminDashboard } from "./AdminPages";
import { CustomerHome } from "./CustomerHome";
import { StaffDashboardPage } from "./StaffDashboardPage";
import { LoadingIndicator } from "./LoadingIndicator";

export const dashboardForUser = (user: User | null) =>
    isAdmin(user) ? <AdminDashboard /> : <StaffDashboardPage user={user} />;

export function Dashboard() {
    const { user } = useAuth();
    return dashboardForUser(user);
}

export const homeForUser = (user: User | null) =>
    isManager(user) ? <Navigate to="/dashboard" replace /> : <CustomerHome />;

export function Home() {
    const { user } = useAuth();
    return homeForUser(user);
}

export const landingRedirectForUser = (user: User | null) =>
    <Navigate to={landingPath(user)} replace />;

export function LandingRedirect() {
    const { user } = useAuth();
    return landingRedirectForUser(user);
}

export function PublicCustomerRoute({ children, managerContent }: { children: ReactNode; managerContent: ReactNode }) {
    const { user, loading, sessionWarning } = useAuth();
    if (loading) return <main className="center customer-app"><LoadingIndicator label="Loading session…" /></main>;
    return isManager(user) ? <>{managerContent}</> : <CustomerLayout>{user && sessionWarning && <SessionWarning />}{children}</CustomerLayout>;
}
