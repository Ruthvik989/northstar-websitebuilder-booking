# Northstar Studio Booking Application

## Status

Approved by the user to plan and build the full application. Preserve the existing
Editorial Kinetic public site and booking experience.

## Goal

Extend the existing React landing page into a full service-business booking
application with customer accounts, an owner dashboard, automatically
calendar-synchronized appointments, editable studio content, and optional
appointment payments.

## Scope

- Keep the existing responsive public landing page, artwork, motion, copy style,
  intake flow, and WhatsApp follow-up.
- Add optional customer registration/sign-in and a private page for viewing
  booking history and payment status. Guests remain able to book.
- Add an authenticated owner dashboard with lead/booking search, status updates,
  customer details, service and price management, portfolio editing, and basic
  studio copy settings.
- Replace request-only slot selection with real availability from the owner's
  Google Calendar. Create events only after an available slot is reserved
  successfully.
- Support post-quote payments through Razorpay. The owner creates an order for
  the quoted amount; the customer signs in with the booking email and completes
  checkout from the account page. No deposit is collected during initial
  booking. Use test mode until the owner supplies credentials; production
  payments incur provider transaction fees.
- Do not add a notification system beyond existing confirmation UI, calendar
  details, and WhatsApp handoff.

## Architecture

- Frontend: existing React, Vite, TypeScript app hosted on Netlify.
- Authentication and data: Supabase Auth and Postgres on the free tier; enforce
  customer and owner access with Row Level Security.
- Server operations: Supabase Edge Functions for booking, calendar access,
  payment-order creation, and payment verification. Do not expose service-role,
  Google, or Razorpay secrets to the browser.
- Calendar: Google Calendar API with owner OAuth credentials stored as server
  secrets.
- Payments: Razorpay Orders and signature verification, with credentials and
  mode selected through server-side environment configuration.
- Keep monthly service spend at ₹0 on free tiers. External quotas, free-tier
  limits, inactivity policies, and payment transaction fees apply.

## Data model

- `profiles`: authenticated user identity and role.
- `services`: editable public service catalogue and INR pricing.
- `projects`: editable portfolio entries and display order.
- `site_settings`: editable public studio content and operational settings.
- `bookings`: guest or authenticated customer, selected service, booked slot,
  status, calendar event reference, quote amount, and timestamps.
- `payment_orders`: booking, provider order/payment identifiers, quoted amount,
  and verified payment status.

Use database constraints and server-side checks to prevent duplicate active
bookings. Store all appointment instants as UTC and render them in the visitor's
detected timezone and the studio's configured timezone.

## Security and behavior

- Public visitors can read published services, projects, and relevant public
  settings only.
- Customers can read their own profile, bookings, and payments only; guest
  bookings are private to the owner until claimed by the matching email.
- Owner operations require an owner role and server-side authorization.
- Validate all booking/payment input in Edge Functions; verify payment signatures
  server-side and make booking/payment operations idempotent.
- Never trust a client-supplied price, owner role, availability result, or payment
  status.
- Do not claim a slot is booked until the server confirms the calendar event and
  database reservation.
- Keep the existing honeypot, rate limits, accessible errors, and draft behavior
  where applicable.

## Delivery sequence

1. Add Supabase schema migrations, indexes, RLS policies, and Edge Functions.
2. Add typed client API and authentication/session handling.
3. Add customer booking history and payment status views.
4. Add owner dashboard and content/service management.
5. Connect live Google Calendar availability, reservation, and event creation.
6. Add owner-created post-quote Razorpay test-order and verification flow.
7. Update environment examples and deployment/setup documentation.
8. Run build, targeted tests, and local end-to-end checks; document external
   credentials and provider setup the owner must complete.

## Environment and operations

Provide `.env.example` entries for the public Supabase URL/key and document
server-only secrets for Supabase functions, Google Calendar OAuth, and Razorpay.
Keep local secrets in ignored environment files and set production values in
Netlify/Supabase configuration. The existing project has no Git remote; GitHub
connection and Netlify deployment are separate owner setup steps.

## Acceptance criteria

- Existing landing-page visuals and responsive behavior remain intact.
- Guests and signed-in customers can book only available slots; signed-in
  customers can view their booking/payment history.
- Owner-only pages and mutations are protected by authentication and database
  policies.
- Concurrent requests cannot create duplicate active bookings for a slot.
- Google Calendar events and booking state remain consistent when external API
  calls fail or retry.
- Owner-created post-quote Razorpay test orders verify server-side; unverified
  client callbacks never mark a payment as paid.
- Owner-managed services, prices, projects, and copy are reflected on the public
  site without code edits.
- The application builds without configured live credentials, gives explicit
  setup errors when integrations are unavailable, and introduces no paid
  monthly dependency.
