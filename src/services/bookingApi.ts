export interface BookingRequest {
  name: string;
  email: string;
  phone: string;
  company: string;
  clientType: string;
  services: string[];
  budgetMode: 'preset' | 'custom' | 'flexible';
  priceMode: 'range' | 'custom' | 'flexible';
  presetLabel: string;
  presetMin: number | null;
  presetMax: number | null;
  budgetAmount: number | null;
  budgetFlexible: boolean;
  timeline: string;
  brief: string;
  slotDate: string;
  slotTime: string;
  timezone: string;
  submittedAt: string;
  _gotcha: string;
}

export type BookingErrorCode = 'missing_endpoint' | 'validation' | 'rate_limited' | 'quota' | 'network' | 'server' | 'timeout';
export type BookingResult =
  | { ok: true }
  | { ok: false; error: string; code: BookingErrorCode; fieldErrors?: Record<string, string> };

export const MISSING_ENDPOINT_MESSAGE = "Booking isn't connected yet. Please try again later or contact us on WhatsApp.";
export const TEMPORARY_UNAVAILABLE_MESSAGE = 'Bookings are temporarily unavailable. Please try again later or contact us on WhatsApp.';

const FIELD_NAME_MAP: Record<string, string> = {
  name: 'name',
  email: 'email',
  phone: 'phone',
  company: 'company',
  clienttype: 'clientType',
  services: 'services',
  budget: 'budget',
  budgetamount: 'customBudget',
  budgetflexible: 'budget',
  budgetmode: 'budget',
  pricemode: 'budget',
  presetlabel: 'budget',
  presetmin: 'budget',
  presetmax: 'budget',
  custombudget: 'customBudget',
  timeline: 'timeline',
  brief: 'brief',
  slotdate: 'date',
  slottime: 'time',
  date: 'date',
  time: 'time',
};

function parseErrorBody(text: string): { messages: string[]; fieldErrors: Record<string, string> } {
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    // Keep a plain-text error body available for quota detection.
  }

  const messages: string[] = [];
  const fieldErrors: Record<string, string> = {};
  if (typeof body === 'string') {
    if (body.trim()) messages.push(body.trim());
  } else if (body && typeof body === 'object') {
    const data = body as { message?: unknown; error?: unknown; errors?: unknown };
    if (typeof data.message === 'string') messages.push(data.message);
    if (typeof data.error === 'string') messages.push(data.error);
    if (Array.isArray(data.errors)) {
      for (const item of data.errors) {
        if (typeof item === 'string') {
          messages.push(item);
          continue;
        }
        if (!item || typeof item !== 'object') continue;
        const error = item as { field?: unknown; message?: unknown };
        if (typeof error.message !== 'string' || !error.message.trim()) continue;
        messages.push(error.message);
        if (typeof error.field === 'string') {
          const fieldName = error.field.toLowerCase();
          const mappedField = Object.prototype.hasOwnProperty.call(FIELD_NAME_MAP, fieldName)
            ? FIELD_NAME_MAP[fieldName]
            : undefined;
          if (mappedField) {
            fieldErrors[mappedField] = fieldErrors[mappedField]
              ? `${fieldErrors[mappedField]} ${error.message}`
              : error.message;
          }
        }
      }
    }
  }
  return { messages, fieldErrors };
}

function isQuotaResponse(messages: string[]): boolean {
  return /(quota|monthly.{0,30}(submission|request|cap|limit)|(submission|request).{0,30}(limit|quota)|limit.{0,30}exceeded|free plan.{0,30}(limit|cap))/i.test(messages.join(' '));
}

async function getErrorDetails(response: Response): Promise<{ messages: string[]; fieldErrors: Record<string, string> }> {
  try {
    return parseErrorBody(await response.text());
  } catch {
    return { messages: [], fieldErrors: {} };
  }
}

let missingEndpointWarningShown = false;

export function isBookingEndpointConfigured(): boolean {
  const configured = Boolean(import.meta.env.VITE_FORMSPREE_ENDPOINT?.trim());
  if (!configured && import.meta.env.DEV && !missingEndpointWarningShown) {
    console.warn('VITE_FORMSPREE_ENDPOINT is missing; booking submissions are disabled.');
    missingEndpointWarningShown = true;
  }
  return configured;
}

export async function submitBooking(payload: BookingRequest): Promise<BookingResult> {
  if (payload._gotcha.trim()) {
    return { ok: false, error: 'We could not verify this request. Please review the form and try again.', code: 'validation' };
  }
  const endpoint = import.meta.env.VITE_FORMSPREE_ENDPOINT?.trim();
  if (!endpoint) return { ok: false, error: MISSING_ENDPOINT_MESSAGE, code: 'missing_endpoint' };

  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return { ok: false, error: MISSING_ENDPOINT_MESSAGE, code: 'missing_endpoint' };
  }
  if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== 'formspree.io' || url.username || url.password) {
    return { ok: false, error: MISSING_ENDPOINT_MESSAGE, code: 'missing_endpoint' };
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(url.toString(), {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!response.ok) {
      const { messages, fieldErrors } = await getErrorDetails(response);
      if (isQuotaResponse(messages)) {
        return { ok: false, error: TEMPORARY_UNAVAILABLE_MESSAGE, code: 'quota' };
      }
      if (response.status === 429) {
        return { ok: false, error: TEMPORARY_UNAVAILABLE_MESSAGE, code: 'rate_limited' };
      }
      if (response.status === 422 || (response.status >= 400 && response.status < 500)) {
        return {
          ok: false,
          error: 'Please check the highlighted fields and try again.',
          code: 'validation',
          fieldErrors,
        };
      }
      if (response.status >= 500) {
        return {
          ok: false,
          error: 'We could not send your request. Your details are saved—please use the retry button to try again.',
          code: 'server',
        };
      }
      return {
        ok: false,
        error: 'We could not send your request. Your details are saved—please try again.',
        code: 'server',
      };
    }
    return { ok: true };
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return {
        ok: false,
        error: 'The request timed out. Your details are saved—please use the retry button to try again.',
        code: 'timeout',
      };
    }
    return {
      ok: false,
      error: 'We could not reach the booking service. Your details are saved—please use the retry button to try again.',
      code: 'network',
    };
  } finally {
    window.clearTimeout(timeout);
  }
}
