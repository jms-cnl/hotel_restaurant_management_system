import { useEffect, useState, type FormEvent } from "react";
import { apiDelete, apiGet, apiPost, apiPut } from "../api";
import { LoadingIndicator } from "./LoadingIndicator";
import { useConfirmation } from "./ConfirmationDialog";
import { requestConfirm } from "./ConfirmDialog";
import { PageHeading } from "./PageHeading";
import { StatTile, StatTiles } from "./StatTile";
import { HotelIcon } from "./NavIcons";

type HotelRecord = { hotel_id: number; name: string };
type AmenityRecord = { amenity_id: number; hotel_id: number; name: string; description?: string | null };
type AmenityForm = { name: string; description: string };

const emptyForm: AmenityForm = { name: "", description: "" };

export function AdminAmenitiesSummary({ amenities }: { amenities: readonly AmenityRecord[] }) {
    return <StatTiles label="Amenities summary"><StatTile icon={<HotelIcon />} label="Amenities" value={amenities.length} /></StatTiles>;
}

export function AdminAmenitiesTable({ amenities, onEdit, onDelete, deletingId, saving }: {
    amenities: readonly AmenityRecord[];
    onEdit: (amenity: AmenityRecord) => void;
    onDelete: (amenity: AmenityRecord) => void;
    deletingId: number | null;
    saving: boolean;
}) {
    return <table className="admin-crud-table data-table"><thead><tr><th>Name</th><th>Description</th><th className="admin-crud-actions-heading">Actions</th></tr></thead>
        <tbody>{amenities.map((amenity) => <tr key={amenity.amenity_id}><td>{amenity.name}</td><td>{amenity.description || "—"}</td><td><div className="admin-crud-row-actions"><button className="admin-crud-edit" type="button" disabled={deletingId !== null || saving} onClick={() => onEdit(amenity)}>Edit</button><button className="admin-crud-delete" type="button" disabled={deletingId !== null || saving} onClick={() => onDelete(amenity)}>{deletingId === amenity.amenity_id ? "Deleting…" : "Delete"}</button></div></td></tr>)}</tbody>
    </table>;
}

export function AdminAmenitiesPage() {
    const [hotels, setHotels] = useState<HotelRecord[]>([]);
    const [amenities, setAmenities] = useState<AmenityRecord[]>([]);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [deletingId, setDeletingId] = useState<number | null>(null);
    const [error, setError] = useState("");
    const confirmation = useConfirmation();
    const [editing, setEditing] = useState<AmenityRecord | null>(null);
    const [formOpen, setFormOpen] = useState(false);
    const [form, setForm] = useState<AmenityForm>(emptyForm);

    const load = async (showLoading = true) => {
        if (showLoading) setLoading(true);
        setError("");
        try {
            const [nextHotels, nextAmenities] = await Promise.all([
                apiGet<HotelRecord[]>("/hotels"),
                apiGet<AmenityRecord[]>("/amenities"),
            ]);
            setHotels(nextHotels);
            setAmenities(nextAmenities);
            if (nextHotels.length === 0) setError("No hotel is available. Add the hotel before creating amenities.");
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : "Unable to load amenities");
        } finally {
            if (showLoading) setLoading(false);
        }
    };

    useEffect(() => { void load(); }, []);

    const openCreate = () => {
        if (hotels.length === 0) {
            setError("No hotel is available. Add the hotel before creating amenities.");
            return;
        }
        setEditing(null);
        setFormOpen(true);
        setForm(emptyForm);
        setError("");
    };

    const openEdit = (amenity: AmenityRecord) => {
        setEditing(amenity);
        setFormOpen(true);
        setForm({ name: amenity.name, description: amenity.description ?? "" });
        setError("");
    };

    const save = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        setSaving(true);
        setError("");
        try {
            if (!editing && !hotels[0]) throw new Error("No hotel is available. Add the hotel before creating amenities.");
            const body = { name: form.name.trim(), description: form.description.trim() || null };
            if (editing) {
                await apiPut(`/amenities/${editing.amenity_id}`, body);
                confirmation.show({ title: "Amenity saved", body: "Amenity updated." });
            } else {
                await apiPost("/amenities", { ...body, hotel_id: hotels[0].hotel_id });
                confirmation.show({ title: "Amenity saved", body: "Amenity added." });
            }
            setEditing(null);
            setFormOpen(false);
            setForm(emptyForm);
            await load(false);
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : "Unable to save amenity");
        } finally {
            setSaving(false);
        }
    };

    const remove = async (amenity: AmenityRecord) => {
        if (!(await requestConfirm({ title: "Delete this amenity?", body: `${amenity.name} will be removed from rooms and restaurants that use it.`, confirmLabel: "Delete", cancelLabel: "Keep", tone: "danger" }))) return;
        setDeletingId(amenity.amenity_id);
        setError("");
        try {
            await apiDelete(`/amenities/${amenity.amenity_id}`);
            confirmation.show({ title: "Amenity deleted", body: "Amenity deleted." });
            await load(false);
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : "Unable to delete amenity");
        } finally {
            setDeletingId(null);
        }
    };

    return <div className="admin-crud-page">
        <PageHeading title="Amenities" description="Hotel amenities and the rooms, tables and restaurants that offer them." actions={!editing && <button className="admin-crud-add" type="button" disabled={loading || saving || deletingId !== null} onClick={openCreate}>Add amenity</button>} />
        <AdminAmenitiesSummary amenities={amenities} />
        <div className="admin-crud-panel">

            {error && <div className="admin-crud-form-error" role="alert">{error}</div>}
            {confirmation.dialog}
            {formOpen && <form onSubmit={(event) => void save(event)}>
                <div className="admin-crud-fields">
                    <label><span>Name<span className="admin-crud-required"> *</span></span><input required maxLength={100} value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} /></label>
                    <label><span>Description</span><input maxLength={1000} value={form.description} onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))} /></label>
                </div>
                <div className="admin-crud-form-actions"><button type="button" className="admin-crud-cancel" disabled={saving} onClick={() => { setEditing(null); setFormOpen(false); setForm(emptyForm); setError(""); }}>Cancel</button><button type="submit" className="admin-crud-add" disabled={loading || saving || deletingId !== null || (!editing && hotels.length === 0)}>{saving ? "Saving…" : editing ? "Save Changes" : "Add Amenity"}</button></div>
            </form>}
            <div className="admin-crud-table-wrap data-table-wrap">
                {loading ? <div className="admin-crud-empty"><LoadingIndicator label="Loading amenities…" /></div> : amenities.length === 0 ? <div className="admin-crud-empty"><span aria-hidden="true">⌕</span><h3>No amenities found</h3><p>Add an amenity to make it available for rooms and restaurants.</p></div> : <AdminAmenitiesTable amenities={amenities} onEdit={openEdit} onDelete={amenity => void remove(amenity)} deletingId={deletingId} saving={saving} />}
            </div>
        </div>
        <p className="admin-crud-disclaimer">Changes are saved to the hotel management system.</p>
    </div>;
}
