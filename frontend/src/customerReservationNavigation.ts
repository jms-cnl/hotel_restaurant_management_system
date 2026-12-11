export const getHomeRoomBookingNavigation = (hotelId: number, roomId: number) => ({
    pathname: `/hotels/${hotelId}`,
    state: { openBookingRoomId: roomId },
});

export const getRequestedRoomBookingId = (state: unknown): number | null => {
    if (!state || typeof state !== "object" || !("openBookingRoomId" in state)) return null;
    const roomId = Number((state as { openBookingRoomId: unknown }).openBookingRoomId);
    return Number.isInteger(roomId) && roomId > 0 ? roomId : null;
};

export const getRoomRequestedForBooking = <T extends { room_id: number; status: string }>(state: unknown, rooms: readonly T[], venueBookable: boolean) => {
    const roomId = getRequestedRoomBookingId(state);
    return venueBookable ? rooms.find((room) => room.room_id === roomId && room.status.toLowerCase() === "available") ?? null : null;
};

/** Navigation state that opens My reservations on the Combined tab with this combined booking highlighted. */
export const getCombinedBookingNavigationState = (bookingId: number) => ({ openCombinedBookingId: bookingId });

export const getRequestedCombinedBookingId = (state: unknown): number | null => {
    if (!state || typeof state !== "object" || !("openCombinedBookingId" in state)) return null;
    const bookingId = Number((state as { openCombinedBookingId: unknown }).openCombinedBookingId);
    return Number.isInteger(bookingId) && bookingId > 0 ? bookingId : null;
};

export const getCombinedBookingTargetId = (bookingId: number) => `combined-booking-${bookingId}`;

export const activateCombinedBookingTag = (bookingId: number, selectCombined: () => void, setTarget: (id: number) => void) => {
    selectCombined();
    setTarget(bookingId);
};
