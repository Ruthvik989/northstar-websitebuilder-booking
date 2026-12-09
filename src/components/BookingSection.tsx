import { FormEvent, KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { AlertCircle, ArrowLeft, ArrowRight, ArrowUpRight, CalendarDays, Check, CheckCircle2, Clock3, LoaderCircle, RefreshCw, Sparkles } from 'lucide-react';
import { initialDraft, type BookingDraft, type BudgetPreset } from '../types';
import { isBookingEndpointConfigured, MISSING_ENDPOINT_MESSAGE, submitBooking, type BookingRequest } from '../services/bookingApi';
import { contactConfig } from '../config/contact.config';
import { isSupabaseConfigured } from '../services/supabase';
import { createCalendarBooking, fetchCalendarAvailability, listPublishedServices } from '../services/studioApi';

const DRAFT_KEY = 'northstar-booking-draft-v3';
const RATE_KEY = 'northstar-booking-attempts-v1';
const RATE_WINDOW = 10 * 60 * 1000;
const MAX_ATTEMPTS = 3;
const IDEMPOTENCY_KEY = 'northstar-booking-request-id-v1';
const TIMES = Array.from({ length: 14 }, (_, index) => {
  const minutes = 10 * 60 + index * 30;
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
});
const CLIENT_TYPES = ['Individual', 'Startup', 'Established business', 'Agency'];
const CUSTOM_BUDGET_LABEL = 'Custom';
const BUDGET_PRESETS: BudgetPreset[] = [
  { label: 'Under ₹50K', min: 0, max: 49_999 },
  { label: '₹50K–₹2L', min: 50_000, max: 199_999 },
  { label: '₹2L–₹5L', min: 200_000, max: 499_999 },
  { label: '₹5L+', min: 500_000, max: null },
  { label: 'Not sure', min: null, max: null },
];
const BUDGET_OPTIONS = [...BUDGET_PRESETS.map(({ label }) => label), CUSTOM_BUDGET_LABEL];
const TIMELINES = ['As soon as possible', 'Within 1–2 months', 'Within 3–4 months', 'Just planning ahead'];
const services = ['Brand & website', 'Website design', 'Development', 'E-commerce', 'Something else'];

function getIstDate(offset: number): string {
  const nowParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const part = (type: string) => nowParts.find((item) => item.type === type)?.value ?? '';
  const day = new Date(Date.UTC(Number(part('year')), Number(part('month')) - 1, Number(part('day')) + offset, 12));
  return `${day.getUTCFullYear()}-${String(day.getUTCMonth() + 1).padStart(2, '0')}-${String(day.getUTCDate()).padStart(2, '0')}`;
}

function displayDate(date: string, options: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }) {
  return new Intl.DateTimeFormat('en-IN', { ...options, timeZone: 'Asia/Kolkata' }).format(new Date(`${date}T12:00:00+05:30`));
}

function getLocalTimezone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'your local timezone'; } catch { return 'your local timezone'; }
}

function hasSavedProgress(draft: BookingDraft, step: number) {
  return step > 0 || Boolean(
    draft.name.trim() || draft.email.trim() || draft.phone.trim() || draft.company.trim() ||
    draft.clientType || draft.services.length || draft.budget || draft.customBudget || draft.timeline ||
    draft.brief.trim() || draft.date || draft.time,
  );
}

function istSlotToUtc(date: string, time: string) {
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  return new Date(Date.UTC(year, month - 1, day, hour - 5, minute - 30));
}

function makeSlotKey(date: string, time: string) {
  return `${date}T${time}`;
}

function slotOverlapsBusyRange(date: string, time: string, busy: Array<{ start: string; end: string }>) {
  const slotStart = istSlotToUtc(date, time).getTime();
  const slotEnd = slotStart + 30 * 60 * 1000;
  return busy.some(({ start, end }) => {
    const busyStart = Date.parse(start);
    const busyEnd = Date.parse(end);
    return Number.isFinite(busyStart) && Number.isFinite(busyEnd) && slotStart < busyEnd && slotEnd > busyStart;
  });
}

function createRequestUuid() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
    const random = Math.floor(Math.random() * 16);
    return (character === 'x' ? random : (random & 0x3) | 0x8).toString(16);
  });
}

function getIdempotencyKey(draft: BookingDraft, fallback: { current: { key: string; slot: string } | null }) {
  const slot = makeSlotKey(draft.date, draft.time);
  try {
    const existing = localStorage.getItem(IDEMPOTENCY_KEY);
    if (existing) {
      const saved = JSON.parse(existing) as { key?: string; slot?: string };
      if (saved.key && saved.slot === slot) {
        fallback.current = { key: saved.key, slot };
        return saved.key;
      }
    }
    const created = createRequestUuid();
    localStorage.setItem(IDEMPOTENCY_KEY, JSON.stringify({ key: created, slot }));
    fallback.current = { key: created, slot };
    return created;
  } catch {
    if (fallback.current?.slot === slot) return fallback.current.key;
    const created = createRequestUuid();
    fallback.current = { key: created, slot };
    return created;
  }
}

