import type { User } from "./types.ts";

export const role = (user: User | null) => user?.role?.role_name ?? "Customer";
export const isManager = (user: User | null) => ["Admin", "Staff"].includes(role(user));
export const isAdmin = (user: User | null) => role(user) === "Admin";
export const userName = (user: User | null) => [user?.first_name, user?.last_name].filter(Boolean).join(" ").trim() || user?.email || "Staff Member";
export const canCreateReservations = (user: User | null) => ["Customer", "Staff", "Admin"].includes(role(user));
export const landingPath = (user: User | null) => isManager(user) ? "/dashboard" : "/home";

type ReturnLocation = string | { pathname?: unknown; search?: unknown; hash?: unknown } | null | undefined;

const locationPath = (location: ReturnLocation) => {
    if (typeof location === "string") return location;
    if (!location || typeof location.pathname !== "string") return "";
    return `${location.pathname}${typeof location.search === "string" ? location.search : ""}${typeof location.hash === "string" ? location.hash : ""}`;
};

export const safeReturnPath = (location: ReturnLocation, fallback = "/home") => {
    const path = locationPath(location);
    if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\") || /[\u0000-\u001f]/.test(path)) return fallback;
    try {
        const url = new URL(path, "https://stayease.invalid");
        return url.origin === "https://stayease.invalid" ? `${url.pathname}${url.search}${url.hash}` : fallback;
    } catch { return fallback; }
};

export const loginRequiredTarget = (location: ReturnLocation) => ({
    pathname: "/login",
    state: { from: safeReturnPath(location) },
});

export const postLoginPath = (location: ReturnLocation, user: User | null) =>
    location == null || location === "" ? landingPath(user) : safeReturnPath(location, landingPath(user));
