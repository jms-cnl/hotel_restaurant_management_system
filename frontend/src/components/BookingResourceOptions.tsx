import { getResourceAvailability } from "../combinedAvailability";
import type { RestaurantTable, Room } from "../types";

type Props = {
    unavailableIds: number[];
    value: string;
    onChange: (value: string) => void;
    id?: string;
    "aria-invalid"?: boolean;
    "aria-describedby"?: string;
} & (
    | { kind: "room"; items: Room[] }
    | { kind: "table"; items: RestaurantTable[] }
);

export function BookingResourceOptions(props: Props) {
    const selectProps = { id: props.id, "aria-invalid": props["aria-invalid"], "aria-describedby": props["aria-describedby"], required: true, value: props.value, onChange: (event: { target: { value: string } }) => props.onChange(event.target.value) };
    if (props.kind === "room") {
        const availability = getResourceAvailability(props.items, props.unavailableIds, "room");
        return <select {...selectProps}>
            <option value="">Choose a room</option>
            {props.items.map((room, index) => <option key={room.room_id} value={room.room_id} disabled={availability[index].disabled}>
                Room {room.room_number} · {room.room_type} · ₱{Number(room.price_per_night).toLocaleString("en-PH")}/night{availability[index].label ? ` · ${availability[index].label}` : ""}
            </option>)}
        </select>;
    }

    const availability = getResourceAvailability(props.items, props.unavailableIds, "table");
    return <select {...selectProps}>
        <option value="">Choose a table</option>
        {props.items.map((table, index) => <option key={table.table_id} value={table.table_id} disabled={availability[index].disabled}>
            Table {table.table_number} · seats {table.capacity}{availability[index].label ? ` · ${availability[index].label}` : ""}
        </option>)}
    </select>;
}
