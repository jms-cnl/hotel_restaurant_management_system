import type { ReactNode } from "react";
import { RoomAmenityChips, type RoomAmenity } from "./RoomAmenityChips";
import type { Room } from "../types";

export const sortRoomsByNumber = (rooms: Room[]) => [...rooms].sort((a, b) => String(a.room_number).localeCompare(String(b.room_number), undefined, { numeric: true }));

type HotelRoomListProps = {
    rooms: Room[];
    amenities: Record<number, RoomAmenity[]>;
    bookLabel: string;
    bookingOpen?: boolean;
    renderImage: (room: Room) => ReactNode;
    onBook: (room: Room) => void;
};

export function HotelRoomList({ rooms, amenities, bookLabel, bookingOpen = true, renderImage, onBook }: HotelRoomListProps) {
    return <div className="hotel-room-list">{sortRoomsByNumber(rooms).map((room) => {
        const available = room.status.toLowerCase() === "available";
        return <article className="hotel-room-card" key={room.room_id}>
            {renderImage(room)}
            <div className="hotel-room-info"><h3>{room.room_type}</h3><p>Room {room.room_number}</p><RoomAmenityChips amenities={amenities[room.room_id] ?? []} limit={4} className="hotel-room-features" /></div>
            <div className="hotel-room-booking"><span className={`hotel-room-status ${available ? "is-available" : "is-booked"}`}>{room.status}</span><strong>₱{Number(room.price_per_night).toLocaleString("en-PH")}<small>/ night</small></strong><button type="button" className="restaurant-detail-book-button" disabled={!bookingOpen || !available} onClick={() => onBook(room)}>{bookLabel}</button></div>
        </article>;
    })}</div>;
}
