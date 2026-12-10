import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate, useParams } from "react-router-dom";
import { apiDelete, apiGet, apiPatch, apiPost, apiPut, bootstrapCsrfToken, clearCsrfToken, reportMeaningfulActivity } from "./api";
import { authSession } from "./auth-session";
import { useAuth } from "./auth";
import { isAdmin, isManager, landingPath, loginRequiredTarget, postLoginPath, role, userName } from "./appAccess";
import { CustomerLayout } from "./components/CustomerLayout";
import { AdminLayout } from "./components/AdminLayout";
import { HotelDetails } from "./components/HotelDetails";
import { HotelDiscovery } from "./components/HotelDiscovery";
import { RestaurantDetails } from "./components/RestaurantDetails";
import { RestaurantDiscovery } from "./components/RestaurantDiscovery";
import { CustomerReservations } from "./components/CustomerReservations";
import { CustomerCombinedBookings } from "./components/CustomerCombinedBookings";
import { CustomerSupportForm } from "./components/CustomerSupportForm";
import { deriveCustomerProfileStats } from "./customerProfile";
import { canCompleteReservation, countCustomerBookingStats, countUpcomingBookings, getBookingDateTimeBounds, getNightCountLabel, getTodayInManila, statusOptionsForCompletion, validateDiningBooking, validateHotelBookingDates } from "./reservationStats";
import { combinedBookingCountDisplay, loadCombinedBookingCountWithState } from "./adminBookings";
import { canCancelCombinedBooking } from "./customerData";
import { passwordErrors, passwordRequirements } from "./passwordPolicy";
import { defaultStatusFor, statusOptionsFor, type CombinedBooking, type Hotel, type InventoryResourceKind, type Reservation, type ReservationHistory, type Restaurant, type RestaurantTable, type Room, type User } from "./types";
import { AdminInventoryPage } from "./components/AdminInventoryPage";
import { AdminPropertySettingsPage } from "./components/AdminPropertySettingsPage";
import { AdminAmenitiesPage } from "./components/AdminAmenitiesPage";
import { AdminUsersPage } from "./components/AdminUsersPage";
import { MediaManager } from "./components/MediaManager";
import { AdminNotifications } from "./components/AdminPages";
import { AdminManage } from "./components/AdminManage";
import { AdminSupportInbox } from "./components/AdminSupportInbox";
import { CombinedBookings, Reports } from "./components/BookingDisplayPages";
import { Page } from "./components/Page";
import { CombinedStayWizard } from "./components/CombinedStayWizard";
import { StaffLayout } from "./components/StaffLayout";
import { Dashboard, Home, LandingRedirect, PublicCustomerRoute } from "./components/AppRolePages";
import { staffBookingRouteTarget, staffRedirectForPath } from "./staffNavigation";
import { InventoryAmenityDetails } from "./components/InventoryAmenityDetails";
import { formatStaffInventoryValue, loadStaffAmenities, staffInventoryCellClass, staffInventoryFieldLabel, type StaffAmenityState } from "./staffInventory";
import { ReservationCreateForm } from "./components/ReservationCreateForm";
import { refreshStaffReservationLists } from "./staffBookingRefresh";
import { CombinedStaffReservationActions, StaffReservationActions } from "./components/StaffReservationActions";
import { PaymentPill } from "./components/PaymentPill";
import { SessionWarning } from "./components/SessionWarning";
import { BRAND_NAME, BrandLogo } from "./components/BrandLogo";
import { LoadingIndicator } from "./components/LoadingIndicator";
import { SuccessMessage } from "./components/SuccessMessage";
import { useDirtyForm } from "./dirtyForm";

function Protected({ children }: { children: ReactNode }) {
    const { user, loading } = useAuth();
    const location = useLocation();
    if (loading) return <main className="center customer-app"><LoadingIndicator label="Loading session…" /></main>;
    if (user) return <>{children}</>;
    const target = loginRequiredTarget(location);
    return <Navigate to={target.pathname} state={target.state} replace />;
}

function RoleRoute({ roles, children }: { roles: string[]; children: ReactNode }) {
    const { user } = useAuth();
    return roles.includes(role(user)) ? <>{children}</> : <Navigate to="/home" replace />;
}

function AppLayout({ children }: { children: ReactNode }) {
    const { user, sessionWarning } = useAuth();
    const warning = sessionWarning && <SessionWarning />;
    if (!isManager(user)) return <CustomerLayout>{warning}{children}</CustomerLayout>;
    if (isAdmin(user)) return <AdminLayout warning={warning}>{children}</AdminLayout>;
    return <StaffLayout warning={warning}>{children}</StaffLayout>;
}

function StaffPropertyRedirect({ children }: { children: ReactNode }) {
    const { user } = useAuth();
    const location = useLocation();
    const redirectTo = role(user) === "Staff" ? staffRedirectForPath(location.pathname) : null;
    return redirectTo ? <Navigate to={redirectTo} replace /> : <>{children}</>;
}

function PasswordRequirements({ password }: { password: string }) {
    const errors = passwordErrors(password);
    return <div className="password-guidance"><strong>Password must contain:</strong><ul>{passwordRequirements.map(requirement => <li className={errors.includes(requirement) ? "requirement-missing" : "requirement-met"} key={requirement}>{requirement}</li>)}</ul></div>;
}

function AuthPage({ registerMode = false }: { registerMode?: boolean }) {
    const { user, login, register } = useAuth();
    const location = useLocation();
    const navigate = useNavigate();
    const [form, setForm] = useState({ email: "", password: "", first_name: "", last_name: "", phone: "" });
    const [error, setError] = useState("");
    if (user) return <Navigate to={landingPath(user)} replace />;
    const submit = async (event: FormEvent) => {
        event.preventDefault(); setError("");
        try {
            if (registerMode && passwordErrors(form.password).length) throw new Error(`Password does not meet the requirements: ${passwordErrors(form.password).join(", ")}`);
            if (registerMode) { await register(form); navigate(postLoginPath(location.state?.from, user)); }
            else { await login(form.email, form.password); navigate(postLoginPath(location.state?.from, user)); }
        } catch (caught) { setError(caught instanceof Error ? caught.message : "Request failed"); }
    };
    return <main className="auth-page customer-auth-page"><form className="auth-card" onSubmit={submit}>
        <Link to="/login" className="auth-brand" aria-label={`${BRAND_NAME} home`}><BrandLogo size={44} /></Link>
        <p className="auth-eyebrow">{registerMode ? "START YOUR NEXT GETAWAY" : "WELCOME BACK"}</p>
        <h1>{registerMode ? "Create your account" : `Log in to ${BRAND_NAME}`}</h1>
        <p className="auth-description">{registerMode ? "Create an account to manage reservations." : "Access your reservations and account."}</p>
        {error && <div className="alert error" role="alert">{error}</div>}
        <div className="auth-form">
            {registerMode && <><label>First name<input autoComplete="given-name" required value={form.first_name} onChange={e => setForm({ ...form, first_name: e.target.value })} /></label><label>Last name<input autoComplete="family-name" required value={form.last_name} onChange={e => setForm({ ...form, last_name: e.target.value })} /></label><label>Phone<input autoComplete="tel" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} /></label></>}
            <label>Email address<input type="email" autoComplete="email" required value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} /></label>
            <label>Password<input type="password" autoComplete={registerMode ? "new-password" : "current-password"} required value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} /></label>
            {registerMode && <PasswordRequirements password={form.password} />}
            {!registerMode && <Link to="/forgot-password" className="auth-home-link">Forgot password?</Link>}
            <button className="auth-button" type="submit">{registerMode ? "Create account" : "Log in"}</button>
        </div>
        <p className="auth-switch">{registerMode ? "Already registered? " : "Need an account? "}<Link to={registerMode ? "/login" : "/register"}>{registerMode ? "Sign in" : "Register"}</Link></p>
    </form></main>;
}

function PropertyDetailsRoute() {
    const { user } = useAuth();
    return isManager(user) ? <StaffPropertyDetails /> : <HotelDetails />;
}

function RestaurantDetailsRoute() {
    const { user } = useAuth();
    return isManager(user) ? <StaffPropertyDetails restaurantMode /> : <RestaurantDetails />;
}