function makeCalendarUrl(draft: BookingDraft) {
  const start = istSlotToUtc(draft.date, draft.time);
  const end = new Date(start.getTime() + 30 * 60 * 1000);
  const stamp = (value: Date) => value.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const details = encodeURIComponent(`Requested project conversation with Northstar Studio. This is a request, not a confirmed booking.`);
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent('Requested slot — Northstar Studio')}&dates=${stamp(start)}/${stamp(end)}&details=${details}`;
}

function getBudgetDetails(draft: BookingDraft) {
  if (draft.budget === CUSTOM_BUDGET_LABEL) {
    const amount = Number(draft.customBudget);
    return {
      budgetMode: 'custom' as const,
      priceMode: 'custom' as const,
      presetLabel: CUSTOM_BUDGET_LABEL,
      presetMin: null,
      presetMax: null,
      budgetAmount: Number.isSafeInteger(amount) && amount > 0 ? amount : null,
      budgetFlexible: false,
    };
  }

  const preset = BUDGET_PRESETS.find(({ label }) => label === draft.budget);
  const budgetFlexible = preset?.label === 'Not sure';
  return {
    budgetMode: budgetFlexible ? 'flexible' as const : 'preset' as const,
    priceMode: budgetFlexible ? 'flexible' as const : 'range' as const,
    presetLabel: preset?.label ?? draft.budget,
    presetMin: preset?.min ?? null,
    presetMax: preset?.max ?? null,
    budgetAmount: null,
    budgetFlexible,
  };
}

function assertBudgetPayloadShapes() {
  const range = getBudgetDetails({ ...initialDraft, budget: '₹50K–₹2L' });
  console.assert(
    range.priceMode === 'range' && range.presetMin === 50_000 && range.presetMax === 199_999 &&
    range.budgetAmount === null && range.budgetFlexible === false,
    'Range budget payload should include its preset bounds and no exact amount.',
  );

  const custom = getBudgetDetails({ ...initialDraft, budget: CUSTOM_BUDGET_LABEL, customBudget: '125000' });
  console.assert(
    custom.priceMode === 'custom' && custom.presetMin === null && custom.presetMax === null &&
    custom.budgetAmount === 125_000 && custom.budgetFlexible === false,
    'Custom budget payload should include its exact amount and no preset bounds.',
  );

  const flexible = getBudgetDetails({ ...initialDraft, budget: 'Not sure' });
  console.assert(
    flexible.priceMode === 'flexible' && flexible.presetMin === null && flexible.presetMax === null &&
    flexible.budgetAmount === null && flexible.budgetFlexible === true,
    'Flexible budget payload should not include an amount or preset bounds.',
  );
}

if (import.meta.env.DEV) assertBudgetPayloadShapes();

function formatBudgetLine(draft: BookingDraft) {
  const budget = getBudgetDetails(draft);
  if (budget.budgetFlexible) return 'Flexible';
  if (typeof budget.budgetAmount === 'number' && Number.isInteger(budget.budgetAmount)) {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(budget.budgetAmount);
  }
  return budget.presetLabel || 'Not selected';
}

function makeWhatsAppUrl(draft: BookingDraft, timezone: string) {
  const phone = contactConfig.whatsappNumber;
  const service = draft.services.join(', ') || 'Not selected';
  const requestedDate = draft.date ? displayDate(draft.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : 'Not selected';
  const text = encodeURIComponent([
    'Hi Northstar Studio, I would like to discuss a project.',
    `Name: ${draft.name || 'Not provided'}`,
    `Service: ${service}`,
    `Budget: ${formatBudgetLine(draft)}`,
    `Requested slot: ${requestedDate} at ${draft.time || 'Not selected'} IST`,
    `Timezone: ${timezone || 'Not detected'}`,
  ].join('\n'));
  return `https://wa.me/${phone}?text=${text}`;
}

