import { useEffect, useMemo, useRef, useState } from "react";
import { apiGet } from "../api";
import { filterRestaurants, refreshMediaOnce } from "../customerData";
import type { Hotel, Media, Restaurant, RestaurantTable } from "../types";
import { LoadingIndicator } from "./LoadingIndicator";
import { HotelRestaurantCard } from "./HotelRestaurantCard";
import { BackLink } from "./PhotoHero";

const primaryImageUrl = (media: Media[]) => media.find((item) => item.is_primary)?.url ?? media[0]?.url;
const NUMBER_WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];

/** "Four restaurants inside Maison Valment. Choose one to see its tables." */
export const dineIntro = (count: number) => {
    const amount = NUMBER_WORDS[count] ?? String(count);
    return count === 1
        ? `${amount} restaurant inside Maison Valment. Choose it to see its tables.`
        : `${amount} restaurants inside Maison Valment.${count ? " Choose one to see its tables." : ""}`;
};

const SearchIcon = () => <svg className="dine-search-icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
    <path fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" d="m20 20-4.2-4.2M10.5 17a6.5 6.5 0 1 1 0-13 6.5 6.5 0 0 1 0 13Z" />
</svg>;

export function RestaurantDiscovery() {
    const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
    const [tables, setTables] = useState<RestaurantTable[]>([]);
    const [hotelId, setHotelId] = useState<number | null>(null);
    const [search, setSearch] = useState("");
    const [freeOnly, setFreeOnly] = useState(false);
    const [images, setImages] = useState<Record<number, string>>({});
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [tableSummaryUnavailable, setTableSummaryUnavailable] = useState(false);
    const attemptedMediaRefreshes = useRef(new Set<string>());

    const refreshRestaurantImage = async (restaurantId: number) => {
        const refreshed = await refreshMediaOnce(`restaurant:${restaurantId}`, attemptedMediaRefreshes.current,
            () => apiGet<Media[]>(`/media/restaurant/${restaurantId}`));
        setImages(current => ({ ...current, [restaurantId]: refreshed ? primaryImageUrl(refreshed) ?? "" : "" }));
    };

    useEffect(() => {
        let active = true;
        apiGet<Restaurant[]>("/restaurants")
            .then((restaurantRows) => { if (active) setRestaurants(restaurantRows); })
            .catch((caught: unknown) => { if (active) setError(caught instanceof Error ? caught.message : "Unable to load restaurants"); })
            .finally(() => { if (active) setLoading(false); });
        apiGet<RestaurantTable[]>("/tables")
            .then((tableRows) => { if (active) setTables(tableRows); })
            .catch(() => { if (active) setTableSummaryUnavailable(true); });
        apiGet<Hotel[]>("/hotels")
            .then((hotelRows) => { if (active) setHotelId(hotelRows[0]?.hotel_id ?? null); })
            .catch(() => {});
        return () => { active = false; };
    }, []);

    useEffect(() => {
        let active = true;
        Promise.all(restaurants.map(async (restaurant) => {
            try { return [restaurant.restaurant_id, primaryImageUrl(await apiGet<Media[]>(`/media/restaurant/${restaurant.restaurant_id}`))] as const; }
            catch { return [restaurant.restaurant_id, undefined] as const; }
        })).then((entries) => {
            if (active) setImages(Object.fromEntries(entries.filter((entry): entry is readonly [number, string] => Boolean(entry[1]))));
        });
        return () => { active = false; };
    }, [restaurants]);

    const visibleRestaurants = useMemo(() => filterRestaurants(restaurants, tables, {
        search,
        availability: tableSummaryUnavailable || !freeOnly ? "all" : "available",
    }), [restaurants, tables, search, freeOnly, tableSummaryUnavailable]);

    const emptyMessage = error ? "Restaurants could not be loaded. Check your connection and try again."
        : search.trim() ? `No restaurants match “${search.trim()}”. Clear the search to see all.`
            : freeOnly ? "No restaurant has a free table right now. Choose All to see every restaurant."
                : "No restaurants are listed yet.";

    return <div className="dine-page">
        {hotelId !== null && <BackLink to={`/hotels/${hotelId}`}>Maison Valment</BackLink>}
        <header className="dine-page-header">
            <h1>Dine</h1>
            {!loading && !error && <p>{dineIntro(restaurants.length)}</p>}
        </header>
        <div className="dine-toolbar">
            <label className="dine-search">
                <SearchIcon />
                <input type="search" aria-label="Search restaurants" placeholder="Search restaurants" value={search} onChange={(event) => setSearch(event.target.value)} />
            </label>
            <div className="dine-toggle" role="group" aria-label="Table availability">
                <button type="button" aria-pressed={!freeOnly} disabled={tableSummaryUnavailable} onClick={() => setFreeOnly(false)}>All</button>
                <button type="button" aria-pressed={freeOnly} disabled={tableSummaryUnavailable} onClick={() => setFreeOnly(true)}>Has free tables</button>
            </div>
        </div>
        {error && <div className="alert error customer-alert" role="alert">{error}</div>}
        {tableSummaryUnavailable && !loading && restaurants.length > 0 && <p className="customer-form-note">Table counts and availability are unavailable right now. You can still browse restaurant records; the related filter is disabled.</p>}
        {loading ? <div className="customer-empty-state"><LoadingIndicator label="Loading restaurants…" /></div>
            : visibleRestaurants.length ? <div className="dine-grid">{visibleRestaurants.map((restaurant) => <HotelRestaurantCard key={restaurant.restaurant_id} restaurant={restaurant} image={images[restaurant.restaurant_id]}
                onImageError={() => void refreshRestaurantImage(restaurant.restaurant_id)}
                tableCount={tableSummaryUnavailable ? undefined : tables.filter((table) => table.restaurant_id === restaurant.restaurant_id).length} />)}</div>
                : <p className="dine-empty" role="status">{emptyMessage}</p>}
    </div>;
}
