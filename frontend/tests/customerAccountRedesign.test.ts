import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { rtl, vite } from "./helpers/dom.ts";

const { render, screen, waitFor, cleanup, fireEvent, within } = rtl;
const auth = await vite.ssrLoadModule("/src/auth.tsx");
const api = await vite.ssrLoadModule("/src/api.ts");
const { Profile } = await vite.ssrLoadModule("/src/components/ProfilePage.tsx");
const { CustomerSupportForm } = await vite.ssrLoadModule("/src/components/CustomerSupportForm.tsx");
const { AdminSupportInbox } = await vite.ssrLoadModule("/src/components/AdminSupportInbox.tsx");
const { createAdminSupportInboxModel } = await vite.ssrLoadModule("/src/adminSupportInbox.ts");

const originalFetch = globalThis.fetch;
test.afterEach(() => { cleanup(); globalThis.fetch = originalFetch; api.clearCsrfToken(); });
test.after(async () => { await vite.close(); });

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const person = (role_name: string) => ({ user_id: "u1", role_id: 1, first_name: "Ana", last_name: "Reyes", email: "ana@example.test", phone: "", role: { role_name } });
const session = (user: unknown) => ({ user, loading: false, error: "", sessionWarning: false, login: async () => {}, register: async () => {}, logout: async () => {}, updateProfile: async () => {} });
const reservation = (reservation_id: number, status: string, date: string) => ({ reservation_id, user_id: "u1", reservation_type: "HOTEL", check_in_date: date, check_out_date: date, status });

const renderProfile = (roleName: string, { fail = false } = {}) => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (fail) return json({ message: "down" }, 500);
        if (url.includes("/combined-bookings")) return json([]);
        if (url.includes("/reservations")) return json([reservation(1, "Confirmed", "2030-01-10"), reservation(2, "Completed", "2025-01-10"), reservation(3, "Cancelled", "2030-02-10")]);
        return json([]);
    }) as typeof fetch;
    render(createElement(MemoryRouter, null, createElement(auth.AuthContext.Provider, { value: session(person(roleName)) }, createElement(Profile))));
};
const overview = () => screen.getByRole("heading", { level: 1, name: "Ana Reyes" }).closest("section")!;

test("H103c: customer profile shows initials, name, email and one booking summary line", async () => {
    renderProfile("Customer");
    const top = overview();
    assert.ok(within(top).getByText("AR"));
    assert.ok(within(top).getByText("ana@example.test"));
    assert.equal(within(top).queryByText(/Customer/), null, "no role badge for customers");
    assert.ok(await screen.findByText("1 upcoming, 1 completed, 3 in total"));
    assert.equal(screen.queryByText("Total Bookings"), null);
    assert.equal(screen.queryByText("Hotel Bookings"), null);
    assert.ok(screen.getByRole("button", { name: "Profile info" }));
    assert.ok(screen.getByRole("button", { name: "Change password" }));
    assert.ok(screen.getByRole("heading", { level: 2, name: "Profile information" }));
});

test("H103c: customer profile summary says plainly when counts are unavailable", async () => {
    renderProfile("Customer", { fail: true });
    assert.ok(await screen.findByText("Booking counts are unavailable right now."));
});

test("H103c: profile edit form still opens with sentence-case labels", async () => {
    renderProfile("Customer");
    fireEvent.click(screen.getByRole("button", { name: "Edit profile" }));
    assert.ok(screen.getByRole("button", { name: "Save changes" }));
    assert.ok(screen.getByRole("textbox", { name: "Phone number" }));
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    assert.ok(await screen.findByRole("heading", { level: 2, name: "Change password" }));
});

for (const roleName of ["Staff", "Admin"]) {
    test(`H103c: ${roleName} profile shows initials, name, email and a quiet role line`, async () => {
        renderProfile(roleName);
        const top = overview();
        assert.ok(within(top).getByText("AR"));
        assert.ok(within(top).getByText("ana@example.test"));
        assert.ok(within(top).getByText(`${roleName} account`));
        assert.doesNotMatch(top.textContent ?? "", new RegExp(roleName.toUpperCase()));
        assert.ok(screen.getByRole("button", { name: "Profile info" }));
        assert.equal(screen.queryByText(/in total/), null);
    });
}

test("H103c: support page has a plain heading, what-happens-next copy and still submits", async () => {
    const posts: Array<{ url: string; body: string }> = [];
    api.setCsrfToken("token");
    globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
        if (init.method === "POST") posts.push({ url: String(input), body: String(init.body) });
        return json({ support_message_id: 1 }, 201);
    }) as typeof fetch;
    render(createElement(CustomerSupportForm));
    assert.ok(screen.getByRole("heading", { level: 1, name: "Contact support" }));
    assert.doesNotMatch(document.body.textContent ?? "", /HERE TO HELP/);
    assert.ok(screen.getByText(/admin team.*support inbox/i));
    fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "Late check-in" } });
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "We arrive at 11pm." } });
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    const sent = await screen.findByRole("dialog", { name: "Message sent" });
    assert.ok(within(sent).getByText("Support message sent successfully."));
    assert.equal(posts.length, 1);
    assert.match(posts[0].url, /\/support-messages$/);
    assert.deepEqual(JSON.parse(posts[0].body), { subject: "Late check-in", message: "We arrive at 11pm." });
});

test("H103c: admin support inbox uses a sentence-case heading without the all-caps eyebrow", async () => {
    const inbox = createAdminSupportInboxModel("Admin", async () => []);
    await inbox.load();
    render(createElement(AdminSupportInbox, { model: inbox }));
    await waitFor(() => assert.ok(screen.getByRole("heading", { level: 1, name: "Support inbox" })));
    assert.doesNotMatch(document.body.textContent ?? "", /CUSTOMER CARE/);
    assert.ok(screen.getByRole("combobox", { name: "Filter by status" }));
});
