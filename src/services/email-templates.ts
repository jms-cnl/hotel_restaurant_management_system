export type EmailTemplate = { subject: string; text: string; html: string };

const escapeHtml = (value: string | number) => String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

const template = (subject: string, text: string): EmailTemplate => ({
    subject,
    text,
    html: `<p>${escapeHtml(text)}</p>`,
});

export const reservationCreatedTemplate = ({ bookingId }: { bookingId: string | number }): EmailTemplate =>
    template(`Reservation ${bookingId} received`, `Your reservation ${bookingId} has been created.`);

export const reservationStatusChangedTemplate = ({
    bookingId,
    status,
}: {
    bookingId: string | number;
    status: "confirmed" | "cancelled";
}): EmailTemplate => template(
    `Reservation ${bookingId} ${status}`,
    `The status of reservation ${bookingId} is now ${status}.`,
);

export const combinedBookingConfirmedTemplate = ({ bookingId }: { bookingId: string | number }): EmailTemplate =>
    template(`Combined booking ${bookingId} confirmed`, `Your combined booking ${bookingId} is confirmed.`);

export const supportMessageResolvedTemplate = ({ supportMessageId }: { supportMessageId: string | number }): EmailTemplate =>
    template(`Support message ${supportMessageId} resolved`, `Your support message ${supportMessageId} has been resolved.`);

/** The email twin of an in-app notification: same title and message, an optional link, plain inline styles and no images. */
export const notificationEmailTemplate = ({ title, message, link }: { title: string; message: string; link?: string | undefined }): EmailTemplate => {
    const text = [message, ...(link ? ["", `View it here: ${link}`] : []), "", "Maison Valment"].join("\n");
    const button = link
        ? `<p style="margin:24px 0;"><a href="${escapeHtml(link)}" style="display:inline-block;padding:10px 18px;background:#c9a227;color:#14213d;text-decoration:none;border-radius:6px;font-weight:bold;">View details</a></p>`
        : "";
    const html = `<div style="font-family:Arial,Helvetica,sans-serif;color:#14213d;max-width:560px;margin:0 auto;padding:24px;">`
        + `<h1 style="font-size:20px;margin:0 0 12px;color:#14213d;">${escapeHtml(title)}</h1>`
        + `<p style="font-size:15px;line-height:1.5;margin:0;color:#14213d;">${escapeHtml(message)}</p>`
        + button
        + `<p style="font-size:12px;color:#5b6475;margin:24px 0 0;">This is an automated message from Maison Valment.</p></div>`;
    return { subject: `Maison Valment: ${title}`, text, html };
};
