export const MAX_MEDIA_BYTES = 5 * 1024 * 1024;
export const MEDIA_ACCEPT = "image/jpeg,image/png,image/webp";
const ALLOWED_TYPES = new Set(MEDIA_ACCEPT.split(","));

export type SkippedMedia = { name: string; reason: string };
export type MediaUploadResult = { uploaded: number; failed: { name: string; message: string }[] };

export function prepareMediaUploads(files: Iterable<File>): { valid: File[]; skipped: SkippedMedia[] } {
    const valid: File[] = [];
    const skipped: SkippedMedia[] = [];
    for (const file of files) {
        if (!ALLOWED_TYPES.has(file.type)) skipped.push({ name: file.name, reason: "Only JPG, PNG or WebP images are allowed." });
        else if (file.size > MAX_MEDIA_BYTES) skipped.push({ name: file.name, reason: "Images must be 5 MB or smaller." });
        else valid.push(file);
    }
    valid.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));
    return { valid, skipped };
}

export async function uploadMediaSequentially(files: File[], upload: (file: File) => Promise<unknown>, onProgress?: (current: number, total: number) => void): Promise<MediaUploadResult> {
    const result: MediaUploadResult = { uploaded: 0, failed: [] };
    for (const [index, file] of files.entries()) {
        onProgress?.(index + 1, files.length);
        try {
            await upload(file);
            result.uploaded += 1;
        } catch (caught) {
            result.failed.push({ name: file.name, message: caught instanceof Error ? caught.message : "Upload failed" });
        }
    }
    return result;
}
