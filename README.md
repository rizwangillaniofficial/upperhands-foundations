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
- No outgoing mail service is connected. Email addresses are self-declared. Verify them directly before assigning roles. Email verification and self-service password recovery are not included. A submitted application gives no staff privileges.
- English uses the root. Other prefixes are /ar, /bn, /da, /nl, /fr, /de, /nb, /es, /sv, /tr, /ur. Each has 17 public pages and three account routes. Public sitemap entries total 204. Account pages are excluded and marked noindex. Review translated copy with native speakers before public release. Some translations summarize longer English and Urdu descriptions.
- Public navigation and normal page loads work without a build step. Forms and account functions require JavaScript. Do not serve the public directory as a standalone static website.

## MySQL staging (uhf-staging branch only)

By default the app uses SQLite exactly as in production. MySQL is used only when `UHF_USE_MYSQL=1` is set, in which case `DATABASE_URL` must also be set; if it is missing or the connection fails, the server refuses to start instead of silently falling back to SQLite. Keep the existing Hostinger entry point (`server.js`), startup fix, port and bind address. `mysql.sql` creates missing tables only (enquiries, members, sessions, applications, oauth_pending); existing SQLite records are not copied, so a separate verified migration plan is required before any cutover. Run `npm ci` and `npm test` in the isolated branch; the optional GitHub workflow runs the suite against an isolated MySQL service on pushes to `uhf-staging` only. No production release without explicit approval.
