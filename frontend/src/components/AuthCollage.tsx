import casaSilang from "../assets/auth-collage/casa-silang.webp";
import deluxe from "../assets/auth-collage/deluxe.webp";
import hotel1 from "../assets/auth-collage/hotel-1.webp";
import hotel2 from "../assets/auth-collage/hotel-2.webp";
import hotel3 from "../assets/auth-collage/hotel-3.webp";
import lobbyCafe from "../assets/auth-collage/lobby-cafe.webp";
import sakuraTable from "../assets/auth-collage/sakura-table.webp";
import standard from "../assets/auth-collage/standard.webp";
import suite from "../assets/auth-collage/suite.webp";
import trattoriaValment from "../assets/auth-collage/trattoria-valment.webp";

type CollageTile =
    | { kind: "photo"; src: string; rows: number }
    | { kind: "stat"; value: string; text: string; tone: "gold" | "navy"; rows: number };

/* Three columns of 10 grid rows each; every column's row spans add up to 10 so the masonry stays flush. */
const tiles: CollageTile[] = [
    { kind: "photo", src: hotel1, rows: 3 },
    { kind: "stat", value: "4", text: "restaurants on property", tone: "gold", rows: 2 },
    { kind: "photo", src: casaSilang, rows: 3 },
    { kind: "photo", src: lobbyCafe, rows: 2 },
    { kind: "photo", src: suite, rows: 2 },
    { kind: "photo", src: hotel2, rows: 3 },
    { kind: "photo", src: sakuraTable, rows: 2 },
    { kind: "photo", src: trattoriaValment, rows: 3 },
    { kind: "photo", src: deluxe, rows: 3 },
    { kind: "photo", src: hotel3, rows: 3 },
    { kind: "stat", value: "6", text: "rooms: Standard, Deluxe & Suite", tone: "navy", rows: 2 },
    { kind: "photo", src: standard, rows: 2 },
];

export function AuthCollage() {
    return <div className="auth-collage" aria-hidden="true">
        {tiles.map((tile, index) => tile.kind === "photo"
            ? <div className={`auth-collage-tile span-${tile.rows}`} key={index}><img src={tile.src} alt="" decoding="async" /></div>
            : <div className={`auth-collage-tile span-${tile.rows} auth-collage-stat ${tile.tone}`} key={index}><strong>{tile.value}</strong><span>{tile.text}</span></div>)}
    </div>;
}
