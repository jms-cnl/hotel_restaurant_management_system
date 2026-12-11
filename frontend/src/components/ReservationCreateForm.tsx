import type { Dispatch, FormEvent, SetStateAction } from "react";
import { canCreateReservations } from "../appAccess";
import { getCheckOutMin, getEndTimeMin, getStartTimeMin } from "../reservationStats";
import type { RestaurantTable, Room, User } from "../types";
import { SENIOR_PWD_CHECKBOX_LABEL } from "../mockPayment";
import { STANDARD_CHECK_IN_TIME, STANDARD_CHECK_OUT_TIME } from "../bookingTime";

type Props = {
    user: User | null;
    type: string;
    setType: Dispatch<SetStateAction<string>>;
    form: Record<string, string>;
    setForm: Dispatch<SetStateAction<Record<string, string>>>;
    rooms: Room[];
    tables: RestaurantTable[];
    bookingBounds: { today: string; currentTime: string };
    submit: (event: FormEvent<HTMLFormElement>) => void;
};

export function ReservationCreateForm({ user, type, setType, form, setForm, rooms, tables, bookingBounds, submit }: Props) {
    if (user?.role?.role_name === "Staff") return null;
    return <form hidden={!canCreateReservations(user)} className="form-panel reservation-form" onSubmit={submit}><h2>New reservation</h2><label>Type<select value={type} onChange={e => setType(e.target.value)}><option>HOTEL</option><option>RESTAURANT</option></select></label>{type === "HOTEL" ? <label>Room<select required value={form.room_id ?? ""} onChange={e => setForm({ ...form, room_id: e.target.value })}><option value="">Select room</option>{rooms.map(room => <option key={room.room_id} value={room.room_id}>{room.room_number} ({room.status})</option>)}</select></label> : <label>Table<select required value={form.table_id ?? ""} onChange={e => setForm({ ...form, table_id: e.target.value })}><option value="">Select table</option>{tables.map(table => <option key={table.table_id} value={table.table_id}>{table.table_number} ({table.status})</option>)}</select></label>}{type === "HOTEL" ? <><label>Check in<input required type="date" min={bookingBounds.today} value={form.check_in_date ?? ""} onChange={e => setForm({ ...form, check_in_date: e.target.value })} /></label><label>Time in<input required type="time" min={getStartTimeMin(form.check_in_date ?? "", bookingBounds.today, bookingBounds.currentTime)} value={form.check_in_time ?? STANDARD_CHECK_IN_TIME} onChange={e => setForm({ ...form, check_in_time: e.target.value })} /></label><label>Check out<input required type="date" min={getCheckOutMin(form.check_in_date ?? "", bookingBounds.today)} value={form.check_out_date ?? ""} onChange={e => setForm({ ...form, check_out_date: e.target.value })} /></label><label>Time out<input required type="time" value={form.check_out_time ?? STANDARD_CHECK_OUT_TIME} onChange={e => setForm({ ...form, check_out_time: e.target.value })} /></label></> : <><label>Date<input required type="date" min={bookingBounds.today} value={form.reservation_date ?? ""} onChange={e => setForm({ ...form, reservation_date: e.target.value })} /></label><label>Start<input required type="time" min={getStartTimeMin(form.reservation_date ?? "", bookingBounds.today, bookingBounds.currentTime)} value={form.start_time ?? ""} onChange={e => setForm({ ...form, start_time: e.target.value })} /></label><label>End<input required type="time" min={getEndTimeMin(form.start_time ?? "")} value={form.end_time ?? ""} onChange={e => setForm({ ...form, end_time: e.target.value })} /></label></>}{type === "HOTEL" && <label className="senior-pwd-option"><input type="checkbox" checked={form.senior_pwd_discount === "true"} onChange={e => setForm({ ...form, senior_pwd_discount: e.target.checked ? "true" : "" })} /><span>{SENIOR_PWD_CHECKBOX_LABEL}</span></label>}<label>Special request<textarea value={form.special_request ?? ""} onChange={e => setForm({ ...form, special_request: e.target.value })} /></label><button type="submit" className="combined-primary-button">Create reservation</button></form>;
}
