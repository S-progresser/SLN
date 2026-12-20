# SLN Agro | Farm to Market

A Vercel-ready version of the SLN Agro jaggery marketing, consumer order request, B2B trade enquiry, supplier registration and operations workspace website.

## Deployment status
- The original ChatGPT Site remains unchanged and private.
- A dedicated Supabase project was created in Mumbai and provisioned with a protected requests database and a server-side Edge Function.
- This version uses the existing Supabase project's publishable client key. No private API keys are committed.
- GitHub and Vercel deployment require authorization from their respective accounts.

## GitHub and Vercel (no framework required)
1. Use the GitHub repository `S-progresser/SLN`; GitHub repository visibility is controlled by its owner.
2. Extract this project and upload the files at the repository root. Alternatively, run:
   ```bash
   git init
   git add .
   git commit -m "Initial SLN Agro Vercel site"
   git branch -M main
   git remote add origin https://github.com/S-progresser/SLN.git
   git push -u origin main
   ```
3. Visit https://vercel.com/new and import your GitHub repository. Set Framework Preset to Other, Build Command to `npm run build`, Output Directory to `public`. `vercel.json` already specifies these options.
4. Deploy. In Supabase Dashboard > Authentication > URL Configuration, set **Site URL** to your exact Vercel deployment URL (not a guessed URL). Add permitted preview or custom redirects only as needed. The owner email allowlist has been provisioned using the connected GitHub account's verified email. If this is not the Supabase organization's authorized email, change it in the protected owner table yourself or ask for help. Supabase's default SMTP only sends to organization member addresses; configure production SMTP if required.
5. Open the site's Operations Workspace and request a magic-link email. Open the link to sign in. Only the registered verified-email owner can list, edit and export requests. If you configure the Auth email template to use a verification code rather than magic link, the code form also supports that.

## Source
- `public/`: original storefront, branding, product catalogue, product photographs, customer forms and owner workspace.
- `supabase/functions/sln-agro/`: validation, server-side pricing, request intake and authenticated management API.
- `supabase/schema.sql`: database schema reference (already applied to dedicated project).
- `RESEARCH.md`: industry comparison and original design assumptions.

## Test
`npm test` validates server-side prices and form handling. `npm run build` verifies static assets.

## Launch notes
Product catalogue and prices are indicative, original photography is generated, orders are non-binding, and payments, tax invoicing and shipping are not integrated. This is a new data store; the original ChatGPT Site's data was not migrated. Before collecting real customer information, verify the deployed API, email sign-in, retention/deletion practices, rate limits, pricing, legal terms and food certifications. The admin inbox fetches up to 2,000 recent records. Use appropriate hosting and database plans for commercial use.

## Customer accounts and transactional notifications
The upgraded site requires a verified-email account before any customer enquiry, quotation, supplier registration or order request. The server validates the Supabase user independently of the browser. A one-time code is sent through Resend using native Supabase Auth-generated OTPs; this avoids the built-in SMTP recipient restriction and does not rely on redirect URLs. The owner's existing authentication fallback remains available when mail isn't configured, provided the Site URL is set appropriately.

### Activate email service (required before enabling public sign-in)
1. Set up a transactional email account with Resend and verify a custom sending domain. Check current free-tier eligibility and sender rules. Do not choose a paid plan unless you intend to pay for it.
2. Under Supabase > Edge Functions > Secrets, add `RESEND_API_KEY` (transactional API key), `SLN_EMAIL_SENDER` (verified sender email), and `SLN_NOTIFICATION_EMAIL` (owner's desired inbox). Never put credentials or owner inbox in source control, browser code, or chat. The Edge Function automatically uses these secrets. For public OTP sign-in only, set `SLN_PUBLIC_EMAIL_OTP_ENABLED` to `true` after verifying a custom sending domain and testing customer email delivery. The Resend test sender `onboarding@resend.dev` only reaches the account owner, not arbitrary visitors. The function's provider acceptance is tracked in the database, not a guarantee of delivery. Existing enquiries are retained and may be retried by an authenticated owner via the workspace.
3. Apply `supabase/notification-upgrade.sql` to the existing project's schema before deploying the upgraded function. The file is already included in the fresh-project schema.
4. Verify via a real test customer login and enquiry, and check the personal inbox. No real enquiry form should be advertised as working until email configuration and login are verified.
