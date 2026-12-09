import { busyBetween, createCalendarEvent, deleteCalendarEvent, existingCalendarEvent } from "../_shared/google.ts";
import {
  adminJson,
  adminRequest,
  corsHeaders,
  errorFromPostgres,
  fail,
  HttpError,
  isoDate,
  json,
  optionalUser,
  readJson,
  requireMethod,
  rpc,
  sha256Hex,
  text,
  uuid,
  uuidFromHex,
} from "../_shared/http.ts";

type Booking = {
  id: string;
  status: string;
  name: string;
  email: string;
  company: string;
  client_type: string;
  services: string[];
  brief: string;
  slot_start: string;
  slot_end: string;
  timezone: string;
  calendar_event_id: string | null;
  calendar_event_url: string | null;
};

function nullableAmount(value: unknown, label: string): number | null {
  if (value === undefined || value === null || value === "") return null;
  if (!Number.isSafeInteger(value) || (value as number) < 0 || (value as number) > 1_000_000_000) {
    throw new HttpError(400, "invalid_input", `${label} must be a non-negative whole-rupee amount.`);
  }
  return value;
}

function stringArray(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > 12 || value.some((entry) => typeof entry !== "string" || entry.length > 120)) {
    throw new HttpError(400, "invalid_input", "services must be an array of up to 12 short strings.");
  }
  return value.map((entry) => (entry as string).trim()).filter(Boolean);
}

function validTimezone(value: string): string {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value }).format();
    return value;
  } catch {
    throw new HttpError(400, "invalid_input", "timezone must be a valid IANA timezone.");
  }
}

async function reserve(args: Record<string, unknown>): Promise<{ booking: Booking; reused: boolean }> {
  const response = await adminRequest("/rest/v1/rpc/reserve_booking", {
    method: "POST",
    body: JSON.stringify(args),
  });
  const body = await response.text();
  if (!response.ok) throw errorFromPostgres(response, body);
  return JSON.parse(body);
}

async function finalize(bookingId: string, eventId: string | null, eventUrl: string | null, status: "confirmed" | "failed") {
  await rpc("finalize_booking_calendar", {
    p_booking_id: bookingId,
    p_calendar_event_id: eventId,
    p_calendar_event_url: eventUrl,
    p_status: status,
  });
}

