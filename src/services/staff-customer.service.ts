import { supabase } from "../config/supabase.js";

export type StaffCustomer = { id: string; full_name: string; email: string };

export const getStaffCustomers = async (query: string): Promise<StaffCustomer[]> => {
    const safeQuery = query.trim().replace(/[%,()\\]/g, " ").replace(/\s+/g, " ");
    let request = supabase.from("user")
        .select("user_id,first_name,last_name,email,role!inner(role_name)")
        .eq("role.role_name", "Customer")
        .order("created_at", { ascending: false })
        .limit(20);
    if (safeQuery) {
        const nameParts = safeQuery.split(" ").filter(Boolean);
        const fullName = nameParts.length > 1
            ? `and(${nameParts.map((part) => `or(first_name.ilike.%${part}%,last_name.ilike.%${part}%)`).join(",")})`
            : "";
        request = request.or([`first_name.ilike.%${safeQuery}%`, `last_name.ilike.%${safeQuery}%`, `email.ilike.%${safeQuery}%`, fullName].filter(Boolean).join(","));
    }
    const { data, error } = await request;
    if (error) throw error;
    return (data ?? []).map((user) => ({
        id: user.user_id,
        full_name: [user.first_name, user.last_name].filter(Boolean).join(" ").trim(),
        email: user.email,
    }));
};
