import { useEffect, useRef, useState } from "react";
import { apiDelete, apiGet, apiPatch, apiUpload } from "../api";
import { refreshMediaOnce } from "../customerData";
import { mediaImageOrFallback } from "../mediaDisplay";
import { MEDIA_ACCEPT, prepareMediaUploads, uploadMediaSequentially, type MediaUploadResult, type SkippedMedia } from "../mediaUploads";
import type { Media } from "../types";
import { useConfirmation } from "./ConfirmationDialog";
import { useLightbox } from "./ImageLightbox";
import { requestConfirm } from "./ConfirmDialog";

type MediaEntityType = "hotel" | "restaurant" | "room" | "table";
type UploadSummary = MediaUploadResult & { skipped: SkippedMedia[] };

export function MediaManager({ entityType, entityId, manager }: { entityType: MediaEntityType; entityId: number; manager: boolean }) {
    const [items, setItems] = useState<Media[]>([]);
    const [progress, setProgress] = useState("");
    const [dragging, setDragging] = useState(false);
    const [summary, setSummary] = useState<UploadSummary | null>(null);
    const uploadingRef = useRef(false);
    const fileInput = useRef<HTMLInputElement>(null);
    const [error, setError] = useState("");
    const confirmation = useConfirmation();
    const [failedMediaIds, setFailedMediaIds] = useState<Set<number>>(new Set());
    const attemptedMediaRefreshes = useRef(new Set<string>());
    const endpoint = `/media/${entityType}/${entityId}`;
    const endpointRef = useRef(endpoint);
    endpointRef.current = endpoint;
    const lightboxImages = items.filter((media) => !failedMediaIds.has(media.media_id) && media.url);
    const { triggerProps, lightbox } = useLightbox(lightboxImages.map((media) => ({ src: media.url, alt: `${media.image_type} media` })));

    const load = async () => {
        try {
            setItems(await apiGet<Media[]>(endpoint));
            setError("");
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : "Unable to load images");
        }
    };

    useEffect(() => {
        setError("");
        setSummary(null);
        setFailedMediaIds(new Set());
        attemptedMediaRefreshes.current.clear();
        void load();
    }, [entityType, entityId]);

    const refreshExpiredUrl = async (mediaId: number) => {
        const refreshed = await refreshMediaOnce(`${entityType}:${entityId}`, attemptedMediaRefreshes.current, () => apiGet<Media[]>(endpoint));
        if (refreshed) { setItems(refreshed); setFailedMediaIds(new Set()); setError(""); }
        else setFailedMediaIds(current => new Set(current).add(mediaId));
    };

    const uploadFiles = async (files: File[]) => {
        if (uploadingRef.current || !files.length) return;
        const { valid, skipped } = prepareMediaUploads(files);
        setError("");
        if (!valid.length) { setSummary({ uploaded: 0, failed: [], skipped }); return; }
        uploadingRef.current = true;
        setSummary(null);
        const target = endpoint;
        const result = await uploadMediaSequentially(valid, (file) => apiUpload(target, file), (current, total) => setProgress(`Uploading ${current} of ${total}…`));
        uploadingRef.current = false;
        setProgress("");
        if (endpointRef.current !== target) return;
        const imagesUploaded = `${result.uploaded} ${result.uploaded === 1 ? "image" : "images"} uploaded`;
        if (result.failed.length || skipped.length) setSummary({ ...result, skipped });
        else confirmation.show({ title: "Photos uploaded", body: imagesUploaded });
        await load();
    };

    const replace = async (mediaId: number, replacement: File | undefined) => {
        if (!replacement) return;
        try {
            await apiUpload(`/media/${mediaId}/file`, replacement, {}, "PUT");
            confirmation.show({ title: "Photo replaced", body: "Image replaced" });
            await load();
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : "Replace failed");
        }
    };

    const primary = async (mediaId: number) => {
        try {
            await apiPatch(`/media/${mediaId}/primary`, {});
            confirmation.show({ title: "Primary photo set", body: "Primary image updated" });
            await load();
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : "Primary image update failed");
        }
    };

    const reorder = async (media: Media, value: string) => {
        try {
            await apiPatch(`/media/${media.media_id}/order`, { display_order: Number(value) });
            confirmation.show({ title: "Photo order saved", body: "Image order updated" });
            await load();
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : "Order update failed");
        }
    };

    const remove = async (mediaId: number) => {
        if (!(await requestConfirm({ title: "Delete this image?", body: "It will be removed from the gallery.", confirmLabel: "Delete", cancelLabel: "Keep", tone: "danger" }))) return;
        try {
            await apiDelete(`/media/${mediaId}`);
            confirmation.show({ title: "Photo deleted", body: "Image deleted" });
            await load();
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : "Delete failed");
        }
    };

    return <div className="media-manager">
        {lightbox}
        <h3>Images</h3>
        {error && <div className="alert error">{error}</div>}
        {confirmation.dialog}
        {items.length ? <div className="media-grid">{items.map((media) => <div className="media-item" key={media.media_id}>
            {mediaImageOrFallback(failedMediaIds.has(media.media_id) ? "" : media.url, url => <img src={url} alt={`${media.image_type} media`} onError={() => void refreshExpiredUrl(media.media_id)} {...triggerProps(lightboxImages.indexOf(media))} />, <span role="img" aria-label="Image unavailable">Image unavailable</span>)}
            <div><strong>{media.is_primary ? "Primary image" : "Image"}</strong><span>Order: {media.display_order}</span></div>
            {manager && <div className="media-actions">
                <button type="button" onClick={() => void primary(media.media_id)} disabled={media.is_primary}>Set primary</button>
                <label>Replace<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => void replace(media.media_id, event.target.files?.[0])} /></label>
                <label>Order<input type="number" min="0" defaultValue={media.display_order} onBlur={(event) => void reorder(media, event.target.value)} /></label>
                <button type="button" onClick={() => void remove(media.media_id)}>Delete</button>
            </div>}
        </div>)}</div> : <p className="empty">No images available.</p>}
        {manager && <div className={`media-dropzone${dragging ? " is-dragging" : ""}`}
            onDragOver={(event) => { event.preventDefault(); if (!progress) setDragging(true); }}
            onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
            onDrop={(event) => { event.preventDefault(); setDragging(false); void uploadFiles(Array.from(event.dataTransfer.files)); }}>
            <button type="button" className="media-dropzone-button" aria-label="Upload images: drop files here or choose files" disabled={Boolean(progress)} onClick={() => fileInput.current?.click()}>
                <strong>{progress || "Drop images here or click to choose"}</strong>
                <span>JPG, PNG or WebP, up to 5 MB each. Files upload in name order; the first becomes primary if there is none.</span>
            </button>
            <input ref={fileInput} type="file" accept={MEDIA_ACCEPT} multiple hidden tabIndex={-1} onChange={(event) => { const files = Array.from(event.target.files ?? []); event.target.value = ""; void uploadFiles(files); }} />
        </div>}
        {summary && <div className="media-upload-summary" role="status">
            {summary.uploaded > 0 && <p className="media-upload-count">{summary.uploaded} {summary.uploaded === 1 ? "image" : "images"} uploaded</p>}
            {summary.failed.length > 0 && <div className="alert error">Not uploaded:<ul>{summary.failed.map((item) => <li key={item.name}>{item.name}: {item.message}</li>)}</ul></div>}
            {summary.skipped.length > 0 && <div className="alert error">Skipped:<ul>{summary.skipped.map((item) => <li key={item.name}>{item.name}: {item.reason}</li>)}</ul></div>}
        </div>}
    </div>;
}
