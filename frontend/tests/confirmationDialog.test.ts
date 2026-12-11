import assert from "node:assert/strict";
import test from "node:test";
import { createElement, useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { rtl, vite } from "./helpers/dom.ts";

const { render, screen, within, waitFor, cleanup, fireEvent } = rtl;
const auth = await vite.ssrLoadModule("/src/auth.tsx");
const api = await vite.ssrLoadModule("/src/api.ts");
const { useConfirmation } = await vite.ssrLoadModule("/src/components/ConfirmationDialog.tsx");
const { Profile } = await vite.ssrLoadModule("/src/components/ProfilePage.tsx");
const { CustomerSupportForm } = await vite.ssrLoadModule("/src/components/CustomerSupportForm.tsx");
const { CustomerReservations } = await vite.ssrLoadModule("/src/components/CustomerReservations.tsx");
const { Reservations } = await vite.ssrLoadModule("/src/components/StaffReservationsPage.tsx");
const { MediaManager } = await vite.ssrLoadModule("/src/components/MediaManager.tsx");
const { AdminPropertySettingsPage } = await vite.ssrLoadModule("/src/components/AdminPropertySettingsPage.tsx");
const { AdminAmenitiesPage } = await vite.ssrLoadModule("/src/components/AdminAmenitiesPage.tsx");
const { AdminUsersPage } = await vite.ssrLoadModule("/src/components/AdminUsersPage.tsx");
const { ConfirmPromptHost } = await vite.ssrLoadModule("/src/components/ConfirmDialog.tsx");

const originalFetch = globalThis.fetch;
test.beforeEach(() => { api.setCsrfToken("token"); });
test.afterEach(() => { cleanup(); globalThis.fetch = originalFetch; api.clearCsrfToken(); document.body.style.overflow = ""; });
test.after(async () => { await vite.close(); });

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const person = (role_name: string) => ({ user_id: "u1", role_id: 1, first_name: "Ana", last_name: "Reyes", email: "ana@example.test", phone: "", role: { role_name } });
const session = (user: unknown) => ({ user, loading: false, error: "", sessionWarning: false, login: async () => {}, register: async () => {}, logout: async () => {}, updateProfile: async () => {} });
const withSession = (roleName: string, element: unknown) => createElement(MemoryRouter, null, createElement(auth.AuthContext.Provider, { value: session(person(roleName)) }, createElement(ConfirmPromptHost), element));

const expectConfirmation = async (title: string, body: string) => {
    const dialog = await screen.findByRole("dialog", { name: title }, { timeout: 3000 });
    assert.equal(dialog.getAttribute("aria-modal"), "true");
    assert.ok(within(dialog).getByText(body));
    assert.equal(screen.queryByRole("status", { name: body }), null);
    assert.ok(!screen.queryAllByRole("status").some((status) => status.textContent === body), "no success banner on the page");
    return dialog;
};
const closeWithDone = async (dialog: HTMLElement) => {
    fireEvent.click(within(dialog).getByRole("button", { name: "Done" }));
    await waitFor(() => assert.equal(screen.queryByRole("dialog"), null));
};

// The shared dialog.

function Harness({ link }: { link?: { label: string; to: string } }) {
    const confirmation = useConfirmation();
    const [shown, setShown] = useState(true);
    return createElement("main", null,
        createElement("h1", null, "Page heading"),
        createElement("button", { type: "button", onClick: () => confirmation.show({ title: "Message sent", body: "Support message sent successfully.", link }) }, "Send"),
        shown && createElement("button", { type: "button", onClick: () => { setShown(false); confirmation.show({ title: "Photos uploaded", body: "2 images uploaded" }); } }, "Send and remove"),
        confirmation.dialog);
}

test("H105 dialog: opens labelled by its title with the body text, a Done button and focus inside", async () => {
    render(createElement(MemoryRouter, null, createElement(Harness)));
    const trigger = screen.getByRole("button", { name: "Send" });
    trigger.focus();
    fireEvent.click(trigger);
    const dialog = await expectConfirmation("Message sent", "Support message sent successfully.");
    assert.ok(within(dialog).getByRole("heading", { name: "Message sent" }));
    assert.ok(dialog.contains(document.activeElement), "focus moves into the dialog");
    assert.equal(within(dialog).queryByRole("link"), null);
    assert.equal(document.body.style.overflow, "hidden", "page scroll is locked while open");
    await closeWithDone(dialog);
    assert.equal(document.activeElement, trigger, "focus returns to the trigger");
    assert.notEqual(document.body.style.overflow, "hidden", "scroll lock is released");
});

test("H105 dialog: Esc and the backdrop close it", async () => {
    render(createElement(MemoryRouter, null, createElement(Harness)));
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    fireEvent.keyDown(await screen.findByRole("dialog"), { key: "Escape" });
    await waitFor(() => assert.equal(screen.queryByRole("dialog"), null));
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(dialog.parentElement!);
    await waitFor(() => assert.equal(screen.queryByRole("dialog"), null));
});

test("H105 dialog: focus returns to the page heading when the trigger is gone", async () => {
    render(createElement(MemoryRouter, null, createElement(Harness)));
    const trigger = screen.getByRole("button", { name: "Send and remove" });
    trigger.focus();
    fireEvent.click(trigger);
    await closeWithDone(await screen.findByRole("dialog", { name: "Photos uploaded" }));
    assert.equal(screen.queryByRole("button", { name: "Send and remove" }), null);
    assert.equal(document.activeElement, screen.getByRole("heading", { name: "Page heading" }));
});

test("H105 dialog: an optional secondary link is shown and closes the dialog", async () => {
    render(createElement(MemoryRouter, null, createElement(Harness, { link: { label: "View my reservations", to: "/reservations" } })));
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    const link = within(await screen.findByRole("dialog")).getByRole("link", { name: "View my reservations" });
    assert.equal(link.getAttribute("href"), "/reservations");
    fireEvent.click(link);
    await waitFor(() => assert.equal(screen.queryByRole("dialog"), null));
});

// Customer flows.

test("H105 customer: sending a support message shows the Message sent dialog", async () => {
    globalThis.fetch = (async () => json({ support_message_id: 1 }, 201)) as typeof fetch;
    render(withSession("Customer", createElement(CustomerSupportForm)));
    fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "Late check-in" } });
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "We arrive at 11pm." } });
    const send = screen.getByRole("button", { name: "Send message" });
    send.focus();
    fireEvent.click(send);
    const dialog = await expectConfirmation("Message sent", "Support message sent successfully.");
    assert.equal(within(dialog).queryByRole("link"), null);
    await closeWithDone(dialog);
    assert.equal(document.activeElement, screen.getByRole("button", { name: "Send message" }));
});

