import assert from "node:assert/strict";
import test from "node:test";
import { SmtpEmailError, SmtpEmailSender, createEmailSender, redactRecipient } from "../dist/services/email-sender.js";
import { notificationEmailTemplate } from "../dist/services/email-templates.js";

// No test here opens an SMTP connection: senders built from env are only inspected, and send() always uses a fake transport.
const base = { EMAIL_PROVIDER: "smtp", SMTP_HOST: "smtp.example.test", EMAIL_FROM: "bookings@example.test" };
const options = (sender) => sender.options;

test("smtp provider: missing SMTP_HOST or EMAIL_FROM names the variable", () => {
    assert.throws(() => createEmailSender({ ...base, SMTP_HOST: "" }), /^Error: SMTP_HOST is required when EMAIL_PROVIDER=smtp$/);
    assert.throws(() => createEmailSender({ ...base, EMAIL_FROM: "  " }), /^Error: EMAIL_FROM is required when EMAIL_PROVIDER=smtp$/);
});

test("smtp provider: SMTP_PORT must be an integer from 1 to 65535", () => {
    for (const port of ["0", "65536", "58.7", "abc", "-25"]) {
        assert.throws(() => createEmailSender({ ...base, SMTP_PORT: port }), (error) => error.message === "SMTP_PORT must be an integer from 1 to 65535" && !error.message.includes(port));
    }
    assert.equal(options(createEmailSender(base)).port, 587, "defaults to 587");
});

test("smtp provider: SMTP_USER and SMTP_PASS go together, and errors never echo values", () => {
    const secret = "app-password-value";
    assert.throws(() => createEmailSender({ ...base, SMTP_USER: "me@example.test" }), (error) => error.message === "SMTP_USER and SMTP_PASS must be set together" && !error.message.includes("me@example.test"));
    assert.throws(() => createEmailSender({ ...base, SMTP_PASS: secret }), (error) => !error.message.includes(secret));
    assert.throws(() => createEmailSender({ ...base, SMTP_SECURE: "yes-please" }), (error) => error.message === "SMTP_SECURE must be true or false" && !error.message.includes("yes-please"));
    const sender = createEmailSender({ ...base, SMTP_USER: "me@example.test", SMTP_PASS: secret });
    assert.ok(sender instanceof SmtpEmailSender);
    assert.equal(options(sender).user, "me@example.test");
});

test("smtp provider: secure defaults to true only on port 465; SMTP_SECURE overrides", () => {
    assert.equal(options(createEmailSender({ ...base, SMTP_PORT: "465" })).secure, true);
    assert.equal(options(createEmailSender({ ...base, SMTP_PORT: "587" })).secure, false);
    assert.equal(options(createEmailSender({ ...base, SMTP_PORT: "587", SMTP_SECURE: "true" })).secure, true);
    assert.equal(options(createEmailSender({ ...base, SMTP_PORT: "465", SMTP_SECURE: "FALSE" })).secure, false);
});

test("smtp provider: from name defaults to Maison Valment; EMAIL_FROM_NAME and EMAIL_REPLY_TO are passed on", () => {
    const sender = createEmailSender({ ...base, EMAIL_FROM_NAME: "Front Desk", EMAIL_REPLY_TO: "help@example.test" });
    assert.equal(options(sender).fromName, "Front Desk");
    assert.equal(options(sender).replyTo, "help@example.test");
});

const mail = { to: "guest@example.test", subject: "Hello", text: "Plain", html: "<p>Plain</p>" };

test("SmtpEmailSender maps the message to the transport and returns the message id", async () => {
    const sent = [];
    const transport = { sendMail: async (message) => { sent.push(message); return { messageId: "<smtp-1@example.test>" }; } };
    const sender = new SmtpEmailSender({ host: "h", port: 587, secure: false, from: "bookings@example.test", replyTo: "help@example.test", transport });
    assert.deepEqual(await sender.send(mail), { providerMessageId: "<smtp-1@example.test>" });
    assert.deepEqual(sent[0], { from: '"Maison Valment" <bookings@example.test>', to: "guest@example.test", subject: "Hello", text: "Plain", html: "<p>Plain</p>", replyTo: "help@example.test" });
    await sender.send({ ...mail, replyTo: "desk@example.test" });
    assert.equal(sent[1].replyTo, "desk@example.test", "the message's reply-to wins");
    const plain = new SmtpEmailSender({ host: "h", port: 587, secure: false, from: "b@example.test", fromName: "Desk", transport: { sendMail: async (message) => { sent.push(message); return {}; } } });
    assert.deepEqual(await plain.send(mail), {});
    assert.equal(sent[2].from, '"Desk" <b@example.test>');
    assert.equal("replyTo" in sent[2], false);
});

test("SmtpEmailSender turns a transport failure into SmtpEmailError with a safe code only", async () => {
    const failing = (error) => new SmtpEmailSender({ host: "h", port: 465, secure: true, from: "b@example.test", user: "me@example.test", pass: "secret-pass", transport: { sendMail: async () => { throw error; } } });
    const serverError = Object.assign(new Error("535-5.7.8 Username and Password not accepted for me@example.test secret-pass"), { code: "EAUTH", responseCode: 535, response: "535 me@example.test" });
    await assert.rejects(failing(serverError).send(mail), (error) => {
        assert.ok(error instanceof SmtpEmailError);
        assert.equal(error.code, "EAUTH");
        assert.doesNotMatch(error.message, /Username|me@example|secret|guest@example/);
        return true;
    });
    await assert.rejects(failing(Object.assign(new Error("550 mailbox guest@example.test unavailable"), { responseCode: 550 })).send(mail), (error) => error.code === "550" && !error.message.includes("guest@"));
    await assert.rejects(failing(new Error("boom guest@example.test")).send(mail), (error) => error.code === "UNKNOWN" && !error.message.includes("guest@"));
});

test("redactRecipient keeps the first letter and the domain", () => {
    assert.equal(redactRecipient("guest@example.test"), "g***@example.test");
    assert.equal(redactRecipient("nope"), "[redacted]");
});

test("notificationEmailTemplate: subject prefix, escaped HTML and a link only when given", () => {
    const withLink = notificationEmailTemplate({ title: "Reservation <confirmed>", message: 'Room "102" & more', link: "https://app.example.test/reservations" });
    assert.equal(withLink.subject, "Maison Valment: Reservation <confirmed>");
    assert.equal(withLink.text, 'Room "102" & more\n\nView it here: https://app.example.test/reservations\n\nMaison Valment');
    assert.match(withLink.html, /Reservation &lt;confirmed&gt;/);
    assert.match(withLink.html, /Room &quot;102&quot; &amp; more/);
    assert.doesNotMatch(withLink.html, /<confirmed>|<img/);
    assert.match(withLink.html, /href="https:\/\/app\.example\.test\/reservations"/);
    assert.match(withLink.html, /This is an automated message from Maison Valment\./);
    const noLink = notificationEmailTemplate({ title: "Hi", message: "Body" });
    assert.equal(noLink.text, "Body\n\nMaison Valment");
    assert.doesNotMatch(noLink.html, /href=/);
});
