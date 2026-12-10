import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { apiGet } from "../api";
import { useAuth } from "../auth";
import { loginRequiredTarget } from "../appAccess";
import { refreshMediaOnce } from "../customerData";
import { mediaImageOrFallback } from "../mediaDisplay";
import { getHomeRoomBookingNavigation } from "../customerReservationNavigation";
import { loadRoomAmenities, RoomAmenityChips, type RoomAmenity } from "./RoomAmenityChips";
import type { Hotel, Media, Restaurant, Room } from "../types";

const primaryImageUrl = (media: Media[]) => media.find((item) => item.is_primary)?.url ?? media[0]?.url;

export function CustomerHome() {
    const navigate = useNavigate();
    const location = useLocation();
    const { user } = useAuth();
    const [hotel, setHotel] = useState<Hotel | null>(null);
    const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
    const [rooms, setRooms] = useState<Room[]>([]);
    const [hotelImage, setHotelImage] = useState("");
    const [roomImages, setRoomImages] = useState<Record<number, string>>({});
    const [roomAmenities, setRoomAmenities] = useState<Record<number, RoomAmenity[]>>({});
    const [restaurantImages, setRestaurantImages] = useState<Record<number, string>>({});
    const [loading, setLoading] = useState(true);
    const [hotelError, setHotelError] = useState("");
    const [roomError, setRoomError] = useState(false);
    const [restaurantError, setRestaurantError] = useState(false);
    const attemptedMediaRefreshes = useRef(new Set<string>());

    const refreshImage = async (entityType: "hotel" | "room" | "restaurant", entityId: number, update: (url: string) => void) => {
        const refreshed = await refreshMediaOnce(`${entityType}:${entityId}`, attemptedMediaRefreshes.current,
            () => apiGet<Media[]>(`/media/${entityType}/${entityId}`));
        update(refreshed ? primaryImageUrl(refreshed) ?? "" : "");
    };

    useEffect(() => {
        let active = true;
        Promise.allSettled([
            apiGet<Hotel[]>("/hotels"),
            apiGet<Restaurant[]>("/restaurants"),
            apiGet<Room[]>("/rooms"),
        ]).then(([hotelResult, restaurantResult, roomResult]) => {
            if (!active) return;
            if (hotelResult.status === "fulfilled") setHotel(hotelResult.value[0] ?? null);
            else setHotelError(hotelResult.reason instanceof Error ? hotelResult.reason.message : "Hotel information is unavailable");
            if (restaurantResult.status === "fulfilled") setRestaurants(restaurantResult.value);
            else setRestaurantError(true);
            if (roomResult.status === "fulfilled") setRooms(roomResult.value);
            else setRoomError(true);
        }).finally(() => { if (active) setLoading(false); });
        return () => { active = false; };
    }, []);

    useEffect(() => {
        if (!hotel) return;
        let active = true;
        apiGet<Media[]>(`/media/hotel/${hotel.hotel_id}`).then((media) => {
            if (active) setHotelImage(primaryImageUrl(media) ?? "");
        }).catch(() => undefined);
        return () => { active = false; };
    }, [hotel]);

    useEffect(() => {
        let active = true;
        Promise.all(rooms.map(async (room) => {
            try { return [room.room_id, primaryImageUrl(await apiGet<Media[]>(`/media/room/${room.room_id}`))] as const; }
            catch { return [room.room_id, undefined] as const; }
        })).then((entries) => {
            if (active) setRoomImages(Object.fromEntries(entries.filter((entry): entry is readonly [number, string] => Boolean(entry[1]))));
        });
        return () => { active = false; };
    }, [rooms]);

    useEffect(() => {
        let active = true;
        Promise.all(rooms.map(async (room) => [room.room_id, await loadRoomAmenities(room.room_id, (roomId) => apiGet<RoomAmenity[]>(`/rooms/${roomId}/amenities`))] as const))
            .then((entries) => { if (active) setRoomAmenities(Object.fromEntries(entries)); });
        return () => { active = false; };
    }, [rooms]);

    useEffect(() => {
        let active = true;
        Promise.all(restaurants.map(async (restaurant) => {
            try { return [restaurant.restaurant_id, primaryImageUrl(await apiGet<Media[]>(`/media/restaurant/${restaurant.restaurant_id}`))] as const; }
            catch { return [restaurant.restaurant_id, undefined] as const; }
        })).then((entries) => {
            if (active) setRestaurantImages(Object.fromEntries(entries.filter((entry): entry is readonly [number, string] => Boolean(entry[1]))));
        });
        return () => { active = false; };
    }, [restaurants]);

    const hotelRooms = hotel ? rooms.filter((room) => room.hotel_id === hotel.hotel_id) : [];
    return <div className="customer-home">
        {loading ? <section className="hero customer-hero"><p className="customer-empty-state">Loading hotel details…</p></section>
            : hotel ? <section className="hero customer-hero hotel-detail-heading">
                <div className="hotel-detail-gallery">
                    {mediaImageOrFallback(hotelImage, url => <img className="hotel-detail-main-image" src={url} alt={hotel.name} onError={() => void refreshImage("hotel", hotel.hotel_id, setHotelImage)} />, <div className="customer-detail-placeholder hotel-visual" role="img" aria-label="Hotel image not available"><span>H</span></div>)}
                </div>
                <div><p className="eyebrow">MAISON VALMENT · {hotel.status}</p><h1>{hotel.name}</h1><p className="hero-description">📍 {hotel.address}</p>{hotel.description && <p>{hotel.description}</p>}{hotel.contact_number && <p>{hotel.contact_number}{hotel.email ? ` · ${hotel.email}` : ""}</p>}</div>
            </section> : <section className="hero customer-hero"><p className="eyebrow">MAISON VALMENT</p><h1>Hotel details unavailable</h1><p className="hero-description">{hotelError || "Maison Valment is not available right now. Please check back later."}</p></section>}

        {hotelError && hotel && <div className="alert error customer-alert" role="alert">Hotel details could not be loaded: {hotelError}</div>}
        {hotel && <section className="hotel-rooms-section">
            <div className="hotel-rooms-heading"><div><p className="eyebrow">FIND YOUR PERFECT STAY</p><h2>Available Rooms</h2></div><span>{hotelRooms.filter((room) => room.status.toLowerCase() === "available").length} available</span></div>
            {roomError ? <div className="customer-form-note" role="status">Hotel room information is unavailable.</div> : hotelRooms.length ? <div className="hotel-room-list">{hotelRooms.map((room) => {
                const available = room.status.toLowerCase() === "available";
                return <article className="hotel-room-card" key={room.room_id}>
                    {mediaImageOrFallback(roomImages[room.room_id], url => <img className="hotel-room-image" src={url} alt={room.room_type} onError={() => void refreshImage("room", room.room_id, (freshUrl) => setRoomImages(current => ({ ...current, [room.room_id]: freshUrl })))} />, <div className="hotel-room-image customer-room-placeholder" aria-hidden="true">{room.room_type.slice(0, 1)}</div>)}
                    <div className="hotel-room-info"><h3>{room.room_type}</h3><p>Room {room.room_number}</p></div>
                    <RoomAmenityChips amenities={roomAmenities[room.room_id] ?? []} limit={4} />
                    <div className="hotel-room-booking"><span className={`hotel-room-status ${available ? "is-available" : "is-booked"}`}>{room.status}</span><strong>₱{Number(room.price_per_night).toLocaleString("en-PH")}<small>/ night</small></strong><button type="button" className="restaurant-detail-book-button" disabled={!available} onClick={() => { if (!user) { const target = loginRequiredTarget(location); navigate(target.pathname, { state: target.state }); return; } const target = getHomeRoomBookingNavigation(hotel.hotel_id, room.room_id); navigate(target.pathname, { state: target.state }); }}>Book a Room</button></div>
                </article>;
            })}</div> : <div className="customer-empty-state">No rooms are listed for this hotel.</div>}
        </section>}

        <section className="hotel-restaurants-section" aria-labelledby="hotel-restaurants-title">
            <div className="hotel-rooms-heading"><div><p className="eyebrow">DINING AT MAISON VALMENT</p><h2 id="hotel-restaurants-title">Restaurants</h2></div><span>{restaurants.length} {restaurants.length === 1 ? "restaurant" : "restaurants"}</span></div>
            {loading ? <div className="customer-empty-state">Loading restaurants…</div> : restaurantError ? <div className="customer-form-note" role="status">Restaurant information is unavailable.</div> : restaurants.length ? <div className="hotel-restaurant-grid">{restaurants.map((restaurant) => <article className="hotel-restaurant-card" key={restaurant.restaurant_id}>
                {mediaImageOrFallback(restaurantImages[restaurant.restaurant_id], url => <img src={url} alt={restaurant.name} onError={() => void refreshImage("restaurant", restaurant.restaurant_id, (freshUrl) => setRestaurantImages(current => ({ ...current, [restaurant.restaurant_id]: freshUrl })))} />, null)}
                <p className="eyebrow">RESTAURANT · {restaurant.status}</p><h3>{restaurant.name}</h3><p>{restaurant.description || "Explore the menu and reserve a table."}</p><small>{restaurant.address}</small><Link to={`/restaurants/${restaurant.restaurant_id}`}>View restaurant details</Link>
            </article>)}</div> : <div className="customer-empty-state">No restaurants are listed for Maison Valment.</div>}
        </section>
    </div>;
}
