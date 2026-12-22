# Upper Hands Foundation | Pakistan

## Hosting ke liye

Yeh complete Node.js app hai. Isay static public_html mein extract na karein. Sirf public directory se tasveerein aur pages dikhte hain. Forms aur inbox ke liye Node.js aur database chahiye.

1. Pehle existing site ka backup lein aur staging par package check karein. Node.js 24 LTS ka single instance use karein. Is build mein npm dependencies nahi hain. Entry file `server.js` hai aur start command `npm start` hai. Build step ki zarurat nahi.
2. Host ki settings mein neeche diye gaye environment variables set karein. Secrets code mein ya chat mein na likhein. Host ka diya hua PORT automatically read hota hai.
3. App ke aage HTTPS enforce karein. Sirf Node process ko requests forward karein. Public web server ko poori project directory serve na karne dein.
4. `npm test` se forms, inbox, 240 localized pages aur links check karein. Staging par aik test enquiry bhej kar /admin mein dekhein. Restart ke baad record dobara check karein. Agar permanent storage available nahi to public launch se pehle managed database par move karein.
5. Existing landing page replace karne se pehle content, permissions, backups aur live domain approve karein.

| Variable | Setting |
| --- | --- |
| UHF_ORIGIN | Exact HTTPS origin without trailing slash, e.g. https://www.upperhandsfoundation.com. Use the staging origin during tests. Redirect the alternate host to the canonical one on launch. |
| UHF_DB_PATH | Absolute file path in a private, persistent, writable directory outside the release and public folders. Example /home/ACCOUNT/uhf-data/inbox.sqlite. Replace ACCOUNT and confirm the correct path with the host. |
| UHF_ADMIN_PASSWORD | A unique password of at least 20 characters generated and saved in a password manager. No password is distributed. |

## Operations

- Open /admin over HTTPS and use the username `admin` and the configured password. HTTP Basic authentication is used. Close the private browser session after use. Apply host rate limits for /admin and /api/enquiries. Rotate the password if access changes.
- Review new enquiries and mark them reviewed or reopen them. Reply by email using the contact link. No automatic email, CRM, payment gateway or card storage is included. Admin is an enquiry inbox only. It does not edit pages.
- SQLite initializes on first launch. Use SQLite online backups or stop the process before copying the database with its associated WAL files. Restrict backups, test restores, and define a schedule to delete enquiries when no longer needed.
- The private design preview has its own separate data store. Nothing entered there will appear on the Node host.
- Edit the public HTML files for all 12 languages together. Their directory names are the routes. Update public/sitemap.xml if adding or removing pages. Shared styles and form behaviour are in public/style.css and public/site.js. The supplied logo and matching favicon are in brand/. Preserve the image aspect ratios when replacing images.
- For a move to another domain, update canonicals, alternates, social cards, structured data, robots.txt and sitemap.xml. Keep staging password protected. Submit the production sitemap to Google Search Console only after public launch.

## Approval before launch

The eight themes, location, contact email and Facebook address are drawn from the existing landing page. Check the email inbox and Facebook destination. Confirm which programmes operate today and in which districts. The written examples illustrate possible ways to help. Program photos are AI illustrations. The founder portrait and archive images are sourced from his Facebook profile. Check permission for public use, particularly for any identifiable children. The vision is editorial copy, not a quotation. The archive documents personal posts and does not establish foundation sponsorship. No registration status, tax eligibility, Zakat eligibility, financial reports, beneficiary counts, helplines or promises of aid were assumed. Review the privacy text and agree on retention and access. Confirm official payment arrangements separately.

## Design research

| Reference | Decision for this version |
| --- | --- |
| https://www.almustafatrust.org/donate/ | Keep giving tied to a chosen cause. Use a request for instructions until a payment provider is approved. |
| https://jdcwelfare.org/ | Let visitors volunteer or enquire without having to find a specific project. |
| https://almustafa.pk/ | Group related work into clear categories. |
| https://shifafoundation.org/ | Give each focus area its own address and a concrete next step. |
| https://www.chhipa.org/ | Keep contact easy to find. Avoid unverified phone numbers. |
| https://www.edhi.org/ | Surface a direct way to help. Omit unverified campaign totals. |
| https://saylaniwelfare.com/ | Put key actions near the introduction. Use a manually controlled slideshow. |
| https://shedfoundation.org.pk/ | Use a dedicated programme directory to keep the mobile menu short. |

Local typefaces include DM Sans, Newsreader, Noto Sans Bengali and Noto Nastaliq Urdu. See public/fonts for licence files. Lucide licence included.

## Volunteer portal and language routes

- Use Node.js 24 with HTTPS and persistent SQLite storage. The first startup creates the member, session and application tables alongside the enquiries table. The administrator can review submissions at /admin. Marking a volunteer enquiry reviewed updates the status in that volunteer’s account.
- Use /sign-up to register and /sign-in to return. The /volunteer link continues to the application after registration. One application is stored per account. The member can check the reference and status at /account. Session cookies expire after seven days. Password hashes use scrypt with unique salts. Apply a host rate limit on /api/member too.
- Outgoing mail uses the SMTP mailbox configured below (verification, password reset, welcome and sign-in alert emails). A submitted application gives no staff privileges.
- English uses the root. Other prefixes are /ar, /bn, /da, /nl, /fr, /de, /nb, /es, /sv, /tr, /ur. Each has 17 public pages and three account routes. Public sitemap entries total 204. Account pages are excluded and marked noindex. Review translated copy with native speakers before public release. Some translations summarize longer English and Urdu descriptions.
- Public navigation and normal page loads work without a build step. Forms and account functions require JavaScript. Do not serve the public directory as a standalone static website.

