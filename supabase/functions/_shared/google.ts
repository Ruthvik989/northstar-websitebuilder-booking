import { HttpError, requiredEnv } from "./http.ts";

type GoogleBusy = { start: string; end: string };

let cachedToken: { value: string; expiresAt: number } | null = null;

async function accessToken(): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.value;
  const clientId = requiredEnv("GOOGLE_CLIENT_ID");
  const clientSecret = requiredEnv("GOOGLE_CLIENT_SECRET");
  const refreshToken = requiredEnv("GOOGLE_REFRESH_TOKEN");
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || typeof body.access_token !== "string") {
    throw new HttpError(503, "calendar_auth_failed", "Google Calendar authorization failed; check the server OAuth credentials.");
  }
  cachedToken = {
    value: body.access_token,
    expiresAt: Date.now() + Math.max(60, Number(body.expires_in) || 3600) * 1000,
  };
  return cachedToken.value;
}

function calendarId(): string {
  return requiredEnv("GOOGLE_CALENDAR_ID");
}

async function googleRequest(path: string, init: RequestInit = {}): Promise<Response> {
  const token = await accessToken();
  return await fetch(`https://www.googleapis.com/calendar/v3${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...init.headers,
    },
  });
}

export async function busyBetween(start: string, end: string): Promise<GoogleBusy[]> {
  const id = calendarId();
  const response = await googleRequest("/freeBusy", {
    method: "POST",
    body: JSON.stringify({
      timeMin: start,
      timeMax: end,
      items: [{ id }],
    }),
  });
  const body = await response.json().catch(() => ({}));
  const calendar = body.calendars?.[id];
  if (!response.ok || !calendar || calendar.errors?.length) {
    throw new HttpError(503, "calendar_unavailable", "Google Calendar availability could not be checked.");
  }
  return Array.isArray(calendar.busy)
    ? calendar.busy.filter((entry: GoogleBusy) => typeof entry.start === "string" && typeof entry.end === "string")
    : [];
}

export async function createCalendarEvent(input: {
  bookingId: string;
  eventId: string;
  summary: string;
  description: string;
  start: string;
  end: string;
  timezone: string;
}): Promise<{ id: string; htmlLink?: string }> {
  const id = calendarId();
  const path = `/calendars/${encodeURIComponent(id)}/events?sendUpdates=none`;
  const resource = {
    id: input.eventId,
    summary: input.summary,
    description: input.description,
    start: { dateTime: input.start, timeZone: input.timezone },
    end: { dateTime: input.end, timeZone: input.timezone },
    extendedProperties: { private: { northstarBookingId: input.bookingId } },
  };
  const response = await googleRequest(path, { method: "POST", body: JSON.stringify(resource) });
  const body = await response.json().catch(() => ({}));
  if (response.ok && typeof body.id === "string") return { id: body.id, htmlLink: body.htmlLink };

  if (response.status === 409) {
    const existing = await googleRequest(`/calendars/${encodeURIComponent(id)}/events/${encodeURIComponent(input.eventId)}`);
    const event = await existing.json().catch(() => ({}));
    if (existing.ok && event.extendedProperties?.private?.northstarBookingId === input.bookingId) {
      return { id: event.id, htmlLink: event.htmlLink };
    }
  }
  throw new HttpError(503, "calendar_event_failed", "Google Calendar could not create the booking event.");
}

export async function existingCalendarEvent(
  eventId: string,
  bookingId: string,
): Promise<{ id: string; htmlLink?: string } | null> {
  const id = calendarId();
  const response = await googleRequest(
    `/calendars/${encodeURIComponent(id)}/events/${encodeURIComponent(eventId)}`,
  );
  if (response.status === 404 || response.status === 410) return null;
  const event = await response.json().catch(() => ({}));
  if (!response.ok) throw new HttpError(503, "calendar_unavailable", "Google Calendar could not be checked.");
  if (event.extendedProperties?.private?.northstarBookingId !== bookingId) {
    throw new HttpError(503, "calendar_event_conflict", "A different calendar event uses the booking event identifier.");
  }
  return { id: event.id, htmlLink: event.htmlLink };
}

export async function deleteCalendarEvent(eventId: string): Promise<void> {
  const id = calendarId();
  const response = await googleRequest(
    `/calendars/${encodeURIComponent(id)}/events/${encodeURIComponent(eventId)}`,
    { method: "DELETE" },
  );
  if (!response.ok && response.status !== 404 && response.status !== 410) {
    throw new HttpError(503, "calendar_cleanup_failed", "The incomplete calendar event could not be removed.");
  }
}
