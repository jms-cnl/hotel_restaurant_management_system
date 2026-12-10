import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { apiGet } from "../api";
import { useAuth } from "../auth";
import { loginRequiredTarget } from "../appAccess";
import { refreshMediaOnce } from "../customerData";
import { getHomeRoomBookingNavigation } from "../customerReservationNavigation";
import { loadRoomAmenities, type RoomAmenity } from "./RoomAmenityChips";
import { HotelRoomList, roomCountLabel } from "./HotelRoomList";
import { HotelRestaurantCard, restaurantCountLabel } from "./HotelRestaurantCard";
import { SectionHeading } from "./SectionHeading";
import type { Hotel, Media, Restaurant, Room } from "../types";
import { LoadingIndicator } from "./LoadingIndicator";

const primaryImageUrl = (media: Media[]) => media.find((item) => item.is_primary)?.url ?? media[0]?.url;

const scrollToSection = (event: MouseEvent<HTMLAnchorElement>) => {
    const target = document.getElementById(event.currentTarget.hash.slice(1));
    if (!target) return;
    event.preventDefault();
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView?.({ behavior: reduce ? "auto" : "smooth", block: "start" });
};

const PinIcon = () => <svg className="home-hero-pin" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
    <path fill="currentColor" d="M12 2a7 7 0 0 0-7 7c0 5.25 7 13 7 13s7-7.75 7-13a7 7 0 0 0-7-7Zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5Z" />
</svg>;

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
        {loading ? <section className="hero customer-hero"><LoadingIndicator className="customer-empty-state" label="Loading hotel details…" /></section>
            : hotel ? <>
                <section className="home-hero">
                    {hotelImage && <img className="home-hero-photo" src={hotelImage} alt="" onError={() => void refreshImage("hotel", hotel.hotel_id, setHotelImage)} />}
                    <div className="home-hero-content">
                        <h1>{hotel.name}</h1>
                        {hotel.description && <p className="home-hero-description">{hotel.description}</p>}
                        <p className="home-hero-address"><PinIcon />{hotel.address}</p>
                        <div className="home-hero-actions">
                            <a className="home-hero-primary" href="#home-rooms" onClick={scrollToSection}>Book a room</a>
                            <a className="home-hero-secondary" href="#home-dining" onClick={scrollToSection}>Reserve a table</a>
                        </div>
                    </div>
                </section>
                {(hotel.contact_number || hotel.email) && <p className="home-contact-strip">
                    {hotel.contact_number && <a href={`tel:${hotel.contact_number.replace(/[^\d+]/g, "")}`}>{hotel.contact_number}</a>}
                    {hotel.email && <a href={`mailto:${hotel.email}`}>{hotel.email}</a>}
                </p>}
            </> : <section className="hero customer-hero"><p className="eyebrow">MAISON VALMENT</p><h1>Hotel details unavailable</h1><p className="hero-description">{hotelError || "Maison Valment is not available right now. Please check back later."}</p></section>}

        {hotelError && hotel && <div className="alert error customer-alert" role="alert">Hotel details could not be loaded: {hotelError}</div>}
        {hotel && <section className="hotel-rooms-section" id="home-rooms" aria-labelledby="home-rooms-title">
            <SectionHeading id="home-rooms-title" title="Stay" count={roomError ? "" : roomCountLabel(hotelRooms)} />
            {roomError ? <div className="customer-form-note" role="status">Hotel room information is unavailable.</div> : hotelRooms.length ? <HotelRoomList rooms={hotelRooms} amenities={roomAmenities}
                photos={(room) => roomImages[room.room_id] ? [roomImages[room.room_id]] : []}
                onPhotoError={(room) => void refreshImage("room", room.room_id, (freshUrl) => setRoomImages(current => ({ ...current, [room.room_id]: freshUrl })))}
                onBook={(room) => { if (!user) { const target = loginRequiredTarget(location); navigate(target.pathname, { state: target.state }); return; } const target = getHomeRoomBookingNavigation(hotel.hotel_id, room.room_id); navigate(target.pathname, { state: target.state }); }} /> : <div className="customer-empty-state">No rooms are listed for this hotel.</div>}
        </section>}

        <section className="hotel-restaurants-section" id="home-dining" aria-labelledby="hotel-restaurants-title">
            <SectionHeading id="hotel-restaurants-title" title="Dine" count={restaurantCountLabel(restaurants)} />
            {loading ? <div className="customer-empty-state"><LoadingIndicator label="Loading restaurants…" /></div> : restaurantError ? <div className="customer-form-note" role="status">Restaurant information is unavailable.</div> : restaurants.length ? <div className="dine-grid">{restaurants.map((restaurant) => <HotelRestaurantCard key={restaurant.restaurant_id} restaurant={restaurant} image={restaurantImages[restaurant.restaurant_id]}
                onImageError={() => void refreshImage("restaurant", restaurant.restaurant_id, (freshUrl) => setRestaurantImages(current => ({ ...current, [restaurant.restaurant_id]: freshUrl })))} />)}</div> :<div className="customer-empty-state">No restaurants are listed for Maison Valment.</div>}
        </section>
    </div>;
}
