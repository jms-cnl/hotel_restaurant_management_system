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

export const getCombinedBookingTargetId = (bookingId: number) => `combined-booking-${bookingId}`;

export const activateCombinedBookingTag = (bookingId: number, selectCombined: () => void, setTarget: (id: number) => void) => {
    selectCombined();
    setTarget(bookingId);
};
