/** Previous / Next with "Page X of Y"; hidden when everything fits on one page. */
export function Pager({ page, pageCount, onChange, label = "Pages" }: { page: number; pageCount: number; onChange: (page: number) => void; label?: string }) {
    if (pageCount <= 1) return null;
    return <nav className="list-pager" aria-label={label}>
        <button type="button" disabled={page <= 1} onClick={() => onChange(page - 1)}>Previous</button>
        <span aria-live="polite">Page {page} of {pageCount}</span>
        <button type="button" disabled={page >= pageCount} onClick={() => onChange(page + 1)}>Next</button>
    </nav>;
}
