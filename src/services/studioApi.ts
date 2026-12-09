import { requireSupabase } from './supabase';
import type { BookingRequest } from './bookingApi';

export interface StudioService {
  id: string;
  slug: string;
  name: string;
  description: string;
  price_min: number | null;
  price_max: number | null;
  currency: string;
  is_published: boolean;
  sort_order: number;
}

export interface ProjectRecord {
  id: string;
  title: string;
  category: string;
  summary: string;
  image_url: string | null;
  is_published: boolean;
  sort_order: number;
}

export interface BookingRecord {
  id: string;
  customer_id: string | null;
  name: string;
  email: string;
  phone: string;
  company: string;
  client_type: string;
  services: string[];
  budget_mode: string;
  preset_label: string;
  budget_amount: number | null;
  budget_flexible: boolean;
  timeline: string;
  brief: string;
  slot_start: string;
  slot_end: string;
  status: 'pending_calendar' | 'confirmed' | 'cancelled' | 'failed';
  lead_status: 'new' | 'contacted' | 'qualified' | 'quoted' | 'won' | 'lost';
  calendar_event_id: string | null;
  calendar_event_url: string | null;
  created_at: string;
  timezone: string;
}

export interface PaymentOrderRecord {
  id: string;
  booking_id: string;
  amount_paise: number;
  currency: string;
  status: 'creating' | 'created' | 'authorized' | 'paid' | 'failed';
  razorpay_order_id: string | null;
  razorpay_payment_id: string | null;
  created_at: string;
}

export interface AvailabilityResponse {
  busy: Array<{ start: string; end: string }>;
}

export interface BookingResponse {
  booking: {
    id: string;
    status: string;
    calendarEventUrl?: string;
  };
}

async function functionErrorMessage(issue: unknown, fallback: string): Promise<string> {
  if (issue && typeof issue === 'object' && 'context' in issue && issue.context instanceof Response) {
    try {
      const body = await issue.context.clone().json() as { error?: { message?: unknown } };
      if (typeof body.error?.message === 'string') return body.error.message;
    } catch {
      // Fall back to the SDK error when the function response is not JSON.
    }
  }
  return issue instanceof Error && issue.message ? issue.message : fallback;
}

export async function fetchCalendarAvailability(start: string, end: string): Promise<AvailabilityResponse> {
  const { data, error } = await requireSupabase().functions.invoke<AvailabilityResponse>('availability', {
    body: { start, end },
  });
  if (error) throw new Error(await functionErrorMessage(error, 'Could not load calendar availability.'));
  if (!data || !Array.isArray(data.busy) || data.busy.some((interval) =>
    !interval || typeof interval.start !== 'string' || typeof interval.end !== 'string'
    || !Number.isFinite(Date.parse(interval.start)) || !Number.isFinite(Date.parse(interval.end))
    || Date.parse(interval.end) <= Date.parse(interval.start))) {
    throw new Error('Calendar availability returned an invalid response.');
  }
  return data;
}

export async function createCalendarBooking(payload: BookingRequest & { slotStart: string; slotEnd: string; idempotencyKey: string }): Promise<BookingResponse> {
  const { data, error } = await requireSupabase().functions.invoke<BookingResponse>('create-booking', { body: payload });
  if (error) throw new Error(await functionErrorMessage(error, 'Could not complete the calendar booking.'));
  if (!data?.booking?.id || data.booking.status !== 'confirmed') {
    throw new Error('The calendar did not confirm this booking. Please refresh availability and try another slot.');
  }
  return data;
}

export async function getOwnerBookings(): Promise<BookingRecord[]> {
  const { data, error } = await requireSupabase()
    .from('bookings')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as BookingRecord[];
}

export async function updateBookingLeadStatus(id: string, status: BookingRecord['lead_status']): Promise<void> {
  const { error } = await requireSupabase().from('bookings').update({ lead_status: status }).eq('id', id);
  if (error) throw error;
}