function StaffPropertyDetails({ restaurantMode = false }: { restaurantMode?: boolean }) {
    const { hotelId, restaurantId } = useParams();
    const [hotel, setHotel] = useState<Hotel | null>(null); const [restaurant, setRestaurant] = useState<Restaurant | null>(null); const [rooms, setRooms] = useState<Room[]>([]); const [tables, setTables] = useState<RestaurantTable[]>([]); const [loading, setLoading] = useState(true); const [error, setError] = useState("");
    const id = Number(restaurantMode ? restaurantId : hotelId);
    useEffect(() => {
        const propertyRequest = restaurantMode ? apiGet<Restaurant>(`/restaurants/${id}`).then(setRestaurant) : apiGet<Hotel>(`/hotels/${id}`).then(setHotel);
        const inventoryRequest = restaurantMode ? apiGet<RestaurantTable[]>("/tables").then(setTables) : apiGet<Room[]>("/rooms").then(setRooms);
        Promise.all([propertyRequest, inventoryRequest]).catch(caught => setError(caught instanceof Error ? caught.message : "Unable to load property")).finally(() => setLoading(false));
    }, [id, restaurantMode]);
    const property = restaurantMode ? restaurant : hotel;
    const propertyRooms = rooms.filter(room => room.hotel_id === id);
    const propertyTables = tables.filter(table => table.restaurant_id === id);
    return <section className="restaurant-detail-page">
        <Link to={restaurantMode ? "/restaurants" : "/hotels"}>{restaurantMode ? "← Back to restaurants" : "← Back to hotel settings"}</Link>
        {loading ? <LoadingIndicator label="Loading property…" /> : error ? <div className="alert error" role="alert">{error}</div> : property && <>
            <div className="restaurant-detail-heading"><div><p className="eyebrow">{restaurantMode ? "RESTAURANT" : "HOTEL"} · {property.status}</p><h1>{property.name}</h1><p>{property.address}</p></div></div>
            {property.description && <p className="restaurant-detail-description">{property.description}</p>}
            <p className="restaurant-detail-description">{property.contact_number}{property.email ? ` · ${property.email}` : ""}</p>
            <section className="hotel-rooms-section">
                <div className="hotel-rooms-heading"><div><p className="eyebrow">PROPERTY INVENTORY</p><h2>{restaurantMode ? "Tables" : "Rooms"}</h2></div><span>{restaurantMode ? propertyTables.length : propertyRooms.length} {restaurantMode ? "tables" : "rooms"}</span></div>
                <div className="hotel-room-list">
                    {restaurantMode ? propertyTables.map(table => <article className="hotel-room-card" key={table.table_id}><div className="hotel-room-info"><h3>Table {table.table_number}</h3><small>Capacity {table.capacity}</small></div><div className="hotel-room-booking"><span className={`hotel-room-status ${table.status === "Available" ? "is-available" : "is-booked"}`}>{table.status}</span></div></article>) : propertyRooms.map(room => <article className="hotel-room-card" key={room.room_id}><div className="hotel-room-info"><h3>{room.room_type} · Room {room.room_number}</h3><small>Capacity {room.capacity}</small></div><div className="hotel-room-booking"><span className={`hotel-room-status ${room.status === "Available" ? "is-available" : "is-booked"}`}>{room.status}</span><strong>₱{Number(room.price_per_night).toLocaleString("en-PH")}<small>/ night</small></strong></div></article>)}
                    {restaurantMode && propertyTables.length === 0 && <p>No tables found.</p>}{!restaurantMode && propertyRooms.length === 0 && <p>No rooms found.</p>}
                </div>
            </section>
        </>}
    </section>;
}

function HotelCatalogRoute() {
    const { user } = useAuth();
    return isAdmin(user) ? <AdminPropertySettingsPage /> : isManager(user) ? <ResourcePage kind="hotels" /> : <HotelDiscovery />;
}

function RestaurantCatalogRoute() {
    const { user } = useAuth();
    return isAdmin(user) ? <AdminInventoryPage kind="restaurants" /> : isManager(user) ? <ResourcePage kind="restaurants" /> : <RestaurantDiscovery />;
}

function ManagerInventoryRoute({ kind }: { kind: "rooms" | "tables" }) {
    const { user } = useAuth();
    return isAdmin(user) ? <AdminInventoryPage kind={kind} /> : resourcePageForKind(kind);
}

export function ReservationsRoute() {
    const { user } = useAuth();
    return isAdmin(user) ? <AdminBookingsWorkspace initialSection="reservations" /> : isManager(user) ? <Reservations /> : <CustomerReservations />;
}

function CombinedBookingsRoute() {
    const { user } = useAuth();
    return isAdmin(user) ? <AdminBookingsWorkspace initialSection="combinedBookings" /> : isManager(user) ? <CombinedBookings /> : <CustomerCombinedBookings user={user} />;
}

export function ManageRoute() {
    const { user } = useAuth();
    return isAdmin(user) ? <AdminBookingsWorkspace initialSection="manage" /> : <Navigate to={staffBookingRouteTarget("/manage") ?? "/reservations"} replace />;
}

type AdminBookingSection = "manage" | "reservations" | "combinedBookings";

function AdminBookingsWorkspace({ initialSection = "manage" }: { initialSection?: AdminBookingSection }) {
    const [activeSection, setActiveSection] = useState<AdminBookingSection>(initialSection);
    useEffect(() => setActiveSection(initialSection), [initialSection]);

    return <section className="admin-bookings-workspace">
        <nav className="reservation-tabs" role="tablist" aria-label="Bookings workspace sections">
            <button type="button" role="tab" aria-selected={activeSection === "manage"} className={activeSection === "manage" ? "active" : ""} onClick={() => setActiveSection("manage")}>Manage</button>
            <button type="button" role="tab" aria-selected={activeSection === "reservations"} className={activeSection === "reservations" ? "active" : ""} onClick={() => setActiveSection("reservations")}>Reservations</button>
            <button type="button" role="tab" aria-selected={activeSection === "combinedBookings"} className={activeSection === "combinedBookings" ? "active" : ""} onClick={() => setActiveSection("combinedBookings")}>Combined Bookings</button>
        </nav>
        {activeSection === "manage" ? <AdminManage /> : activeSection === "reservations" ? <Reservations /> : <CombinedBookings />}
    </section>;
}

function Notifications() {
    const { user } = useAuth();
    if (isAdmin(user)) return <AdminNotifications />;
    return isManager(user) ? <ManagerNotifications /> : <CustomerNotifications />;
}

function ManagerNotifications() {
    const [items, setItems] = useState<Record<string, unknown>[]>([]); const [error, setError] = useState(""); const [loading, setLoading] = useState(true);
    const load = () => { setLoading(true); return apiGet<Record<string, unknown>[]>("/notifications").then(setItems).catch(e => setError(e.message)).finally(() => setLoading(false)); };
    useEffect(() => { void load(); }, []);
    const markRead = async (id: number) => { try { await apiPatch(`/notifications/${id}/read`, {}); load(); } catch (e) { setError(e instanceof Error ? e.message : "Unable to update notification"); } };
    return <section className="listing-section">
        <h1>Notifications</h1>
        {error && <div className="alert error">{error}</div>}
        {loading ? <LoadingIndicator /> : items.length ? <div className="reservation-list">{items.map(item => <article className="reservation-card" key={String(item.notification_id)}>
            <div className="reservation-details">
                <div className="reservation-card-heading"><div><h2>{String(item.title)}</h2><p>{String(item.message)}</p></div><span className={`reservation-status ${Boolean(item.is_read) ? "confirmed" : ""}`}>{Boolean(item.is_read) ? "Read" : "Unread"}</span></div>
                <div className="reservation-meta"><div><span>DATE</span><strong>{item.created_at ? new Date(String(item.created_at)).toLocaleString() : "—"}</strong></div></div>
                {!Boolean(item.is_read) && <div className="reservation-card-footer"><span /><button type="button" className="combined-stay-button" onClick={() => markRead(Number(item.notification_id))}>Mark Read</button></div>}
            </div>
        </article>)}</div> : <p>Your notifications will appear here.</p>}
    </section>;
}

function CustomerNotifications() {
    const [items, setItems] = useState<Record<string, unknown>[]>([]); const [error, setError] = useState(""); const [loading, setLoading] = useState(true);
    const load = () => { setLoading(true); return apiGet<Record<string, unknown>[]>("/notifications").then(setItems).catch(e => setError(e.message)).finally(() => setLoading(false)); };
    useEffect(() => { void load(); }, []);
    const markRead = async (id: number) => { try { await apiPatch(`/notifications/${id}/read`, {}); load(); } catch (e) { setError(e instanceof Error ? e.message : "Unable to update notification"); } };
    return <section className="listing-section customer-notifications-page">
        <header className="customer-notifications-heading">
            <p className="eyebrow">YOUR ACCOUNT</p>
            <h1>Notifications</h1>
            <p>Updates about your reservations and account.</p>
        </header>
        {error && <div className="alert error" role="alert">{error}</div>}
        {loading ? <LoadingIndicator className="customer-notifications-state" label="Loading notifications…" /> : items.length ? <div className="customer-notification-list">
            {items.map(item => {
                const isRead = Boolean(item.is_read);
                const createdAt = typeof item.created_at === "string" ? item.created_at : "";
                return <article className={`customer-notification-card ${isRead ? "is-read" : "is-unread"}`} key={String(item.notification_id)}>
                    <div className="customer-notification-copy">
                        <div className="customer-notification-title-row">
                            <h2>{String(item.title)}</h2>
                            <span className="customer-notification-state" aria-label={isRead ? "Read" : "Unread"}>{isRead ? "Read" : "Unread"}</span>
                        </div>
                        <p>{String(item.message)}</p>
                        <time dateTime={createdAt || undefined}>{createdAt ? new Date(createdAt).toLocaleString() : "Date unavailable"}</time>
                    </div>
                    {!isRead && <button type="button" className="customer-notification-read-button" onClick={() => markRead(Number(item.notification_id))}>Mark as read</button>}
                </article>;
            })}
        </div> : <div className="customer-notifications-empty"><h2>No notifications yet</h2><p>Reservation and account updates will appear here.</p></div>}
    </section>;
}

