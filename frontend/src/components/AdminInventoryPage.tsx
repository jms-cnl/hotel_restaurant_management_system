import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { apiDelete, apiGet, apiPost, apiPut } from "../api";
import { getInventoryAmenityLinks, getInventoryResourceKind, initialInventoryFormValues, inventoryPayload, validateInventoryValues, type InventoryAmenity, type InventoryRecord } from "../adminInventoryKinds";
import { normalizeResourceStatus, resourceStatusClass, type InventoryResourceKind as ResourceKind } from "../types";
import { MediaManager } from "./MediaManager";
import { LoadingIndicator } from "./LoadingIndicator";
import { useConfirmation } from "./ConfirmationDialog";
import { requestConfirm } from "./ConfirmDialog";
import { formatGracePeriod, formatPeso, sortByNumber } from "../inventoryDisplay";
import type { Hotel, Media, Restaurant } from "../types";
import { BookingModal } from "./BookingModalParts";
import { PageHeading } from "./PageHeading";
import { StatTile, StatTiles } from "./StatTile";
import { StatusPill } from "./StatusPill";
import { RowThumbnail } from "./StaffInventoryPage";
import { BedIcon, CalendarIcon, DiningIcon, HotelIcon, TableIcon } from "./NavIcons";

type Column = { key: string; label: string; numeric?: boolean; hiddenLabel?: boolean; render: (record: InventoryRecord) => ReactNode };
/** "Hotel Name" → "Hotel name", "Price per Night (₱)" → "Price per night (₱)". */
const sentenceCase = (label: string) => label.charAt(0) + label.slice(1).toLowerCase();
const primaryPhoto = (items: Media[]) => (items.find((item) => item.is_primary) ?? items[0])?.url;

type RecordData = InventoryRecord;
type AmenityRecord = InventoryAmenity;
type ModalState =
    | { mode: "create" }
    | { mode: "edit" | "view"; record: RecordData }
    | null;

const asText = (value: unknown) => value === null || value === undefined ? "" : String(value);

