# Hotel and Restaurant Reservation with Tracking System

A web-based system for managing hotel and restaurant reservations, tracking reservation status, and providing role-based access.

## Features

- User Authentication
- Role-Based Access Control
- Hotel Management
- Restaurant Management
- Room Management
- Table Management
- Reservation Management
- Combined Hotel + Restaurant Reservations
- Reservation Tracking
- Dashboard
- Search and Filtering
- Reports
- Notifications

## Technology Stack

- React
- TypeScript
- Node.js
- Express.js
- Supabase
- GitHub

## Current Progress

### Phase 1 — Core System

- [x] Requirements
- [x] ERD / Database Design
- [x] Supabase Setup
- [x] Backend API
- [ ] Authentication + RBAC
- [ ] Reservation / Tracking Logic
- [ ] Frontend
- [ ] Notifications
- [ ] Reports and Analytics
- [ ] Testing
- [ ] Deployment

## Authentication and session operations

The app uses Supabase Auth with Express-managed opaque cookie sessions. See [the authentication and session operations guide](docs/authentication-and-sessions.md) for lifecycle, security boundaries, required environment variables, expiration, refresh handling, and operational limitations.

## Email notifications

Booking notifications (created, confirmed, rejected, cancelled, completed; single and combined) and resolved support messages are also emailed to the customer, with the same title and message as the in-app notification. Configure email with the variables in `.env.example`:

- `EMAIL_PROVIDER`: `smtp`, `brevo`, `console` (default: logs the subject and a redacted recipient instead of sending) or `noop` (email off).
- SMTP (Nodemailer): `SMTP_HOST`, `SMTP_PORT` (default 587), `SMTP_SECURE` (default true only on port 465), `SMTP_USER` and `SMTP_PASS` (both or neither), `EMAIL_FROM`, optional `EMAIL_FROM_NAME` (default "Maison Valment") and `EMAIL_REPLY_TO`.
- Gmail works with `smtp.gmail.com`, port 465 or 587 and a Google App Password (2-Step Verification must be on), not the normal account password.
- `APP_BASE_URL` (optional, http or https frontend origin) adds a link to `/reservations` or `/support`.
- Render's free plan blocks outbound SMTP, so emails are only delivered locally or on a paid instance. Sending is fire-and-forget: failures are logged without addresses or credentials and never fail or slow down a request. A misconfigured provider logs `[Email] disabled` once and falls back to the console sender.
- `npm test` runs with `EMAIL_PROVIDER=noop` (from `tests/test.env`), and the tests never open an SMTP connection.
