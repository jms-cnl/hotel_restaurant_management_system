/** Shared display helpers for Staff and Admin room, table and restaurant lists. */

/** "₱2,500" in en-PH; "—" when there is no price. */
export const formatPeso = (value: unknown) => {
    if (value === null || value === undefined || value === "" || !Number.isFinite(Number(value))) return "—";
    return `₱${Number(value).toLocaleString("en-PH")}`;
};

/** Natural order for room and table numbers: 2 before 10, "A2" before "A10". */
export const compareNumbers = (a: unknown, b: unknown) => String(a ?? "").localeCompare(String(b ?? ""), undefined, { numeric: true, sensitivity: "base" });

export const sortByNumber = <T>(items: readonly T[], number: (item: T) => unknown) => [...items].sort((a, b) => compareNumbers(number(a), number(b)));

/** Groups items under their restaurant name, groups in name order and items by number. */
export const groupByRestaurant = <T>(items: readonly T[], restaurantName: (item: T) => string, number: (item: T) => unknown) => {
    const groups = new Map<string, T[]>();
    for (const item of items) {
        const name = restaurantName(item);
        groups.set(name, [...(groups.get(name) ?? []), item]);
    }
    return [...groups.entries()]
        .sort(([a], [b]) => a.localeCompare(b, undefined, { sensitivity: "base" }))
        .map(([name, rows]) => ({ name, rows: sortByNumber(rows, number) }));
};

/** "15 min", or "—" when not set. */
export const formatGracePeriod = (value: unknown) => value === null || value === undefined || value === "" ? "—" : `${value} min`;
