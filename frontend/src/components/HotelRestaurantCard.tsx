import { Link } from "react-router-dom";
import type { Restaurant } from "../types";

export const restaurantFloor = (address: string) => address.split(",")[0].trim();
export const tableCountLabel = (count: number) => `${count} ${count === 1 ? "table" : "tables"}`;

export function HotelRestaurantCard({ restaurant, image, onImageError, tableCount }: { restaurant: Restaurant; image?: string; onImageError?: () => void; tableCount?: number }) {
    return <Link className="dine-card" to={`/restaurants/${restaurant.restaurant_id}`} aria-label={restaurant.name}>
        <div className="dine-card-photo">
            {image ? <img src={image} alt="" onError={onImageError} /> : <span aria-hidden="true">{restaurant.name.slice(0, 1)}</span>}
        </div>
        <h3>{restaurant.name}</h3>
        {restaurant.description && <p>{restaurant.description}</p>}
        {restaurant.address && <small>{restaurantFloor(restaurant.address)}</small>}
        {tableCount !== undefined && <small className="dine-card-count">{tableCountLabel(tableCount)}</small>}
    </Link>;
}

export const restaurantCountLabel = (restaurants: Restaurant[]) => `${restaurants.length} ${restaurants.length === 1 ? "restaurant" : "restaurants"}`;