function responseFor(booking: Booking): Response {
  return json({
    booking: {
      id: booking.id,
      status: booking.status,
      ...(booking.calendar_event_url ? { calendarEventUrl: booking.calendar_event_url } : {}),
    },
  });
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  let booking: Booking | null = null;
  let createdEvent: { id: string; htmlLink?: string } | null = null;
  try {
    requireMethod(request);
    const body = await readJson(request);
    if (typeof body._gotcha === "string" && body._gotcha.trim()) {
      throw new HttpError(400, "spam_detected", "The booking could not be accepted.");
    }

    const user = await optionalUser(request);
    const name = text(body.name, "name", 160, true);
    const email = text(body.email, "email", 320, true).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, "invalid_input", "email must be valid.");
    if (user && (!user.email || user.email.toLowerCase() !== email)) {
      throw new HttpError(403, "email_mismatch", "Book with the email address linked to your signed-in account.");
    }
    const phone = text(body.phone, "phone", 40);
    const company = text(body.company, "company", 200);
    const clientType = text(body.clientType, "clientType", 100);
    const services = stringArray(body.services);
    if (!clientType || services.length === 0) {
      throw new HttpError(400, "invalid_input", "Choose a client type and at least one service.");
    }
    const phoneDigits = phone.replace(/\D/g, "");
    if (phoneDigits.length < 7 || phoneDigits.length > 14) {
      throw new HttpError(400, "invalid_input", "phone must contain between 7 and 14 digits.");
    }
    const budgetMode = text(body.budgetMode, "budgetMode", 40);
    const priceMode = text(body.priceMode, "priceMode", 40);
    const presetLabel = text(body.presetLabel, "presetLabel", 160);
    const presetMin = nullableAmount(body.presetMin, "presetMin");
    const presetMax = nullableAmount(body.presetMax, "presetMax");
    const budgetAmount = nullableAmount(body.budgetAmount, "budgetAmount");
    if (presetMin !== null && presetMax !== null && presetMax < presetMin) {
      throw new HttpError(400, "invalid_input", "presetMax cannot be below presetMin.");
    }
    if (typeof body.budgetFlexible !== "boolean") {
      throw new HttpError(400, "invalid_input", "budgetFlexible must be a boolean.");
    }
    if (budgetMode === "preset" && priceMode === "range") {
      if (body.budgetFlexible || budgetAmount !== null || presetMin === null) {
        throw new HttpError(400, "invalid_budget", "Range budgets require preset bounds and cannot include an exact amount.");
      }
    } else if (budgetMode === "custom" && priceMode === "custom") {
      if (body.budgetFlexible || budgetAmount === null || budgetAmount <= 0 || presetMin !== null || presetMax !== null) {
        throw new HttpError(400, "invalid_budget", "Custom budgets require a whole-rupee amount and no preset bounds.");
      }
    } else if (budgetMode === "flexible" && priceMode === "flexible") {
      if (!body.budgetFlexible || budgetAmount !== null || presetMin !== null || presetMax !== null) {
        throw new HttpError(400, "invalid_budget", "Flexible budgets cannot include an amount or range bounds.");
      }
    } else {
      throw new HttpError(400, "invalid_budget", "Choose a valid budget mode.");
    }
    const timeline = text(body.timeline, "timeline", 240, true);
    const brief = text(body.brief, "brief", 600, true);
    if (brief.length < 20) throw new HttpError(400, "invalid_input", "brief must contain at least 20 characters.");
    const slotStart = isoDate(body.slotStart, "slotStart");
    const slotEnd = isoDate(body.slotEnd, "slotEnd");
    const slotDuration = Date.parse(slotEnd) - Date.parse(slotStart);
    const istParts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(slotStart));
    const istHour = Number(istParts.find((part) => part.type === "hour")?.value);
    const istMinute = Number(istParts.find((part) => part.type === "minute")?.value);
    if (Date.parse(slotStart) <= Date.now()
      || Date.parse(slotStart) > Date.now() + 15 * 24 * 60 * 60 * 1000
      || slotDuration !== 30 * 60 * 1000
      || new Date(slotStart).getUTCMinutes() % 30 !== 0
      || istHour < 10 || istHour > 16 || (istMinute !== 0 && istMinute !== 30)) {
      throw new HttpError(400, "invalid_slot", "Choose a future 30-minute slot within the next 14 days.");
    }
    const timezone = validTimezone(text(body.timezone, "timezone", 100) || "UTC");
    const headerKey = request.headers.get("idempotency-key");
    const suppliedKey = body.idempotencyKey ?? headerKey;
    const idempotencyKey = suppliedKey === undefined
      ? uuidFromHex(await sha256Hex(JSON.stringify({ ...body, userId: user?.id ?? null })))
      : uuid(suppliedKey, "idempotencyKey");

    const result = await reserve({
      p_idempotency_key: idempotencyKey,
      p_customer_id: user?.id ?? null,
      p_name: name,
      p_email: email,
      p_phone: phone,
      p_company: company,
      p_client_type: clientType,
      p_services: services,
      p_budget_mode: budgetMode,
      p_price_mode: priceMode,
      p_preset_label: presetLabel,
      p_preset_min: presetMin,
      p_preset_max: presetMax,
      p_budget_amount: budgetAmount,
      p_budget_flexible: body.budgetFlexible,
      p_timeline: timeline,
      p_brief: brief,
      p_slot_start: slotStart,
      p_slot_end: slotEnd,
      p_timezone: timezone,
    });
    booking = result.booking;
    if (booking.status === "confirmed") return responseFor(booking);
    if (booking.status !== "pending_calendar") {
      throw new HttpError(409, "booking_not_pending", "This booking request is no longer active.");
    }

    const eventId = (await sha256Hex(`northstar-calendar:${booking.id}`)).slice(0, 40);
    createdEvent = await existingCalendarEvent(eventId, booking.id);
    if (!createdEvent) {
      const calendarBusy = await busyBetween(slotStart, slotEnd);
      if (calendarBusy.some((interval) => Date.parse(interval.start) < Date.parse(slotEnd)
        && Date.parse(interval.end) > Date.parse(slotStart))) {
        throw new HttpError(409, "slot_unavailable", "That time is no longer available.");
      }
      createdEvent = await createCalendarEvent({
        bookingId: booking.id,
        eventId,
        summary: `${booking.name} — ${booking.services.join(", ") || "Studio consultation"}`,
        description: [
          `Booking ID: ${booking.id}`,
          `Email: ${booking.email}`,
          booking.company ? `Company: ${booking.company}` : "",
          booking.client_type ? `Client type: ${booking.client_type}` : "",
          booking.brief ? `Brief: ${booking.brief}` : "",
        ].filter(Boolean).join("\n"),
        start: booking.slot_start,
        end: booking.slot_end,
        timezone: booking.timezone,
      });
    }

    try {
      await finalize(booking.id, createdEvent.id, createdEvent.htmlLink ?? null, "confirmed");
    } catch (error) {
      const current = await adminJson<Booking[]>(
        `/rest/v1/bookings?id=eq.${encodeURIComponent(booking.id)}&select=id,status,name,email,company,client_type,services,brief,slot_start,slot_end,timezone,calendar_event_id,calendar_event_url&limit=1`,
      ).catch(() => []);
      if (current[0]?.status === "confirmed") return responseFor(current[0]);
      await deleteCalendarEvent(createdEvent.id).catch((cleanupError) => console.error("Calendar compensation failed", cleanupError));
      await finalize(booking.id, null, null, "failed").catch((failureError) => console.error("Booking failure state update failed", failureError));
      throw error;
    }
    booking.status = "confirmed";
    booking.calendar_event_id = createdEvent.id;
    booking.calendar_event_url = createdEvent.htmlLink ?? null;
    return responseFor(booking);
  } catch (error) {
    if (booking?.status === "pending_calendar" && !createdEvent) {
      await finalize(booking.id, null, null, "failed").catch((failureError) => console.error("Booking failure state update failed", failureError));
    }
    return fail(error);
  }
});
