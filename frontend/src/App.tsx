import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, Navigate, Route, Routes, useLocation, useNavigate, useParams } from "react-router-dom";
import { apiDelete, apiGet, apiPatch, apiPost, apiPut, reportMeaningfulActivity } from "./api";
import { authSession } from "./auth-session";
import { useAuth } from "./auth";
import { isAdmin, isManager, landingPath, loginRequiredTarget, postLoginPath, role } from "./appAccess";
import { CustomerLayout } from "./components/CustomerLayout";
import { AdminLayout } from "./components/AdminLayout";
import { HotelDetails } from "./components/HotelDetails";
import { HotelDiscovery } from "./components/HotelDiscovery";
import { RestaurantDetails } from "./components/RestaurantDetails";
import { RestaurantDiscovery } from "./components/RestaurantDiscovery";
import { CustomerReservations } from "./components/CustomerReservations";
import { CustomerCombinedBookings } from "./components/CustomerCombinedBookings";
import { CustomerSupportForm } from "./components/CustomerSupportForm";
import { passwordErrors } from "./passwordPolicy";
import { defaultStatusFor, statusOptionsFor, type Hotel, type InventoryResourceKind, type Reservation, type Restaurant, type RestaurantTable, type Room } from "./types";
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
import { StaffLayout } from "./components/StaffLayout";
import { Dashboard, Home, LandingRedirect, PublicCustomerRoute } from "./components/AppRolePages";
import { staffBookingRouteTarget, staffRedirectForPath } from "./staffNavigation";
import { InventoryAmenityDetails } from "./components/InventoryAmenityDetails";
import { formatStaffInventoryValue, loadStaffAmenities, staffInventoryCellClass, staffInventoryFieldLabel, type StaffAmenityState } from "./staffInventory";
import { SessionWarning } from "./components/SessionWarning";
import { BRAND_NAME, BrandLogo } from "./components/BrandLogo";
import { LoadingIndicator } from "./components/LoadingIndicator";
import { Reservations, StaffReservationsViewToggle } from "./components/StaffReservationsPage";
import { Profile } from "./components/ProfilePage";
import { PasswordRequirements } from "./components/PasswordRequirements";
import { AuthCollage } from "./components/AuthCollage";
import { CustomerAuthPage } from "./components/CustomerAuthPage";
import { isValidPhone, PHONE_ERROR_MESSAGE } from "./phonePolicy";

export { Reservations, StaffReservationsViewToggle };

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
            if (registerMode && !isValidPhone(form.phone)) throw new Error(PHONE_ERROR_MESSAGE);
            if (registerMode && passwordErrors(form.password).length) throw new Error(`Password does not meet the requirements: ${passwordErrors(form.password).join(", ")}`);
            if (registerMode) { await register(form); navigate(postLoginPath(location.state?.from, user)); }
            else { await login(form.email, form.password); navigate(postLoginPath(location.state?.from, user)); }
        } catch (caught) { setError(caught instanceof Error ? caught.message : "Request failed"); }
    };
    return <CustomerAuthPage><div className="auth-split">
        <AuthCollage />
        <form className="auth-card" onSubmit={submit}>
        <Link to="/login" className="auth-brand" aria-label={`${BRAND_NAME} home`}><BrandLogo size={44} /></Link>
        <p className="auth-eyebrow">{registerMode ? "JOIN MAISON VALMENT" : "GUEST ACCESS"}</p>
        <h1>{registerMode ? "Create your account" : "Log in"}</h1>
        <p className="auth-description">{registerMode ? "Book rooms and tables, and keep every stay in one place." : "Access your reservations and account."}</p>
        {error && <div className="alert error" role="alert">{error}</div>}
        <div className="auth-form">
            {registerMode && <><div className="auth-name-row"><label>First name<input autoComplete="given-name" required value={form.first_name} onChange={e => setForm({ ...form, first_name: e.target.value })} /></label><label>Last name<input autoComplete="family-name" required value={form.last_name} onChange={e => setForm({ ...form, last_name: e.target.value })} /></label></div><label>Phone<input type="tel" inputMode="tel" autoComplete="tel" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} /></label></>}
            <label>Email address<input type="email" autoComplete="email" required value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} /></label>
            {registerMode
                ? <label>Password<input type="password" autoComplete="new-password" required value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} /></label>
                : <div className="auth-password-field"><div className="auth-label-row"><label htmlFor="login-password">Password</label><Link to="/forgot-password" className="auth-forgot-link">Forgot password?</Link></div><input id="login-password" type="password" autoComplete="current-password" required value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} /></div>}
            {registerMode && <PasswordRequirements password={form.password} />}
            <button className="auth-button" type="submit">{registerMode ? "Create account" : "Log in"}</button>
            <p className="auth-switch">{registerMode ? "Already have an account? " : "Don't have an account? "}<Link to={registerMode ? "/login" : "/register"}>{registerMode ? "Log in" : "Sign up"}</Link></p>
        </div>
    </form></div></CustomerAuthPage>;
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
    return <CustomerAuthPage><form className="auth-card" onSubmit={submit}><Link to="/login" className="auth-brand" aria-label={`${BRAND_NAME} home`}><BrandLogo size={44} /></Link><p className="auth-eyebrow">ACCOUNT RECOVERY</p><h1>Forgot password?</h1><p className="auth-description">Enter your account email and we’ll send a recovery link.</p>{error && <div className="alert error" role="alert">{error}</div>}{message && <div className="alert success" role="status">{message}</div>}<div className="auth-form"><label>Email address<input type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} /></label><button className="auth-button" disabled={loading} type="submit">{loading ? "Sending…" : "Send reset link"}</button><Link className="auth-home-link" to="/login">Back to login</Link></div></form></CustomerAuthPage>;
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
    return <CustomerAuthPage><form className="auth-card" onSubmit={submit}><Link to="/login" className="auth-brand" aria-label={`${BRAND_NAME} home`}><BrandLogo size={44} /></Link><p className="auth-eyebrow">ACCOUNT RECOVERY</p><h1>Set a new password</h1>{sessionWarning && <div className="alert error" role="status">Your recovery session will expire in two minutes. Save your work.</div>}{error && <div className="alert error" role="alert">{error}</div>}{message ? <><div className="alert success" role="status">{message}</div><button className="auth-button" type="button" onClick={() => navigate("/login")}>Back to login</button></> : <>{!loading && <div className="auth-form"><label>New password<input type="password" autoComplete="new-password" required value={newPassword} onChange={e => setNewPassword(e.target.value)} /></label><PasswordRequirements password={newPassword} /><label>Confirm password<input type="password" autoComplete="new-password" required value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} /></label><button className="auth-button" disabled={loading} type="submit">Update password</button></div>}</>}</form></CustomerAuthPage>;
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
