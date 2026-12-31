# Student Registration Portal

A Node.js + Express + MongoDB student registration portal with animated responsive UI and database-backed admin settings.

## Features included
- Student registration and login (bcrypt password hashing)
- MongoDB-backed sessions
- Admin-only server routes for settings and student management
- Admin-editable site name, tagline, logo text, announcement, theme colours, fee, registration open/closed state and two core field labels
- Admin QR upload (PNG/JPG/WEBP, up to 2 MB)
- Student transaction-reference submission and admin review status
- Responsive animated background and page/button effects
- Rate limiting and Helmet security headers

## Important limitations
- This is a starter release, not a claim of audited/production-certified security.
- The form builder currently supports the two core registration fields (name and mobile) and editable labels; it is not a fully arbitrary drag-and-drop form builder.
- Payment references are not proof of payment. An authorized institution representative must verify receipt independently before marking a student paid. No payment gateway/webhook integration is included.
- No email/OTP verification, password recovery, bulk export, custom page builder, or arbitrary code editor is included.
- Admin password is supplied through Render environment variables; never put secrets in GitHub or share them in chat.
- Configure MongoDB Atlas network access and a dedicated least-privilege database user before launch. Use an adult/authorized institution representative for all real fee collection and payment-account administration.

## Local run
1. Install Node.js 20 or newer.
2. Run `npm install`.
3. Copy `.env.example` to `.env` and set the values privately.
4. Run `npm start` and open `http://localhost:10000`.

## Render
- Runtime: Node
- Build command: `npm install`
- Start command: `npm start`
- Health check: `/api/health`
- Environment variables: `MONGODB_URI`, `SESSION_SECRET` (32+ characters), `ADMIN_EMAIL`, `ADMIN_PASSWORD` (12+ characters), `NODE_ENV=production`.