## MySQL staging (uhf-staging branch only)

By default the app uses SQLite exactly as in production. MySQL is used only when `UHF_USE_MYSQL=1` is set, in which case `DATABASE_URL` must also be set; if it is missing or the connection fails, the server refuses to start instead of silently falling back to SQLite. Keep the existing Hostinger entry point (`server.js`), startup fix, port and bind address. `mysql.sql` creates missing tables only (enquiries, members, sessions, applications, oauth_pending, email_verifications, password_resets); existing SQLite records are not copied, so a separate verified migration plan is required before any cutover. Run `npm ci` and `npm test` in the isolated branch; the optional GitHub workflow runs the suite against an isolated MySQL service on pushes to `uhf-staging` only. No production release without explicit approval.

## Google sign-in (optional)

Sign-in and sign-up pages show one unified card with Sign in / Sign up tabs, a "Continue with Google" button and the existing email form, in all 12 languages. Google uses the OAuth 2.0 authorization-code flow with PKCE (`GET /auth/google`, `GET /auth/google/callback`); the single-use state is stored in the `oauth_pending` table (SQLite or MySQL, whichever backend is active), only Google-verified emails are accepted, and a member + the usual 7-day session are created in the same database as email accounts. A Google-created account has no usable password; signing in with Google using an email that already has a password account signs into that same account.

To enable it, create a Google Cloud OAuth 2.0 Web client and set these environment variables on the host (never in code or chat):

| Variable | Setting |
| --- | --- |
| GOOGLE_CLIENT_ID | OAuth client ID from Google Cloud Console |
| GOOGLE_CLIENT_SECRET | OAuth client secret from Google Cloud Console |

Register this exact authorized redirect URI on the Google client (it must match `UHF_ORIGIN` + `/auth/google/callback`):

`https://upperhandsfoundation.com/auth/google/callback`

If the variables are not set, `/auth/google` returns a friendly 503 page and email sign-in keeps working. For user data to land in Hostinger MySQL, the app must also run with `UHF_USE_MYSQL=1` and a valid `DATABASE_URL`; otherwise accounts are stored in SQLite.

## Email verification, password reset, profile and security

New email/password sign-ups must verify their email before signing in. Sign-up creates an unverified member and emails a single-use verification link (`/verify-email?token=...`, token stored hashed, valid 24 hours) with a button and a fallback link; clicking it shows a confirmation page with a Sign in button (no auto-login). Unverified sign-in is refused with a clear message and a Resend option (`resend-verification` action, rate-limited, generic response). Google sign-in counts as verified and stores the Google profile photo. Members created before this feature are grandfathered as verified by an idempotent migration (`email_verified` column, default 1; `photo` column) on both SQLite and MySQL.

The account page shows a professional profile card: photo (or initials avatar), name, email with a Verified badge, and Member since date, in all 12 languages. `GET /api/profile` (same payload as `GET /api/member`) returns the current member profile JSON.

To send verification email, create a mailbox (for example `info@upperhandsfoundation.com` in Hostinger email) and set these environment variables on the host (never in code or chat):

| Variable | Setting |
| --- | --- |
| SMTP_HOST | Mail server host from Hostinger email settings |
| SMTP_PORT | 465 (SSL) or 587 (STARTTLS) |
| SMTP_USER | Full mailbox address |
| SMTP_PASS | Mailbox password |
| MAIL_FROM | Sender, e.g. `Upper Hands Foundation <info@upperhandsfoundation.com>` |

If SMTP is not configured, sign-up still creates the account but clearly reports that the verification email could not be sent; the token is never exposed in an API response.

Forgot password: the sign-in card links to `/forgot-password` (all 12 languages). The response is always the same generic message whether or not the account exists. If it exists, a single-use reset link (`/reset-password?token=…`, token stored hashed, valid 1 hour) is emailed with a button and fallback link; opening the page does not consume the token, only submitting the new password does. The new password must be 12+ characters, not a common password and different from the old one. A successful reset signs out every existing session, marks the email verified, emails a password-changed notification and does not auto-login — the member signs in again. Requests are rate-limited per email and per IP.

Email notifications (English + Urdu): verification email on sign-up, welcome email after email verification and after a first Google sign-up, a sign-in alert on every successful sign-in (email or Google) with the Pakistan date/time and a reset link if it was not them, and a password-changed notification after a reset. A mail failure never blocks sign-in, sign-up or reset.

Security included: scrypt password hashing (N=32768, r=8, p=3, unique 24-byte salts) with timing-safe comparison, login lockout/backoff per email+IP (and per-IP cap) after repeated failures with generic error messages (no user enumeration on sign-in/resend/forgot-password), hashed single-use expiring verification/reset/OAuth tokens, Google accounts bound to their Google identity (`google_sub`) so a different Google account with the same email cannot take over, HttpOnly+Secure+SameSite `__Host-` session cookies (7-day absolute expiry) with rotation on login and a sign-out-everywhere option, strict CSP plus nosniff/frame/Permissions/Referrer/HSTS/COOP/CORP headers, `no-store` on auth/account pages and `no-referrer` on token pages, Origin (CSRF) checks on all POST APIs, 12+ character passwords with a common-password denylist, parameterized SQL throughout, input length caps and a JSON body size limit, and rate limiting on the admin inbox Basic auth. Remaining operational items: publish the Google OAuth app (remove Testing warning), keep SPF/DKIM/DMARC aligned for the mailbox domain, renew the email plan before it expires, and consider 2FA/CAPTCHA only if abuse appears.
