export type AdminManagementUser = {
    user_id: string;
    first_name: string;
    last_name: string;
    email: string;
    role: string | null;
};

export function canChangeUserRole(userId: string, currentUserId: string | undefined, role: string | null): boolean {
    return role !== "Admin" && userId !== currentUserId;
}

/** What the role-change prompt needs: the in-app confirm (requestConfirm) or a stand-in in tests. */
export type RoleChangePrompt = (options: { title: string; body: string; confirmLabel: string; cancelLabel: string; tone: "danger" }) => Promise<boolean>;

/** Demoting Staff to Customer asks first (their restaurant assignments go); other changes go ahead. */
export async function confirmRoleChange(currentRole: string | null, nextRole: string, ask: RoleChangePrompt): Promise<boolean> {
    if (currentRole !== "Staff" || nextRole !== "Customer") return true;
    return ask({ title: "Demote to Customer?", body: "Their restaurant assignments will be removed.", confirmLabel: "Demote", cancelLabel: "Keep as Staff", tone: "danger" });
}

export function staffUsers<T extends AdminManagementUser>(users: T[]): T[] {
    return users.filter((user) => user.role === "Staff");
}
