export type AvailabilityForm = { check_in_date?: string; check_out_date?: string; reservation_date?: string; start_time?: string; end_time?: string };
export type AvailabilityResult = { unavailableRoomIds: number[]; unavailableTableIds: number[] };
export type AvailabilityState = AvailabilityResult & { loading: boolean; error: string };
export const emptyAvailability: AvailabilityState = { unavailableRoomIds: [], unavailableTableIds: [], loading: false, error: "" };

export const availabilityPath = (form: AvailabilityForm) => {
    const params = new URLSearchParams();
    if (form.check_in_date && form.check_out_date) { params.set("check_in", form.check_in_date); params.set("check_out", form.check_out_date); }
    if (form.reservation_date && form.start_time && form.end_time) {
        params.set("reservation_date", form.reservation_date); params.set("start_time", form.start_time); params.set("end_time", form.end_time);
    }
    return params.size ? `/availability?${params}` : "";
};

export const createAvailabilityChecker = (get: (path: string) => Promise<AvailabilityResult>) => {
    let request = 0;
    let state = emptyAvailability;
    return {
        get state() { return state; },
        async check(form: AvailabilityForm) {
            const id = ++request;
            const path = availabilityPath(form);
            if (!path) { state = emptyAvailability; return state; }
            state = { ...emptyAvailability, loading: true };
            try {
                const result = await get(path);
                if (id === request) state = { ...result, loading: false, error: "" };
            } catch (error) {
                const apiError = error as { status?: number; message?: string };
                if (id === request) state = { ...emptyAvailability, error: apiError.status === 400 && apiError.message ? apiError.message : "Couldn't check availability" };
            }
            return state;
        },
    };
};

export const getResourceAvailability = <T extends { room_id?: number; table_id?: number }>(items: T[], unavailableIds: number[], kind: "room" | "table") => items.map(item => {
    const id = kind === "room" ? item.room_id : item.table_id;
    const disabled = id !== undefined && unavailableIds.includes(id);
    return { disabled, label: disabled ? kind === "room" ? "Booked for these dates" : "Booked for this time" : "" };
});

export const resolveAvailability = ({ selectedId, kind, result, error }: { selectedId: string; kind: "room" | "table"; result?: AvailabilityResult; error?: Error }) => {
    const ids = kind === "room" ? result?.unavailableRoomIds : result?.unavailableTableIds;
    const unavailable = !!selectedId && !!ids?.includes(Number(selectedId));
    return { selectedId: unavailable ? "" : selectedId, selectionMessage: unavailable ? `Your selected ${kind} is no longer available.` : "", error: error ? "Couldn't check availability" : "" };
};

export const canContinue = (valid: boolean, state: AvailabilityState) => valid && !state.loading;