function Users() {
    return <AdminUsersPage />;
}

function ManagerPlaceholder({ title, description }: { title: string; description: string }) {
    const { user } = useAuth();
    return <section className="listing-section admin-page">
        <div className="admin-page-heading">
            <div>
                <p className="eyebrow">MAISON VALMENT &amp; RESTAURANT</p>
                <h1>{title}</h1>
                <p className="staff-manage-description">{description}</p>
            </div>
            <span className="staff-dashboard-badge">{role(user)}</span>
        </div>
        <div className="admin-empty">
            <span aria-hidden="true">—</span>
            <strong>Nothing to display</strong>
            <p>This page is not connected yet.</p>
        </div>
    </section>;
}

function ForgotPassword() {
    const [email, setEmail] = useState(""); const [error, setError] = useState(""); const [message, setMessage] = useState(""); const [loading, setLoading] = useState(false);
    const submit = async (event: FormEvent) => { event.preventDefault(); setLoading(true); setError(""); setMessage(""); try { const result = await apiPost<{ message: string }>("/auth/forgot-password", { email }); setMessage(result.message); } catch (e) { setError(e instanceof Error ? e.message : "Unable to request password reset"); } finally { setLoading(false); } };
    return <main className="auth-page customer-auth-page"><form className="auth-card" onSubmit={submit}><Link to="/login" className="auth-brand" aria-label={`${BRAND_NAME} home`}><BrandLogo size={44} /></Link><p className="auth-eyebrow">ACCOUNT RECOVERY</p><h1>Forgot password?</h1><p className="auth-description">Enter your account email and we’ll send a recovery link.</p>{error && <div className="alert error" role="alert">{error}</div>}{message && <div className="alert success" role="status">{message}</div>}<div className="auth-form"><label>Email address<input type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} /></label><button className="auth-button" disabled={loading} type="submit">{loading ? "Sending…" : "Send reset link"}</button><Link className="auth-home-link" to="/login">Back to login</Link></div></form></main>;
}

