import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";

export type LightboxImage = { src: string; alt: string };

const FOCUSABLE = "button:not([disabled]), [href], [tabindex]:not([tabindex='-1'])";

export function ImageLightbox({ images, index, onIndexChange, onClose }: { images: LightboxImage[]; index: number; onIndexChange: (index: number) => void; onClose: () => void }) {
    const dialogRef = useRef<HTMLDivElement>(null);
    const closeRef = useRef<HTMLButtonElement>(null);
    const image = images[index];
    const several = images.length > 1;
    const show = (next: number) => onIndexChange((next + images.length) % images.length);

    useEffect(() => { closeRef.current?.focus(); }, []);

    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        if (event.key === "Escape") { event.preventDefault(); onClose(); return; }
        if (several && event.key === "ArrowRight") { event.preventDefault(); show(index + 1); return; }
        if (several && event.key === "ArrowLeft") { event.preventDefault(); show(index - 1); return; }
        if (event.key !== "Tab" || !dialogRef.current) return;
        const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement;
        if (event.shiftKey && (active === first || !dialogRef.current.contains(active))) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && (active === last || !dialogRef.current.contains(active))) { event.preventDefault(); first.focus(); }
    };

    const onBackdrop = (event: MouseEvent<HTMLDivElement>) => { if (event.target === event.currentTarget) onClose(); };

    if (!image) return null;
    return createPortal(<div className="lightbox-overlay" data-testid="lightbox-backdrop" onClick={onBackdrop}>
        <div className="lightbox-dialog" role="dialog" aria-modal="true" aria-label={`Image viewer: ${image.alt}`} ref={dialogRef} onKeyDown={onKeyDown}>
            <button type="button" className="lightbox-close" ref={closeRef} aria-label="Close image viewer" onClick={onClose}>×</button>
            <img className="lightbox-image" src={image.src} alt={image.alt} />
            {several && <>
                <button type="button" className="lightbox-nav lightbox-prev" aria-label="Previous image" onClick={() => show(index - 1)}>‹</button>
                <button type="button" className="lightbox-nav lightbox-next" aria-label="Next image" onClick={() => show(index + 1)}>›</button>
                <p className="lightbox-count" aria-live="polite">{index + 1} of {images.length}</p>
            </>}
        </div>
    </div>, document.body);
}

type TriggerProps = { role: "button"; tabIndex: 0; "aria-haspopup": "dialog"; "aria-label": string; onClick: (event: MouseEvent<HTMLElement>) => void; onKeyDown: (event: KeyboardEvent<HTMLElement>) => void };

export function useLightbox(images: LightboxImage[]): { triggerProps: (index: number) => TriggerProps; lightbox: ReactNode } {
    const [index, setIndex] = useState<number | null>(null);
    const returnFocus = useRef<HTMLElement | null>(null);
    const open = (next: number, trigger: HTMLElement) => { returnFocus.current = trigger; setIndex(next); };
    const close = () => { setIndex(null); returnFocus.current?.focus(); };
    const triggerProps = (next: number): TriggerProps => ({
        role: "button",
        tabIndex: 0,
        "aria-haspopup": "dialog",
        "aria-label": `View ${images[next]?.alt ?? "image"} full size`,
        onClick: (event) => open(next, event.currentTarget),
        onKeyDown: (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); open(next, event.currentTarget); } },
    });
    const lightbox = index !== null && images[index] ? <ImageLightbox images={images} index={index} onIndexChange={setIndex} onClose={close} /> : null;
    return { triggerProps, lightbox };
}
