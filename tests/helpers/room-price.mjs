// H113: reservation create looks up the room's price_per_night to compute the stored amounts.
// Wrap a fake fetch so that lookup gets a price, and every other request goes to the original fake.
export const ROOM_PRICE = 2499;

export const withRoomPrice = (fetchImpl, price = ROOM_PRICE) => async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/room") && url.searchParams.get("select") === "price_per_night" && (init.method ?? "GET").toUpperCase() === "GET") {
        return new Response(JSON.stringify([{ price_per_night: price }]), { status: 200, headers: { "Content-Type": "application/json", "Content-Range": "0-0/1" } });
    }
    return fetchImpl(input, init);
};
