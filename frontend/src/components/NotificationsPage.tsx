import { useEffect, useId, useState, type ReactNode } from "react";
import { apiGet, apiPatch } from "../api";
import { LoadingIndicator } from "./LoadingIndicator";

export type NotificationItem = { notification_id: number; title: string; message: string; created_at: string; is_read: boolean };

const sameLocalDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const plainSpaces = (text: string) => text.replace(/[  ]/g, " ");

/** "Today, 5:09 AM" for today, otherwise "Thu, 11 Dec 2026, 5:09 AM", in the browser's local time. */
export function formatNotificationTime(value: string, now = new Date()) {
    const date = value ? new Date(value) : null;
    if (!date || Number.isNaN(date.getTime())) return "Date unavailable";
    const time = plainSpaces(date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }));
    if (sameLocalDay(date, now)) return `Today, ${time}`;
    const weekday = date.toLocaleDateString("en-US", { weekday: "short" });
    const month = date.toLocaleDateString("en-US", { month: "short" });
    return `${weekday}, ${date.getDate()} ${month} ${date.getFullYear()}, ${time}`;
}

function NotificationRow({ item, onMarkRead }: { item: NotificationItem; onMarkRead?: (id: number) => void }) {
    const titleId = useId();
    const isRead = Boolean(item.is_read);
    return <li className={`notification-row ${isRead ? "is-read" : "is-unread"}`}>
        {!isRead && <span className="notification-dot" aria-hidden="true" />}
        <div className="notification-copy">
            <h3 id={titleId}>{item.title}</h3>
            {!isRead && <span className="visually-hidden">Unread</span>}
            <p>{item.message}</p>
            <time dateTime={item.created_at || undefined}>{formatNotificationTime(item.created_at)}</time>
        </div>
        {!isRead && onMarkRead && <button type="button" className="notification-read-button" aria-describedby={titleId} onClick={() => onMarkRead(Number(item.notification_id))}>Mark as read</button>}
    </li>;
}

export function NotificationList({ items, onMarkRead }: { items: NotificationItem[]; onMarkRead?: (id: number) => void }) {
    const now = new Date();
    const isToday = (item: NotificationItem) => Boolean(item.created_at) && sameLocalDay(new Date(item.created_at), now);
    const groups = [{ label: "Today", rows: items.filter(isToday) }, { label: "Earlier", rows: items.filter((item) => !isToday(item)) }].filter((group) => group.rows.length);
    return <div className="notification-groups">
        {groups.map((group) => <section className="notification-group" key={group.label} aria-label={group.label}>
            <h2 className="notification-group-title">{group.label}</h2>
            <ul className="notification-list">{group.rows.map((item) => <NotificationRow key={item.notification_id} item={item} onMarkRead={onMarkRead} />)}</ul>
        </section>)}
    </div>;
}

/** Shared page for every role: heading, optional toolbar, list or empty state. Each role keeps its own loading and read logic. */
export function NotificationsView({ description, error, loading, items, onMarkRead, toolbar, empty = "No notifications yet. Updates about your bookings will show here." }: {
    description: string; error: string; loading: boolean; items: NotificationItem[]; onMarkRead?: (id: number) => void; toolbar?: ReactNode; empty?: string;
}) {
    return <section className="listing-section notifications-page">
        <header className="notifications-heading">
            <h1>Notifications</h1>
            <p>{description}</p>
        </header>
        {error && <div className="alert error" role="alert">{error}</div>}
        {toolbar}
        {loading ? <LoadingIndicator className="notifications-state" label="Loading notifications…" />
            : items.length ? <NotificationList items={items} onMarkRead={onMarkRead} />
                : <p className="notifications-empty">{empty}</p>}
    </section>;
}

function useNotifications() {
    const [items, setItems] = useState<NotificationItem[]>([]); const [error, setError] = useState(""); const [loading, setLoading] = useState(true);
    const load = () => { setLoading(true); return apiGet<NotificationItem[]>("/notifications").then(setItems).catch(e => setError(e.message)).finally(() => setLoading(false)); };
    useEffect(() => { void load(); }, []);
    const markRead = async (id: number) => { try { await apiPatch(`/notifications/${id}/read`, {}); load(); } catch (e) { setError(e instanceof Error ? e.message : "Unable to update notification"); } };
    return { items, error, loading, markRead };
}

export function CustomerNotifications() {
    const { items, error, loading, markRead } = useNotifications();
    return <NotificationsView description="Updates about your reservations and account." error={error} loading={loading} items={items} onMarkRead={(id) => void markRead(id)} />;
}

export function ManagerNotifications() {
    const { items, error, loading, markRead } = useNotifications();
    return <NotificationsView description="Updates about bookings and guests." error={error} loading={loading} items={items} onMarkRead={(id) => void markRead(id)}
        empty="No notifications yet. Updates about bookings will show here." />;
}
