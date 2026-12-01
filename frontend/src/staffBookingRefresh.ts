export const refreshStaffReservationLists = async (
    loadHotelAndDiningReservations: () => Promise<unknown>,
    loadCombinedBookings: () => Promise<unknown>,
) => Promise.all([loadHotelAndDiningReservations(), loadCombinedBookings()]);
