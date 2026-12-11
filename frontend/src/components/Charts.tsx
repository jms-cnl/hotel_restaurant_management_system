import type { ReactNode } from "react";

/** Hand-written SVG charts shared by the Staff and Admin dashboards. Each SVG is one labelled image; ChartPanel keeps the numbers in a visually hidden table. */

export const shortDate = (date: string) => new Intl.DateTimeFormat("en-PH", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

/** Which day indexes get an x-axis label: at most `max`, evenly spaced, always the last day. */
export const axisLabelIndexes = (count: number, max = 8) => {
    const step = Math.max(1, Math.ceil(count / max));
    return Array.from({ length: count }, (_, index) => index).filter((index) => (count - 1 - index) % step === 0);
};

const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-");

/** Accessible chart frame: title, one summary line, the chart (or an empty note) and a visually hidden data table. */
export function ChartPanel({ title, summary, table, empty, children }: { title: string; summary: ReactNode; table?: ReactNode; empty?: string; children?: ReactNode }) {
    const id = `chart-${slug(title)}`;
    return <section className="staff-dashboard-panel chart-panel" aria-labelledby={id}>
        <h2 id={id}>{title}</h2>
        <p className="chart-summary">{summary}</p>
        {empty ? <p className="dashboard-empty">{empty}</p> : <>{children}{table && <div className="visually-hidden">{table}</div>}</>}
    </section>;
}

export type TableRow = { key: string; head: ReactNode; cells: ReactNode[]; date?: string };

/** The hidden fallback table: an optional header row, then one row per day or category. */
export function DataTable({ label, columns, rows }: { label: string; columns?: string[]; rows: TableRow[] }) {
    return <table aria-label={label}>
        {columns && <thead><tr>{columns.map((column) => <th key={column}>{column}</th>)}</tr></thead>}
        <tbody>{rows.map((row) => <tr key={row.key}><th scope="row" data-date={row.date}>{row.head}</th>{row.cells.map((cell, index) => <td key={index}>{cell}</td>)}</tr>)}</tbody>
    </table>;
}

export type ChartSeries = { label: string; className: string };
type Frame = { width: number; height: number; left: number; top: number; bottom: number };
const frame: Frame = { width: 560, height: 200, left: 28, top: 10, bottom: 24 };

const ticksFor = (max: number) => max <= 4 ? Array.from({ length: max + 1 }, (_, index) => index) : [0, Math.round(max / 2), max];

function Grid({ ticks, y, format = String, left = frame.left }: { ticks: number[]; y: (value: number) => number; format?: (value: number) => string; left?: number }) {
    return <>{ticks.map((tick) => <g key={tick} className="chart-grid"><line x1={left} x2={frame.width} y1={y(tick)} y2={y(tick)} /><text x={left - 6} y={y(tick) + 4} textAnchor="end">{format(tick)}</text></g>)}</>;
}

function Legend({ series }: { series: ChartSeries[] }) {
    return series.length > 1 ? <div className="chart-legend" aria-hidden="true">{series.map((item) => <span key={item.label}><i className={`chart-key ${item.className}`} />{item.label}</span>)}</div> : null;
}

/** Grouped (or stacked) bars per day; one value per series for each day. */
export function PerDayBars({ label, days, series, stacked = false, lastLabel, className = "" }: { label: string; days: Array<{ date: string; values: number[] }>; series: ChartSeries[]; stacked?: boolean; lastLabel?: string; className?: string }) {
    const { width, height, left, top, bottom } = frame;
    const max = Math.max(1, ...days.map((day) => stacked ? day.values.reduce((sum, value) => sum + value, 0) : Math.max(...day.values)));
    const slot = (width - left) / Math.max(1, days.length);
    const bar = stacked ? Math.max(2, Math.min(24, slot - 6)) : Math.max(2, Math.min(12, (slot - 6) / series.length));
    const y = (value: number) => top + (height - top - bottom) * (1 - value / max);
    const labelled = new Set(axisLabelIndexes(days.length));
    return <>
        <Legend series={series} />
        <svg className={`dashboard-chart ${className}`} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} preserveAspectRatio="xMidYMid meet">
            <Grid ticks={ticksFor(max)} y={y} />
            {days.map((day, index) => {
                const x = left + index * slot + slot / 2;
                const start = stacked ? x - bar / 2 : x - (series.length * bar + (series.length - 1) * 2) / 2;
                let base = 0;
                return <g key={day.date} className="chart-day">
                    <title>{`${shortDate(day.date)}: ${day.values.map((value, item) => `${value} ${series[item].label.toLowerCase()}`).join(", ")}`}</title>
                    <rect className="chart-hit" x={x - slot / 2} y={top} width={slot} height={height - top - bottom} />
                    {day.values.map((value, item) => {
                        if (value <= 0) return null;
                        const from = stacked ? base : 0; base += value;
                        return <rect key={item} className={`chart-bar ${series[item].className}`} x={stacked ? start : start + item * (bar + 2)} y={y(from + value)} width={bar} height={y(from) - y(from + value)} rx={Math.min(4, bar / 2)} />;
                    })}
                    {labelled.has(index) && <text className="chart-axis-label" x={x} y={height - 6} textAnchor="middle">{index === days.length - 1 && lastLabel ? lastLabel : shortDate(day.date)}</text>}
                </g>;
            })}
        </svg>
    </>;
}

