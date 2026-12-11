import nodemailer from "nodemailer";

export type EmailMessage = {
    to: string;
    subject: string;
    text: string;
    html: string;
    replyTo?: string;
};

export interface EmailSender {
    send(message: EmailMessage): Promise<{ providerMessageId?: string }>;
}

const DEFAULT_FROM_NAME = "Maison Valment";

type BrevoEmailSenderOptions = {
    apiKey: string;
    from: string;
    fromName?: string;
    replyTo?: string;
    fetcher?: typeof fetch;
};

export class BrevoEmailError extends Error {
    constructor(public readonly statusCode: number) {
        super(`Brevo email request failed (HTTP ${statusCode})`);
        this.name = "BrevoEmailError";
    }
}

export class BrevoEmailSender implements EmailSender {
    constructor(private readonly options: BrevoEmailSenderOptions) {}

    async send(message: EmailMessage): Promise<{ providerMessageId?: string }> {
        const { apiKey, from, replyTo, fetcher = globalThis.fetch } = this.options;
        const fromName = this.options.fromName ?? DEFAULT_FROM_NAME;
        const payload: Record<string, unknown> = {
            sender: { email: from, name: fromName },
            to: [{ email: message.to }],
            subject: message.subject,
            textContent: message.text,
            htmlContent: message.html,
        };
        const effectiveReplyTo = message.replyTo ?? replyTo;
        if (effectiveReplyTo) payload.replyTo = { email: effectiveReplyTo };

        const response = await fetcher("https://api.brevo.com/v3/smtp/email", {
            method: "POST",
            headers: { "api-key": apiKey, "Content-Type": "application/json" },
            body: JSON.stringify(payload),
        });
        if (!response.ok) throw new BrevoEmailError(response.status);

        const result: unknown = await response.json().catch(() => undefined);
        if (result && typeof result === "object" && "messageId" in result && typeof result.messageId === "string") {
            return { providerMessageId: result.messageId };
        }
        return {};
    }
}

/** The minimal transport surface SmtpEmailSender needs; tests inject a fake one. */
export type SmtpTransport = {
    sendMail(mail: { from: string; to: string; subject: string; text: string; html: string; replyTo?: string }): Promise<{ messageId?: string }>;
};

export type SmtpEmailSenderOptions = {
    host: string;
    port: number;
    secure: boolean;
    user?: string;
    pass?: string;
    from: string;
    fromName?: string;
    replyTo?: string;
    transport?: SmtpTransport;
};

/** Carries only a safe code (e.g. ETIMEDOUT, EAUTH or an SMTP response code), never server text, addresses or credentials. */
export class SmtpEmailError extends Error {
    constructor(public readonly code: string) {
        super(`SMTP email send failed (${code})`);
        this.name = "SmtpEmailError";
    }
}

const safeSmtpCode = (error: unknown) => {
    const { code, responseCode } = (error && typeof error === "object" ? error : {}) as { code?: unknown; responseCode?: unknown };
    if (typeof code === "string" && /^[A-Z0-9_]{1,40}$/i.test(code)) return code;
    if (typeof responseCode === "number" && Number.isInteger(responseCode)) return String(responseCode);
    return "UNKNOWN";
};

export class SmtpEmailSender implements EmailSender {
    private readonly transport: SmtpTransport;

    constructor(private readonly options: SmtpEmailSenderOptions) {
        const { host, port, secure, user, pass } = options;
        this.transport = options.transport ?? nodemailer.createTransport({
            host,
            port,
            secure,
            auth: user ? { user, pass } : undefined,
            connectionTimeout: 10000,
            greetingTimeout: 10000,
            socketTimeout: 15000,
        });
    }

