# Northstar Studio — Editorial Kinetic booking app

A bone-and-ink React app with oversized editorial typography, an interactive dot canvas, responsive navigation, and a three-step booking intake. When Supabase and Google Calendar are configured, it checks live availability and reserves appointments. Without that backend, an optional Formspree endpoint provides the request-only fallback; it never claims a slot is booked.

## Run locally

```bash
npm install
npm run dev
```

Open the localhost URL printed by Vite. Create a local environment file from `.env.example` when setting up the booking app:

```bash
Copy-Item .env.example .env.local
```

On macOS/Linux, use `cp .env.example .env.local`.
Set the public frontend values in `.env.local`, then restart Vite after changing environment variables. Supabase is optional for local visual work; without Supabase, set a Formspree endpoint to accept request-only submissions. With neither backend configured, the form still validates but does not submit.

## Project structure

```text
src/
  components/
    BookingSection.tsx
    Cursor.tsx
    Hero.tsx
    HeroCanvas.tsx
    Nav.tsx
    ProjectArtwork.tsx
    Ticker.tsx
  config/contact.config.ts
  services/bookingApi.ts
  services/studioApi.ts
  services/supabase.ts
  auth/useAuth.ts
  pages/AccountPage.tsx
  pages/AdminPage.tsx
  App.tsx
  tokens.css
  styles.css
  types.ts
.env.example
supabase/
netlify.toml
index.html
vite.config.ts
```

## Full application setup

The public page remains usable without credentials. Configure these free-tier services to enable the private app:

1. Create a Supabase project on its free plan. In Supabase Auth, enable email magic links and set the Site URL plus redirect URLs for your local Vite origin and deployed Netlify domain.
2. Install the Supabase CLI, authenticate, link the project, and apply the checked-in schema:

   ```bash
   npx supabase login
   npx supabase link --project-ref YOUR_PROJECT_REF
   npx supabase db push
   ```

3. Configure Google Calendar OAuth with Calendar read/write access. Obtain a refresh token for the studio calendar and set the server-side Supabase Function secrets:

   ```bash
   npx supabase secrets set SUPABASE_URL=https://YOUR_PROJECT.supabase.co
   npx supabase secrets set SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY
   npx supabase secrets set GOOGLE_CLIENT_ID=YOUR_GOOGLE_OAUTH_CLIENT_ID
   npx supabase secrets set GOOGLE_CLIENT_SECRET=YOUR_GOOGLE_OAUTH_CLIENT_SECRET
   npx supabase secrets set GOOGLE_REFRESH_TOKEN=YOUR_GOOGLE_REFRESH_TOKEN
   npx supabase secrets set GOOGLE_CALENDAR_ID=YOUR_CALENDAR_ID
   ```

   Deploy the Edge Functions:

   ```bash
   npx supabase functions deploy availability
   npx supabase functions deploy create-booking
   npx supabase functions deploy create-quote-order
   npx supabase functions deploy verify-payment
   ```

4. Create/configure a Razorpay account and start in Test Mode. Set `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` as Supabase Function secrets. Put only the public key ID in `VITE_RAZORPAY_KEY_ID` locally and in Netlify. Payment providers may charge transaction fees for real payments even when the app and hosting use free tiers.
5. Add the public values from `.env.example` to `.env.local` for local work. Never use the Supabase service-role key, Google credentials, or Razorpay secret in a `VITE_*` variable or browser code.
6. Provision the studio owner explicitly after that owner has requested an email sign-in link and their profile exists:

   ```sql
   update public.profiles
   set role = 'owner'
   where lower(email) = lower('OWNER_EMAIL@example.com');
   ```

   Public registration always creates a `customer`; no signup form can grant owner access.

The owner console is at `/admin`; client history and quote checkout are at `/account`. Guests can book without signing in. Customers can use the booking email to sign in and view matching guest bookings. The owner creates a quote order only after confirming the calendar booking; the customer can then sign in and pay it. No email/WhatsApp notification service is configured, so the owner must share account/payment instructions with the client manually.

Calendar and payment integrations require owner credentials and cannot be verified from a clean checkout. Supabase, Google Calendar, Razorpay, and Netlify enforce their own quotas, free-tier rules, and account requirements.

## Formspree (free tier)