export default function BookingSection() {
  const [draft, setDraft] = useState<BookingDraft>(initialDraft);
  const [step, setStep] = useState(0);
  const [hydrated, setHydrated] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState('');
  const [retryAvailable, setRetryAvailable] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const [showMobileBook, setShowMobileBook] = useState(false);
  const [busySlots, setBusySlots] = useState<Set<string>>(new Set());
  const [availabilityStatus, setAvailabilityStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [availabilityError, setAvailabilityError] = useState('');
  const [serviceOptions, setServiceOptions] = useState(isSupabaseConfigured ? [] : services);
  const [calendarBooking, setCalendarBooking] = useState<{ id: string; eventUrl: string | null } | null>(null);
  const submitLock = useRef(false);
  const attemptTimestamps = useRef<number[]>([]);
  const idempotencyFallback = useRef<{ key: string; slot: string } | null>(null);
  const toastTimeout = useRef<number | null>(null);
  const reduceMotion = useReducedMotion();
  const timezone = useMemo(getLocalTimezone, []);
  const dateOptions = useMemo(() => Array.from({ length: 14 }, (_, index) => getIstDate(index + 1)), []);
  const endpointConfigured = !isSupabaseConfigured && isBookingEndpointConfigured();
  const canSubmit = isSupabaseConfigured || endpointConfigured;
  const selectedSlotBusy = Boolean(isSupabaseConfigured && draft.date && draft.time
    ? busySlots.has(makeSlotKey(draft.date, draft.time))
    : false);
  const slotCanSubmit = !isSupabaseConfigured || (availabilityStatus === 'ready' && !selectedSlotBusy);

  const showToast = useCallback((message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
    if (toastTimeout.current !== null) window.clearTimeout(toastTimeout.current);
    toastTimeout.current = window.setTimeout(() => setToast(null), 4500);
  }, []);

  useEffect(() => () => {
    if (toastTimeout.current !== null) window.clearTimeout(toastTimeout.current);
  }, []);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(DRAFT_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<BookingDraft> & { draft?: Partial<BookingDraft>; step?: number };
        const savedDraft = parsed.draft ?? parsed;
        const restoredDraft = { ...initialDraft, ...savedDraft, _gotcha: '' };
        const restoredStep = typeof parsed.step === 'number' && Number.isInteger(parsed.step) && parsed.step >= 0 && parsed.step <= 2
          ? parsed.step
          : 0;
        setDraft(restoredDraft);
        setStep(restoredStep);
        if (hasSavedProgress(restoredDraft, restoredStep)) {
          showToast('Your saved project details are back.');
        } else {
          localStorage.removeItem(DRAFT_KEY);
        }
      }
    } catch {
      try { localStorage.removeItem(DRAFT_KEY); } catch { /* Ignore storage restrictions. */ }
    } finally {
      setHydrated(true);
    }
  }, [showToast]);

  useEffect(() => {
    if (hydrated && !submitted) {
      try {
        if (hasSavedProgress(draft, step)) localStorage.setItem(DRAFT_KEY, JSON.stringify({ draft, step }));
        else localStorage.removeItem(DRAFT_KEY);
      } catch { /* Draft recovery is best-effort. */ }
    }
  }, [draft, step, submitted, hydrated]);

  useEffect(() => {
    if (hydrated && step === 2 && !canSubmit) showToast(MISSING_ENDPOINT_MESSAGE, 'error');
  }, [canSubmit, hydrated, showToast, step]);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let active = true;
    listPublishedServices()
      .then((publishedServices) => {
          if (active) setServiceOptions(publishedServices.map(({ name }) => name));
      })
      .catch(() => {
          if (active) showToast('Studio services could not be refreshed. Please try again later.', 'error');
      });
    return () => { active = false; };
  }, [showToast]);

  const refreshAvailability = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    setAvailabilityStatus('loading');
    setAvailabilityError('');
    try {
      const start = istSlotToUtc(dateOptions[0], '00:00');
      const end = istSlotToUtc(dateOptions[dateOptions.length - 1], '23:59');
      const { busy } = await fetchCalendarAvailability(start.toISOString(), end.toISOString());
      const blocked = new Set<string>();
      dateOptions.forEach((date) => {
        TIMES.forEach((time) => {
          if (slotOverlapsBusyRange(date, time, busy)) blocked.add(makeSlotKey(date, time));
        });
      });
      setBusySlots(blocked);
      setAvailabilityStatus('ready');
    } catch (issue) {
      const message = issue instanceof Error ? issue.message : 'Could not load live calendar availability.';
      setAvailabilityError(message);
      setAvailabilityStatus('error');
    }
  }, [dateOptions]);

  const availabilityRequestStarted = useRef(false);
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    if (step !== 2) {
      availabilityRequestStarted.current = false;
      return;
    }
    if (availabilityRequestStarted.current || availabilityStatus === 'ready' || availabilityStatus === 'loading') return;
    availabilityRequestStarted.current = true;
    void refreshAvailability().finally(() => { availabilityRequestStarted.current = false; });
  }, [refreshAvailability, step]);

  useEffect(() => {
    const hero = document.querySelector('#home');
    if (!hero || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(([entry]) => setShowMobileBook(!entry.isIntersecting), { threshold: 0.08 });
    observer.observe(hero);
    return () => observer.disconnect();
  }, []);

  const update = (key: keyof BookingDraft, value: string | string[]) => {
    setDraft((current) => ({
      ...current,
      [key]: value,
      ...(key === 'date' && value !== current.date ? { time: '' } : {}),
    }));
    setErrors((current) => ({ ...current, [key]: '', ...(key === 'date' ? { time: '' } : {}) }));
    setSubmitError('');
    setRetryAvailable(false);
  };

  const getStepErrors = (currentStep: number) => {
    const next: Record<string, string> = {};
    if (currentStep === 0) {
      if (draft.name.trim().length < 2) next.name = 'Please enter your name.';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email.trim())) next.email = 'Add a valid email address.';
      if (draft.phone.replace(/\D/g, '').length < 7 || draft.phone.replace(/\D/g, '').length > 14) next.phone = 'Add a valid phone number.';
      if (!draft.clientType) next.clientType = 'Choose the option that fits best.';
    }
    if (currentStep === 1) {
      if (!serviceOptions.length) next.services = 'Studio services have not been published yet. Please contact the studio.';
      else if (!draft.services.length) next.services = 'Choose at least one service.';
      if (!BUDGET_OPTIONS.includes(draft.budget)) next.budget = 'Choose a budget range or amount.';
      if (draft.budget === CUSTOM_BUDGET_LABEL) {
        const amount = Number(draft.customBudget);
        if (!draft.customBudget || !Number.isSafeInteger(amount) || amount <= 0) {
          next.customBudget = 'Enter a whole-rupee amount greater than zero.';
        }
      }
      if (!draft.timeline) next.timeline = 'Choose a timeline.';
      if (draft.brief.trim().length < 20) next.brief = 'A little more detail helps (at least 20 characters).';
    }
    if (currentStep === 2) {
      if (!draft.date || !dateOptions.includes(draft.date)) next.date = 'Choose a date in the next 14 days.';
      if (!draft.time || !TIMES.includes(draft.time)) next.time = 'Choose an available time.';
      if (isSupabaseConfigured && availabilityStatus !== 'ready') next.time = 'Live calendar availability is not ready yet.';
      if (isSupabaseConfigured && availabilityStatus === 'ready' && selectedSlotBusy) next.time = 'That time is no longer available. Choose another slot.';
    }
    return next;
  };

  const validateStep = (currentStep: number) => {
    const next = getStepErrors(currentStep);
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const validateField = (field: keyof BookingDraft) => {
    const message = getStepErrors(step)[field] ?? '';
    setErrors((current) => ({ ...current, [field]: message }));
  };

  const goNext = () => {
    if (validateStep(step)) {
      setStep((current) => Math.min(current + 1, 2));
      document.querySelector('#booking-heading')?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    }
  };

  const toggleService = (service: string) => {
    const selected = draft.services.includes(service)
      ? draft.services.filter((item) => item !== service)
      : [...draft.services, service];
    update('services', selected);
  };

  const selectBudget = (value: string) => {
    setDraft((current) => ({
      ...current,
      budget: value,
      customBudget: value === CUSTOM_BUDGET_LABEL && current.budget === CUSTOM_BUDGET_LABEL
        ? current.customBudget
        : '',
    }));
    setErrors((current) => ({ ...current, budget: '', customBudget: '' }));
    setSubmitError('');
    setRetryAvailable(false);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const next = event.key === 'ArrowRight' ? (index + 1) % dateOptions.length : (index - 1 + dateOptions.length) % dateOptions.length;
    update('date', dateOptions[next]);
    document.getElementById(`date-option-${next}`)?.focus();
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || submitLock.current || !validateStep(2)) return;
    if (draft._gotcha.trim()) return;
    if (!canSubmit) {
      setSubmitError(MISSING_ENDPOINT_MESSAGE);
      showToast(MISSING_ENDPOINT_MESSAGE, 'error');
      return;
    }
    if (!slotCanSubmit) {
      const message = availabilityStatus === 'error'
        ? 'Live availability is unavailable. Refresh the calendar before requesting a slot.'
        : 'Please choose a time that is open in the studio calendar.';
      setSubmitError(message);
      showToast(message, 'error');
      return;
    }

    const now = Date.now();
    let storedAttempts: number[] = [];
    try {
      const parsed = JSON.parse(sessionStorage.getItem(RATE_KEY) || '[]') as unknown;
      if (Array.isArray(parsed)) storedAttempts = parsed.filter((timestamp): timestamp is number => typeof timestamp === 'number' && Number.isFinite(timestamp));
    } catch {
      storedAttempts = [];
    }
    const recentAttempts = [...new Set([...storedAttempts, ...attemptTimestamps.current])]
      .filter((timestamp) => timestamp <= now && now - timestamp < RATE_WINDOW)
      .sort((left, right) => left - right);
    if (recentAttempts.length >= MAX_ATTEMPTS) {
      const minutes = Math.max(1, Math.ceil((RATE_WINDOW - (now - recentAttempts[0])) / 60_000));
      const message = `You've reached the three-request limit. Please wait ${minutes} minute${minutes === 1 ? '' : 's'} before trying again.`;
      setSubmitError(message);
      showToast(message, 'error');
      return;
    }
    recentAttempts.push(now);
    attemptTimestamps.current = recentAttempts;
    try {
      sessionStorage.setItem(RATE_KEY, JSON.stringify(recentAttempts));
    } catch {
      // The in-memory timestamps still enforce the limit for this page session.
    }

    submitLock.current = true;
    setSubmitting(true);
    setSubmitError('');
    setRetryAvailable(false);
    try {
      const budget = getBudgetDetails(draft);
      const payload: BookingRequest = {
        name: draft.name.trim(),
        email: draft.email.trim(),
        phone: `${draft.phoneCountryCode}${draft.phone.replace(/\D/g, '')}`,
        company: draft.company.trim(),
        clientType: draft.clientType,
        services: draft.services,
        ...budget,
        timeline: draft.timeline,
        brief: draft.brief.trim(),
        slotDate: draft.date,
        slotTime: draft.time,
        timezone,
        _gotcha: '',
        submittedAt: new Date().toISOString(),
      };
      if (isSupabaseConfigured) {
        const slotStart = istSlotToUtc(draft.date, draft.time);
        const result = await createCalendarBooking({
          ...payload,
          slotStart: slotStart.toISOString(),
          slotEnd: new Date(slotStart.getTime() + 30 * 60 * 1000).toISOString(),
          idempotencyKey: getIdempotencyKey(draft, idempotencyFallback),
        });
        setCalendarBooking({ id: result.booking.id, eventUrl: result.booking.calendarEventUrl ?? null });
        idempotencyFallback.current = null;
        try { localStorage.removeItem(IDEMPOTENCY_KEY); } catch { /* The next booking will generate a new key. */ }
      } else {
        const result = await submitBooking(payload);
        if (!result.ok) {
          setSubmitError(result.error);
          setErrors(result.fieldErrors ?? {});
          if (result.fieldErrors) {
            const fieldSteps: Record<string, number> = {
              name: 0,
              email: 0,
              phone: 0,
              company: 0,
              clientType: 0,
              services: 1,
              budget: 1,
              customBudget: 1,
              timeline: 1,
              brief: 1,
              date: 2,
              time: 2,
            };
            const firstErrorStep = Object.keys(result.fieldErrors)
              .map((field) => fieldSteps[field])
              .find((errorStep) => errorStep !== undefined);
            if (firstErrorStep !== undefined) setStep(firstErrorStep);
          }
          setRetryAvailable(result.code === 'network' || result.code === 'server' || result.code === 'timeout');
          showToast(result.error, 'error');
          return;
        }
      }
      setSubmitted(true);
      showToast(isSupabaseConfigured ? 'Your consultation is confirmed.' : 'Your request was sent. We’ll confirm your time by email or WhatsApp.');
      try { localStorage.removeItem(DRAFT_KEY); } catch { /* Ignore storage restrictions. */ }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Something went wrong. Please try again.';
      setSubmitError(message);
      setRetryAvailable(true);
      showToast(message, 'error');
    } finally {
      submitLock.current = false;
      setSubmitting(false);
    }
  };

  return (
    <section className="booking-section" id="booking" aria-labelledby="booking-heading">
      <div className="booking-shell section-shell">
        <div className="section-topline booking-topline">
          <span className="eyebrow"><span className="status-dot" /> YOUR NEXT CHAPTER</span>
          <span className="section-count">LET’S MAKE SOMETHING GOOD</span>
        </div>
        <div className="booking-layout">
          <div className="booking-intro">
            <p className="eyebrow booking-eyebrow"><Sparkles size={14} /> NOW BOOKING SELECT PROJECTS</p>
            <h2 id="booking-heading">Have a good<br />one in <em>mind?</em></h2>
            <p>Tell us a little about it. We’ll confirm your requested slot by email or WhatsApp within 24 hours.</p>
            <div className="availability-note"><span className="availability-dot" /><span><strong>Taking on select projects</strong><small>Currently booking for the next season</small></span></div>
            <div className="booking-side-note"><span>NO PRESSURE, NO PITCH DECK.</span><span>Just a good conversation <ArrowUpRight size={13} /></span></div>
          </div>

          <div className="booking-card">
            {!submitted ? (
              <>
                  <div className="booking-card-head">
                    <div><span className="step-count">STUDIO CONSOLE / STEP {String(step + 1).padStart(2, '0')}</span><h3>{['About you', 'Your project', 'Requested slot'][step]}</h3></div>
                    <span className="console-index">N° {String(step + 1).padStart(2, '0')}</span>
                  </div>
                  <div className="progress-steps" role="progressbar" aria-valuemin={1} aria-valuemax={3} aria-valuenow={step + 1} aria-label={`Step ${step + 1} of 3`}>
                    {[0, 1, 2].map((item) => <span aria-current={item === step ? 'step' : undefined} className={item <= step ? 'active' : ''} key={item}>{String(item + 1).padStart(2, '0')}</span>)}
                    <i className="progress-underline" style={{ transform: `translateX(${step * 100}%)` }} />
                  </div>

                <form onSubmit={handleSubmit} noValidate>
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.div
                      className="step-content"
                      key={step}
                      initial={reduceMotion ? false : { opacity: 0, x: 16, clipPath: 'inset(0 0 0 100%)' }}
                      animate={reduceMotion ? { opacity: 1, x: 0 } : { opacity: 1, x: 0, clipPath: 'inset(0 0 0 0)' }}
                      exit={reduceMotion ? undefined : { opacity: 0, x: -12, clipPath: 'inset(0 100% 0 0)' }}
                      transition={{ duration: reduceMotion ? 0 : 0.38, ease: [0.22, 1, 0.36, 1] }}
                    >
                      {step === 0 && (
                        <div className="form-grid">
                          <label className="field field--full">Your name <span>*</span>
                            <input autoComplete="name" name="name" value={draft.name} onChange={(event) => update('name', event.target.value)} onBlur={() => validateField('name')} placeholder="What should we call you?" aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? 'name-error' : undefined} />
                            {errors.name && <small className="field-error" id="name-error">{errors.name}</small>}
                          </label>
                          <label className="field field--full">Email address <span>*</span>
                            <input type="email" autoComplete="email" name="email" value={draft.email} onChange={(event) => update('email', event.target.value)} onBlur={() => validateField('email')} placeholder="you@yourstudio.com" aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? 'email-error' : undefined} />
                            {errors.email && <small className="field-error" id="email-error">{errors.email}</small>}
                          </label>
                          <div className="field field--full">
                            <label htmlFor="phone-number">Phone number <span>*</span></label>
                            <div className="phone-row">
                              <label className="sr-only" htmlFor="phone-country-code">Country calling code</label>
                              <select id="phone-country-code" autoComplete="tel-country-code" value={draft.phoneCountryCode} onChange={(event) => update('phoneCountryCode', event.target.value)} aria-label="Country calling code">
                                <option value="+91">India +91</option><option value="+1">United States/Canada +1</option><option value="+44">United Kingdom +44</option><option value="+61">Australia +61</option><option value="+971">UAE +971</option>
                              </select>
                              <input id="phone-number" type="tel" autoComplete="tel-national" name="phone" value={draft.phone} onChange={(event) => update('phone', event.target.value)} onBlur={() => validateField('phone')} placeholder="98765 43210" aria-invalid={Boolean(errors.phone)} aria-describedby={errors.phone ? 'phone-error' : undefined} />
                            </div>
                            {errors.phone && <small className="field-error" id="phone-error">{errors.phone}</small>}
                          </div>
                          <label className="field field--full">Company or project name <span className="optional">(optional)</span>
                            <input autoComplete="organization" name="company" value={draft.company} onChange={(event) => update('company', event.target.value)} placeholder="The name on the door" aria-invalid={Boolean(errors.company)} aria-describedby={errors.company ? 'company-error' : undefined} />
                            {errors.company && <small className="field-error" id="company-error">{errors.company}</small>}
                          </label>
                          <fieldset className="choice-field choice-field--client field--full" aria-invalid={Boolean(errors.clientType)} onBlur={(event) => { if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) validateField('clientType'); }}>
                            <legend>I’m a… <span>*</span></legend>
                            <div className="choice-row">
                              {CLIENT_TYPES.map((option) => (
                                <button className={`choice-chip ${draft.clientType === option ? 'selected' : ''}`} type="button" aria-pressed={draft.clientType === option} key={option} onClick={() => update('clientType', option)}>{option}</button>
                              ))}
                            </div>
                            {errors.clientType && <small className="field-error">{errors.clientType}</small>}
                          </fieldset>
                        </div>
                      )}

                      {step === 1 && (
                        <div className="form-grid">
                          <fieldset className="choice-field field--full" aria-invalid={Boolean(errors.services)} onBlur={(event) => { if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) validateField('services'); }}>
                            <legend>What are you looking for? <span>*</span></legend>
                            <div className="choice-row">
                              {serviceOptions.map((service) => (
                                <button className={`choice-chip ${draft.services.includes(service) ? 'selected' : ''}`} type="button" aria-pressed={draft.services.includes(service)} key={service} onClick={() => toggleService(service)}>{draft.services.includes(service) && <Check size={12} />}{service}</button>
                              ))}
                            </div>
                            {serviceOptions.length === 0 && <small className="field-error">No services are available yet. Contact the studio on WhatsApp to continue.</small>}
                            {errors.services && <small className="field-error">{errors.services}</small>}
                          </fieldset>
                          <fieldset className="choice-field choice-field--budget field--full" aria-invalid={Boolean(errors.budget || errors.customBudget)} onBlur={(event) => { if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) validateField('budget'); }}>
                            <legend>Budget range or custom amount <span>*</span></legend>
                            <div className="radio-card-row">
                              {BUDGET_OPTIONS.map((option) => (
                                <label className={`radio-card ${draft.budget === option ? 'selected' : ''}`} key={option}>
                                  <input type="radio" name="budget" value={option} checked={draft.budget === option} onChange={() => selectBudget(option)} />
                                  <span>{option}</span>
                                </label>
                              ))}
                            </div>
                            {errors.budget && <small className="field-error">{errors.budget}</small>}
                            {draft.budget === CUSTOM_BUDGET_LABEL && (
                              <label className="field field--full custom-budget-field">
                                Your budget in ₹ <span>*</span>
                                <input
                                  type="number"
                                  name="customBudget"
                                  min="1"
                                  step="1"
                                  inputMode="numeric"
                                  value={draft.customBudget}
                                  onChange={(event) => update('customBudget', event.target.value)}
                                  onBlur={() => validateField('customBudget')}
                                  placeholder="e.g. 125000"
                                  aria-invalid={Boolean(errors.customBudget)}
                                  aria-describedby={errors.customBudget ? 'custom-budget-error' : undefined}
                                />
                                {errors.customBudget && <small className="field-error" id="custom-budget-error">{errors.customBudget}</small>}
                              </label>
                            )}
                          </fieldset>
                          <fieldset className="choice-field choice-field--timeline field--full" aria-invalid={Boolean(errors.timeline)} onBlur={(event) => { if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) validateField('timeline'); }}>
                            <legend>Ideal timeline <span>*</span></legend>
                            <div className="radio-card-row">
                              {TIMELINES.map((option) => (
                                <label className={`radio-card ${draft.timeline === option ? 'selected' : ''}`} key={option}>
                                  <input type="radio" name="timeline" value={option} checked={draft.timeline === option} onChange={() => update('timeline', option)} />
                                  <span>{option}</span>
                                </label>
                              ))}
                            </div>
                            {errors.timeline && <small className="field-error">{errors.timeline}</small>}
                          </fieldset>
                          <label className="field field--full">What are you dreaming up? <span>*</span>
                            <textarea value={draft.brief} onChange={(event) => update('brief', event.target.value.slice(0, 600))} onBlur={() => validateField('brief')} placeholder="The idea, the challenge, the thing you can’t stop thinking about…" rows={4} maxLength={600} aria-invalid={Boolean(errors.brief)} aria-describedby={errors.brief ? 'brief-error brief-count' : 'brief-count'} />
                            <div className="textarea-meta">{errors.brief && <small className="field-error" id="brief-error">{errors.brief}</small>}<small id="brief-count" aria-live="polite">{draft.brief.length}/600</small></div>
                          </label>
                        </div>
                      )}

                      {step === 2 && (
                        <div className="slot-step">
                          <div className="slot-help"><CalendarDays size={16} /><span>Choose a day for a 30-minute intro call.<br /><strong>Your time: {timezone}</strong> · All slots shown in IST (UTC+5:30){isSupabaseConfigured && <><br /><strong>Live calendar availability</strong></>}</span></div>
                          <fieldset className="choice-field date-field" aria-invalid={Boolean(errors.date)} onBlur={(event) => { if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) validateField('date'); }}>
                            <legend>Pick a day <span>*</span></legend>
                            <div className="date-picker" role="radiogroup" aria-label="Available dates in the next 14 days">
                              {dateOptions.map((date, index) => (
                                <button type="button" role="radio" aria-checked={draft.date === date} id={`date-option-${index}`} tabIndex={draft.date === date || (!draft.date && index === 0) ? 0 : -1} className={`date-option ${draft.date === date ? 'selected' : ''}`} key={date} onClick={() => update('date', date)} onKeyDown={(event) => handleKeyDown(event, index)}>
                                  <span>{displayDate(date, { weekday: 'short' }).toUpperCase()}</span><strong>{displayDate(date, { day: 'numeric' })}</strong><small>{displayDate(date, { month: 'short' })}</small>
                                </button>
                              ))}
                            </div>
                            {errors.date && <small className="field-error">{errors.date}</small>}
                          </fieldset>
                          <fieldset className="choice-field" aria-invalid={Boolean(errors.time)} onBlur={(event) => { if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) validateField('time'); }}>
                            <legend>Pick a time <span>*</span></legend>
                            <div className="time-grid">
                              {TIMES.map((time) => (
                                <button
                                  type="button"
                                  className={`time-option ${draft.time === time ? 'selected' : ''}`}
                                  aria-pressed={draft.time === time}
                                  aria-label={`${time} IST${isSupabaseConfigured && busySlots.has(makeSlotKey(draft.date, time)) ? ', unavailable' : ''}`}
                                  key={time}
                                  disabled={isSupabaseConfigured && (availabilityStatus !== 'ready' || busySlots.has(makeSlotKey(draft.date, time)))}
                                  onClick={() => update('time', time)}
                                ><Clock3 size={13} />{time}{isSupabaseConfigured && busySlots.has(makeSlotKey(draft.date, time)) && <span className="time-unavailable">FULL</span>}</button>
                              ))}
                            </div>
                            {errors.time && <small className="field-error">{errors.time}</small>}
                            {isSupabaseConfigured && availabilityStatus === 'loading' && <p className="availability-status" role="status">Checking the studio calendar…</p>}
                            {isSupabaseConfigured && availabilityStatus === 'error' && (
                              <div className="availability-status" role="alert">
                                <p>{availabilityError || 'Live availability could not be loaded. Booking is paused to avoid offering an occupied time.'}</p>
                                <button className="back-button" type="button" onClick={() => void refreshAvailability()}><RefreshCw size={14} /> Check again</button>
                              </div>
                            )}
                          </fieldset>
                          {draft.date && draft.time && (
                            <div className="booking-summary"><CalendarDays size={16} /><span><strong>Requested slot</strong><br />{displayDate(draft.date, { weekday: 'long', day: 'numeric', month: 'long' })} · {draft.time} IST</span><span className="summary-duration">30 MIN</span></div>
                          )}
                          <p className="request-disclaimer">{isSupabaseConfigured
                            ? 'Available times are checked against the studio calendar. Your slot is reserved only after the booking is confirmed.'
                            : 'This is a request, not a confirmed booking. We’ll confirm by email or WhatsApp within 24 hours.'}</p>
                          <div className="honeypot" aria-hidden="true">
                            <label htmlFor="booking-gotcha">Leave this field empty</label>
                            <input id="booking-gotcha" tabIndex={-1} autoComplete="off" name="_gotcha" value={draft._gotcha} onChange={(event) => update('_gotcha', event.target.value)} />
                          </div>
                        </div>
                      )}
                    </motion.div>
                  </AnimatePresence>

                  {submitError && <p className="submit-error" role="alert">{submitError}</p>}
                  <div className="form-footer">
                    {step > 0 ? <button className="back-button" type="button" onClick={() => { setStep((current) => current - 1); setErrors({}); }}><ArrowLeft size={15} /> Back</button> : <span className="privacy-note">Your details stay between us.</span>}
                    {step < 2
                      ? <button className="button button--dark" type="button" onClick={goNext} disabled={Object.keys(getStepErrors(step)).length > 0}>Continue <ArrowRight size={15} /></button>
                      : <button className="button button--dark" type="submit" disabled={submitting || !canSubmit || !slotCanSubmit}>{submitting ? <><LoaderCircle className="spin" size={16} /> {isSupabaseConfigured ? 'Confirming…' : 'Sending…'}</> : <>{retryAvailable ? 'Retry submission' : isSupabaseConfigured ? 'Confirm this slot' : 'Request this time'} <ArrowUpRight size={15} /></>}</button>}
                  </div>
                </form>
              </>
            ) : (
              <div className="success-panel" role="status">
                <motion.span className="success-icon" initial={reduceMotion ? false : { scale: 0.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: reduceMotion ? 0 : 0.35, ease: 'easeOut' }}><CheckCircle2 size={26} /></motion.span>
                <span className="step-count">{calendarBooking ? 'CALENDAR BOOKING CONFIRMED' : 'REQUEST RECEIVED'}</span>
                <h3>{calendarBooking ? 'You’re on the calendar.' : 'Request received'}</h3>
                <p>{calendarBooking
                  ? 'Your 30-minute consultation is confirmed in the studio calendar. We’ll follow up using the contact details you provided.'
                  : 'Your project request is on its way. We’ll confirm availability for your requested slot by email or WhatsApp within 24 hours.'}</p>
                <div className="booking-summary success-summary"><CalendarDays size={16} /><span><strong>{calendarBooking ? 'Confirmed appointment' : 'Requested slot'}</strong><br />{displayDate(draft.date, { weekday: 'long', day: 'numeric', month: 'long' })} · {draft.time} IST</span><span className="summary-duration">30 MIN</span></div>
                <div className="success-actions">
                  <a className="button button--dark" href={makeCalendarUrl(draft)} target="_blank" rel="noopener noreferrer">Add requested slot to calendar <CalendarDays size={15} /></a>
                  {calendarBooking?.eventUrl && <a className="whatsapp-link" href={calendarBooking.eventUrl} target="_blank" rel="noopener noreferrer">Open confirmed calendar event <ArrowUpRight size={14} /></a>}
                  <a className="whatsapp-link" href={makeWhatsAppUrl(draft, timezone)} target="_blank" rel="noopener noreferrer">Send us a WhatsApp <ArrowUpRight size={14} /></a>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="toast-region" aria-live="polite" aria-atomic="true">
        {toast && (
          <div className="toast-message" role={toast.type === 'error' ? 'alert' : 'status'}>
            {toast.type === 'error' ? <AlertCircle size={15} /> : <Check size={15} />}{toast.message}
          </div>
        )}
      </div>
      {showMobileBook && <a className="mobile-book-bar" href={makeWhatsAppUrl(draft, timezone)} target="_blank" rel="noopener noreferrer">Tell us about your project <ArrowUpRight size={16} /></a>}
    </section>
  );
}
