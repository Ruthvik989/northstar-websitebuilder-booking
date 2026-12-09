import { useEffect, useState } from 'react';
import { ArrowLeft, CalendarDays, CreditCard, LogOut } from 'lucide-react';
import { useAuth, signOut } from '../auth/useAuth';
import SignInPanel from '../components/SignInPanel';
import { isSupabaseConfigured, supabaseConfigError } from '../services/supabase';
import { getCustomerBookings, listBookingPayments, verifyQuotePayment, type BookingRecord, type PaymentOrderRecord } from '../services/studioApi';
import { openRazorpayCheckout } from '../services/razorpayCheckout';

function formatSlot(value: string) {
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function formatAmount(amountPaise: number) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(amountPaise / 100);
}

export default function AccountPage() {
  const { user, role, loading, error: authError } = useAuth();
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [payments, setPayments] = useState<PaymentOrderRecord[]>([]);
  const [pageError, setPageError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [payingOrderId, setPayingOrderId] = useState<string | null>(null);

  useEffect(() => {
    if (!user) {
      setBookings([]);
      setPayments([]);
      return;
    }
    let active = true;
    setBusy(true);
    Promise.resolve()
      .then(() => getCustomerBookings())
      .then(async (rows) => {
        const orders = await listBookingPayments(rows.map((row) => row.id));
        if (active) {
          setBookings(rows);
          setPayments(orders);
          setPageError('');
        }
      })
      .catch((issue: unknown) => {
        if (active) setPageError(issue instanceof Error ? issue.message : 'Could not load your account.');
      })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [user]);

  const handleSignOut = async () => {
    setPageError('');
    try {
      await signOut();
    } catch (issue) {
      setPageError(issue instanceof Error ? issue.message : 'Could not sign out.');
    }
  };

  const payForOrder = async (payment: PaymentOrderRecord) => {
    const key = import.meta.env.VITE_RAZORPAY_KEY_ID?.trim();
    if (!key || !payment.razorpay_order_id || !user) {
      setPageError('Payment checkout is not configured. Please contact the studio.');
      return;
    }
    setPageError('');
    setNotice('');
    setPayingOrderId(payment.id);
    try {
      const response = await openRazorpayCheckout({
        key,
        amount: payment.amount_paise,
        currency: payment.currency,
        name: 'Northstar Studio',
        description: 'Studio project quote',
        order_id: payment.razorpay_order_id,
        prefill: { email: user.email ?? undefined },
      });
      const result = await verifyQuotePayment({
        orderId: response.razorpay_order_id,
        paymentId: response.razorpay_payment_id,
        signature: response.razorpay_signature,
      });
      setNotice(result.status === 'paid'
        ? 'Payment verified. Thank you.'
        : result.status === 'authorized'
          ? 'Payment authorized and awaiting capture confirmation.'
          : `Payment status: ${result.status}.`);
      const rows = await getCustomerBookings();
      const updatedPayments = await listBookingPayments(rows.map((row) => row.id));
      setBookings(rows);
      setPayments(updatedPayments);
    } catch (issue) {
      setPageError(issue instanceof Error ? issue.message : 'Payment could not be completed.');
    } finally {
      setPayingOrderId(null);
    }
  };

  return (
    <main className="application-page">
      <div className="application-shell">
        <a className="app-back-link" href="/"><ArrowLeft size={15} /> Northstar Studio</a>
        <header className="application-header">
          <span className="eyebrow"><span className="status-dot" /> CLIENT SPACE</span>
          <h1>Your projects,<br /><em>in one place.</em></h1>
          <p>View upcoming consultations and payment updates.</p>
        </header>

        {!isSupabaseConfigured ? (
          <p className="app-error" role="alert">{supabaseConfigError}</p>
        ) : loading ? (
          <p className="app-panel" role="status">Checking your sign-in…</p>
        ) : !user ? (
          <>
            {authError && <p className="app-error" role="alert">{authError}</p>}
            <SignInPanel title="Welcome back." description="Use a secure email link to access your bookings." returnPath="/account" />
          </>
        ) : (
          <section className="app-panel account-panel">
            <div className="app-panel-heading">
              <div>
                <span className="eyebrow">SIGNED IN AS</span>
                <h2>{user.email}</h2>
              </div>
              <button className="back-button" type="button" onClick={handleSignOut}><LogOut size={15} /> Sign out</button>
            </div>
            {role === 'owner' && <a className="app-text-link" href="/admin">Open studio dashboard <ArrowLeft size={14} /></a>}
            {authError && <p className="app-error" role="alert">{authError}</p>}
            {pageError && <p className="app-error" role="alert">{pageError}</p>}
            {notice && <p className="app-notice" role="status">{notice}</p>}
            {busy ? <p role="status">Loading your bookings…</p> : bookings.length === 0 ? (
              <div className="app-empty-state"><CalendarDays size={20} /><p>No bookings are linked to this account yet.</p><a className="button button--dark" href="/#booking">Start a project</a></div>
            ) : (
              <div className="app-record-list">
                {bookings.map((booking) => {
                  const bookingPayments = payments.filter((payment) => payment.booking_id === booking.id);
                  return (
                    <article className="app-record" key={booking.id}>
                      <div className="app-record-top">
                        <div>
                          <span className="app-record-label">{booking.status.replace(/_/g, ' ')}</span>
                          <h3>{booking.services.join(', ') || 'Studio consultation'}</h3>
                        </div>
                        <strong>{formatSlot(booking.slot_start)}</strong>
                      </div>
                      <p>{booking.brief}</p>
                      {booking.calendar_event_url && <a className="app-text-link" href={booking.calendar_event_url} target="_blank" rel="noopener noreferrer">Open calendar event</a>}
                      {bookingPayments.length > 0 && (
                        <ul className="payment-list">
                          {bookingPayments.map((payment) => (
                            <li key={payment.id}>
                              <span>{formatAmount(payment.amount_paise)}</span>
                              <span>{payment.status}</span>
                              {payment.status === 'created' && payment.razorpay_order_id && (
                                <button className="button button--dark" type="button" onClick={() => void payForOrder(payment)} disabled={payingOrderId !== null}>
                                  <CreditCard size={14} /> {payingOrderId === payment.id ? 'Opening checkout…' : 'Pay quote'}
                                </button>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>
    </main>
  );
}
