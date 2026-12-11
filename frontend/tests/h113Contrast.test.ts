import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

const src = path.resolve(import.meta.dirname, "../src");
const read = (name: string) => readFileSync(path.join(src, name), "utf8");
const dark = read("customer-theme.css");
const light = read("light-customer.css");
const tokens = Object.fromEntries([...read("light-shared.css").matchAll(/(--light-[a-z0-9-]+):\s*(#[0-9a-f]{6})/gi)].map((match) => [match[1], match[2]]));

/** The declarations of the rule whose selector list contains `selector`. */
const rule = (css: string, selector: string) => {
    const at = css.indexOf(selector);
    assert.ok(at >= 0, `missing rule ${selector}`);
    const open = css.indexOf("{", at);
    return css.slice(open + 1, css.indexOf("}", open));
};
const value = (body: string, property: "color" | "background") => {
    const match = property === "color" ? body.match(/(?:^|;)\s*color:\s*([^;]+)/) : body.match(/background(?:-color)?:\s*([^;]+)/);
    assert.ok(match, `no ${property} in ${body}`);
    const raw = match[1].trim();
    const resolved = raw.startsWith("var(") ? tokens[raw.slice(4, -1)] : raw;
    assert.match(resolved ?? "", /^#[0-9a-f]{6}$/i, `${raw} is a 6-digit colour`);
    return resolved;
};
const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255).map((channel) => channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

const pairs = [
    ".availability-day.is-available",
    ".availability-day.is-booked,",
    ".availability-day.is-unavailable",
    ".availability-day.is-check-in",
    ".availability-day.is-in-range",
    ".down-payment-notice {",
    ".senior-pwd-badge {",
];

test("H113 dark theme: text on every new coloured background reaches 4.5:1", () => {
    for (const selector of pairs) {
        const body = rule(dark, `\n${selector}`);
        const background = value(body, "background");
        const text = selector.startsWith(".down-payment-notice") ? value(rule(dark, ".down-payment-notice p {"), "color") : value(body, "color");
        assert.ok(contrast(text, background) >= 4.5, `${selector}: ${text} on ${background} is ${contrast(text, background).toFixed(2)}:1`);
    }
});

test("H113 light theme: the same states use --light-* tokens under html[data-theme=light] and reach 4.5:1", () => {
    for (const selector of pairs) {
        const body = rule(light, `html[data-theme="light"] ${selector}`);
        assert.doesNotMatch(body, /#[0-9a-f]{3,8}\b/i, `${selector} uses tokens, not raw colours`);
        const background = value(body, "background");
        const text = selector.startsWith(".down-payment-notice") ? value(rule(light, 'html[data-theme="light"] .down-payment-notice p {'), "color") : value(body, "color");
        assert.ok(contrast(text, background) >= 4.5, `${selector}: ${text} on ${background} is ${contrast(text, background).toFixed(2)}:1`);
    }
});

test("H113 light colours live only in light-*.css and every H113 light rule is scoped to the light theme", () => {
    const h113Light = light.slice(light.indexOf("/* H113:"));
    for (const line of h113Light.split("\n").filter((entry) => entry.includes("{"))) assert.match(line, /^html\[data-theme="light"\] /, line);
    const h113Dark = dark.slice(dark.indexOf("/* H113:"), dark.indexOf("@media (max-width: 480px) {\n  .availability-calendar"));
    assert.doesNotMatch(h113Dark, /data-theme|--light-/);
});
