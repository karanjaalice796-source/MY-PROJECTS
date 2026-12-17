# TengenezaHUB

Find and book trusted fundis in your estate. TengenezaHUB connects customers in Nairobi with skilled fundis (electricians, plumbers, CCTV installers and more) so a booking takes minutes, not phone calls.

## Tech Stack

- **Backend:** Node.js, Express, TypeScript mailer
- **Auth:** HttpOnly JWT session cookies, role-based access control, bcrypt password hashes
- **Database:** PostgreSQL via `pg`
- **Frontend:** Vanilla HTML, CSS and JavaScript served by Express
- **Uploads:** Multer; verification documents are stored privately
- **Integrations:** Simulated M-Pesa deposits and optional SMTP password-reset email

## Features

- Public Home, About, Services, How It Works, Find a Fundi and Contact Us pages.
- Customer and fundi registration. Admin and support users cannot register publicly.
- Login by email or phone, role-specific dashboards, profile updates and password reset.
- Search fundis by service, estate, price and rating; profiles include work history, reviews and bookings.
- Booking status flow: `Pending → Accepted → In Progress → Done`; customers can cancel.
- Fundi availability, earnings, profile, before/after photos and verification workflow.
- Reviews, booking chat, notifications, simulated M-Pesa deposits, price estimates and SOS.
- Support ticket categories, customer/fundi conversations, status management and escalation to Admin.
- Admin tools for customers, fundis, verification, bookings, payments, contact messages, website settings, support and staff accounts.

## Accounts and security

The public registration form only accepts `CUSTOMER` and `FUNDI` roles. Admin and support accounts are private: an admin creates support accounts and additional admins. The first admin is created during initial setup if no admin exists.

Role permissions are checked by the backend on every protected API request. Users cannot change their role through profile updates. Admins can disable customer, fundi or support accounts; this invalidates their existing sessions.

Fundi verification states are `Not submitted`, `Pending`, `Approved` and `Rejected`. Identity and certificate files are not publicly served.

Password reset tokens are single-use, expire after 30 minutes and invalidate active sessions. In development without SMTP, the reset URL is printed in the server console. Production deployments should configure SMTP.

The browser session token is held in an HttpOnly, SameSite=Lax cookie (Secure in production), not in localStorage. The site also checks request origins, applies Helmet security headers, and rate-limits login, registration, password-reset and contact submissions. The current content security policy permits inline styles for existing page layouts but only same-origin scripts. When deploying behind a reverse proxy, set `TRUST_PROXY` to the exact number of trusted proxy hops; leave it at `0` when serving directly. Users with an older browser-stored token may need to sign in again after this security update.

Privacy and Terms pages are available from the site footer. Verification-document deletion requests are handled manually through Contact Us; the stated policy is deletion within 90 days after account closure, but automatic deletion is not yet configured.

## Getting Started

Use Node.js 20 or newer.

```bash
npm install
```

Copy `.env.example` to `.env`. On Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

Set `PGPASSWORD`, a long random `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PHONE`, and an `ADMIN_PASSWORD` of at least 12 characters. First-admin settings are required only when the database has no admin user. Do not commit `.env`.

The app connects to PostgreSQL at `127.0.0.1:5432` by default. It creates the configured database and tables on first start, so the PostgreSQL user needs permission to create databases. Set `PUBLIC_URL` to the app's public address. To send password-reset emails, configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, and optionally `SMTP_FROM`.

Build the typed mailer and start the app (the `start` script builds automatically):

```bash
npm start
```

Run the TypeScript build and mailer, authentication-cookie, origin-protection and demo-payment tests with:

```bash
npm test
```

Optional demo data: run `npm run seed` after configuring `.env`. Demo logins (password `password123`): customer `demo.customer@example.com`, fundi `demo.fundi1@example.com`. Change or remove demo accounts before production.

## Project Structure

```
server.js            Express app and API routes
src/db.js            PostgreSQL connection, schema and first-admin setup
src/routes/          Authentication, fundis, bookings, admin, support and more
src/middleware/      Session authentication, role checks and request protections
src/upload.js        Public photos and private verification documents
public/              HTML pages, CSS and browser JavaScript
```

## API Overview

| Method | Endpoint | Who | Purpose |
|---|---|---|---|
| POST | `/api/auth/register`, `/api/auth/login` | public | Register customer/fundi or sign in with email/phone; sets the session cookie |
| POST | `/api/auth/logout` | public | Clear the session cookie |
| GET/PATCH | `/api/auth/me` | logged-in user | Read/update name, email and phone; role changes are rejected |
| POST | `/api/auth/password-reset/request`, `/confirm` | public | Request or redeem a reset link |
| GET | `/api/site-settings` | public | Read public website settings |
| POST | `/api/contact` | public | Send a Contact Us message |
| GET | `/api/fundis?q=&skill=&estate=&sort=&minRating=` | public | Search and filter |
| GET | `/api/fundis/:id` | public | Fundi profile, reviews and work photos |
| GET/PATCH | `/api/fundis/me/dashboard`, `/api/fundis/me` | fundi | Stats, profile and availability |
| POST | `/api/bookings` | customer | Create booking |
| GET | `/api/bookings/mine` | customer/fundi | View own bookings |
| POST | `/api/reviews` | customer | Review a completed job |
| POST | `/api/payments/initiate`, `/api/payments/:id/confirm` | customer | Simulated M-Pesa deposit |
| GET/POST | `/api/messages/:bookingId` | booking participants | Booking chat |
| GET/PATCH | `/api/admin/*` | admin | Manage users, fundi verification, bookings, payments, settings, contact and staff |
| POST/GET | `/api/support/tickets` | customer/fundi/support | Create/view help requests and conversations |
| PATCH | `/api/support/tickets/:id/status`, `/escalation` | support | Update or escalate help requests |
| GET/PATCH | `/api/admin/support-escalations/:id` | admin | Review an escalated conversation and resolve it |

## Notes

- **M-Pesa is simulated.** No real money moves. Demo payment initiation and confirmation are disabled when `NODE_ENV=production`. Replace the simulation with Daraja STK Push and a verified callback before processing payments.
- **SMS is simulated** until `AT_USERNAME` and `AT_API_KEY` are configured.
- **SOS matching is approximate:** same estate first; real distance needs coordinates.
- For hosting, configure persistent upload storage and secure PostgreSQL/SMTP credentials.
- Existing SQLite data is not automatically imported into PostgreSQL.

## Author

Karanja Alice, aspiring Full-Stack Developer, Nairobi, Kenya.

## License

MIT