const reservationsApi = () => {
    const stay = { reservation_id: 101, user_id: "u1", reservation_type: "HOTEL", room_id: 5, check_in_date: "2030-03-14", check_out_date: "2030-03-16", status: "Confirmed", payment_status: "paid", room: { room_id: 5, hotel_id: 8, room_number: "301", room_type: "Deluxe", capacity: 2, price_per_night: 4000, status: "Available", hotel: { hotel_id: 8, name: "Maison Valment", address: "12 Roxas Blvd", status: "Active" } } };
    globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        if (init.method === "DELETE") return json({ message: "ok" });
        if (url.includes("/reservations")) return json([stay]);
        return json([]);
    }) as typeof fetch;
};

test("H105 customer: cancelling a reservation shows the Reservation cancelled dialog", async () => {
    reservationsApi();
    render(withSession("Customer", createElement(CustomerReservations)));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    fireEvent.click(within(await screen.findByRole("alertdialog", { name: "Cancel this reservation?" })).getByRole("button", { name: "Cancel reservation" }));
    const dialog = await expectConfirmation("Reservation cancelled", "Reservation cancelled.");
    await closeWithDone(dialog);
});

test("H105 customer: saving the profile shows the Profile saved dialog", async () => {
    globalThis.fetch = (async () => json([])) as typeof fetch;
    render(withSession("Customer", createElement(Profile)));
    fireEvent.click(screen.getByRole("button", { name: "Edit profile" }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    const dialog = await expectConfirmation("Profile saved", "Profile updated");
    await closeWithDone(dialog);
});

test("H105 customer: changing the password shows the Password updated dialog with the server message", async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/auth/csrf")) return json({ csrf_token: "token" });
        if (url.includes("/auth/change-password")) return json({ message: "Password changed successfully" });
        return json([]);
    }) as typeof fetch;
    render(withSession("Customer", createElement(Profile)));
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "Old-passw0rd!" } });
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "N3w-Passw0rd!x" } });
    fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: "N3w-Passw0rd!x" } });
    fireEvent.click(screen.getByRole("button", { name: "Update password" }));
    const dialog = await expectConfirmation("Password updated", "Password changed successfully");
    await closeWithDone(dialog);
});

// Staff flows.

