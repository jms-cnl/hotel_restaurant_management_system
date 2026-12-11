import { supabase } from "../config/supabase.js";
import { ConsoleEmailSender, NoopEmailSender, createEmailSender, redactRecipient, type EmailMessage, type EmailSender } from "./email-sender.js";

/**
 * Fire-and-forget email delivery. Production hosting may block outbound SMTP, so a send is started and never awaited by a
 * request; failures are logged with a safe code and a redacted recipient and never reach the caller.
 */
let sender: EmailSender | undefined;
const pending = new Set<Promise<void>>();

const getSender = (): EmailSender => {
    if (sender) return sender;
    try {
        sender = createEmailSender();
    } catch (error) {
        console.error("[Email] disabled:", error instanceof Error ? error.message : "invalid email configuration");
        sender = new ConsoleEmailSender();
    }
    return sender;
};

const errorCode = (error: unknown) => {
    const { code, statusCode } = (error && typeof error === "object" ? error : {}) as { code?: unknown; statusCode?: unknown };
    return typeof code === "string" || typeof code === "number" ? String(code) : typeof statusCode === "number" ? String(statusCode) : "UNKNOWN";
};

const track = (work: Promise<void>) => {
    const tracked = work.finally(() => { pending.delete(tracked); });
    pending.add(tracked);
};

/** Starts sending without waiting; never throws or rejects. */
export const queueEmail = (message: EmailMessage) => {
    track(Promise.resolve().then(() => getSender().send(message)).then(() => undefined, (error: unknown) => {
        console.error("[Email] send failed", { subject: message.subject, to: redactRecipient(message.to), code: errorCode(error) });
    }));
};

/**
 * Starts a background email step (e.g. a recipient lookup followed by queueEmail); never throws or rejects.
 * With EMAIL_PROVIDER=noop nothing would be sent, so the step (and its database lookup) is skipped.
 */
export const startEmailStep = (step: () => Promise<void>) => {
    if (getSender() instanceof NoopEmailSender) return;
    track(Promise.resolve().then(step).catch((error: unknown) => {
        console.error("[Email] step failed", { code: errorCode(error) });
    }));
};

/** Waits for every started step and send, including sends queued by those steps (tests). */
export const flushEmailDeliveries = async (): Promise<void> => {
    while (pending.size) await Promise.all([...pending]);
};

/** Replaces the sender (tests); undefined goes back to lazily creating one from the environment. */
export const setEmailSenderForTests = (value: EmailSender | undefined) => { sender = value; };

/** The user's email from public."user", trimmed; null when missing or on any error (logged with the code only). */
export const lookupUserEmail = async (userId: string): Promise<string | null> => {
    try {
        const { data, error } = await supabase.from("user").select("email").eq("user_id", userId).maybeSingle();
        if (error) throw error;
        const email = typeof data?.email === "string" ? data.email.trim() : "";
        return email || null;
    } catch (error) {
        console.error("[Email] recipient lookup failed", { code: errorCode(error) });
        return null;
    }
};

/** `<APP_BASE_URL><path>` when APP_BASE_URL is an http(s) origin; otherwise no link. */
export const appLink = (path: string) => {
    const base = process.env.APP_BASE_URL?.trim().replace(/\/+$/, "");
    if (!base) return undefined;
    try {
        const url = new URL(base);
        return url.protocol === "http:" || url.protocol === "https:" ? `${base}${path}` : undefined;
    } catch {
        return undefined;
    }
};
