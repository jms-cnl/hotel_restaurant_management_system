import path from "node:path";
import { JSDOM } from "jsdom";
import { createServer } from "vite";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/", pretendToBeVisual: true });
const globals = globalThis as Record<string, unknown>;
for (const key of ["window", "document", "navigator", "HTMLElement", "HTMLImageElement", "Node", "Element", "KeyboardEvent", "MouseEvent", "Event", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame", "localStorage", "matchMedia"] as const) {
    if (key === "matchMedia") continue;
    Object.defineProperty(globals, key, { value: (dom.window as unknown as Record<string, unknown>)[key], configurable: true, writable: true });
}
const matchMedia = (query: string) => ({ matches: false, media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false });
Object.defineProperty(dom.window, "matchMedia", { value: matchMedia, configurable: true });
globals.matchMedia = matchMedia;
globals.IS_REACT_ACT_ENVIRONMENT = true;

export const vite = await createServer({ configFile: false, root: path.resolve(import.meta.dirname, "../.."), optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
export const rtl = await import("@testing-library/react");
