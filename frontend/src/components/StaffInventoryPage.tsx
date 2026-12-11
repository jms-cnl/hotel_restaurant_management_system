import { useEffect, useState } from "react";
import { apiGet } from "../api";
import { formatGracePeriod, formatPeso, groupByRestaurant, sortByNumber } from "../inventoryDisplay";
import { loadStaffAmenities, type StaffAmenityState } from "../staffInventory";
import type { Media, Restaurant, RestaurantTable, Room } from "../types";
import { BookingModal } from "./BookingModalParts";
import { InventoryAmenityDetails } from "./InventoryAmenityDetails";
import { LoadingIndicator } from "./LoadingIndicator";
import { MediaManager } from "./MediaManager";
import { PageHeading } from "./PageHeading";
import { StatusPill } from "./StatusPill";

type Kind = "rooms" | "tables";
type Selected = { kind: Kind; id: number; title: string; venue: string };

const primaryPhoto = (items: Media[]) => (items.find((item) => item.is_primary) ?? items[0])?.url;

/** Small photo for a row: the primary image, or a neutral tile with the room or table number. */
export function RowThumbnail({ photo, number }: { photo?: string; number: string }) {
    const [failed, setFailed] = useState(false);
    return <span className="inventory-thumb">
        {photo && !failed ? <img src={photo} alt="" onError={() => setFailed(true)} /> : <span className="inventory-thumb-fallback" aria-hidden="true">{number}</span>}
    </span>;
}

/** The images and amenities of one room or table, read-only for Staff. */
function InventoryDetails({ selected, onClose }: { selected: Selected; onClose: () => void }) {
    const [amenities, setAmenities] = useState<StaffAmenityState>({ loading: true, amenities: [], error: "" });
    useEffect(() => {
        let active = true;
        void loadStaffAmenities(selected.kind, selected.id).then((state) => { if (active) setAmenities(state); });
        return () => { active = false; };
    }, [selected.kind, selected.id]);
    return <BookingModal titleId="inventory-details-title" title={selected.title} venue={selected.venue} closeLabel={`Close ${selected.title} details`} onClose={onClose} className="inventory-details-modal">
        <section className="inventory-details-section" aria-labelledby="inventory-details-photos"><h3 id="inventory-details-photos">Photos</h3><MediaManager entityType={selected.kind === "rooms" ? "room" : "table"} entityId={selected.id} manager={false} /></section>
        <section className="inventory-details-section" aria-labelledby="inventory-details-amenities"><h3 id="inventory-details-amenities">Amenities</h3><InventoryAmenityDetails state={amenities} /></section>
    </BookingModal>;
}

