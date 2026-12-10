import type { MouseEvent, ReactNode } from "react";
import { Link } from "react-router-dom";

const PinIcon = () => <svg className="home-hero-pin" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
    <path fill="currentColor" d="M12 2a7 7 0 0 0-7 7c0 5.25 7 13 7 13s7-7.75 7-13a7 7 0 0 0-7-7Zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5Z" />
</svg>;

const PhotosIcon = () => <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
    <path fill="currentColor" d="M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm1 2v8.6l3.8-3.8a1 1 0 0 1 1.4 0l2.3 2.3 3.3-3.3a1 1 0 0 1 1.4 0l1.8 1.8V7H5Zm4 3a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Z" />
</svg>;

/** Smoothly scrolls to an in-page anchor (#id); falls back to the default jump when the target is missing. */
export const scrollToSection = (event: MouseEvent<HTMLAnchorElement>) => {
    const target = document.getElementById(event.currentTarget.hash.slice(1));
    if (!target) return;
    event.preventDefault();
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView?.({ behavior: reduce ? "auto" : "smooth", block: "start" });
};

export const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, "")}`;

type PhotoHeroProps = {
    title: string;
    photo?: string;
    onPhotoError?: () => void;
    description?: string | null;
    address?: string | null;
    actions?: ReactNode;
    onViewPhotos?: (event: MouseEvent<HTMLButtonElement>) => void;
    phone?: string | null;
    email?: string | null;
};

/** Full-width photo hero shared by /home, /hotels/:id and /restaurants/:id. */
export function PhotoHero({ title, photo, onPhotoError, description, address, actions, onViewPhotos, phone, email }: PhotoHeroProps) {
    return <>
        <section className="home-hero">
            {photo && <img className="home-hero-photo" src={photo} alt="" onError={onPhotoError} />}
            {onViewPhotos && <button type="button" className="home-hero-photos" onClick={onViewPhotos}><PhotosIcon />View photos</button>}
            <div className="home-hero-content">
                <h1>{title}</h1>
                {description && <p className="home-hero-description">{description}</p>}
                {address && <p className="home-hero-address"><PinIcon />{address}</p>}
                {actions && <div className="home-hero-actions">{actions}</div>}
            </div>
        </section>
        {(phone || email) && <p className="home-contact-strip">
            {phone && <a href={telHref(phone)}>{phone}</a>}
            {email && <a href={`mailto:${email}`}>{email}</a>}
        </p>}
    </>;
}

/** Quiet back link with an SVG chevron, used above the venue heroes. */
export function BackLink({ to, children }: { to: string; children: ReactNode }) {
    return <Link className="venue-back-link" to={to}>
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" d="m15 18-6-6 6-6" /></svg>
        {children}
    </Link>;
}
