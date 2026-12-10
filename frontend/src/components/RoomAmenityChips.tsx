import { createElement, type ReactElement } from "react";

export type RoomAmenity = { amenity_id: number; name: string };

export async function loadRoomAmenities(roomId: number, getAmenities: (roomId: number) => Promise<RoomAmenity[]>): Promise<RoomAmenity[]> {
    try { return await getAmenities(roomId); }
    catch { return []; }
}

export function RoomAmenityChips({ amenities, limit, className = "hotel-detail-tags" }: { amenities: RoomAmenity[]; limit?: number; className?: string }): ReactElement | null {
    if (!amenities.length) return null;
    const visible = limit === undefined ? amenities : amenities.slice(0, limit);
    return createElement("div", { className, "aria-label": "Room amenities" },
        ...visible.map((amenity) => createElement("span", { key: amenity.amenity_id }, amenity.name)),
        ...(limit !== undefined && amenities.length > limit ? [createElement("span", { key: "more" }, `+${amenities.length - limit} more`)] : []));
}
