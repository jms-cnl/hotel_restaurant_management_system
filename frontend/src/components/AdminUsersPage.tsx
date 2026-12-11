import { useEffect, useState, type FormEvent } from "react";
import { apiDelete, apiGet, apiPatch, apiPost } from "../api";
import { canChangeUserRole, confirmRoleChange, type AdminManagementUser } from "../adminManagement";
import { useAuth } from "../auth";
import { LoadingIndicator } from "./LoadingIndicator";
import { useConfirmation } from "./ConfirmationDialog";
import { requestConfirm } from "./ConfirmDialog";
import { PageHeading } from "./PageHeading";
import { StatTile, StatTiles } from "./StatTile";
import { DiningIcon, GuestsIcon, ProfileIcon } from "./NavIcons";

type RestaurantRecord = { restaurant_id: number; name: string };
type StaffAssignment = {
    user_id: string;
    restaurant_id: number;
    user?: { first_name?: string | null; last_name?: string | null; email?: string | null } | null;
    restaurant?: { name?: string | null } | null;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const NOT_FOUND_MESSAGE = "No registered user with that email.";
export const NOT_STAFF_MESSAGE = "That email is not a Staff user. Change the role to Staff first.";
const INVALID_EMAIL_MESSAGE = "Enter a valid email address.";
const statusOf = (caught: unknown) => (caught as { status?: number } | null)?.status;

/** H120: one registered user by email (trimmed, exact, case-insensitive on the server); null when none matches. */
const lookupUser = async (email: string) => {
    try { return await apiGet<AdminManagementUser>(`/admin/users/lookup?email=${encodeURIComponent(email.trim())}`); }
    catch (caught) { if (statusOf(caught) === 404) return null; throw caught; }
};

const fullName = (firstName?: string | null, lastName?: string | null) => [firstName, lastName].filter(Boolean).join(" ").trim();

export function AdminPanelFeedback({ label, error }: { label: string; error: string }) {
    if (!error) return null;
    return <div role="group" aria-label={label}>
        <div className="admin-crud-form-error" role="alert">{error}</div>
    </div>;
}

export function AdminUsersPage() {
    const { user: currentUser } = useAuth();
    const [summary, setSummary] = useState({ users: 0, staff: 0 });
    const [lookupEmail, setLookupEmail] = useState("");
    const [lookupFieldError, setLookupFieldError] = useState("");
    const [lookupMessage, setLookupMessage] = useState("");
    const [foundUser, setFoundUser] = useState<AdminManagementUser | null>(null);
    const [finding, setFinding] = useState(false);
    const [staffEmailError, setStaffEmailError] = useState("");
    const [restaurants, setRestaurants] = useState<RestaurantRecord[]>([]);
    const [assignments, setAssignments] = useState<StaffAssignment[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const confirmation = useConfirmation();
    const [assignmentError, setAssignmentError] = useState("");
    const [roleSavingId, setRoleSavingId] = useState<string | null>(null);
    const [assignmentSaving, setAssignmentSaving] = useState(false);
    const [assignmentDeletingKey, setAssignmentDeletingKey] = useState<string | null>(null);
    const [staffEmail, setStaffEmail] = useState("");
    const [restaurantId, setRestaurantId] = useState("");

    const load = async (showLoading = true) => {
        if (showLoading) setLoading(true);
        setError("");
        try {
            const [nextSummary, nextRestaurants, nextAssignments] = await Promise.all([
                apiGet<{ users: number; staff: number }>("/admin/users/summary"),
                apiGet<RestaurantRecord[]>("/restaurants"),
                apiGet<StaffAssignment[]>("/staff-assignments"),
            ]);
            setSummary(nextSummary);
            setRestaurants(nextRestaurants);
            setAssignments(nextAssignments);
            setRestaurantId((current) => current && nextRestaurants.some((item) => String(item.restaurant_id) === current) ? current : "");
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : "Unable to load users and assignments");
        } finally {
            if (showLoading) setLoading(false);
        }
    };

    useEffect(() => { void load(); }, []);

    const findUser = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        setLookupFieldError(""); setLookupMessage(""); setFoundUser(null); setError("");
        if (!EMAIL_PATTERN.test(lookupEmail.trim())) { setLookupFieldError(INVALID_EMAIL_MESSAGE); return; }
        setFinding(true);
        try {
            const match = await lookupUser(lookupEmail);
            if (match) setFoundUser(match); else setLookupMessage(NOT_FOUND_MESSAGE);
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : "Unable to find user");
        } finally {
            setFinding(false);
        }
    };

    const changeRole = async (target: AdminManagementUser, role: string) => {
        if (!canChangeUserRole(target.user_id, currentUser?.user_id, target.role) || role === target.role) return;
        if (!(await confirmRoleChange(target.role, role, requestConfirm))) return;
        setRoleSavingId(target.user_id);
        setError("");
        try {
            await apiPatch(`/admin/users/${encodeURIComponent(target.user_id)}/role`, { role });
            confirmation.show({ title: "Role updated", body: `${fullName(target.first_name, target.last_name) || target.email} role updated.` });
            setFoundUser({ ...target, role });
            await load(false);
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : "Unable to update user role");
        } finally {
            setRoleSavingId(null);
        }
    };

    const addAssignment = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        setAssignmentError("");
        setStaffEmailError("");
        if (!EMAIL_PATTERN.test(staffEmail.trim())) { setStaffEmailError(INVALID_EMAIL_MESSAGE); return; }
        setAssignmentSaving(true);
        try {
            const staffUser = await lookupUser(staffEmail);
            if (!staffUser || staffUser.role !== "Staff") { setStaffEmailError(NOT_STAFF_MESSAGE); return; }
            await apiPost("/staff-assignments", { user_id: staffUser.user_id, restaurant_id: Number(restaurantId) });
            setStaffEmail("");
            confirmation.show({ title: "Assignment added", body: "Staff assignment added." });
            await load(false);
        } catch (caught) {
            setAssignmentError(caught instanceof Error ? caught.message : "Unable to add staff assignment");
        } finally {
            setAssignmentSaving(false);
        }
    };

    const removeAssignment = async (assignment: StaffAssignment) => {
        const key = `${assignment.user_id}:${assignment.restaurant_id}`;
        setAssignmentDeletingKey(key);
        setAssignmentError("");
        try {
            await apiDelete(`/staff-assignments/${encodeURIComponent(assignment.user_id)}/${assignment.restaurant_id}`);
            confirmation.show({ title: "Assignment removed", body: "Staff assignment removed." });
            await load(false);
        } catch (caught) {
            setAssignmentError(caught instanceof Error ? caught.message : "Unable to remove staff assignment");
        } finally {
            setAssignmentDeletingKey(null);
        }
    };

    return <div className="admin-crud-page">
        {confirmation.dialog}
        <PageHeading title="Role assignments" description="Review accounts, update Staff or Customer roles and assign Staff to restaurants." />
        <StatTiles label="Role summary">
            <StatTile icon={<GuestsIcon />} label="Users" value={summary.users} />
            <StatTile icon={<ProfileIcon />} label="Staff" value={summary.staff} />
            <StatTile icon={<DiningIcon />} label="Restaurant assignments" value={assignments.length} />
        </StatTiles>
        <div className="admin-crud-panel">
            <div className="admin-crud-section-heading"><div><h2>Users</h2><p>Find a registered user by email to review or change their role.</p></div></div>
            <AdminPanelFeedback label="Users messages" error={error} />
            {/* H120: no full user list; the Admin looks one user up by email. */}
            <form className="admin-crud-toolbar" role="search" aria-label="Find user by email" noValidate onSubmit={(event) => void findUser(event)}>
                <label>User email<input type="email" value={lookupEmail} placeholder="name@example.com" aria-invalid={lookupFieldError ? true : undefined} aria-describedby={lookupFieldError ? "admin-user-lookup-error" : undefined} onChange={(event) => { setLookupEmail(event.target.value); setLookupFieldError(""); }} /></label>
                {lookupFieldError && <span className="admin-crud-form-error" id="admin-user-lookup-error" role="alert">{lookupFieldError}</span>}
                <button className="admin-crud-add" type="submit" disabled={finding}>{finding ? "Finding…" : "Find user"}</button>
            </form>
            {lookupMessage && <div className="admin-crud-empty" role="status"><h3>{lookupMessage}</h3></div>}
            {foundUser && <div className="admin-crud-table-wrap data-table-wrap">
                <table className="admin-crud-table data-table">
                    <thead><tr><th>User</th><th>Email</th><th>Role</th></tr></thead>
                    <tbody>{[foundUser].map((item) => <tr key={item.user_id}>
                        <td>{fullName(item.first_name, item.last_name) || "—"}</td>
                        <td>{item.email}</td>
                        <td>{canChangeUserRole(item.user_id, currentUser?.user_id, item.role) ? <div className="admin-crud-role-control"><select aria-label={`Role for ${item.email}`} value={item.role ?? ""} disabled={roleSavingId !== null || assignmentSaving || assignmentDeletingKey !== null} onChange={(event) => void changeRole(item, event.target.value)}><option value="Staff">Staff</option><option value="Customer">Customer</option></select>{roleSavingId === item.user_id && <span role="status">Saving…</span>}</div> : <span>{item.role ?? "Unknown"}</span>}</td>
                    </tr>)}</tbody>
                </table>
            </div>}
        </div>

        <div className="admin-crud-panel">
            <div className="admin-crud-section-heading"><div><h2>Staff Assignments</h2><p>Assign Staff to the restaurants they manage.</p></div></div>
            <AdminPanelFeedback label="Staff Assignments messages" error={assignmentError} />
            <form className="admin-crud-toolbar" noValidate onSubmit={(event) => void addAssignment(event)}>
                <label>Staff email<input type="email" required value={staffEmail} placeholder="staff@example.com" aria-invalid={staffEmailError ? true : undefined} aria-describedby={staffEmailError ? "admin-staff-email-error" : undefined} onChange={(event) => { setStaffEmail(event.target.value); setStaffEmailError(""); }} disabled={loading || assignmentSaving || roleSavingId !== null || assignmentDeletingKey !== null} /></label>
                {staffEmailError && <span className="admin-crud-form-error" id="admin-staff-email-error" role="alert">{staffEmailError}</span>}
                <label>Restaurant<select required value={restaurantId} onChange={(event) => setRestaurantId(event.target.value)} disabled={loading || assignmentSaving || roleSavingId !== null || assignmentDeletingKey !== null}><option value="">Select restaurant</option>{restaurants.map((item) => <option key={item.restaurant_id} value={item.restaurant_id}>{item.name}</option>)}</select></label>
                <button className="admin-crud-add" type="submit" disabled={loading || assignmentSaving || roleSavingId !== null || assignmentDeletingKey !== null || restaurants.length === 0}>{assignmentSaving ? "Assigning…" : "Assign Staff"}</button>
            </form>
            <div className="admin-crud-table-wrap data-table-wrap">
                {loading ? <div className="admin-crud-empty"><LoadingIndicator label="Loading assignments…" /></div> : assignments.length === 0 ? <div className="admin-crud-empty"><h3>No assignments found</h3><p>Enter a Staff user's email and choose a restaurant to create an assignment.</p></div> : <table className="admin-crud-table data-table">
                    <thead><tr><th>Staff</th><th>Email</th><th>Restaurant</th><th className="admin-crud-actions-heading">Actions</th></tr></thead>
                    <tbody>{assignments.map((assignment) => {
                        const key = `${assignment.user_id}:${assignment.restaurant_id}`;
                        return <tr key={key}><td>{fullName(assignment.user?.first_name, assignment.user?.last_name) || "—"}</td><td>{assignment.user?.email ?? "—"}</td><td>{assignment.restaurant?.name ?? restaurants.find((restaurant) => restaurant.restaurant_id === assignment.restaurant_id)?.name ?? `Restaurant ${assignment.restaurant_id}`}</td><td><div className="admin-crud-row-actions"><button type="button" className="admin-crud-delete" disabled={assignmentDeletingKey !== null || assignmentSaving || roleSavingId !== null} onClick={() => void removeAssignment(assignment)}>{assignmentDeletingKey === key ? "Removing…" : "Remove"}</button></div></td></tr>;
                    })}</tbody>
                </table>}
            </div>
        </div>
        <p className="admin-crud-disclaimer">Role and assignment changes are saved to the hotel management system.</p>
    </div>;
}