test("H105 staff: changing a reservation status shows a dialog instead of a banner", async () => {
    const reservation = { reservation_id: 101, user_id: "c1", reservation_type: "HOTEL", room_id: 5, check_in_date: "2030-03-14", check_out_date: "2030-03-16", status: "Pending", payment_status: "paid" };
    globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        if (init.method === "PATCH") return json({ ...reservation, status: "Confirmed" });
        if (url.includes("/reservations")) return json([reservation]);
        return json([]);
    }) as typeof fetch;
    render(withSession("Staff", createElement(Reservations)));
    fireEvent.change(await screen.findByLabelText("Change status for reservation 101"), { target: { value: "Confirmed" } });
    const dialog = await expectConfirmation("Reservation updated", "Status updated");
    await closeWithDone(dialog);
});

// Admin flows.

const hotel = { hotel_id: 8, name: "Maison Valment", address: "1 Main St", description: "", contact_number: "555", email: "", status: "Active" };

test("H105 admin: saving property settings shows the Settings saved dialog", async () => {
    globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        if (init.method === "PUT") return json(hotel);
        if (url.endsWith("/hotels")) return json([hotel]);
        return json([]);
    }) as typeof fetch;
    render(withSession("Admin", createElement(AdminPropertySettingsPage)));
    fireEvent.click(await screen.findByRole("button", { name: "Save changes" }));
    const dialog = await expectConfirmation("Settings saved", "Property settings saved.");
    await closeWithDone(dialog);
});

test("H105 admin: deleting an amenity shows the Amenity deleted dialog", async () => {
    globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        if (init.method === "DELETE") return json({ message: "ok" });
        if (url.includes("/amenities")) return json([{ amenity_id: 4, hotel_id: 8, name: "Pool", description: null }]);
        if (url.includes("/hotels")) return json([hotel]);
        return json([]);
    }) as typeof fetch;
    render(withSession("Admin", createElement(AdminAmenitiesPage)));
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    fireEvent.click(within(await screen.findByRole("alertdialog", { name: "Delete this amenity?" })).getByRole("button", { name: "Delete" }));
    const dialog = await expectConfirmation("Amenity deleted", "Amenity deleted.");
    await closeWithDone(dialog);
});

test("H105 admin: changing a user's role shows the Role updated dialog", async () => {
    const users = [{ user_id: "u2", first_name: "Ben", last_name: "Cruz", email: "ben@example.test", role: "Customer" }];
    globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        if (init.method === "PATCH") return json({ ok: true });
        // H120: the page looks one user up by email instead of listing everyone.
        if (url.includes("/admin/users/lookup")) return json(users[0]);
        if (url.includes("/admin/users/summary")) return json({ users: 1, staff: 0 });
        return json([]);
    }) as typeof fetch;
    render(withSession("Admin", createElement(AdminUsersPage)));
    fireEvent.change(await screen.findByLabelText("User email"), { target: { value: "ben@example.test" } });
    fireEvent.click(screen.getByRole("button", { name: "Find user" }));
    fireEvent.change(await screen.findByLabelText("Role for ben@example.test"), { target: { value: "Staff" } });
    const dialog = await expectConfirmation("Role updated", "Ben Cruz role updated.");
    await closeWithDone(dialog);
});

const image = (name: string) => new File(["x"], name, { type: "image/jpeg" });
const uploadInto = (files: File[]) => {
    const input = document.querySelector<HTMLInputElement>('.media-manager input[type="file"][multiple]')!;
    Object.defineProperty(input, "files", { value: files, configurable: true });
    fireEvent.change(input);
};

test("H105 media: an all-success upload shows the Photos uploaded dialog", async () => {
    globalThis.fetch = (async (_input: RequestInfo | URL, init: RequestInit = {}) => init.method === "POST" ? json({ media_id: 1 }, 201) : json([])) as typeof fetch;
    render(withSession("Admin", createElement(MediaManager, { entityType: "table", entityId: 22, manager: true })));
    uploadInto([image("a.jpg"), image("b.jpg")]);
    const dialog = await expectConfirmation("Photos uploaded", "2 images uploaded");
    await closeWithDone(dialog);
});

test("H105 media: a partial upload failure stays inline and opens no dialog", async () => {
    globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
        if (init.method === "POST") return init.body instanceof FormData && (init.body.get("file") as File).name === "b.jpg" ? json({ message: "storage unavailable" }, 500) : json({ media_id: 1 }, 201);
        return json([]);
    }) as typeof fetch;
    render(withSession("Admin", createElement(MediaManager, { entityType: "table", entityId: 22, manager: true })));
    uploadInto([image("a.jpg"), image("b.jpg")]);
    assert.ok(await screen.findByText(/Not uploaded/, undefined, { timeout: 3000 }));
    assert.ok(screen.getByText("1 image uploaded"));
    assert.equal(screen.queryByRole("dialog"), null);
});