function ResetPassword() {
    const navigate = useNavigate(); const [newPassword, setNewPassword] = useState(""); const [confirmPassword, setConfirmPassword] = useState(""); const [error, setError] = useState(""); const [message, setMessage] = useState(""); const [loading, setLoading] = useState(true);
    const [sessionWarning, setSessionWarning] = useState(false);
    const [recoveryRole, setRecoveryRole] = useState("");
    const [recoveryExpiresAt, setRecoveryExpiresAt] = useState<number | null>(null);
    useEffect(() => {
        let active = true;
        const initialize = async () => {
            try {
                const params = new URLSearchParams(window.location.hash.replace(/^#/, ""));
                const accessToken = params.get("access_token");
                const refreshToken = params.get("refresh_token");
                if (accessToken || refreshToken) {
                    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
                    if (!accessToken || !refreshToken || params.get("type") !== "recovery") throw new Error("This password reset link is invalid or expired.");
                }
                const recovery = await authSession.recover(accessToken && refreshToken && params.get("type") === "recovery"
                    ? { access_token: accessToken, refresh_token: refreshToken }
                    : null);
                if (active) {
                    setRecoveryRole(recovery.profile.role_name);
                    setRecoveryExpiresAt(recovery.expiresAt);
                }
            } catch (caught) {
                if (active) setError(caught instanceof Error ? caught.message : "This password reset link is invalid or expired.");
            } finally {
                if (active) setLoading(false);
            }
        };
        void initialize();
        return () => { active = false; };
    }, []);
    useEffect(() => {
        if (recoveryExpiresAt === null) return;
        const warningTimer = window.setTimeout(() => setSessionWarning(true), Math.max(0, recoveryExpiresAt - Date.now() - 2 * 60_000));
        return () => window.clearTimeout(warningTimer);
    }, [recoveryExpiresAt]);
    useEffect(() => {
        if (!recoveryRole) return;
        let lastReportedAt = 0;
        let requestPending = false;
        const onUserInput = () => {
            const now = Date.now();
            if (requestPending || now - lastReportedAt < 60_000) return;
            requestPending = true;
            lastReportedAt = now;
            void reportMeaningfulActivity(true).then(() => {
                const minutes = recoveryRole.toLowerCase() === "customer" ? 30 : 15;
                setRecoveryExpiresAt(Date.now() + minutes * 60_000);
                setSessionWarning(false);
            }).catch(() => undefined).finally(() => { requestPending = false; });
        };
        window.addEventListener("pointerdown", onUserInput, { passive: true });
        window.addEventListener("keydown", onUserInput);
        window.addEventListener("touchstart", onUserInput, { passive: true });
        window.addEventListener("wheel", onUserInput, { passive: true });
        return () => {
            window.removeEventListener("pointerdown", onUserInput);
            window.removeEventListener("keydown", onUserInput);
            window.removeEventListener("touchstart", onUserInput);
            window.removeEventListener("wheel", onUserInput);
        };
    }, [recoveryRole]);
    const submit = async (event: FormEvent) => { event.preventDefault(); setError(""); if (passwordErrors(newPassword).length) { setError(`Password does not meet the requirements: ${passwordErrors(newPassword).join(", ")}`); return; } if (newPassword !== confirmPassword) { setError("Password confirmation does not match"); return; } setLoading(true); try { const result = await apiPost<{ message: string }>("/auth/reset-password", { new_password: newPassword }); setMessage(result.message); } catch (e) { setError(e instanceof Error ? e.message : "Reset session is invalid or expired"); } finally { setLoading(false); } };
    return <main className="auth-page customer-auth-page"><form className="auth-card" onSubmit={submit}><Link to="/login" className="auth-brand" aria-label={`${BRAND_NAME} home`}><BrandLogo size={44} /></Link><p className="auth-eyebrow">ACCOUNT RECOVERY</p><h1>Set a new password</h1>{sessionWarning && <div className="alert error" role="status">Your recovery session will expire in two minutes. Save your work.</div>}{error && <div className="alert error" role="alert">{error}</div>}{message ? <><div className="alert success" role="status">{message}</div><button className="auth-button" type="button" onClick={() => navigate("/login")}>Back to login</button></> : <>{!loading && <div className="auth-form"><label>New password<input type="password" autoComplete="new-password" required value={newPassword} onChange={e => setNewPassword(e.target.value)} /></label><PasswordRequirements password={newPassword} /><label>Confirm password<input type="password" autoComplete="new-password" required value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} /></label><button className="auth-button" disabled={loading} type="submit">Update password</button></div>}</>}</form></main>;
}

type ResourceConfig = { title: string; endpoint: string; id: string; fields: string[]; search?: string };
const resourceConfigs: Record<keyof typeof mediaEntityTypes, ResourceConfig> = {
    hotels: { title: "Hotels", endpoint: "/hotels", id: "hotel_id", fields: ["name", "address", "description", "contact_number", "email", "status"], search: "search" },
    restaurants: { title: "Restaurants", endpoint: "/restaurants", id: "restaurant_id", fields: ["name", "address", "description", "contact_number", "email", "status"], search: "search" },
    rooms: { title: "Rooms", endpoint: "/rooms", id: "room_id", fields: ["hotel_id", "room_number", "room_type", "capacity", "grace_period_minutes", "price_per_night", "status"] },
    tables: { title: "Tables", endpoint: "/tables", id: "table_id", fields: ["restaurant_id", "table_number", "capacity", "grace_period_minutes", "status"] }
};

const mediaEntityTypes = { hotels: "hotel", restaurants: "restaurant", rooms: "room", tables: "table" } as const;

function ResourcePage({ kind }: { kind: keyof typeof mediaEntityTypes }) {
    const config = resourceConfigs[kind]; const { user } = useAuth(); const manager = isAdmin(user); const [mediaEntity, setMediaEntity] = useState<number | null>(null);
    const emptyForm = () => ({ status: defaultStatusFor(kind as InventoryResourceKind) });
    const [items, setItems] = useState<Record<string, unknown>[]>([]); const [form, setForm] = useState<Record<string, string>>(emptyForm); const [editing, setEditing] = useState<number | null>(null); const [filter, setFilter] = useState(""); const [error, setError] = useState(""); const [loading, setLoading] = useState(true);
    const [amenitiesById, setAmenitiesById] = useState<Record<number, StaffAmenityState>>({});
    const load = () => { setLoading(true); const query = config.search && filter ? `?${config.search}=${encodeURIComponent(filter)}` : ""; apiGet<Record<string, unknown>[]>(`${config.endpoint}${query}`).then(setItems).catch(e => setError(e.message)).finally(() => setLoading(false)); };
    useEffect(load, [filter, kind]);
    const amenityResource = kind === "tables" ? "tables" : "rooms";
    const toggleAmenities = async (item: Record<string, unknown>) => {
        const id = Number(item[config.id]);
        if (amenitiesById[id]) {
            setAmenitiesById((current) => { const next = { ...current }; delete next[id]; return next; });
            return;
        }
        setAmenitiesById((current) => ({ ...current, [id]: { loading: true, amenities: [], error: "" } }));
        const state = await loadStaffAmenities(amenityResource, id);
        setAmenitiesById((current) => ({ ...current, [id]: state }));
    };
    const submit = async (event: FormEvent) => { event.preventDefault(); setError(""); try { const payload: Record<string, unknown> = { ...form }; for (const field of ["hotel_id", "restaurant_id", "capacity", "price_per_night"]) if (payload[field] !== undefined && payload[field] !== "") payload[field] = Number(payload[field]); if (editing) await apiPut(`${config.endpoint}/${editing}`, payload); else await apiPost(config.endpoint, payload); setForm(emptyForm()); setEditing(null); load(); } catch (e) { setError(e instanceof Error ? e.message : "Save failed"); } };
    const remove = async (id: number) => { if (!confirm("Delete this record?")) return; try { await apiDelete(`${config.endpoint}/${id}`); load(); } catch (e) { setError(e instanceof Error ? e.message : "Delete failed"); } };
    const showAmenities = kind === "rooms" || kind === "tables";
    return (
        <Page title={config.title} error={error} loading={loading}>
            <div className="toolbar">
                {config.search && <input placeholder="Search" value={filter} onChange={e => setFilter(e.target.value)} />}
            </div>
            <div className="table-wrap data-table-wrap">
                <table className="data-table">
                    <thead>
                        <tr>
                            {config.fields.map(field => <th key={field} className={staffInventoryCellClass(field)}>{staffInventoryFieldLabel(field)}</th>)}
                            <th>Media</th>
                            {showAmenities && <th>Amenities</th>}
                            {manager && <th>Actions</th>}
                        </tr>
                    </thead>
                    <tbody>
                        {items.map(item => {
                            const id = Number(item[config.id]);
                            const amenityState = amenitiesById[id];
                            return (
                                <tr key={String(item[config.id])}>
                                    {config.fields.map(field => <td key={field} className={staffInventoryCellClass(field)}>{formatStaffInventoryValue(field, item[field])}</td>)}
                                    <td><button onClick={() => setMediaEntity(id)}>View images</button></td>
                                    {showAmenities && <td>
                                        <button type="button" disabled={amenityState?.loading} onClick={() => void toggleAmenities(item)}>
                                            {amenityState?.loading ? "Loading amenities…" : amenityState ? "Hide amenities" : "View amenities"}
                                        </button>
                                        {amenityState && <InventoryAmenityDetails state={amenityState} />}
                                    </td>}
                                    {manager && <td>
                                        <button onClick={() => {
                                            setEditing(id);
                                            setForm(Object.fromEntries(config.fields.map(field => [field, String(item[field] ?? "")])));
                                        }}>Edit</button>{" "}
                                        <button onClick={() => remove(id)}>Delete</button>
                                    </td>}
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
                {!items.length && <p className="empty">No records found.</p>}
            </div>
            {mediaEntity !== null && <MediaManager entityType={mediaEntityTypes[kind]} entityId={mediaEntity} manager={manager} />}
            {manager && <form className="form-panel inline-form" onSubmit={submit}>
                <h2>{editing ? `Edit ${config.title.slice(0, -1)}` : `Add ${config.title.slice(0, -1)}`}</h2>
                {config.fields.map(field => <label key={field}>{field}{field === "status"
                    ? <select required value={form[field] ?? defaultStatusFor(kind as InventoryResourceKind)} onChange={e => setForm({ ...form, [field]: e.target.value })}>
                        {statusOptionsFor(kind as InventoryResourceKind).map(option => <option value={option} key={option}>{option}</option>)}
                    </select>
                    : <input required={!field.includes("description") && field !== "email"} value={form[field] ?? ""} onChange={e => setForm({ ...form, [field]: e.target.value })} />}</label>)}
                <button type="submit">Save</button>
                {editing && <button type="button" onClick={() => { setEditing(null); setForm(emptyForm()); }}>Cancel</button>}
            </form>}
        </Page>
    );
}

export function resourcePageForKind(kind: "rooms" | "tables") {
    return <ResourcePage key={kind} kind={kind} />;
}

export function StaffReservationsViewToggle({ view, onViewChange }: { view: "cards" | "table"; onViewChange: (view: "cards" | "table") => void }) {
    return <div className="staff-view-toggle" role="group" aria-label="Reservations view">
        <button type="button" className={view === "cards" ? "active" : ""} aria-label="Card view" title="Card view" aria-pressed={view === "cards"} onClick={() => onViewChange("cards")}>
            <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></svg>
        </button>
        <button type="button" className={view === "table" ? "active" : ""} aria-label="Table view" title="Table view" aria-pressed={view === "table"} onClick={() => onViewChange("table")}>
            <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M8 6h13M8 12h13M8 18h13" /><path d="M3 6h.01M3 12h.01M3 18h.01" /></svg>
        </button>
    </div>;
}

export function Reservations({ initialView = "cards" }: { initialView?: "cards" | "table" } = {}) {
    const { user } = useAuth(); const manager = isManager(user); const [items, setItems] = useState<Reservation[]>([]); const [combinedItems, setCombinedItems] = useState<CombinedBooking[]>([]); const [itemsLoading, setItemsLoading] = useState(true); const [combinedLoading, setCombinedLoading] = useState(true); const [combinedError, setCombinedError] = useState(""); const [rooms, setRooms] = useState<Room[]>([]); const [tables, setTables] = useState<RestaurantTable[]>([]); const [selected, setSelected] = useState<Reservation | null>(null); const [selectedCombined, setSelectedCombined] = useState<CombinedBooking | null>(null); const [history, setHistory] = useState<ReservationHistory[]>([]); const [type, setType] = useState("HOTEL"); const [statusFilter, setStatusFilter] = useState(""); const [category, setCategory] = useState<"Hotel" | "Dining" | "Combined">("Hotel"); const [manageType, setManageType] = useState<"Hotel" | "Restaurant" | "Combined">("Hotel"); const [search, setSearch] = useState(""); const [error, setError] = useState(""); const [message, setMessage] = useState(""); const [showCombinedWizard, setShowCombinedWizard] = useState(false); const [manageView, setManageView] = useState(initialView === "table");
    const [form, setForm] = useState<Record<string, string>>({});
    const load = () => { setItemsLoading(true); return apiGet<Reservation[]>(`/reservations${statusFilter ? `?status=${statusFilter}` : ""}`).then(setItems).catch(e => { setError(e.message); }).finally(() => setItemsLoading(false)); };
    const loadCombined = () => {
        setCombinedError("");
        return loadCombinedBookingCountWithState(() => apiGet<CombinedBooking[]>("/combined-bookings"), setCombinedLoading)
            .then(({ bookings }) => { setCombinedItems(bookings); setCombinedError(""); })
            .catch(e => { setCombinedItems([]); setCombinedError(e instanceof Error ? e.message : "Unable to load combined bookings"); setError(e instanceof Error ? e.message : "Unable to load combined bookings"); })
            ;
    };
    useEffect(() => { load(); loadCombined(); apiGet<Room[]>("/rooms").then(setRooms).catch(() => undefined); apiGet<RestaurantTable[]>("/tables").then(setTables).catch(() => undefined); }, [statusFilter]);
    const bookingBounds = getBookingDateTimeBounds();
    const submit = async (event: FormEvent) => {
        event.preventDefault(); setError(""); setMessage("");
        const validationError = type === "HOTEL"
            ? validateHotelBookingDates(form.check_in_date ?? "", form.check_out_date ?? "")
            : validateDiningBooking(form.reservation_date ?? "", form.start_time ?? "", form.end_time ?? "");
        if (validationError) { setError(validationError); return; }
        try { await apiPost("/reservations", { ...form, reservation_type: type, room_id: type === "HOTEL" ? Number(form.room_id) : null, table_id: type === "RESTAURANT" ? Number(form.table_id) : null }); setForm({}); setMessage("Reservation created"); load(); } catch (e) { setError(e instanceof Error ? e.message : "Reservation failed"); }
    };
    const show = async (item: Reservation) => { setSelected(item); setSelectedCombined(null); try { setHistory(await apiGet<ReservationHistory[]>(`/reservations/${item.reservation_id}/history`)); } catch (e) { setError(e instanceof Error ? e.message : "History failed"); } };
    const showCombined = async (item: CombinedBooking) => { setSelected(null); setSelectedCombined(item); const child = item.reservation?.[0]; if (child) { try { setHistory(await apiGet<ReservationHistory[]>(`/reservations/${child.reservation_id}/history`)); } catch (e) { setError(e instanceof Error ? e.message : "History failed"); } } else setHistory([]); };
    const status = async (item: Reservation, next: string) => { try { await apiPatch(`/reservations/${item.reservation_id}/status`, { status: next }); setMessage("Status updated"); load(); } catch (e) { setError(e instanceof Error ? e.message : "Status update failed"); } };
    const combinedStatus = async (item: CombinedBooking, next: string) => { try { await apiPatch(`/combined-bookings/${item.combined_booking_id}/status`, { status: next }); setMessage("Status updated"); loadCombined(); } catch (e) { setError(e instanceof Error ? e.message : "Status update failed"); } };
    const hotelCount = items.filter(item => item.reservation_type === "HOTEL").length;
    const diningCount = items.filter(item => item.reservation_type === "RESTAURANT").length;
    const upcomingCount = countUpcomingBookings(items, combinedItems, getTodayInManila());
    const displayed = items.filter(item => item.reservation_type === (category === "Dining" ? "RESTAURANT" : "HOTEL"));
    const displayedCombined = combinedItems.filter(item => !statusFilter || item.status === statusFilter);
    const managedItems = items.filter(item => {
        if (manageType === "Combined" || item.reservation_type !== (manageType === "Hotel" ? "HOTEL" : "RESTAURANT")) return false;
        const room = rooms.find(candidate => candidate.room_id === item.room_id) ?? item.room;
        const table = tables.find(candidate => candidate.table_id === item.table_id) ?? item.restaurant_table;
        return `${item.reservation_id} ${item.user?.first_name ?? ""} ${item.user?.last_name ?? ""} ${room?.hotel?.name ?? table?.restaurant?.name ?? ""} ${room?.room_number ?? table?.table_number ?? ""}`.toLowerCase().includes(search.toLowerCase());
    });
    const managedCombinedItems = combinedItems.filter(item => {
        const hotelReservation = item.reservation?.find(reservation => reservation.room_id != null);
        const diningReservation = item.reservation?.find(reservation => reservation.table_id != null);
        const room = rooms.find(candidate => candidate.room_id === hotelReservation?.room_id);
        const table = tables.find(candidate => candidate.table_id === diningReservation?.table_id);
        return `${item.combined_booking_id} ${item.user?.first_name ?? ""} ${item.user?.last_name ?? ""} ${room?.hotel?.name ?? ""} ${table?.restaurant?.name ?? ""} ${room?.room_number ?? ""} ${table?.table_number ?? ""}`.toLowerCase().includes(search.toLowerCase());
    });
    if (manageView) return <section className="listing-section staff-manage-page">
        <p className="eyebrow">STAFF WORKSPACE</p>
        <div className="reservations-heading"><div><h1>Reservations</h1><p className="staff-manage-description">View booking details and manage hotel, table, and combined reservations.</p></div><div><button type="button" className="combined-stay-button" onClick={() => setShowCombinedWizard(true)}>+ Plan a Combined Stay</button><StaffReservationsViewToggle view="table" onViewChange={view => setManageView(view === "table")} /></div></div>
        {showCombinedWizard && <CombinedStayWizard user={user} onCreated={() => { void refreshStaffReservationLists(load, loadCombined); setMessage("Combined booking created"); setShowCombinedWizard(false); }} />}
        {message && <SuccessMessage>{message}</SuccessMessage>}{error && <div className="alert error">{error}</div>}
        <div className="staff-manage-tabs" role="tablist">
            {(["Hotel", "Restaurant", "Combined"] as const).map(tab => <button type="button" role="tab" aria-selected={manageType === tab} className={`staff-manage-tab ${manageType === tab ? "active" : ""}`} key={tab} onClick={() => { setManageType(tab); setSelected(null); setSelectedCombined(null); if (tab === "Combined") void loadCombined(); }}>{tab === "Hotel" ? "Hotel Reservations" : tab === "Restaurant" ? "Table Reservations" : "Combined Stays"}<span>{tab === "Hotel" ? hotelCount : tab === "Restaurant" ? diningCount : combinedBookingCountDisplay(combinedItems, combinedLoading, combinedError)}</span></button>)}
        </div>
        <div className="staff-manage-toolbar">
            <input type="search" placeholder="Search by reservation ID, guest, or property..." aria-label="Search reservations" value={search} onChange={event => setSearch(event.target.value)} />
            <span>{manageType === "Combined" ? managedCombinedItems.length : managedItems.length} reservations</span>
        </div>
        <div className="staff-table-wrap data-table-wrap">
            <table className="staff-reservations-table data-table">
                <thead><tr><th>Reservation</th><th>Guest</th><th>Property / Booking</th><th>Date</th><th>Status</th><th>Payment</th><th>Actions</th></tr></thead>
                <tbody>{manageType === "Combined" ? managedCombinedItems.map(item => {
                    const hotelReservation = item.reservation?.find(reservation => reservation.room_id != null);
                    const diningReservation = item.reservation?.find(reservation => reservation.table_id != null);
                    const room = rooms.find(candidate => candidate.room_id === hotelReservation?.room_id) ?? hotelReservation?.room;
                    const table = tables.find(candidate => candidate.table_id === diningReservation?.table_id) ?? diningReservation?.restaurant_table;
                    const guest = item.user ? `${item.user.first_name} ${item.user.last_name}`.trim() || item.user.email : "—";
                    return <tr key={item.combined_booking_id}><td><strong>#{item.combined_booking_id}</strong><small>{item.reservation?.length ?? 0} reservations</small></td><td>{guest}</td><td><strong>{room?.hotel?.name ?? (room ? `Hotel #${room.hotel_id}` : "—")}{table?.restaurant?.name ? ` + ${table.restaurant.name}` : ""}</strong><small>{room ? `Room ${room.room_number}` : "—"}{table ? ` · Table ${table.table_number}` : ""}</small></td><td>{hotelReservation?.check_in_date?.slice(0, 10) ?? diningReservation?.reservation_date?.slice(0, 10) ?? "—"}{hotelReservation?.check_out_date && <small>Until {hotelReservation.check_out_date.slice(0, 10)}</small>}</td><td>{role(user) !== "Staff" || item.can_manage ? <select aria-label={`Status for combined booking ${item.combined_booking_id}`} className={`staff-status-select ${item.status.toLowerCase()}`} value={item.status} onChange={event => combinedStatus(item, event.target.value)}>{statusOptionsForCompletion(item).map(value => <option key={value} disabled={value === "Completed" && !canCompleteReservation(item)}>{value}</option>)}</select> : <small>Dining at another restaurant — view only</small>}</td><td><PaymentPill status={item.payment_status} /></td><td><div className="staff-table-actions"><button type="button" onClick={() => showCombined(item)}>View</button></div></td></tr>;
                }) : managedItems.map(item => {
                    const room = rooms.find(candidate => candidate.room_id === item.room_id) ?? item.room;
                    const table = tables.find(candidate => candidate.table_id === item.table_id) ?? item.restaurant_table;
                    const propertyName = room?.hotel?.name ?? table?.restaurant?.name ?? "—";
                    const bookingName = room ? `${room.room_type} · Room ${room.room_number}` : table ? `Table ${table.table_number}` : "—";
                    const startDate = item.reservation_type === "HOTEL" ? item.check_in_date : item.reservation_date;
                    const endDate = item.reservation_type === "HOTEL" ? item.check_out_date : null;
                    return <tr key={item.reservation_id}>
                        <td><strong>#{item.reservation_id}</strong><small>{item.reservation_type}</small></td>
                        <td>{item.user ? `${item.user.first_name} ${item.user.last_name}`.trim() || item.user.email : "—"}</td>
                        <td><strong>{propertyName}</strong><small>{bookingName}{room?.price_per_night != null ? ` · ₱${Number(room.price_per_night).toLocaleString("en-PH")}/night` : ""}</small></td>
                        <td>{startDate?.slice(0, 10) ?? "—"}{endDate && <small>Until {endDate.slice(0, 10)}</small>}{item.reservation_type === "RESTAURANT" && item.start_time && item.end_time && <small>{item.start_time}–{item.end_time}</small>}</td>
                        <td><select aria-label={`Status for reservation ${item.reservation_id}`} className={`staff-status-select ${item.status.toLowerCase()}`} value={item.status} onChange={event => status(item, event.target.value)}>{statusOptionsForCompletion(item).map(value => <option key={value} disabled={value === "Completed" && !canCompleteReservation(item)}>{value}</option>)}</select></td><td><PaymentPill status={item.payment_status} /></td>
                        <td><div className="staff-table-actions"><button type="button" onClick={() => show(item)}>View</button></div></td>
                    </tr>;
                })}{(manageType === "Combined" ? combinedLoading : itemsLoading) ? <tr><td colSpan={7} className="staff-empty-state"><LoadingIndicator label="Loading reservations…" /></td></tr> : (manageType === "Combined" ? managedCombinedItems.length === 0 : managedItems.length === 0) && <tr><td colSpan={7} className="staff-empty-state">No reservations match your search.</td></tr>}</tbody>
            </table>
        </div>
        {selected && <section className="staff-manage-panel"><h2>Reservation #{selected.reservation_id}</h2><p><strong>Type:</strong> {selected.reservation_type}</p><p><strong>Guest:</strong> {selected.user ? `${selected.user.first_name} ${selected.user.last_name}`.trim() || selected.user.email : "—"}</p><p><strong>Property:</strong> {selected.room?.hotel?.name ?? rooms.find(room => room.room_id === selected.room_id)?.hotel?.name ?? selected.restaurant_table?.restaurant?.name ?? tables.find(table => table.table_id === selected.table_id)?.restaurant?.name ?? "—"}</p><p><strong>Room / Booking:</strong> {selected.room ? `${selected.room.room_type} · Room ${selected.room.room_number}` : selected.restaurant_table ? `Table ${selected.restaurant_table.table_number}` : "—"}</p><p><strong>Date:</strong> {selected.check_in_date ?? selected.reservation_date ?? "—"}</p>{selected.check_out_date && <p><strong>Check-out:</strong> {selected.check_out_date}</p>}{selected.start_time && <p><strong>Time:</strong> {selected.start_time}{selected.end_time ? `–${selected.end_time}` : ""}</p>}<p><strong>Status:</strong> {selected.status}</p><h3>Status history</h3>{history.length ? <ul>{history.map(entry => <li key={entry.history_id}>{entry.status} at {entry.changed_at}: {entry.remarks ?? ""}</li>)}</ul> : <p>No history.</p>}<button type="button" className="staff-secondary-button" onClick={() => setSelected(null)}>Close Details</button></section>}
        {selectedCombined && <section className="staff-manage-panel"><h2>Combined Stay #{selectedCombined.combined_booking_id}</h2><p><strong>Guest:</strong> {selectedCombined.user ? `${selectedCombined.user.first_name} ${selectedCombined.user.last_name}`.trim() || selectedCombined.user.email : "—"}</p><p><strong>Status:</strong> {selectedCombined.status}</p>{selectedCombined.reservation?.[0] && <><h3>Status history · Reservation #{selectedCombined.reservation[0].reservation_id}</h3>{history.length ? <ul>{history.map(entry => <li key={entry.history_id}>{entry.status} at {entry.changed_at}: {entry.remarks ?? ""}</li>)}</ul> : <p>No history.</p>}</>}<button type="button" className="staff-secondary-button" onClick={() => setSelectedCombined(null)}>Close Details</button></section>}
    </section>;
    return <>
        <section className="reservations-page">
            <div className="reservations-heading">
                <div><h1>Reservations</h1><p>Manage and monitor all reservations here.</p></div>
                <div><button type="button" className="combined-stay-button" onClick={() => setShowCombinedWizard(true)}>+ Plan a Combined Stay</button>{role(user) === "Staff" && <StaffReservationsViewToggle view="cards" onViewChange={view => setManageView(view === "table")} />}</div>
            </div>
            {message && <SuccessMessage>{message}</SuccessMessage>}{error && <div className="alert error">{error}</div>}
            {showCombinedWizard && <CombinedStayWizard user={user} onCreated={() => { void refreshStaffReservationLists(load, loadCombined); setMessage("Combined booking created"); setShowCombinedWizard(false); }} />}
            <div className="reservation-stats">
                <div className="stat-card"><span>Hotel Bookings</span><strong>{hotelCount}</strong></div>
                <div className="stat-card"><span>Dining Reservations</span><strong>{diningCount}</strong></div>
                <div className="stat-card"><span>Combined Stays</span><strong>{combinedBookingCountDisplay(combinedItems, combinedLoading, combinedError)}</strong></div>
                <div className="stat-card"><span>Upcoming</span><strong className="upcoming-number">{upcomingCount}</strong></div>
            </div>
            <div className="reservation-toolbar">
                <div className="reservation-tabs">
                    {(["Hotel", "Dining", "Combined"] as const).map(item => <button key={item} type="button" className={category === item ? "active" : ""} onClick={() => { setCategory(item); if (item === "Combined") void loadCombined(); }}>{item}</button>)}
                </div>
                <select aria-label="Filter by reservation status" value={statusFilter} onChange={event => setStatusFilter(event.target.value)}>
                    <option value="">All Statuses</option>{["Pending", "Confirmed", "Rejected", "Cancelled", "Completed"].map(value => <option key={value}>{value}</option>)}
                </select>
            </div>
            <div className="reservation-list">
                {category === "Combined" ? combinedLoading ? <div className="reservations-empty-state"><LoadingIndicator label="Loading combined stays…" /></div> : displayedCombined.length ? displayedCombined.map(item => {
                    const hotelReservation = item.reservation?.find(reservation => reservation.room_id != null);
                    const diningReservation = item.reservation?.find(reservation => reservation.table_id != null);
                    const room = rooms.find(candidate => candidate.room_id === hotelReservation?.room_id) ?? hotelReservation?.room;
                    const table = tables.find(candidate => candidate.table_id === diningReservation?.table_id) ?? diningReservation?.restaurant_table;
                    const guestName = item.user ? `${item.user.first_name} ${item.user.last_name}`.trim() || item.user.email : "—";
                    const propertyName = [room?.hotel?.name, table?.restaurant?.name].filter(Boolean).join(" + ") || "Combined Stay";
                    return <article className="reservation-card" key={item.combined_booking_id}>
                        <div className="reservation-image-placeholder">Stay + Dining</div>
                        <div className="reservation-details">
                            <div className="reservation-card-heading"><div><h2>{propertyName}</h2><p>Guest: {guestName}</p><p>{room ? `Room ${room.room_number}` : ""}{table ? ` · Table ${table.table_number}` : ""}</p></div><div className="reservation-card-pills"><span className={`reservation-status ${item.status.toLowerCase()}`}>{item.status}</span><PaymentPill status={item.payment_status} /></div></div>
                            <div className="reservation-meta"><div><span>CHECK-IN</span><strong>{hotelReservation?.check_in_date?.slice(0, 10) ?? "—"}</strong></div><div><span>DINING</span><strong>{diningReservation?.reservation_date?.slice(0, 10) ?? "—"}</strong></div><div><span>RESERVATIONS</span><strong>{item.reservation?.length ?? 0}</strong></div></div>
                            <div className="reservation-card-footer"><span />{role(user) === "Staff" ? <CombinedStaffReservationActions item={item} onStatusChange={next => void combinedStatus(item, next)} onCancel={() => void combinedStatus(item, "Cancelled")} /> : manager && canCancelCombinedBooking(item.status) && <button type="button" className="cancel-reservation-button" onClick={() => combinedStatus(item, "Cancelled")}>Cancel</button>}</div>
                        </div>
                    </article>;
                }) : <div className="reservations-empty-state"><h2>No combined stays found</h2><p>Try another status filter.</p></div> : itemsLoading ? <div className="reservations-empty-state"><LoadingIndicator label="Loading reservations…" /></div> : displayed.length ? displayed.map(item => {
                    const room = rooms.find(candidate => candidate.room_id === item.room_id) ?? item.room;
                    const table = tables.find(candidate => candidate.table_id === item.table_id) ?? item.restaurant_table;
                    const hotel = room?.hotel;
                    const restaurant = table?.restaurant;
                    const isHotel = item.reservation_type === "HOTEL";
                    const start = isHotel ? item.check_in_date : item.reservation_date;
                    const end = isHotel ? item.check_out_date : item.end_time;
                    const nights = isHotel && item.check_in_date && item.check_out_date ? Math.ceil((Date.parse(item.check_out_date) - Date.parse(item.check_in_date)) / 86400000) : null;
                    const nightlyRate = isHotel && room?.price_per_night != null ? `₱${Number(room.price_per_night).toLocaleString("en-PH")} / night` : null;
                    const guestName = item.user ? `${item.user.first_name} ${item.user.last_name}`.trim() || item.user.email : "—";
                    return <article className="reservation-card" key={item.reservation_id}>
                        <div className="reservation-image-placeholder">{isHotel ? "Stay" : "Dining"}</div>
                        <div className="reservation-details">
                            <div className="reservation-card-heading">
                                <div><h2>{hotel?.name ?? restaurant?.name ?? (isHotel ? `Room ${room?.room_number ?? "—"}` : `Table ${table?.table_number ?? "—"}`)}</h2><p>Guest: {guestName}</p><p>{isHotel ? `${room?.room_type ?? ""}${room ? ` · Room ${room.room_number}` : ""}` : table ? `Table ${table.table_number}` : ""}{(hotel?.address ?? restaurant?.address) ? ` · ${hotel?.address ?? restaurant?.address}` : ""}</p></div>
                                <div className="reservation-card-pills"><span className={`reservation-status ${item.status.toLowerCase()}`}>{item.status}</span><PaymentPill status={item.payment_status} /></div>
                            </div>
                            <div className="reservation-meta">
                                <div><span>{isHotel ? "CHECK-IN" : "DATE"}</span><strong>{start?.slice(0, 10) ?? "—"}</strong></div>
                                <div><span>{isHotel ? "CHECK-OUT" : "TIME"}</span><strong>{isHotel ? end?.slice(0, 10) ?? "—" : item.start_time && item.end_time ? `${item.start_time}–${item.end_time}` : "—"}</strong></div>
                                <div><span>{isHotel ? "DURATION" : "TABLE"}</span><strong>{isHotel ? nights === null ? "—" : getNightCountLabel(nights) : table?.table_number ?? "—"}</strong></div>
                            </div>
                            <div className="reservation-card-footer">
                                {nightlyRate ? <strong className="reservation-price">{nightlyRate}</strong> : <span />}
                                <div>
                                    {role(user) === "Staff" ? <StaffReservationActions item={item} onStatusChange={next => void status(item, next)} onCancel={() => void status(item, "Cancelled")} /> : manager && !["Cancelled", "Completed"].includes(item.status) && <button type="button" className="cancel-reservation-button" onClick={() => status(item, "Cancelled")}>Cancel</button>}
                                </div>
                            </div>
                        </div>
                    </article>;
                }) : <div className="reservations-empty-state"><h2>No reservations found</h2><p>Try another category or status.</p></div>}
            </div>
        </section>
        <ReservationCreateForm user={user} type={type} setType={setType} form={form} setForm={setForm} rooms={rooms} tables={tables} bookingBounds={bookingBounds} submit={submit} />
        {selected && <div className="detail"><h2>Reservation {selected.reservation_id}</h2><p>Status: {selected.status}</p><h3>Status history</h3>{history.length ? <ul>{history.map(entry => <li key={entry.history_id}>{entry.status} at {entry.changed_at}: {entry.remarks ?? ""}</li>)}</ul> : <p>No history.</p>}<button onClick={() => setSelected(null)}>Close</button></div>}
    </>;
}

function Profile() {
    const { user, updateProfile } = useAuth(); const manager = isManager(user);
    const [customerReservations, setCustomerReservations] = useState<Reservation[] | null>(null);
    const [customerCombinedBookings, setCustomerCombinedBookings] = useState<CombinedBooking[] | null>(null);
    const [customerReservationsLoading, setCustomerReservationsLoading] = useState(true);
    const [form, setForm] = useState({ first_name: user?.first_name ?? "", last_name: user?.last_name ?? "", phone: user?.phone ?? "" });
    const [passwordForm, setPasswordForm] = useState({ current: "", next: "", confirm: "" });
    const [message, setMessage] = useState(""); const [error, setError] = useState("");
    const [activeTab, setActiveTab] = useState<"info" | "password">("info"); const [editingProfile, setEditingProfile] = useState(false);
    const profileInitial = { first_name: user?.first_name ?? "", last_name: user?.last_name ?? "", phone: user?.phone ?? "" };
    const profileDirty = useDirtyForm(editingProfile ? form : false);
    const passwordDirty = useDirtyForm(Boolean(passwordForm.current || passwordForm.next || passwordForm.confirm));
    const toggleProfileEditing = () => {
        if (editingProfile) {
            if (!profileDirty.confirmDiscard()) return;
            setForm(profileInitial);
            profileDirty.reset(false);
            setEditingProfile(false);
        } else {
            setForm(profileInitial);
            profileDirty.reset(profileInitial);
            setEditingProfile(true);
        }
        setMessage("");
    };
    const clearPasswordForm = () => {
        setPasswordForm({ current: "", next: "", confirm: "" });
        passwordDirty.reset(false);
    };
    const changeProfileTab = (tab: "info" | "password") => {
        if (tab === activeTab) return;
        if (activeTab === "info" && editingProfile) {
            if (!profileDirty.confirmDiscard()) return;
            setForm(profileInitial);
            profileDirty.reset(false);
            setEditingProfile(false);
        }
        if (activeTab === "password" && passwordDirty.dirty) {
            if (!passwordDirty.confirmDiscard()) return;
            clearPasswordForm();
        }
        setActiveTab(tab);
        setMessage("");
    };
    const customerPasswordRequest = async () => {
        const apiBase = (import.meta.env.VITE_API_BASE_URL || "/api").replace(/\/+$/, "");
        const sendRequest = async (csrfToken: string) => fetch(`${apiBase}/auth/change-password`, {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
            body: JSON.stringify({ current_password: passwordForm.current, new_password: passwordForm.next }),
        });
        let response = await sendRequest(await bootstrapCsrfToken());
        let result = await response.json().catch(() => null) as { message?: unknown } | null;
        if (response.status === 403 && result?.message === "Invalid or missing CSRF token") {
            clearCsrfToken();
            response = await sendRequest(await bootstrapCsrfToken());
            result = await response.json().catch(() => null) as { message?: unknown } | null;
        }
        const responseMessage = typeof result?.message === "string" ? result.message : "Password change failed";
        if (!response.ok) {
            if (response.status === 401 && responseMessage !== "Current password is incorrect") {
                window.dispatchEvent(new Event("hrms:session-expired"));
            }
            throw new Error(responseMessage);
        }
        window.dispatchEvent(new Event("hrms:activity"));
        return { message: responseMessage };
    };
    useEffect(() => {
        if (manager) return;
        let active = true;
        Promise.allSettled([apiGet<Reservation[]>("/reservations"), apiGet<CombinedBooking[]>("/combined-bookings")])
            .then(([reservations, combinedBookings]) => {
                if (!active) return;
                setCustomerReservations(reservations.status === "fulfilled" ? reservations.value : null);
                setCustomerCombinedBookings(combinedBookings.status === "fulfilled" ? combinedBookings.value : null);
            })
            .finally(() => { if (active) setCustomerReservationsLoading(false); });
        return () => { active = false; };
    }, [manager]);
    const profileUpcomingCount = customerReservations && customerCombinedBookings
        ? countUpcomingBookings(customerReservations, customerCombinedBookings, getTodayInManila())
        : null;
    const profileBookingCounts = customerReservations && customerCombinedBookings
        ? countCustomerBookingStats(customerReservations, customerCombinedBookings)
        : null;
    const profileStats = deriveCustomerProfileStats(customerReservations, profileBookingCounts, profileUpcomingCount);
    const submit = async (event: FormEvent) => { event.preventDefault(); setError(""); try { await updateProfile(form); setMessage("Profile updated"); setEditingProfile(false); profileDirty.reset(false); } catch (e) { setError(e instanceof Error ? e.message : "Update failed"); } };
    const changePassword = async (event: FormEvent) => { event.preventDefault(); setError(""); setMessage(""); if (passwordErrors(passwordForm.next).length) { setError(`Password does not meet the requirements: ${passwordErrors(passwordForm.next).join(", ")}`); return; } if (passwordForm.next !== passwordForm.confirm) { setError("Password confirmation does not match"); return; } try { const result = await apiPost<{ message: string }>("/auth/change-password", { current_password: passwordForm.current, new_password: passwordForm.next }); setMessage(result.message); clearPasswordForm(); } catch (e) { setError(e instanceof Error ? e.message : "Password change failed"); } };
    const changeCustomerPassword = async (event: FormEvent) => { event.preventDefault(); setError(""); setMessage(""); if (passwordErrors(passwordForm.next).length) { setError(`Password does not meet the requirements: ${passwordErrors(passwordForm.next).join(", ")}`); return; } if (passwordForm.next !== passwordForm.confirm) { setError("Password confirmation does not match"); return; } try { const result = await customerPasswordRequest(); setMessage(result.message); clearPasswordForm(); } catch (e) { setError(e instanceof Error ? e.message : "Password change failed"); } };
    if (manager) return <main className="customer-profile-page">
        <div className="customer-profile-container">
            <section className="profile-overview-card">
                <div className="profile-avatar">{user?.first_name?.trim().charAt(0).toUpperCase() || "—"}</div>
                <div className="profile-overview-info">
                    <div className="profile-name-line"><h1>{`${user?.first_name ?? ""} ${user?.last_name ?? ""}`.trim()}</h1><span className="profile-role-badge">{role(user)}</span></div>
                    <p className="profile-email">{user?.email}</p>
                </div>
            </section>
            {error && <p className="profile-notice" role="alert">{error}</p>}{message && <p className="profile-notice" role="status">{message}</p>}
            <nav className="profile-tabs" aria-label="Profile sections">
                <button type="button" className={activeTab === "info" ? "active" : ""} onClick={() => changeProfileTab("info")}>Profile Info</button>
                <button type="button" className={activeTab === "password" ? "active" : ""} onClick={() => changeProfileTab("password")}>Change Password</button>
            </nav>
            {activeTab === "info" && <section className="profile-content-card">
                <div className="profile-section-heading"><h2>Profile Information</h2><button type="button" className="profile-outline-button" onClick={toggleProfileEditing}>{editingProfile ? "Cancel" : "Edit Profile"}</button></div>
                {editingProfile ? <form className="profile-edit-form" onSubmit={submit}>
                    <label>First Name<input value={form.first_name} onChange={event => setForm({ ...form, first_name: event.target.value })} required /></label>
                    <label>Last Name<input value={form.last_name} onChange={event => setForm({ ...form, last_name: event.target.value })} required /></label>
                    <label>Email Address<input type="email" value={user?.email ?? ""} disabled /></label>
                    <label>Phone Number<input value={form.phone} onChange={event => setForm({ ...form, phone: event.target.value })} /></label>
                    <button type="submit" className="profile-primary-button">Save Changes</button>
                </form> : <div className="profile-information-grid">
                    <div><span>Full Name</span><p>{`${user?.first_name ?? ""} ${user?.last_name ?? ""}`.trim()}</p></div>
                    <div><span>Email Address</span><p>{user?.email}</p></div>
                    <div><span>Phone Number</span><p>{user?.phone || "Not provided"}</p></div>
                    <div><span>Account Type</span><p className="profile-muted-value">{role(user)}</p></div>
                    <div><span>Account ID</span><p className="profile-muted-value">{user?.user_id}</p></div>
                </div>}
            </section>}
            {activeTab === "password" && <section className="profile-content-card">
                <div className="profile-section-heading"><h2>Change Password</h2></div>
                <form className="profile-edit-form profile-password-form" onSubmit={changePassword}>
                    <label>Current Password<input type="password" autoComplete="current-password" value={passwordForm.current} onChange={event => setPasswordForm({ ...passwordForm, current: event.target.value })} required /></label>
                    <label>New Password<input type="password" autoComplete="new-password" value={passwordForm.next} onChange={event => setPasswordForm({ ...passwordForm, next: event.target.value })} required /></label>
                    <PasswordRequirements password={passwordForm.next} />
                    <label>Confirm New Password<input type="password" autoComplete="new-password" value={passwordForm.confirm} onChange={event => setPasswordForm({ ...passwordForm, confirm: event.target.value })} required /></label>
                    <button type="submit" className="profile-primary-button">Update Password</button>
                </form>
            </section>}
        </div>
    </main>;
    return <main className="customer-profile-page">
        <div className="customer-profile-container">
            <section className="profile-overview-card">
                <div className="profile-avatar">{user?.first_name?.trim().charAt(0).toUpperCase() || "—"}</div>
                <div className="profile-overview-info">
                    <div className="profile-name-line"><h1>{`${user?.first_name ?? ""} ${user?.last_name ?? ""}`.trim()}</h1><span className="profile-role-badge">{role(user)}</span></div>
                    <p className="profile-email">{user?.email}</p>
                </div>
            </section>
            <section className="profile-stats-grid" aria-label="Booking statistics">
                {([
                    ["Total Bookings", profileStats?.totalBookings],
                    ["Hotel Bookings", profileStats?.hotelBookings],
                    ["Dining Reservations", profileStats?.diningBookings],
                    ["Upcoming", profileStats?.upcomingBookings],
                    ["Completed", profileStats?.completedBookings],
                ] as const).map(([label, value]) => <article className="profile-stat-card" key={label}>
                    <p>{label}</p><strong>{customerReservationsLoading ? "…" : value ?? "—"}</strong>
                </article>)}
            </section>
            {!customerReservationsLoading && profileStats === null && <p className="profile-notice" role="status">Unable to load booking statistics. Please try again later.</p>}
            <nav className="profile-tabs" aria-label="Profile sections">
                <button type="button" className={activeTab === "info" ? "active" : ""} onClick={() => changeProfileTab("info")}>Profile Info</button>
                <button type="button" className={activeTab === "password" ? "active" : ""} onClick={() => changeProfileTab("password")}>Change Password</button>
            </nav>
            {activeTab === "info" && <section className="profile-content-card">
                {error && <p className="profile-notice" role="alert">{error}</p>}{message && <p className="profile-notice" role="status">{message}</p>}
                <div className="profile-section-heading"><h2>Profile Information</h2><button type="button" className="profile-outline-button" onClick={toggleProfileEditing}>{editingProfile ? "Cancel" : "Edit Profile"}</button></div>
                {editingProfile ? <form className="profile-edit-form" onSubmit={submit}>
                    <label>First Name<input value={form.first_name} onChange={event => setForm({ ...form, first_name: event.target.value })} required /></label>
                    <label>Last Name<input value={form.last_name} onChange={event => setForm({ ...form, last_name: event.target.value })} required /></label>
                    <label>Email Address<input type="email" value={user?.email ?? ""} disabled /></label>
                    <label>Phone Number<input value={form.phone} onChange={event => setForm({ ...form, phone: event.target.value })} /></label>
                    <button type="submit" className="profile-primary-button">Save Changes</button>
                </form> : <div className="profile-information-grid">
                    <div><span>Full Name</span><p>{`${user?.first_name ?? ""} ${user?.last_name ?? ""}`.trim()}</p></div>
                    <div><span>Email Address</span><p>{user?.email}</p></div>
                    <div><span>Phone Number</span><p>{user?.phone || "Not provided"}</p></div>
                    <div><span>Account Type</span><p className="profile-muted-value">{role(user)}</p></div>
                    <div><span>Account ID</span><p className="profile-muted-value">{user?.user_id}</p></div>
                </div>}
            </section>}
            {activeTab === "password" && <section className="profile-content-card">
                {error && <p className="profile-notice" role="alert">{error}</p>}{message && <p className="profile-notice" role="status">{message}</p>}
                <div className="profile-section-heading"><h2>Change Password</h2></div>
                <form className="profile-edit-form profile-password-form" onSubmit={changeCustomerPassword}>
                    <label>Current Password<input type="password" autoComplete="current-password" value={passwordForm.current} onChange={event => setPasswordForm({ ...passwordForm, current: event.target.value })} required /></label>
                    <label>New Password<input type="password" autoComplete="new-password" value={passwordForm.next} onChange={event => setPasswordForm({ ...passwordForm, next: event.target.value })} required /></label>
                    <PasswordRequirements password={passwordForm.next} />
                    <label>Confirm New Password<input type="password" autoComplete="new-password" value={passwordForm.confirm} onChange={event => setPasswordForm({ ...passwordForm, confirm: event.target.value })} required /></label>
                    <button type="submit" className="profile-primary-button">Update Password</button>
                </form>
            </section>}
        </div>
    </main>;
}

export function App() {
    return <Routes>
        <Route path="/login" element={<AuthPage />} />
        <Route path="/register" element={<AuthPage registerMode />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/" element={<PublicCustomerRoute managerContent={<AppLayout><LandingRedirect /></AppLayout>}><LandingRedirect /></PublicCustomerRoute>} />
        <Route path="/home" element={<PublicCustomerRoute managerContent={<AppLayout><Home /></AppLayout>}><Home /></PublicCustomerRoute>} />
        <Route path="/hotels" element={<PublicCustomerRoute managerContent={<AppLayout><StaffPropertyRedirect><HotelCatalogRoute /></StaffPropertyRedirect></AppLayout>}><HotelCatalogRoute /></PublicCustomerRoute>} />
        <Route path="/hotels/:hotelId" element={<PublicCustomerRoute managerContent={<AppLayout><StaffPropertyRedirect><PropertyDetailsRoute /></StaffPropertyRedirect></AppLayout>}><PropertyDetailsRoute /></PublicCustomerRoute>} />
        <Route path="/restaurants" element={<PublicCustomerRoute managerContent={<AppLayout><StaffPropertyRedirect><RestaurantCatalogRoute /></StaffPropertyRedirect></AppLayout>}><RestaurantCatalogRoute /></PublicCustomerRoute>} />
        <Route path="/restaurants/:restaurantId" element={<PublicCustomerRoute managerContent={<AppLayout><StaffPropertyRedirect><RestaurantDetailsRoute /></StaffPropertyRedirect></AppLayout>}><RestaurantDetailsRoute /></PublicCustomerRoute>} />
        <Route path="*" element={<Protected><AppLayout><Routes>
            <Route path="/dashboard" element={<RoleRoute roles={["Staff", "Admin"]}><Dashboard /></RoleRoute>} />
            <Route path="/properties" element={<StaffPropertyRedirect><RoleRoute roles={["Admin"]}><Navigate to="/hotels" replace /></RoleRoute></StaffPropertyRedirect>} />
            <Route path="/rooms" element={<RoleRoute roles={["Staff", "Admin"]}><ManagerInventoryRoute kind="rooms" /></RoleRoute>} />
            <Route path="/tables" element={<RoleRoute roles={["Staff", "Admin"]}><ManagerInventoryRoute kind="tables" /></RoleRoute>} />
            <Route path="/amenities" element={<RoleRoute roles={["Admin"]}><AdminAmenitiesPage /></RoleRoute>} />
            <Route path="/bookings" element={<RoleRoute roles={["Admin"]}><AdminBookingsWorkspace /></RoleRoute>} />
            <Route path="/reservations" element={<ReservationsRoute />} />
            <Route path="/manage" element={<RoleRoute roles={["Staff", "Admin"]}><ManageRoute /></RoleRoute>} />
            <Route path="/combined-bookings" element={<CombinedBookingsRoute />} />
            <Route path="/reports" element={<RoleRoute roles={["Staff", "Admin"]}><Reports /></RoleRoute>} />
            <Route path="/users" element={<RoleRoute roles={["Admin"]}><Users /></RoleRoute>} />
            <Route path="/support-inbox" element={<RoleRoute roles={["Admin"]}><AdminSupportInbox /></RoleRoute>} />
            <Route path="/notifications" element={<Notifications />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/support" element={<RoleRoute roles={["Customer"]}><CustomerSupportForm /></RoleRoute>} />
            <Route path="*" element={<Navigate to="/home" replace />} />
        </Routes></AppLayout></Protected>} />
    </Routes>;
}
