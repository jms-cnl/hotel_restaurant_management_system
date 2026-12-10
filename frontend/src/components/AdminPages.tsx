import { useEffect, useState } from "react";
import { apiGet, apiPatch } from "../api";
import { dashboardReservationReportPath, formatOccupancyRate } from "../adminBookings";
import { useAuth } from "../auth";
import { LoadingIndicator } from "./LoadingIndicator";
import { NotificationsView, type NotificationItem } from "./NotificationsPage";

type RoomOccupancyReport = {
    totalRooms: number;
    occupiedRooms: number;
    occupancyRate: number;
};

type ReservationReport = {
    summary: { totalReservations: number };
};

type RevenueReport = {
    totalRevenue: number;
};

type AdminUser = {
    user_id: string;
};

const dashboardDescription = "Operational overview for Maison Valment and its in-house restaurant.";

const money = (value: number) => new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    maximumFractionDigits: 0,
}).format(value);

export function AdminDashboard() {
    const { user } = useAuth();
    const isAdmin = user?.role?.role_name === "Admin";
    const [occupancyReport, setOccupancyReport] = useState<RoomOccupancyReport | null>(null);
    const [hotelReservationCount, setHotelReservationCount] = useState<number | null>(null);
    const [tableReservationCount, setTableReservationCount] = useState<number | null>(null);
    const [revenue, setRevenue] = useState<number | null>(null);
    const [registeredUsers, setRegisteredUsers] = useState<number | null>(null);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        let active = true;
        const requests: Array<Promise<void>> = [
            apiGet<RoomOccupancyReport>("/reports/occupancy").then(value => { if (active) setOccupancyReport(value); }),
            apiGet<ReservationReport>(dashboardReservationReportPath("HOTEL")).then(value => {
                if (active) setHotelReservationCount(value.summary.totalReservations);
            }),
            apiGet<ReservationReport>(dashboardReservationReportPath("RESTAURANT")).then(value => {
                if (active) setTableReservationCount(value.summary.totalReservations);
            }),
        ];
        if (isAdmin) {
            requests.push(
                apiGet<RevenueReport>("/reports/revenue").then(value => { if (active) setRevenue(value.totalRevenue); }),
                apiGet<AdminUser[]>("/admin/users").then(value => { if (active) setRegisteredUsers(value.length); }),
            );
        }

        void Promise.allSettled(requests).then(results => {
            if (!active) return;
            const failed = results.find(result => result.status === "rejected");
            if (failed?.status === "rejected") {
                setError(failed.reason instanceof Error ? failed.reason.message : "Some dashboard data could not be loaded.");
            }
        }).finally(() => {
            if (active) setLoading(false);
        });

        return () => { active = false; };
    }, [isAdmin]);

    const occupancy = occupancyReport ? formatOccupancyRate(occupancyReport.occupancyRate) : "—";
    const cards = [
        {
            label: "Room Occupancy",
            value: occupancy,
            note: occupancyReport ? `${occupancyReport.occupiedRooms} of ${occupancyReport.totalRooms} rooms occupied` : "Current room occupancy",
        },
        {
            label: "Room Reservations",
            value: hotelReservationCount === null ? "—" : String(hotelReservationCount),
            note: "Reservations this month",
        },
        {
            label: "Table Reservations",
            value: tableReservationCount === null ? "—" : String(tableReservationCount),
            note: "Dining reservations this month",
        },
        ...(isAdmin ? [
            { label: "Revenue Overview", value: revenue === null ? "—" : money(revenue), note: "Recorded hotel revenue" },
            { label: "Registered Users", value: registeredUsers === null ? "—" : String(registeredUsers), note: "Registered accounts" },
        ] : []),
    ];

    return <section className="listing-section admin-page">
        <div className="admin-page-heading">
            <div>
                <p className="eyebrow">MAISON VALMENT &amp; RESTAURANT</p>
                <h1>Dashboard</h1>
                <p className="staff-manage-description">{dashboardDescription}</p>
            </div>
            <span className="staff-dashboard-badge">{user?.role?.role_name ?? "Staff"}</span>
        </div>
        {error && <div className="alert error" role="alert">{error}</div>}
        {loading && <LoadingIndicator label="Loading dashboard…" />}
        <div className={`admin-stat-grid${isAdmin ? "" : " staff-view"}`}>
            {cards.map(card => <article className="admin-stat-card" key={card.label}>
                <p>{card.label}</p>
                <strong>{card.value}</strong>
                <small>{card.note}</small>
            </article>)}
        </div>
    </section>;
}

export function AdminNotifications() {
    const [items, setItems] = useState<NotificationItem[]>([]);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);

    const load = async () => {
        setLoading(true);
        setError("");
        try {
            setItems(await apiGet<NotificationItem[]>("/notifications"));
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : "Unable to load notifications.");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => { void load(); }, []);

    const markDisplayedAsRead = async () => {
        const unread = items.filter(item => !item.is_read);
        if (!unread.length) return;
        setSaving(true);
        setError("");
        try {
            await Promise.all(unread.map(item => apiPatch<NotificationItem>(`/notifications/${item.notification_id}/read`, {})));
            await load();
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : "Unable to mark notifications as read.");
        } finally {
            setSaving(false);
        }
    };

    const hasUnread = items.some(item => !item.is_read);
    return <NotificationsView description="System events and updates for this account." error={error} loading={loading} items={items}
        empty="No notifications yet. System events and updates will show here."
        toolbar={items.length > 0 && <div className="notifications-toolbar">
            <p>{hasUnread ? "You have unread notifications." : "All displayed notifications are read."}</p>
            <button type="button" className="notification-read-button" disabled={saving || loading || !hasUnread} onClick={() => void markDisplayedAsRead()}>
                {saving ? "Marking as read…" : "Mark displayed as read"}
            </button>
        </div>} />;
}
