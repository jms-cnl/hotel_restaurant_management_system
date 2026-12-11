import type { Request } from "express";
import { getRequestSupabase } from "../config/supabase.js";

export class AdminUserError extends Error {
    constructor(message: string, public readonly statusCode = 400) {
        super(message);
        this.name = "AdminUserError";
    }
}

const USER_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isAssignableRole = (role: unknown): role is "Staff" | "Customer" => role === "Staff" || role === "Customer";

const roleNameOf = (role: unknown) => {
    const relation = Array.isArray(role) ? role[0] : role;
    return relation && typeof relation === "object" && "role_name" in relation && typeof relation.role_name === "string"
        ? relation.role_name
        : null;
};

export const getAdminUsers = async (req: Request) => {
    const { data, error } = await getRequestSupabase(req)
        .from("user")
        .select("user_id, first_name, last_name, email, role(role_name)");
    if (error) throw error;
    return (data ?? []).map((user) => ({
        user_id: user.user_id,
        first_name: user.first_name,
        last_name: user.last_name,
        email: user.email,
        role: roleNameOf(user.role)
    }));
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const toAdminUser = (user: { user_id: string; first_name: string | null; last_name: string | null; email: string; role: unknown }) => ({
    user_id: user.user_id,
    first_name: user.first_name,
    last_name: user.last_name,
    email: user.email,
    role: roleNameOf(user.role)
});

/** H120: one registered user by email: trimmed, exact and case-insensitive (ILIKE with its wildcards escaped). */
export const lookupAdminUserByEmail = async (req: Request, rawEmail: unknown) => {
    const email = typeof rawEmail === "string" ? rawEmail.trim() : "";
    if (!EMAIL_PATTERN.test(email)) throw new AdminUserError("Enter a valid email address");
    const pattern = email.replace(/[\\%_]/g, (character) => `\\${character}`);
    const { data, error } = await getRequestSupabase(req)
        .from("user")
        .select("user_id, first_name, last_name, email, role(role_name)")
        .ilike("email", pattern)
        .limit(1);
    if (error) throw error;
    const user = data?.[0];
    if (!user) throw new AdminUserError("No registered user with that email.", 404);
    return toAdminUser(user);
};

/** H120: the Role assignments tiles without loading every user: exact counts only. */
export const getAdminUserSummary = async (req: Request) => {
    const client = getRequestSupabase(req);
    const [all, staff] = await Promise.all([
        client.from("user").select("user_id", { count: "exact", head: true }),
        client.from("user").select("user_id, role!inner(role_name)", { count: "exact", head: true }).eq("role.role_name", "Staff"),
    ]);
    if (all.error) throw all.error;
    if (staff.error) throw staff.error;
    return { users: all.count ?? 0, staff: staff.count ?? 0 };
};

export const updateAdminUserRole = async (req: Request, userId: string, requestedRole: unknown) => {
    if (!USER_ID_PATTERN.test(userId)) throw new AdminUserError("Invalid user id");
    if (!isAssignableRole(requestedRole)) throw new AdminUserError("Invalid role");

    const client = getRequestSupabase(req);
    const { data: target, error: targetError } = await client
        .from("user")
        .select("user_id, role_id, role(role_name)")
        .eq("user_id", userId)
        .maybeSingle();
    if (targetError) throw targetError;
    if (!target) throw new AdminUserError("User not found", 404);
    if (userId === req.auth?.user.id) throw new AdminUserError("Cannot change your own role");

    const currentRole = roleNameOf(target.role);
    if (currentRole === "Admin") throw new AdminUserError("Cannot change an Admin's role");
    if (currentRole === requestedRole) return { user_id: userId, role: requestedRole };

    const { data: role, error: roleError } = await client
        .from("role")
        .select("role_id")
        .eq("role_name", requestedRole)
        .maybeSingle();
    if (roleError) throw roleError;
    if (!role) throw new Error("Assignable role not found");

    const { error: updateError } = await client
        .from("user")
        .update({ role_id: role.role_id })
        .eq("user_id", userId)
        .select("user_id")
        .single();
    if (updateError) throw updateError;

    if (currentRole === "Staff" && requestedRole === "Customer") {
        const { error: assignmentCleanupError } = await client
            .from("staff_restaurant_assignment")
            .delete()
            .eq("user_id", userId);
        if (assignmentCleanupError) {
            console.error("Staff assignment cleanup failed after role demotion; leftover rows are inactive for non-Staff users");
        }
    }

    return { user_id: userId, role: requestedRole };
};
