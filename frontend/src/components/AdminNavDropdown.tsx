import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { NavLink, useLocation } from "react-router-dom";

export type AdminNavDropdownItem = { label: string; path: string };

const matchesPath = (pathname: string, path: string) => pathname === path || pathname.startsWith(`${path}/`);

export function AdminNavDropdown({ label, items }: { label: string; items: readonly AdminNavDropdownItem[] }) {
    const [open, setOpen] = useState(false);
    const { pathname } = useLocation();
    const menuId = useId();
    const wrapperRef = useRef<HTMLDivElement>(null);
    const buttonRef = useRef<HTMLButtonElement>(null);
    const itemRefs = useRef<(HTMLAnchorElement | null)[]>([]);
    const pendingFocus = useRef<number | null>(null);
    const active = items.some(item => matchesPath(pathname, item.path));

    useEffect(() => { setOpen(false); }, [pathname]);

    useEffect(() => {
        if (!open) return;
        if (pendingFocus.current !== null) { itemRefs.current[pendingFocus.current]?.focus(); pendingFocus.current = null; }
        const onPointerDown = (event: Event) => { if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false); };
        document.addEventListener("mousedown", onPointerDown);
        return () => document.removeEventListener("mousedown", onPointerDown);
    }, [open]);

    const openAt = (index: number) => {
        pendingFocus.current = index;
        if (open) { itemRefs.current[index]?.focus(); pendingFocus.current = null; }
        else setOpen(true);
    };
    const close = (returnFocus: boolean) => { setOpen(false); if (returnFocus) buttonRef.current?.focus(); };

    const onButtonKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
        if (event.key === "Enter" || event.key === " " || event.key === "ArrowDown") { event.preventDefault(); openAt(0); }
        else if (event.key === "ArrowUp") { event.preventDefault(); openAt(items.length - 1); }
        else if (event.key === "Escape" && open) { event.preventDefault(); close(true); }
    };

    const onMenuKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
        const current = itemRefs.current.findIndex(item => item === document.activeElement);
        const move = (index: number) => { event.preventDefault(); itemRefs.current[(index + items.length) % items.length]?.focus(); };
        if (event.key === "ArrowDown") move(current + 1);
        else if (event.key === "ArrowUp") move(current - 1);
        else if (event.key === "Home") move(0);
        else if (event.key === "End") move(items.length - 1);
        else if (event.key === "Escape") { event.preventDefault(); close(true); }
        else if (event.key === "Tab") setOpen(false);
    };

    return <div className={`admin-nav-dropdown${open ? " is-open" : ""}`} ref={wrapperRef}>
        <button type="button" ref={buttonRef} className={`admin-nav-dropdown-toggle${active ? " active" : ""}`} aria-haspopup="menu" aria-expanded={open} aria-controls={menuId} onClick={() => setOpen(current => !current)} onKeyDown={onButtonKeyDown}>
            {label}<svg aria-hidden="true" focusable="false" width="10" height="10" viewBox="0 0 10 10"><path d="M1.5 3.5 5 7l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
        <ul className="admin-nav-dropdown-menu" id={menuId} role="menu" aria-label={label} hidden={!open} onKeyDown={onMenuKeyDown}>
            {items.map((item, index) => <li role="none" key={item.path}>
                <NavLink role="menuitem" tabIndex={-1} to={item.path} ref={element => { itemRefs.current[index] = element; }} onClick={() => setOpen(false)}>{item.label}</NavLink>
            </li>)}
        </ul>
    </div>;
}
