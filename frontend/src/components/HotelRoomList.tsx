import { useState } from "react";
import { RoomAmenityChips, type RoomAmenity } from "./RoomAmenityChips";
import type { Room } from "../types";

export const sortRoomsByNumber = (rooms: Room[]) => [...rooms].sort((a, b) => String(a.room_number).localeCompare(String(b.room_number), undefined, { numeric: true }));

export type RoomTypeGroup = { type: string; rooms: Room[]; fromPrice: number };

export const groupRoomsByType = (rooms: Room[]): RoomTypeGroup[] => {
    const groups = new Map<string, Room[]>();
    for (const room of sortRoomsByNumber(rooms)) groups.set(room.room_type, [...(groups.get(room.room_type) ?? []), room]);
    return [...groups].map(([type, members]) => ({ type, rooms: members, fromPrice: Math.min(...members.map((room) => Number(room.price_per_night))) }))
        .sort((a, b) => a.fromPrice - b.fromPrice);
};

export const roomCountLabel = (rooms: Room[]) => {
    const types = new Set(rooms.map((room) => room.room_type)).size;
    return `${rooms.length} ${rooms.length === 1 ? "room" : "rooms"} in ${types} ${types === 1 ? "type" : "types"}`;
};

type HotelRoomListProps = {
    rooms: Room[];
    amenities: Record<number, RoomAmenity[]>;
    bookingOpen?: boolean;
    photos: (room: Room) => string[];
    onPhotoError?: (room: Room) => void;
    onBook: (room: Room) => void;
};

function RoomTypeRow({ group, amenities, bookingOpen, photos, onPhotoError, onBook }: Omit<HotelRoomListProps, "rooms"> & { group: RoomTypeGroup; bookingOpen: boolean }) {
    const [index, setIndex] = useState(0);
    const slides = group.rooms.flatMap((room) => photos(room).map((url) => ({ room, url })));
    const current = slides[Math.min(index, slides.length - 1)];
    const step = (delta: number) => setIndex((index + delta + slides.length) % slides.length);
    const typeAmenities = [...new Map(group.rooms.flatMap((room) => amenities[room.room_id] ?? []).map((amenity) => [amenity.amenity_id, amenity])).values()];
    return <article className="room-type-row">
        <div className="room-type-photo">
            {current ? <img src={current.url} alt={group.type} onError={() => onPhotoError?.(current.room)} />
                : <div className="room-type-photo-fallback" aria-hidden="true">{group.type.slice(0, 1)}</div>}
            {slides.length > 1 && <div className="room-type-photo-controls">
                <button type="button" aria-label="Previous photo" onClick={() => step(-1)}>‹</button>
                <span>{Math.min(index, slides.length - 1) + 1} / {slides.length}</span>
                <button type="button" aria-label="Next photo" onClick={() => step(1)}>›</button>
            </div>}
        </div>
        <div className="room-type-info">
            <h3>{group.type}</h3>
            <p className="room-type-price">from ₱{group.fromPrice.toLocaleString("en-PH")} / night</p>
            <RoomAmenityChips amenities={typeAmenities} className="hotel-room-features" />
            <p className="room-type-choose">Choose a room</p>
            <div className="room-type-buttons">{group.rooms.map((room) => {
                const available = room.status.toLowerCase() === "available";
                return <button type="button" key={room.room_id} disabled={!bookingOpen || !available} aria-label={available ? undefined : `Room ${room.room_number}, ${room.status.toLowerCase()}`} onClick={() => onBook(room)}>Room {room.room_number}</button>;
            })}</div>
        </div>
    </article>;
}

export function HotelRoomList({ rooms, bookingOpen = true, ...rest }: HotelRoomListProps) {
    return <div className="room-type-list">{groupRoomsByType(rooms).map((group) => <RoomTypeRow key={group.type} group={group} bookingOpen={bookingOpen} {...rest} />)}</div>;
}
