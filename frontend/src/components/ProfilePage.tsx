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
import { useConfirmation } from "./ConfirmationDialog";

export function Profile() {
    const { user, updateProfile } = useAuth(); const manager = isManager(user);
    const [customerReservations, setCustomerReservations] = useState<Reservation[] | null>(null);
    const [customerCombinedBookings, setCustomerCombinedBookings] = useState<CombinedBooking[] | null>(null);
    const [customerReservationsLoading, setCustomerReservationsLoading] = useState(true);
    const [form, setForm] = useState({ first_name: user?.first_name ?? "", last_name: user?.last_name ?? "", phone: user?.phone ?? "" });
    const [passwordForm, setPasswordForm] = useState({ current: "", next: "", confirm: "" });
    const [error, setError] = useState(""); const confirmation = useConfirmation();
    const [activeTab, setActiveTab] = useState<"info" | "password">("info"); const [editingProfile, setEditingProfile] = useState(false);
    const profileInitial = { first_name: user?.first_name ?? "", last_name: user?.last_name ?? "", phone: user?.phone ?? "" };
    // Dirty only when a field really differs from the saved profile: a missing phone and "" are the same, and edges are trimmed.
    const profileDirty = useDirtyForm(editingProfile && !sameProfileValues(form, profileInitial));
    const passwordDirty = useDirtyForm(Boolean(passwordForm.current || passwordForm.next || passwordForm.confirm));
    const toggleProfileEditing = async () => {
        if (editingProfile) {
            if (!(await profileDirty.confirmDiscard())) return;
            setForm(profileInitial);
            setEditingProfile(false);
        } else {
            setForm(profileInitial);
            setEditingProfile(true);
        }
    };
    const clearPasswordForm = () => {
        setPasswordForm({ current: "", next: "", confirm: "" });
        passwordDirty.reset(false);
    };
    const changeProfileTab = async (tab: "info" | "password") => {
        if (tab === activeTab) return;
        if (activeTab === "info" && editingProfile) {
            if (!(await profileDirty.confirmDiscard())) return;
            setForm(profileInitial);
            setEditingProfile(false);
        }
        if (activeTab === "password" && passwordDirty.dirty) {
            if (!(await passwordDirty.confirmDiscard())) return;
            clearPasswordForm();
        }
        setActiveTab(tab);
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
    const submit = async (event: FormEvent) => { event.preventDefault(); setError(""); if (!isValidPhone(form.phone)) { setError(PHONE_ERROR_MESSAGE); return; } try { await updateProfile(form); confirmation.show({ title: "Profile saved", body: "Profile updated" }); setEditingProfile(false); } catch (e) { setError(e instanceof Error ? e.message : "Update failed"); } };
    const changePassword = async (event: FormEvent) => { event.preventDefault(); setError(""); if (passwordErrors(passwordForm.next).length) { setError(`Password does not meet the requirements: ${passwordErrors(passwordForm.next).join(", ")}`); return; } if (passwordForm.next !== passwordForm.confirm) { setError("Password confirmation does not match"); return; } try { const result = await apiPost<{ message: string }>("/auth/change-password", { current_password: passwordForm.current, new_password: passwordForm.next }); confirmation.show({ title: "Password updated", body: result.message }); clearPasswordForm(); } catch (e) { setError(e instanceof Error ? e.message : "Password change failed"); } };
    const changeCustomerPassword = async (event: FormEvent) => { event.preventDefault(); setError(""); if (passwordErrors(passwordForm.next).length) { setError(`Password does not meet the requirements: ${passwordErrors(passwordForm.next).join(", ")}`); return; } if (passwordForm.next !== passwordForm.confirm) { setError("Password confirmation does not match"); return; } try { const result = await customerPasswordRequest(); confirmation.show({ title: "Password updated", body: result.message }); clearPasswordForm(); } catch (e) { setError(e instanceof Error ? e.message : "Password change failed"); } };
    const fullName = `${user?.first_name ?? ""} ${user?.last_name ?? ""}`.trim();
    const initials = [user?.first_name, user?.last_name].map((part) => part?.trim().charAt(0).toUpperCase() ?? "").join("") || "—";
    const bookingSummary = customerReservationsLoading ? "Counting your bookings…"
        : profileStats === null ? "Booking counts are unavailable right now."
            : `${profileStats.upcomingBookings} upcoming, ${profileStats.completedBookings} completed, ${profileStats.totalBookings} in total`;
    const notices = <>{error && <p className="profile-notice" role="alert">{error}</p>}</>;
    return <main className="customer-profile-page">
        {confirmation.dialog}
        <div className="customer-profile-container">
            <section className="profile-overview-card">
                <div className="profile-avatar" aria-hidden="true">{initials}</div>
                <div className="profile-overview-info">
                    <h1>{fullName}</h1>
                    <p className="profile-email">{user?.email}</p>
                    {manager ? <p className="profile-role-line">{role(user)} account</p> : <p className="profile-summary">{bookingSummary}</p>}
                </div>
            </section>
            {manager && notices}
            <nav className="profile-tabs" aria-label="Profile sections">
                <button type="button" className={activeTab === "info" ? "active" : ""} aria-pressed={activeTab === "info"} onClick={() => void changeProfileTab("info")}>Profile info</button>
                <button type="button" className={activeTab === "password" ? "active" : ""} aria-pressed={activeTab === "password"} onClick={() => void changeProfileTab("password")}>Change password</button>
            </nav>
            {activeTab === "info" && <section className="profile-content-card">
                {!manager && notices}
                <div className="profile-section-heading"><h2>Profile information</h2><button type="button" className="profile-outline-button" onClick={() => void toggleProfileEditing()}>{editingProfile ? "Cancel" : "Edit profile"}</button></div>
                {editingProfile ? <form className="profile-edit-form" onSubmit={submit}>
                    <label>First name<input value={form.first_name} onChange={event => setForm({ ...form, first_name: event.target.value })} required /></label>
                    <label>Last name<input value={form.last_name} onChange={event => setForm({ ...form, last_name: event.target.value })} required /></label>
                    <label>Email address<input type="email" value={user?.email ?? ""} disabled /></label>
                    <label>Phone number<input type="tel" inputMode="tel" autoComplete="tel" value={form.phone} onChange={event => setForm({ ...form, phone: event.target.value })} /></label>
                    <button type="submit" className="profile-primary-button">Save changes</button>
                </form> : <dl className="profile-information-grid">
                    <div><dt>Full name</dt><dd>{fullName}</dd></div>
                    <div><dt>Email address</dt><dd>{user?.email}</dd></div>
                    <div><dt>Phone number</dt><dd>{user?.phone || "Not provided"}</dd></div>
                    <div><dt>Account type</dt><dd className="profile-muted-value">{role(user)}</dd></div>
                    <div><dt>Account ID</dt><dd className="profile-muted-value">{user?.user_id}</dd></div>
                </dl>}
            </section>}
            {activeTab === "password" && <section className="profile-content-card">
                {!manager && notices}
                <div className="profile-section-heading"><h2>Change password</h2></div>
                <form className="profile-edit-form profile-password-form" onSubmit={manager ? changePassword : changeCustomerPassword}>
                    <label>Current password<input type="password" autoComplete="current-password" value={passwordForm.current} onChange={event => setPasswordForm({ ...passwordForm, current: event.target.value })} required /></label>
                    <label>New password<input type="password" autoComplete="new-password" value={passwordForm.next} onChange={event => setPasswordForm({ ...passwordForm, next: event.target.value })} required /></label>
                    <PasswordRequirements password={passwordForm.next} />
                    <label>Confirm new password<input type="password" autoComplete="new-password" value={passwordForm.confirm} onChange={event => setPasswordForm({ ...passwordForm, confirm: event.target.value })} required /></label>
                    <button type="submit" className="profile-primary-button">Update password</button>
                </form>
            </section>}
        </div>
    </main>;
}

type ProfileValues = { first_name?: string | null; last_name?: string | null; phone?: string | null };
const cleanProfileValues = (values: ProfileValues) => [values.first_name, values.last_name, values.phone].map((value) => (value ?? "").trim());
/** True when the edit form holds the same profile as the saved one, ignoring outer spaces and null vs "". */
export const sameProfileValues = (a: ProfileValues, b: ProfileValues) => cleanProfileValues(a).join("\u0000") === cleanProfileValues(b).join("\u0000");
