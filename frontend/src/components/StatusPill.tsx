/** A booking or inventory status in the shared pill style; never wraps ("Available", "Cancelled"). */
export function StatusPill({ status }: { status: string }) {
    const tone = status.trim().toLowerCase().replace(/\s+/g, "-");
    return <span className={`reservation-status status-pill ${tone}`}>{status}</span>;
}
