import { busyBetween } from "../_shared/google.ts";
import {
  adminJson,
  corsHeaders,
  fail,
  HttpError,
  isoDate,
  json,
  readJson,
  requireMethod,
} from "../_shared/http.ts";

type Interval = { start: string; end: string };

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    requireMethod(request);
    const body = await readJson(request);
    const start = isoDate(body.start, "start");
    const end = isoDate(body.end, "end");
    const startMs = Date.parse(start);
    const endMs = Date.parse(end);
    if (endMs <= startMs || endMs - startMs > 31 * 24 * 60 * 60 * 1000) {
      throw new HttpError(400, "invalid_range", "end must be after start and the range cannot exceed 31 days.");
    }

    const query = `/rest/v1/bookings?select=slot_start,slot_end&slot_start=lt.${encodeURIComponent(end)}&slot_end=gt.${encodeURIComponent(start)}&status=in.%28pending_calendar%2Cconfirmed%29`;
    const bookings = await adminJson<Array<{ slot_start: string; slot_end: string }>>(query);
    const calendarBusy = await busyBetween(start, end);
    const intervals: Interval[] = [
      ...calendarBusy,
      ...bookings.map((booking) => ({ start: booking.slot_start, end: booking.slot_end })),
    ]
      .map((item) => ({
        start: new Date(Math.max(startMs, Date.parse(item.start))).toISOString(),
        end: new Date(Math.min(endMs, Date.parse(item.end))).toISOString(),
      }))
      .filter((item) => Date.parse(item.end) > Date.parse(item.start))
      .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));

    const busy: Interval[] = [];
    for (const interval of intervals) {
      const previous = busy[busy.length - 1];
      if (previous && Date.parse(interval.start) <= Date.parse(previous.end)) {
        previous.end = new Date(Math.max(Date.parse(previous.end), Date.parse(interval.end))).toISOString();
      } else {
        busy.push(interval);
      }
    }
    return json({ busy });
  } catch (error) {
    return fail(error);
  }
});
