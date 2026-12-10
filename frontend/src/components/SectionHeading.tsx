export function SectionHeading({ id, title, count }: { id: string; title: string; count: string }) {
    return <div className="section-heading"><h2 id={id}>{title}</h2>{count && <span>{count}</span>}</div>;
}
