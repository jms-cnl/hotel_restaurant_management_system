import type { Request } from "express";
import { getRequestSupabase } from "../config/supabase.js";
import { notificationEmailTemplate } from "./email-templates.js";
import { appLink, lookupUserEmail, queueEmail, startEmailStep } from "./email-notification.service.js";
export type SupportMessageStatus = "open" | "resolved";
export type SupportMessageEvent =
    | { type: "submitted"; supportMessageId: number; actorId: string; newStatus: "open" }
    | { type: "status_changed"; supportMessageId: number; actorId: string; previousStatus: SupportMessageStatus; newStatus: SupportMessageStatus; message?: SupportMessageRow };
/** The updated row, when the service already holds it: saves the email observer a read. */
export type SupportMessageRow = { customer_id?: string | null; subject?: string | null; customer?: { email?: string | null } | Array<{ email?: string | null }> | null };
export interface SupportMessageObserver {
    update(event: SupportMessageEvent): void | Promise<void>;
}
export interface SupportMessageSubjectContract {
    attach(observer: SupportMessageObserver): void;
    detach(observer: SupportMessageObserver): void;
    notify(event: SupportMessageEvent): Promise<void>;
}
export class SupportMessageSubject implements SupportMessageSubjectContract {
    private readonly observers = new Set<SupportMessageObserver>();
    attach(observer: SupportMessageObserver) { this.observers.add(observer); }
    detach(observer: SupportMessageObserver) { this.observers.delete(observer); }
    async notify(event: SupportMessageEvent) {
        await Promise.all([...this.observers].map((observer) => observer.update(event)));
    }
}
export class SupportMessageHistoryObserver implements SupportMessageObserver {
    constructor(private readonly req: Request) {}
    async update(event: SupportMessageEvent) {
        const { error } = await getRequestSupabase(this.req).from("support_message_history").insert({
            support_message_id: event.supportMessageId,
            actor_user_id: event.actorId,
            event_type: event.type,
            previous_status: event.type === "submitted" ? null : event.previousStatus,
            new_status: event.newStatus,
        });
        if (error) throw new Error("Support message history persistence failed");
    }
}
export class AdminInboxNotificationObserver implements SupportMessageObserver {
    constructor(private readonly req: Request) {}
    async update(event: SupportMessageEvent) {
        if (event.type !== "status_changed") return;
        const { error } = await getRequestSupabase(this.req)
            .from("support_message_admin_notification")
            .update({ handled_at: event.newStatus === "resolved" ? new Date().toISOString() : null })
            .eq("support_message_id", event.supportMessageId);
        if (error) throw new Error("Admin inbox notification update failed");
    }
}
/** Emails the customer when their message is resolved. Runs in the background and never throws. */
export class SupportMessageEmailObserver implements SupportMessageObserver {
    constructor(private readonly req: Request) {}
    update(event: SupportMessageEvent) {
        if (event.type !== "status_changed" || event.newStatus !== "resolved") return;
        startEmailStep(async () => {
            const row = event.message ?? await this.readMessage(event.supportMessageId);
            if (!row) return;
            const customer = Array.isArray(row.customer) ? row.customer[0] : row.customer;
            const to = customer?.email?.trim() || (row.customer_id ? await lookupUserEmail(row.customer_id) : null);
            if (!to) return;
            const subject = (row.subject ?? "").trim().slice(0, 80);
            const message = subject ? `Your support message "${subject}" has been resolved.` : "Your support message has been resolved.";
            queueEmail({ to, ...notificationEmailTemplate({ title: "Support message resolved", message, link: appLink("/support") }) });
        });
    }
    private async readMessage(supportMessageId: number): Promise<SupportMessageRow | null> {
        const { data, error } = await getRequestSupabase(this.req).from("support_message").select("customer_id, subject")
            .eq("support_message_id", supportMessageId).maybeSingle();
        if (error) {
            console.error("[Email] recipient lookup failed", { code: error.code ?? "UNKNOWN" });
            return null;
        }
        return data;
    }
}