export function AdminInventoryPage({ kind }: { kind: ResourceKind }) {
    const definition = getInventoryResourceKind(kind)!;
    const amenityLinks = getInventoryAmenityLinks(definition);
    const [records, setRecords] = useState<RecordData[]>([]);
    const [search, setSearch] = useState("");
    const [statusFilter, setStatusFilter] = useState("All Statuses");
    const [modal, setModal] = useState<ModalState>(null);
    const [formValues, setFormValues] = useState<Record<string, string>>({});
    const [availableAmenities, setAvailableAmenities] = useState<AmenityRecord[]>([]);
    const [linkedAmenities, setLinkedAmenities] = useState<AmenityRecord[]>([]);
    const [selectedAmenities, setSelectedAmenities] = useState<number[]>([]);
    const [availableAmenitiesLoading, setAvailableAmenitiesLoading] = useState(false);
    const [linkedAmenitiesLoading, setLinkedAmenitiesLoading] = useState(false);
    const [amenitiesLoaded, setAmenitiesLoaded] = useState(false);
    const [savingRecord, setSavingRecord] = useState(false);
    const [deletingRecordId, setDeletingRecordId] = useState<string | number | null>(null);
    const [notice, setNotice] = useState("");
    const confirmation = useConfirmation();
    const [page, setPage] = useState(1);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const pageSize = 5;
    const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
    const [hotels, setHotels] = useState<Hotel[]>([]);
    // The parent of a room or table is picked by name in the form, not typed as an ID.
    const parentOptions: Record<string, Array<{ value: string; label: string }>> = {
        hotel_id: hotels.map((hotel) => ({ value: String(hotel.hotel_id), label: hotel.name })),
        restaurant_id: restaurants.map((restaurant) => ({ value: String(restaurant.restaurant_id), label: restaurant.name })),
    };
    const fieldLabel = (field: { key: string; label: string }) => field.key === "hotel_id" ? "Hotel" : field.key === "restaurant_id" ? "Restaurant" : field.key === "capacity" ? (kind === "tables" ? "Seats" : "Guests") : sentenceCase(field.label);
    const [photos, setPhotos] = useState<Record<string, string | undefined>>({});
    const numbered = kind === "rooms" || kind === "tables";
    const numberField = kind === "rooms" ? "room_number" : "table_number";
    const restaurantName = (record: InventoryRecord) => (record.restaurant as Restaurant | undefined)?.name ?? restaurants.find((restaurant) => restaurant.restaurant_id === Number(record.restaurant_id))?.name ?? "—";
    const recordTitle = (record: InventoryRecord) => numbered ? `${definition.singular} ${asText(record[numberField])}` : asText(record.name) || definition.singular;

    const load = async () => {
        setLoading(true);
        setError("");
        try {
            const rows = await apiGet<RecordData[]>(definition.endpoint);
            setRecords(rows);
            if (kind === "tables") void apiGet<Restaurant[]>("/restaurants").then(setRestaurants).catch(() => undefined);
            if (kind === "rooms") void apiGet<Hotel[]>("/hotels").then(setHotels).catch(() => undefined);
            if (numbered) {
                // One small photo per row; rows without one show their number instead.
                void Promise.all(rows.map(async (row) => {
                    const id = String(row[definition.idField]);
                    return [id, primaryPhoto(await apiGet<Media[]>(`/media/${definition.mediaEntityType}/${id}`).catch(() => [] as Media[]))] as const;
                })).then((entries) => setPhotos(Object.fromEntries(entries)));
            }
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : `Unable to load ${definition.label.toLowerCase()}`);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => { void load(); }, [kind]);

    const amenityParentId = definition.getAmenityHotelId(
        modal?.mode ?? "create",
        formValues,
        modal && modal.mode !== "create" ? modal.record : undefined,
    );
    const supportsAmenities = definition.supportsAmenities;

    useEffect(() => {
        if (!supportsAmenities || !modal || modal.mode === "view" || !amenityParentId) {
            setAvailableAmenities([]);
            setAvailableAmenitiesLoading(false);
            return;
        }
        let active = true;
        setAvailableAmenitiesLoading(true);
        const loadAmenities = async () => {
            const hotelId = await amenityLinks.resolveHotelId(amenityParentId);
            return apiGet<AmenityRecord[]>(`/amenities?hotel_id=${encodeURIComponent(hotelId)}`);
        };
        loadAmenities()
            .then((amenities) => { if (active) setAvailableAmenities(amenities); })
            .catch((caught) => { if (active) { setAvailableAmenities([]); setNotice(caught instanceof Error ? caught.message : "Unable to load amenities"); } })
            .finally(() => { if (active) setAvailableAmenitiesLoading(false); });
        return () => { active = false; };
    }, [kind, modal?.mode, amenityParentId]);

    const filteredRecords = useMemo(() => {
        const query = search.trim().toLowerCase();
        return records.filter((record) => {
            const matchesSearch = !query || definition.fields.some((field) => asText(record[field.key]).toLowerCase().includes(query));
            const status = definition.statusField ? normalizeResourceStatus(record[definition.statusField], definition.statusOptions) : undefined;
            return matchesSearch && (statusFilter === "All Statuses" || status === statusFilter);
        });
    }, [records, search, statusFilter, definition, kind]);

    const statusOptions = definition.statusField ? definition.statusOptions : [];
    const pageCount = Math.max(1, Math.ceil(filteredRecords.length / pageSize));
    const currentPage = Math.min(page, pageCount);
    const orderedRecords = numbered ? sortByNumber(filteredRecords, (record) => record[numberField]) : filteredRecords;
    const visibleRecords = orderedRecords.slice((currentPage - 1) * pageSize, currentPage * pageSize);
    const statusCell = (record: InventoryRecord) => { const value = asText(record[definition.statusField ?? "status"]); return value ? <StatusPill status={normalizeResourceStatus(value, definition.statusOptions) ?? value} /> : "—"; };
    const photoColumn: Column = { key: "photo", label: "Photo", hiddenLabel: true, render: (record) => <RowThumbnail photo={photos[String(record[definition.idField])]} number={asText(record[numberField])} /> };
    // Plain column labels, names instead of IDs, ₱ prices and status pills (the Staff pages use the same treatment).
    const columns: Column[] = kind === "rooms" ? [
        photoColumn,
        { key: "room_number", label: "Room", render: (record) => <strong>Room {asText(record.room_number)}</strong> },
        { key: "room_type", label: "Type", render: (record) => asText(record.room_type) || "—" },
        { key: "capacity", label: "Guests", numeric: true, render: (record) => asText(record.capacity) || "—" },
        { key: "grace_period_minutes", label: "Grace period", numeric: true, render: (record) => formatGracePeriod(record.grace_period_minutes) },
        { key: "price_per_night", label: "Price per night", numeric: true, render: (record) => formatPeso(record.price_per_night) },
        { key: "status", label: "Status", render: statusCell },
    ] : kind === "tables" ? [
        photoColumn,
        { key: "table_number", label: "Table", render: (record) => <strong>Table {asText(record.table_number)}</strong> },
        { key: "restaurant", label: "Restaurant", render: restaurantName },
        { key: "capacity", label: "Seats", numeric: true, render: (record) => asText(record.capacity) || "—" },
        { key: "grace_period_minutes", label: "Grace period", numeric: true, render: (record) => formatGracePeriod(record.grace_period_minutes) },
        { key: "status", label: "Status", render: statusCell },
    ] : definition.fields.map((field) => ({ key: field.key, label: sentenceCase(field.label), numeric: field.type === "number", render: (record: InventoryRecord) => field.key === definition.statusField ? statusCell(record) : asText(record[field.key]) || "—" }));
    const singularLower = definition.singular.toLowerCase();
    const modalTitle = !modal ? "" : modal.mode === "create" ? `Add ${singularLower}` : modal.mode === "edit" ? `Edit ${numbered ? `${singularLower} ${asText(modal.record[numberField])}` : asText(modal.record.name) || singularLower}` : recordTitle(modal.record);
    const modalVenue = !modal || modal.mode === "create" ? definition.label : kind === "rooms" ? asText((modal.record.hotel as { name?: string } | undefined)?.name) || "Rooms" : kind === "tables" ? restaurantName(modal.record) : asText(modal.record.address) || definition.label;
    const kindIcon = kind === "rooms" ? <BedIcon /> : kind === "tables" ? <TableIcon /> : kind === "restaurants" ? <DiningIcon /> : <HotelIcon />;
    const summaryCount = definition.statusField ? records.filter((record) => normalizeResourceStatus(record[definition.statusField!], definition.statusOptions) === definition.summaryStatus).length : 0;

    const closeModal = () => { setModal(null); setFormValues({}); setNotice(""); setAvailableAmenities([]); setLinkedAmenities([]); setSelectedAmenities([]); setAmenitiesLoaded(false); };
    const openCreate = () => {
        setFormValues(initialInventoryFormValues(definition, "create"));
        setSelectedAmenities([]);
        setLinkedAmenities([]);
        setAmenitiesLoaded(definition.initialAmenitiesLoaded);
        setNotice("");
        setModal({ mode: "create" });
    };
    const loadResourceAmenities = async (record: RecordData) => {
        setLinkedAmenitiesLoading(true);
        setAmenitiesLoaded(false);
        try {
            const amenities = await amenityLinks.list(record);
            setLinkedAmenities(amenities);
            setSelectedAmenities(amenities.map((amenity) => amenity.amenity_id));
            setAmenitiesLoaded(true);
        } catch (caught) {
            setNotice(caught instanceof Error ? caught.message : "Unable to load amenities");
        } finally {
            setLinkedAmenitiesLoading(false);
        }
    };
    const openView = async (record: RecordData) => {
        setNotice("");
        setModal({ mode: "view", record });
        if (supportsAmenities) await loadResourceAmenities(record);
    };
    const openEdit = async (record: RecordData) => {
        setFormValues(initialInventoryFormValues(definition, "edit", record));
        setSelectedAmenities([]);
        setLinkedAmenities([]);
        setNotice("");
        setModal({ mode: "edit", record });
        if (supportsAmenities) await loadResourceAmenities(record);
    };

    const saveRecord = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (!modal || modal.mode === "view") return;
        const validationMessage = validateInventoryValues(definition.fields, formValues);
        if (validationMessage) { setNotice(validationMessage); return; }
        const payload: Record<string, unknown> = inventoryPayload(definition.fields, formValues);
        if (definition.shouldRequireAmenitiesLoaded(modal.mode) && !amenitiesLoaded) { setNotice("Amenities are still loading. Try again when they finish loading."); return; }
        setNotice("");
        setSavingRecord(true);
        let savedRecord: RecordData | undefined;
        try {
            savedRecord = modal.mode === "create"
                ? await apiPost<RecordData>(definition.endpoint, payload)
                : modal.record;
            if (modal.mode === "edit") await apiPut(`${definition.endpoint}/${modal.record[definition.idField]}`, payload);
            if (supportsAmenities) {
                const resourceId = Number(savedRecord[definition.idField]);
                const resourceRecord = { ...savedRecord, [definition.idField]: resourceId };
                const currentAmenities = modal.mode === "create" ? [] : await amenityLinks.list(resourceRecord);
                const currentIds = new Set(currentAmenities.map((amenity) => amenity.amenity_id));
                const selectedIds = new Set(selectedAmenities);
                for (const amenityId of selectedIds) if (!currentIds.has(amenityId)) {
                    await amenityLinks.link(resourceRecord, amenityId);
                }
                for (const amenityId of currentIds) if (!selectedIds.has(amenityId)) {
                    await amenityLinks.unlink(resourceRecord, amenityId);
                }
            }
            closeModal();
            confirmation.show({ title: `${definition.singular} saved`, body: `${definition.singular} ${modal.mode === "create" ? "added" : "updated"}.` });
            await load();
        } catch (caught) {
            if (supportsAmenities && modal.mode === "create") {
                savedRecord = { ...Object.fromEntries(Object.entries(payload)), ...savedRecord };
                if (savedRecord[definition.idField] !== undefined) setModal({ mode: "edit", record: savedRecord });
            }
            setNotice(caught instanceof Error ? caught.message : `Unable to save ${definition.singular.toLowerCase()}.`);
        } finally {
            setSavingRecord(false);
        }
    };

    const deleteRecord = async (record: RecordData) => {
        if (!(await requestConfirm({ title: `Delete this ${definition.singular.toLowerCase()}?`, body: "This can't be undone.", confirmLabel: "Delete", cancelLabel: "Keep", tone: "danger" }))) return;
        setError("");
        setDeletingRecordId(record[definition.idField] as string | number);
        try {
            await apiDelete(`${definition.endpoint}/${record[definition.idField]}`);
            confirmation.show({ title: `${definition.singular} deleted`, body: `${definition.singular} deleted.` });
            await load();
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : `Unable to delete ${definition.singular.toLowerCase()}.`);
        } finally {
            setDeletingRecordId(null);
        }
    };

    return <div className="admin-crud-page">
        {confirmation.dialog}
        <PageHeading title={definition.label} description={definition.description} actions={<button className="admin-crud-add" type="button" onClick={openCreate}>Add {singularLower}</button>} />
        {error && <div className="admin-crud-form-error" role="alert">{error}</div>}
        <StatTiles label={`${definition.label} summary`}>
            <StatTile icon={kindIcon} label={`All ${definition.label.toLowerCase()}`} value={records.length} />
            {definition.statusField && <StatTile icon={<CalendarIcon />} label={definition.summaryStatus ?? "Active"} value={summaryCount} tone="success" />}
        </StatTiles>

        <div className="admin-crud-panel">
            {notice && !modal && <div className="admin-crud-notice" role="status">{notice}<button type="button" aria-label="Dismiss message" onClick={() => setNotice("")}>×</button></div>}

            <div className="admin-crud-toolbar">
                <input type="search" value={search} placeholder={`Search ${definition.label.toLowerCase()}...`} aria-label={`Search ${definition.label}`} onChange={(event) => { setSearch(event.target.value); setPage(1); }} />
                {definition.statusField && <select aria-label="Filter by status" value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}><option value="All Statuses">All Statuses</option>{statusOptions.map((status) => <option value={status} key={status}>{status}</option>)}</select>}
                <span className="admin-crud-result-count">{filteredRecords.length} record{filteredRecords.length === 1 ? "" : "s"}</span>
            </div>

            <div className="admin-crud-table-wrap data-table-wrap">
                {loading ? <div className="admin-crud-empty"><LoadingIndicator label={`Loading ${definition.label.toLowerCase()}…`} /></div> : visibleRecords.length === 0 ? <div className="admin-crud-empty"><span aria-hidden="true">⌕</span><h3>No records found</h3><p>{records.length === 0 ? `There are no ${definition.label.toLowerCase()} yet.` : "Try changing your search or status filter."}</p>{records.length === 0 && <button type="button" className="admin-crud-add" onClick={openCreate}>Add {singularLower}</button>}</div> : <table className="admin-crud-table data-table">
                    <thead><tr>{columns.map((column) => <th key={column.key} className={column.numeric ? "num" : undefined}>{column.hiddenLabel ? <span className="visually-hidden">{column.label}</span> : column.label}</th>)}<th className="admin-crud-actions-heading">Actions</th></tr></thead>
                    <tbody>{visibleRecords.map((record) => <tr key={String(record[definition.idField])}>{columns.map((column) => <td key={column.key} className={column.numeric ? "num" : undefined}>{column.render(record)}</td>)}<td><div className="admin-crud-row-actions"><button type="button" className="admin-crud-view" aria-label={`View ${recordTitle(record)}`} disabled={savingRecord || deletingRecordId !== null} onClick={() => void openView(record)}>View</button><button type="button" className="admin-crud-edit" aria-label={`Edit ${recordTitle(record)}`} disabled={savingRecord || deletingRecordId !== null} onClick={() => void openEdit(record)}>Edit</button><button type="button" className="admin-crud-delete" aria-label={`Delete ${recordTitle(record)}`} disabled={savingRecord || deletingRecordId !== null} onClick={() => void deleteRecord(record)}>{deletingRecordId === record[definition.idField] ? "Deleting…" : "Delete"}</button></div></td></tr>)}</tbody>
                </table>}
            </div>

            {filteredRecords.length > 0 && <div className="admin-crud-pagination"><span>Showing {(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, filteredRecords.length)} of {filteredRecords.length}</span><div><button type="button" disabled={currentPage === 1} onClick={() => setPage((current) => Math.max(1, current - 1))}>Previous</button><span>Page {currentPage} of {pageCount}</span><button type="button" disabled={currentPage >= pageCount} onClick={() => setPage((current) => Math.min(pageCount, current + 1))}>Next</button></div></div>}
        </div>

        <p className="admin-crud-disclaimer">Changes are saved to the hotel management system.</p>

        {modal && <BookingModal titleId="admin-crud-modal-title" title={modalTitle} venue={modalVenue} closeLabel="Close dialog" onClose={closeModal} className="admin-inventory-modal">
                {modal.mode === "view" ? <>
                    <div className="admin-crud-details">{columns.filter((column) => !column.hiddenLabel).map((column) => <div className="admin-crud-detail-row" key={column.key}><span>{column.label}</span><strong>{column.render(modal.record)}</strong></div>)}</div>
                    {notice && <div className="admin-crud-form-error" role="alert">{notice}</div>}
                    {supportsAmenities && <div className="admin-crud-amenities-details"><h3>Amenities</h3>{linkedAmenitiesLoading ? <LoadingIndicator label="Loading amenities…" /> : linkedAmenities.length ? <div className="admin-crud-amenity-list">{linkedAmenities.map((amenity) => <span className="admin-crud-amenity-chip" key={amenity.amenity_id}>{amenity.name}</span>)}</div> : <p>No amenities linked to this {definition.amenitySubject}.</p>}</div>}
                    <MediaManager entityType={definition.mediaEntityType} entityId={Number(modal.record[definition.idField])} manager />
                    <div className="admin-crud-form-actions"><button type="button" className="admin-crud-cancel" onClick={closeModal}>Close</button><button type="button" className="admin-crud-add" onClick={() => void openEdit(modal.record)}>Edit {numbered ? singularLower : "details"}</button></div>
                </> : <form noValidate onSubmit={(event) => void saveRecord(event)}>
                    {notice && <div className="admin-crud-form-error" role="alert">{notice}</div>}
                    <div className="admin-crud-fields">{definition.fields.map((field) => <label key={field.key}><span>{fieldLabel(field)}{field.required && <span className="admin-crud-required"> *</span>}</span>{parentOptions[field.key]?.length ? <select required={field.required} value={formValues[field.key] ?? ""} onChange={(event) => { setFormValues((current) => ({ ...current, [field.key]: event.target.value })); if (definition.amenityParentField === field.key) { setSelectedAmenities([]); setAmenitiesLoaded(true); } }}><option value="">Select {fieldLabel(field).toLowerCase()}</option>{parentOptions[field.key].map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}</select> : field.type === "select" ? <select required={field.required} value={formValues[field.key] ?? ""} onChange={(event) => setFormValues((current) => ({ ...current, [field.key]: event.target.value }))}><option value="">Select {fieldLabel(field).toLowerCase()}</option>{(field.options ?? []).map((option) => <option value={option} key={option}>{option}</option>)}</select> : <input type={field.type} required={field.required} min={field.type === "number" ? field.min ?? 0 : undefined} max={field.type === "number" ? field.max : undefined} step={field.type === "number" ? "any" : undefined} value={formValues[field.key] ?? ""} onChange={(event) => { setFormValues((current) => ({ ...current, [field.key]: event.target.value })); if (definition.amenityParentField === field.key) { setSelectedAmenities([]); setAmenitiesLoaded(true); } }} />}</label>)}</div>
                    {definition.shouldShowAmenitiesForm(modal.mode) && <div className="admin-crud-amenities-form"><div className="admin-crud-amenities-heading"><h3>{definition.amenitiesLabel}</h3><span>Optional</span></div><p>Select amenities available in this {definition.amenitySubject}. Amenities are loaded from the associated hotel.</p>{availableAmenitiesLoading ? <LoadingIndicator label="Loading amenities…" /> : availableAmenities.length ? <div className="admin-crud-amenities-options">{availableAmenities.map((amenity) => <label className="admin-crud-amenity-option" key={amenity.amenity_id}><input type="checkbox" disabled={savingRecord} checked={selectedAmenities.includes(amenity.amenity_id)} onChange={() => setSelectedAmenities((current) => current.includes(amenity.amenity_id) ? current.filter((id) => id !== amenity.amenity_id) : [...current, amenity.amenity_id])} /><span>{amenity.name}</span></label>)}</div> : <p>No amenities are available for this hotel.</p>}</div>}
                    <div className="admin-crud-form-actions"><button type="button" className="admin-crud-cancel" disabled={savingRecord} onClick={closeModal}>Cancel</button><button type="submit" className="admin-crud-add" disabled={savingRecord || supportsAmenities && (availableAmenitiesLoading || linkedAmenitiesLoading)}>{savingRecord ? "Saving…" : supportsAmenities && (availableAmenitiesLoading || linkedAmenitiesLoading) ? "Loading amenities…" : modal.mode === "create" ? `Add ${singularLower}` : "Save changes"}</button></div>
                </form>}
        </BookingModal>}
    </div>;
}