export async function getCustomerBookings(): Promise<BookingRecord[]> {
  const { data, error } = await requireSupabase().rpc('get_my_bookings');
  if (error) throw error;
  return (data ?? []) as BookingRecord[];
}

export async function listServices(): Promise<StudioService[]> {
  const { data, error } = await requireSupabase()
    .from('services')
    .select('*')
    .order('sort_order', { ascending: true });
  if (error) throw error;
  return (data ?? []) as StudioService[];
}

export async function listPublishedServices(): Promise<StudioService[]> {
  const { data, error } = await requireSupabase()
    .from('services')
    .select('*')
    .eq('is_published', true)
    .order('sort_order', { ascending: true });
  if (error) throw error;
  return (data ?? []) as StudioService[];
}

export async function saveService(service: Partial<StudioService> & Pick<StudioService, 'name' | 'slug'>): Promise<void> {
  const { error } = await requireSupabase().from('services').upsert(service);
  if (error) throw error;
}

export async function removeService(id: string): Promise<void> {
  const { error } = await requireSupabase().from('services').delete().eq('id', id);
  if (error) throw error;
}

export async function listProjects(): Promise<ProjectRecord[]> {
  const { data, error } = await requireSupabase()
    .from('projects')
    .select('*')
    .order('sort_order', { ascending: true });
  if (error) throw error;
  return (data ?? []) as ProjectRecord[];
}

export async function listPublishedProjects(): Promise<ProjectRecord[]> {
  const { data, error } = await requireSupabase()
    .from('projects')
    .select('*')
    .eq('is_published', true)
    .order('sort_order', { ascending: true });
  if (error) throw error;
  return (data ?? []) as ProjectRecord[];
}

export async function saveProject(project: Partial<ProjectRecord> & Pick<ProjectRecord, 'title'>): Promise<void> {
  const { error } = await requireSupabase().from('projects').upsert(project);
  if (error) throw error;
}

export async function removeProject(id: string): Promise<void> {
  const { error } = await requireSupabase().from('projects').delete().eq('id', id);
  if (error) throw error;
}

export async function loadSiteSettings(): Promise<Record<string, unknown>> {
  const { data, error } = await requireSupabase().from('site_settings').select('key,value');
  if (error) throw error;
  return Object.fromEntries((data ?? []).map(({ key, value }) => [key, value]));
}

export async function saveSiteSettings(settings: Record<string, string>): Promise<void> {
  const rows = Object.entries(settings).map(([key, value]) => ({ key, value }));
  const { error } = await requireSupabase().from('site_settings').upsert(rows);
  if (error) throw error;
}

export async function createQuotePaymentOrder(bookingId: string, amountPaise: number) {
  const { data, error } = await requireSupabase().functions.invoke<{
    id: string;
    amount: number;
    currency: string;
    receipt: string;
    status: string;
    key: string;
  }>('create-quote-order', {
    body: { bookingId, amountPaise },
  });
  if (error) throw new Error(await functionErrorMessage(error, 'Could not create the payment order.'));
  if (!data?.id || !data.key) throw new Error('Payment provider returned an invalid order response.');
  return data;
}

export async function verifyQuotePayment(payment: { orderId: string; paymentId: string; signature: string }) {
  const { data, error } = await requireSupabase().functions.invoke<{
    verified: boolean;
    status: 'paid' | 'authorized' | 'failed' | 'pending';
  }>('verify-payment', { body: payment });
  if (error) throw new Error(await functionErrorMessage(error, 'Payment could not be verified.'));
  if (!data?.verified || !data.status) throw new Error('Payment verification returned an invalid response.');
  return data;
}

export async function listBookingPayments(bookingIds: string[]): Promise<PaymentOrderRecord[]> {
  if (!bookingIds.length) return [];
  const { data, error } = await requireSupabase()
    .from('payment_orders')
    .select('*')
    .in('booking_id', bookingIds)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as PaymentOrderRecord[];
}