/** One per-day series as a line over a soft area. `max` fixes the scale (e.g. total rooms). */
export function PerDayArea({ label, days, max, format = String, className = "is-hotel" }: { label: string; days: Array<{ date: string; value: number }>; max?: number; format?: (value: number) => string; className?: string }) {
    const { width, height, top, bottom } = frame; const left = 48;
    const ceiling = Math.max(1, max ?? 0, ...days.map((day) => day.value));
    const slot = (width - left) / Math.max(1, days.length);
    const x = (index: number) => left + index * slot + slot / 2;
    const y = (value: number) => top + (height - top - bottom) * (1 - value / ceiling);
    const points = days.map((day, index) => `${x(index).toFixed(1)},${y(day.value).toFixed(1)}`);
    const labelled = new Set(axisLabelIndexes(days.length));
    return <svg className={`dashboard-chart area-chart ${className}`} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} preserveAspectRatio="xMidYMid meet">
        <Grid ticks={ticksFor(ceiling)} y={y} format={format} left={left} />
        {days.length > 0 && <path className="chart-area" d={`M${x(0).toFixed(1)},${y(0)} L${points.join(" L")} L${x(days.length - 1).toFixed(1)},${y(0)} Z`} />}
        {days.length > 0 && <polyline className="chart-line" points={points.join(" ")} />}
        {days.map((day, index) => <g key={day.date} className="chart-day">
            <title>{`${shortDate(day.date)}: ${format(day.value)}`}</title>
            <rect className="chart-hit" x={x(index) - slot / 2} y={top} width={slot} height={height - top - bottom} />
            {labelled.has(index) && <text className="chart-axis-label" x={x(index)} y={height - 6} textAnchor="middle">{shortDate(day.date)}</text>}
        </g>)}
    </svg>;
}

/** Horizontal bars, one row per category, with count and share. */
export function BreakdownBars({ label, items }: { label: string; items: Array<{ label: string; count: number; className: string }> }) {
    const total = items.reduce((sum, item) => sum + item.count, 0);
    const max = Math.max(1, ...items.map((item) => item.count));
    const width = 360; const row = 30; const labelWidth = 92; const valueWidth = 64;
    return <svg className="dashboard-chart status-chart" viewBox={`0 0 ${width} ${items.length * row}`} role="img" aria-label={label}>
        {items.map((item, index) => {
            const percent = total ? Math.round((item.count / total) * 100) : 0;
            return <g key={item.label}>
                <title>{`${item.label}: ${item.count} (${percent}%)`}</title>
                <text className="chart-label" x={0} y={index * row + 19}>{item.label}</text>
                <rect className="chart-track" x={labelWidth} y={index * row + 9} width={width - labelWidth - valueWidth} height={12} rx={4} />
                {item.count > 0 && <rect className={`chart-bar ${item.className}`} x={labelWidth} y={index * row + 9} width={Math.max(4, ((width - labelWidth - valueWidth) * item.count) / max)} height={12} rx={4} />}
                <text className="chart-value" x={width} y={index * row + 19} textAnchor="end">{item.count} · {percent}%</text>
            </g>;
        })}
    </svg>;
}

/** A ring gauge for a 0–1 rate, the percentage in the middle. */
export function RateRing({ label, rate }: { label: string; rate: number }) {
    const percent = Math.round(Math.min(1, Math.max(0, rate)) * 100);
    const radius = 42; const length = 2 * Math.PI * radius;
    return <svg className="dashboard-chart ring-chart" viewBox="0 0 120 120" role="img" aria-label={label}>
        <circle className="chart-ring-track" cx={60} cy={60} r={radius} />
        {percent > 0 && <circle className="chart-ring-value" cx={60} cy={60} r={radius} strokeDasharray={`${(length * percent) / 100} ${length}`} transform="rotate(-90 60 60)" />}
        <text className="chart-big-value" x={60} y={68} textAnchor="middle">{percent}%</text>
    </svg>;
}