1. Create a form on [Formspree](https://formspree.io/) and set its notification email.
2. Copy that form's endpoint into `VITE_FORMSPREE_ENDPOINT` in `.env.local`.
3. Submit a test request and verify receipt in your Formspree account.

The endpoint is public client-side configuration, not a secret. Do not put private keys or credentials in `VITE_*` variables. The request form includes a honeypot and a client-side limit of three attempts per ten minutes; neither replaces provider-side spam controls. Preset budgets send `presetMin` and `presetMax` in whole rupees, while `budgetAmount` stays `null`. Custom budgets send an integer `budgetAmount` and null preset bounds. “Not sure” is sent as flexible with null bounds and amount.

### Formspree submission limits

The Formspree free plan caps monthly submissions. Repeated reviewer testing may hit that cap; use a test booking sparingly, or contact the studio if the form stops accepting entries. Check Formspree's current plan terms for the latest limit.

### Sheet columns

Use these column names in this order to match the JSON payload sent by the form:

1. `name`
2. `email`
3. `phone`
4. `company`
5. `clientType`
6. `services`
7. `budgetMode`
8. `priceMode`
9. `presetLabel`
10. `presetMin`
11. `presetMax`
12. `budgetAmount`
13. `budgetFlexible`
14. `timeline`
15. `brief`
16. `slotDate`
17. `slotTime`
18. `timezone`
19. `_gotcha`
20. `submittedAt`

The WhatsApp contact is configured in `src/config/contact.config.ts` in international format using digits only, without `+` or spaces.

## Booking behavior

The date strip displays the next 14 days and uses 30-minute IST slots. With Supabase configured, the app reads Google Calendar busy times and the Edge Function checks availability again before it creates an event. A database exclusion constraint also prevents overlapping app bookings. If Calendar is unavailable, live-booking submission stays blocked rather than offering an unverified time. Without Supabase, Formspree remains a request-only fallback and the visitor is told the time is not confirmed.

The separate Google Calendar template link on the request-only confirmation is only a personal reminder; it does not reserve a slot.

## Deploy to Netlify

```bash
npm run build
```

1. Push the project to a GitHub repository.
2. In Netlify, click **Add new site → Import an existing project** and connect the repository.
3. Set the build command to `npm run build` and the publish directory to `dist` (also configured in `netlify.toml`).
4. Before the first deploy, add the applicable public build variables under **Site configuration → Environment variables**:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `VITE_RAZORPAY_KEY_ID` (when enabling customer checkout)
   - `VITE_FORMSPREE_ENDPOINT` (only when using request-only Formspree fallback)
5. Trigger a new deploy after any environment-variable change because Vite inlines the value at build time.

The `netlify.toml` SPA redirect serves `index.html` for client-side routes and prevents refreshes from returning a 404.

### Before launch

- Replace `YOUR-NETLIFY-DOMAIN` in `index.html` with the deployed site domain for the Open Graph and Twitter URLs.
- Confirm the Supabase public values and the server-side Supabase/Google/Razorpay secrets are configured.
- Confirm `VITE_RAZORPAY_KEY_ID` is set if customer quote checkout is enabled. `VITE_FORMSPREE_ENDPOINT` is only needed for the request-only fallback.
- Trigger a new deploy after updating the domain or environment variable.

## Troubleshooting

| Issue | What to check |
| --- | --- |
| Booking isn't connected | Configure `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` for live booking, or set `VITE_FORMSPREE_ENDPOINT` for request-only fallback, then redeploy. |
| Submission rejected | Check the Formspree dashboard for field errors, then review the highlighted form fields. |
| Rate limited | Wait 10 minutes before trying again. |
| Quota reached | The Formspree monthly limit may have been reached; upgrade the plan or wait for the monthly reset. |
| WhatsApp opens the wrong chat | Check the number in `src/config/contact.config.ts`. |
| Refresh shows 404 | Confirm `netlify.toml` includes the `/*` to `/index.html` redirect with status `200`. |

### Post-deploy checklist

- Submit one test booking on the live URL and confirm the booking and calendar event, or confirm the request in Formspree if using fallback.
- Test a quote order in Razorpay Test Mode and verify checkout from `/account`.
- Click the WhatsApp link and verify the pre-filled message.
- Check the page at 360px wide and confirm there is no horizontal page overflow.
- Social preview tools cache results; refresh the page in Facebook Sharing Debugger or LinkedIn Post Inspector after changing the metadata or image.

## Edit the studio content

- Studio name, hero copy, contact information, service options, and portfolio concepts are starter copy; edit `src/components/Nav.tsx`, `src/components/Hero.tsx`, and `src/components/BookingSection.tsx`.
- Once Supabase is configured, manage published services, pricing, portfolio entries, and page copy from `/admin`.
- Replace the example hero trust metrics in `src/components/Hero.tsx` with verified studio figures before publishing.
- Update the WhatsApp contact in `src/config/contact.config.ts` if the studio's number changes.
- The displayed date/time is IST. The form also includes the visitor's automatically detected IANA timezone label with the request.

## Notes

- With Supabase and Google Calendar configured, a slot is confirmed only after the Edge Function creates the event. Without them, the Formspree fallback creates a **booking request only** and asks the studio to confirm availability.
- Draft values and the current form step are stored in the visitor's browser localStorage and can be removed by clearing site data.
- The Google Calendar template link shown after a Formspree request is a personal reminder; it does not reserve anything.
