import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { apiGet, apiPatch } from "../api";
import { dashboardReservationReportPath, formatOccupancyRate } from "../adminBookings";
import { useAuth } from "../auth";
import { LoadingIndicator } from "./LoadingIndicator";
import { NotificationsView, type NotificationItem } from "./NotificationsPage";
import { PageHeading } from "./PageHeading";
import { StatTile, StatTiles } from "./StatTile";
import { ClockIcon, DiningIcon, GuestsIcon, HotelIcon, MessageIcon, OccupancyIcon, PaymentIcon } from "./NavIcons";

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

const dashboardDescription = "Occupancy, bookings and revenue for the hotel and its restaurant.";

type SupportMessageSummary = { status: string };

/** A dashboard shortcut: a count and where to act on it. */
function QuickLink({ to, icon, count, label, empty }: { to: string; icon: ReactNode; count: number | null; label: string; empty: string }) {
    return <Link className="admin-quick-link" to={to}>
        <span className="admin-quick-link-icon" aria-hidden="true">{icon}</span>
        <span className="admin-quick-link-text"><strong>{count === null ? "—" : count}</strong> <span>{count === 0 ? empty : label}</span></span>
        <span className="admin-quick-link-arrow" aria-hidden="true">→</span>
    </Link>;
}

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
    const [pendingBookings, setPendingBookings] = useState<number | null>(null);
    const [openMessages, setOpenMessages] = useState<number | null>(null);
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
                apiGet<unknown[]>("/reservations?status=Pending").then(value => { if (active) setPendingBookings(value.length); }),
                apiGet<SupportMessageSummary[]>("/support-messages").then(value => { if (active) setOpenMessages(value.filter(message => message.status === "open").length); }),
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
    const cards: Array<{ label: string; value: string; note: string; icon: ReactNode }> = [
        {
            icon: <OccupancyIcon />,
            label: "Room occupancy",
            value: occupancy,
            note: occupancyReport ? `${occupancyReport.occupiedRooms} of ${occupancyReport.totalRooms} rooms occupied` : "Current room occupancy",
        },
        {
            icon: <HotelIcon />,
            label: "Room reservations",
            value: hotelReservationCount === null ? "—" : String(hotelReservationCount),
            note: "Reservations this month",
        },
        {
            icon: <DiningIcon />,
            label: "Table reservations",
            value: tableReservationCount === null ? "—" : String(tableReservationCount),
            note: "Dining reservations this month",
        },
        ...(isAdmin ? [
            { icon: <PaymentIcon />, label: "Revenue", value: revenue === null ? "—" : money(revenue), note: "Recorded hotel revenue" },
            { icon: <GuestsIcon />, label: "Registered users", value: registeredUsers === null ? "—" : String(registeredUsers), note: "Registered accounts" },
        ] : []),
    ];

    return <section className="listing-section admin-page">
        <PageHeading title="Dashboard" description={dashboardDescription} actions={<span className="staff-dashboard-badge">{user?.role?.role_name ?? "Staff"}</span>} />
        {error && <div className="alert error" role="alert">{error}</div>}
        {loading && <LoadingIndicator label="Loading dashboard…" />}
        <StatTiles label="Dashboard summary">
            {cards.map(card => <StatTile key={card.label} icon={card.icon} label={card.label} value={card.value} note={card.note} />)}
        </StatTiles>
        {isAdmin && <nav className="admin-quick-links" aria-label="Needs attention">
            <QuickLink to="/bookings" icon={<ClockIcon />} count={pendingBookings} label={pendingBookings === 1 ? "booking waiting for approval" : "bookings waiting for approval"} empty="No bookings waiting for approval" />
            <QuickLink to="/support-inbox" icon={<MessageIcon />} count={openMessages} label={openMessages === 1 ? "unread support message" : "unread support messages"} empty="No unread support messages" />
        </nav>}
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
                {saving ? "Marking as read…" : "Mark all as read"}
            </button>
        </div>} />;
}
