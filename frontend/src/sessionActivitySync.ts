import type { User } from "./types";

const CHANNEL_NAME = "hrms-session-activity";
const STORAGE_KEY = "hrms-session-activity";
type ActivityChannel = { onmessage: ((event: MessageEvent) => unknown) | null; postMessage: (message: unknown) => void; close: () => void };
type StorageChange = Pick<StorageEvent, "key" | "newValue">;
const isActivityMessage = (value: unknown): value is { type: "activity"; timestamp: number } =>
    typeof value === "object" && value !== null
    && Object.keys(value).length === 2
    && (value as { type?: unknown }).type === "activity"
    && typeof (value as { timestamp?: unknown }).timestamp === "number"
    && Number.isFinite((value as { timestamp: number }).timestamp);

type SyncEnvironment = {
    createBroadcastChannel?: () => ActivityChannel | undefined; storage?: Pick<Storage, "setItem">;
    addStorageListener?: (listener: (event: StorageChange) => void) => void; removeStorageListener?: (listener: (event: StorageChange) => void) => void; now?: () => number;
};

export function createSessionActivitySync(onActivity: (message: { type: "activity"; timestamp: number }) => void, environment: SyncEnvironment = {}) {
    let channel: ActivityChannel | undefined;
    try {
        channel = environment.createBroadcastChannel
            ? environment.createBroadcastChannel()
            : typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel(CHANNEL_NAME);
    } catch { channel = undefined; }
    const handleMessage = (data: unknown) => { if (isActivityMessage(data)) onActivity(data); };
    if (channel) channel.onmessage = event => handleMessage(event.data);

    let storage: Pick<Storage, "setItem"> | undefined = environment.storage;
    if (!environment.storage) {
        try { if (typeof localStorage !== "undefined") storage = localStorage; } catch { storage = undefined; }
    }
    const storageListener = (event: StorageChange) => {
        if (event.key !== STORAGE_KEY || !event.newValue) return;
        try { handleMessage(JSON.parse(event.newValue)); } catch { /* Ignore malformed cross-tab signals. */ }
    };
    const addStorageListener = environment.addStorageListener ?? (listener => window.addEventListener("storage", listener as unknown as EventListener));
    const removeStorageListener = environment.removeStorageListener ?? (listener => window.removeEventListener("storage", listener as unknown as EventListener));
    if (!channel && storage) addStorageListener(storageListener);

    let lastTimestamp = 0;
    return {
        publish() {
            const timestamp = Math.max((environment.now ?? Date.now)(), lastTimestamp + 1);
            lastTimestamp = timestamp;
            const message = { type: "activity" as const, timestamp };
            if (channel) channel.postMessage(message);
            else {
                try { storage?.setItem(STORAGE_KEY, JSON.stringify(message)); } catch { /* Cross-tab sync is optional. */ }
            }
        },
        close() {
            if (channel) { channel.onmessage = null; channel.close(); }
            else if (storage) removeStorageListener(storageListener);
        }
    };
}

type SessionStatus = { user: { id: string }; profile: { role_name: string }; session: { last_activity_at: string } | null };
type RecheckDependencies = {
    now?: () => number; getSessionStatus: () => Promise<SessionStatus>; getCurrentUser: () => Promise<User>;
    clearPreviousState: () => void; clearCsrf: () => void; setActiveSession: (expiresAt: number, warning: boolean) => void;
    expireSession: () => void; isCurrent?: () => boolean;
};
export async function recheckSessionAfterSignal(localUserId: string | null, dependencies: RecheckDependencies) {
    const current = dependencies.isCurrent ?? (() => true);
    const getNow = dependencies.now ?? Date.now;
    if (!localUserId) return { kind: "ignored" as const };
    let previousStateCleared = false;
    const expire = () => {
        if (current()) {
            previousStateCleared = true;
            dependencies.clearPreviousState();
            dependencies.clearCsrf();
            dependencies.expireSession();
        }
        return { kind: "expired" as const, landingPath: "/login" };
    };
    try {
        const status = await dependencies.getSessionStatus();
        if (!current()) return { kind: "ignored" as const };
        if (!status.session) return expire();
        const now = getNow();
        const roleName = status.profile.role_name;
        const duration = roleName.toLowerCase() === "customer" ? 30 : 15;
        const expiresAt = Date.parse(status.session.last_activity_at) + duration * 60_000;
        if (!Number.isFinite(expiresAt) || expiresAt <= now) return expire();
        const warning = expiresAt - now <= 2 * 60_000;
        if (status.user.id === localUserId) {
            dependencies.setActiveSession(expiresAt, warning);
            return { kind: "same-user" as const, expiresAt, warning };
        }

        previousStateCleared = true;
        dependencies.clearPreviousState();
        dependencies.clearCsrf();
        const user = await dependencies.getCurrentUser();
        if (!current()) return { kind: "ignored" as const };
        const landingPath = ["Staff", "Admin"].includes(user.role?.role_name ?? "") ? "/dashboard" : "/home";
        return { kind: "different-user" as const, user, expiresAt, warning, landingPath };
    } catch (error) {
        if (!current()) return { kind: "ignored" as const };
        const status = typeof error === "object" && error !== null && "status" in error
            ? (error as { status?: unknown }).status
            : undefined;
        if (previousStateCleared || status === 401) return expire();
        return { kind: "unavailable" as const };
    }
}
