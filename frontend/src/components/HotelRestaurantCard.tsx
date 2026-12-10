import { Link } from "react-router-dom";
import type { Restaurant } from "../types";

export const restaurantFloor = (address: string) => address.split(",")[0].trim();

export function HotelRestaurantCard({ restaurant, image, onImageError }: { restaurant: Restaurant; image?: string; onImageError?: () => void }) {
    return <Link className="dine-card" to={`/restaurants/${restaurant.restaurant_id}`} aria-label={restaurant.name}>
        <div className="dine-card-photo">
            {image ? <img src={image} alt="" onError={onImageError} /> : <span aria-hidden="true">{restaurant.name.slice(0, 1)}</span>}
        </div>
        <h3>{restaurant.name}</h3>
        {restaurant.description && <p>{restaurant.description}</p>}
        {restaurant.address && <small>{restaurantFloor(restaurant.address)}</small>}
    </Link>;
}

export const restaurantCountLabel = (restaurants: Restaurant[]) => `${restaurants.length} ${restaurants.length === 1 ? "restaurant" : "restaurants"}`;