/** Staff Rooms and Tables: plain labels, names instead of IDs, numeric order, ₱ prices, status pills and one Details action. Read-only. */
export function StaffInventoryPage({ kind }: { kind: Kind }) {
    const [rooms, setRooms] = useState<Room[]>([]);
    const [tables, setTables] = useState<RestaurantTable[]>([]);
    const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
    const [photos, setPhotos] = useState<Record<number, string | undefined>>({});
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [selected, setSelected] = useState<Selected | null>(null);

    useEffect(() => {
        let active = true;
        setLoading(true);
        setError("");
        setPhotos({});
        const mediaType = kind === "rooms" ? "room" : "table";
        const load = kind === "rooms"
            ? apiGet<Room[]>("/rooms").then((rows) => { if (active) setRooms(rows); return rows.map((row) => row.room_id); })
            : Promise.all([apiGet<RestaurantTable[]>("/tables"), apiGet<Restaurant[]>("/restaurants").catch(() => [] as Restaurant[])])
                .then(([rows, restaurantRows]) => { if (active) { setTables(rows); setRestaurants(restaurantRows); } return rows.map((row) => row.table_id); });
        load.then((ids) => Promise.all(ids.map(async (id) => [id, primaryPhoto(await apiGet<Media[]>(`/media/${mediaType}/${id}`).catch(() => [] as Media[]))] as const)))
            .then((entries) => { if (active) setPhotos(Object.fromEntries(entries)); })
            .catch((caught: unknown) => { if (active) setError(caught instanceof Error ? caught.message : `Unable to load ${kind}.`); })
            .finally(() => { if (active) setLoading(false); });
        return () => { active = false; };
    }, [kind]);

    const restaurantName = (table: RestaurantTable) => table.restaurant?.name ?? restaurants.find((restaurant) => restaurant.restaurant_id === table.restaurant_id)?.name ?? "Restaurant";
    const details = (item: Selected) => <button type="button" className="inventory-details-button" aria-label={`Details for ${item.title}`} onClick={() => setSelected(item)}>Details</button>;
    const isRooms = kind === "rooms";
    const empty = isRooms ? rooms.length === 0 : tables.length === 0;

    return <section className="listing-section staff-inventory-page">
        <PageHeading title={isRooms ? "Rooms" : "Tables"} description={isRooms ? "Rooms at the hotel with their rates and current status." : "Tables at the restaurants you work with, by restaurant."} />
        {error && <div className="alert error" role="alert">{error}</div>}
        {loading ? <div className="reservations-empty-state"><LoadingIndicator label={`Loading ${kind}…`} /></div>
            : empty ? <div className="reservations-empty-state"><h2>{isRooms ? "No rooms yet" : "No tables yet"}</h2><p>{isRooms ? "Rooms added by an admin will show here." : "Tables at your restaurants will show here."}</p></div>
            : isRooms ? <div className="staff-table-wrap data-table-wrap"><table className="data-table inventory-table" aria-label="Rooms">
                <thead><tr><th><span className="visually-hidden">Photo</span></th><th>Room</th><th>Type</th><th className="num">Guests</th><th className="num">Grace period</th><th className="num">Price per night</th><th>Status</th><th><span className="visually-hidden">Actions</span></th></tr></thead>
                <tbody>{sortByNumber(rooms, (room) => room.room_number).map((room) => <tr key={room.room_id}>
                    <td><RowThumbnail photo={photos[room.room_id]} number={room.room_number} /></td>
                    <td><strong>Room {room.room_number}</strong></td>
                    <td>{room.room_type}</td>
                    <td className="num">{room.capacity}</td>
                    <td className="num">{formatGracePeriod(room.grace_period_minutes)}</td>
                    <td className="num">{formatPeso(room.price_per_night)}</td>
                    <td><StatusPill status={room.status} /></td>
                    <td>{details({ kind, id: room.room_id, title: `Room ${room.room_number}`, venue: room.hotel?.name ?? `${room.room_type} room` })}</td>
                </tr>)}</tbody>
            </table></div>
            : groupByRestaurant(tables, restaurantName, (table) => table.table_number).map((group) => <section className="inventory-group" key={group.name} aria-labelledby={`tables-${group.name}`}>
                <h2 className="inventory-group-title" id={`tables-${group.name}`}>{group.name}</h2>
                <div className="staff-table-wrap data-table-wrap"><table className="data-table inventory-table" aria-label={`Tables at ${group.name}`}>
                    <thead><tr><th><span className="visually-hidden">Photo</span></th><th>Table</th><th>Restaurant</th><th className="num">Seats</th><th className="num">Grace period</th><th>Status</th><th><span className="visually-hidden">Actions</span></th></tr></thead>
                    <tbody>{group.rows.map((table) => <tr key={table.table_id}>
                        <td><RowThumbnail photo={photos[table.table_id]} number={table.table_number} /></td>
                        <td><strong>Table {table.table_number}</strong></td>
                        <td>{group.name}</td>
                        <td className="num">{table.capacity}</td>
                        <td className="num">{formatGracePeriod(table.grace_period_minutes)}</td>
                        <td><StatusPill status={table.status} /></td>
                        <td>{details({ kind, id: table.table_id, title: `Table ${table.table_number}`, venue: group.name })}</td>
                    </tr>)}</tbody>
                </table></div>
            </section>)}
        {selected && <InventoryDetails selected={selected} onClose={() => setSelected(null)} />}
    </section>;
}
