import { useEffect, useState, type FormEvent } from "react";
import { apiGet, apiPost, bootstrapCsrfToken, clearCsrfToken } from "../api";
import { useAuth } from "../auth";
import { isManager, role } from "../appAccess";
import { deriveCustomerProfileStats } from "../customerProfile";
import { countCustomerBookingStats, countUpcomingBookings, getTodayInManila } from "../reservationStats";
import { passwordErrors } from "../passwordPolicy";
import { isValidPhone, PHONE_ERROR_MESSAGE } from "../phonePolicy";
import { type CombinedBooking, type Reservation } from "../types";
import { useDirtyForm } from "../dirtyForm";
import { PasswordRequirements } from "./PasswordRequirements";

export function Profile() {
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
    const submit = async (event: FormEvent) => { event.preventDefault(); setError(""); if (!isValidPhone(form.phone)) { setError(PHONE_ERROR_MESSAGE); return; } try { await updateProfile(form); setMessage("Profile updated"); setEditingProfile(false); profileDirty.reset(false); } catch (e) { setError(e instanceof Error ? e.message : "Update failed"); } };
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
                    <label>Phone Number<input type="tel" inputMode="tel" autoComplete="tel" value={form.phone} onChange={event => setForm({ ...form, phone: event.target.value })} /></label>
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
                    <label>Phone Number<input type="tel" inputMode="tel" autoComplete="tel" value={form.phone} onChange={event => setForm({ ...form, phone: event.target.value })} /></label>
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

