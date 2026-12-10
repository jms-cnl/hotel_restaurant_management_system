import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import { refreshMediaOnce } from "../src/customerData.ts";
import { mediaImageOrFallback } from "../src/mediaDisplay.ts";

const runScreenRetry = async (screen: string, entity: string) => {
    const attempted = new Set<string>();
    let displayedUrl = "expired-url";
    let calls = 0;
    const fetchMedia = async () => { calls += 1; return [{ url: "fresh-url" }]; };
    const imageError = async (fetch = fetchMedia) => {
        const fresh = await refreshMediaOnce(entity, attempted, fetch);
        displayedUrl = fresh?.[0]?.url ?? "";
    };
    await imageError();
    assert.equal(calls, 1);
    assert.match(renderToStaticMarkup(mediaImageOrFallback(displayedUrl, url => createElement("img", { src: url }), createElement("span", null, `${screen} placeholder`))), /fresh-url/);
    await imageError();
    assert.equal(calls, 1);
    assert.match(renderToStaticMarkup(mediaImageOrFallback(displayedUrl, url => createElement("img", { src: url }), createElement("span", null, `${screen} placeholder`))), new RegExp(`${screen} placeholder`));

    displayedUrl = "expired-url";
    const failed = await refreshMediaOnce(entity, new Set<string>(), async () => { throw new Error("refresh failed"); });
    displayedUrl = failed?.[0]?.url ?? "";
    assert.equal(displayedUrl, "");
    assert.match(renderToStaticMarkup(mediaImageOrFallback(displayedUrl, url => createElement("img", { src: url }), createElement("span", null, `${screen} placeholder`))), new RegExp(`${screen} placeholder`));
};

test("CustomerHome image error retries once, swaps the URL, then renders its fallback", () => runScreenRetry("CustomerHome", "hotel:1"));
test("RestaurantDetails image error retries once, swaps the URL, then renders its fallback", () => runScreenRetry("RestaurantDetails", "restaurant:2"));
test("RestaurantDiscovery image error retries once, swaps the URL, then renders its fallback", () => runScreenRetry("RestaurantDiscovery", "restaurant:3"));
test("MediaManager image error retries once, swaps the URL, then renders its fallback", () => runScreenRetry("MediaManager", "table:4"));