    async send(message: EmailMessage): Promise<{ providerMessageId?: string }> {
        const { from, replyTo } = this.options;
        const fromName = (this.options.fromName ?? DEFAULT_FROM_NAME).replace(/["\\\r\n]/g, "");
        const effectiveReplyTo = message.replyTo ?? replyTo;
        let info: { messageId?: string };
        try {
            info = await this.transport.sendMail({
                from: `"${fromName}" <${from}>`,
                to: message.to,
                subject: message.subject,
                text: message.text,
                html: message.html,
                ...(effectiveReplyTo ? { replyTo: effectiveReplyTo } : {}),
            });
        } catch (error) {
            throw new SmtpEmailError(safeSmtpCode(error));
        }
        return typeof info?.messageId === "string" && info.messageId ? { providerMessageId: info.messageId } : {};
    }
}

export const redactRecipient = (recipient: string) => {
    const atIndex = recipient.lastIndexOf("@");
    if (atIndex <= 0) return "[redacted]";
    return `${recipient[0]}***${recipient.slice(atIndex)}`;
};

export class ConsoleEmailSender implements EmailSender {
    async send(message: EmailMessage): Promise<{}> {
        console.info(`[Email] subject=${message.subject} to=${redactRecipient(message.to)}`);
        return {};
    }
}

export class NoopEmailSender implements EmailSender {
    readonly messages: EmailMessage[] = [];

    async send(message: EmailMessage): Promise<{}> {
        this.messages.push({ ...message });
        return {};
    }
}

export type EmailSenderEnvironment = Readonly<Record<string, string | undefined>>;

const createSmtpEmailSender = (env: EmailSenderEnvironment) => {
    const value = (name: string) => env[name]?.trim() || undefined;
    const host = value("SMTP_HOST");
    if (!host) throw new Error("SMTP_HOST is required when EMAIL_PROVIDER=smtp");
    const rawPort = value("SMTP_PORT");
    const port = rawPort === undefined ? 587 : /^\d+$/.test(rawPort) ? Number(rawPort) : NaN;
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("SMTP_PORT must be an integer from 1 to 65535");
    const rawSecure = value("SMTP_SECURE")?.toLowerCase();
    if (rawSecure !== undefined && rawSecure !== "true" && rawSecure !== "false") throw new Error("SMTP_SECURE must be true or false");
    const secure = rawSecure === undefined ? port === 465 : rawSecure === "true";
    const user = value("SMTP_USER");
    const pass = env.SMTP_PASS || undefined;
    if (Boolean(user) !== Boolean(pass)) throw new Error("SMTP_USER and SMTP_PASS must be set together");
    const from = value("EMAIL_FROM");
    if (!from) throw new Error("EMAIL_FROM is required when EMAIL_PROVIDER=smtp");
    const fromName = value("EMAIL_FROM_NAME");
    const replyTo = value("EMAIL_REPLY_TO");
    return new SmtpEmailSender({
        host, port, secure, from,
        ...(user && pass ? { user, pass } : {}),
        ...(fromName ? { fromName } : {}),
        ...(replyTo ? { replyTo } : {}),
    });
};

export const createEmailSender = (env: EmailSenderEnvironment = process.env): EmailSender => {
    const provider = env.EMAIL_PROVIDER?.trim().toLowerCase();
    if (!provider || provider === "console") return new ConsoleEmailSender();
    if (provider === "noop") return new NoopEmailSender();
    if (provider === "smtp") return createSmtpEmailSender(env);
    if (provider !== "brevo") throw new Error("EMAIL_PROVIDER must be smtp, brevo, console, or noop");

    const apiKey = env.BREVO_API_KEY?.trim();
    if (!apiKey) throw new Error("BREVO_API_KEY is required when EMAIL_PROVIDER=brevo");
    const from = env.EMAIL_FROM?.trim();
    if (!from) throw new Error("EMAIL_FROM is required when EMAIL_PROVIDER=brevo");
    const fromName = env.EMAIL_FROM_NAME?.trim();
    const replyTo = env.EMAIL_REPLY_TO?.trim();
    return new BrevoEmailSender({
        apiKey,
        from,
        ...(fromName ? { fromName } : {}),
        ...(replyTo ? { replyTo } : {}),
    });
};
