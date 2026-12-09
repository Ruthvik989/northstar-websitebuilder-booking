export interface RazorpayPaymentSuccess {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayCheckoutOptions {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  order_id: string;
  prefill: { email?: string };
  handler: (response: RazorpayPaymentSuccess) => void;
  modal: { ondismiss: () => void };
}

interface RazorpayCheckoutInstance {
  open(): void;
  on(event: 'payment.failed', callback: (response: { error?: { description?: string } }) => void): void;
}

declare global {
  interface Window {
    Razorpay?: new (options: RazorpayCheckoutOptions) => RazorpayCheckoutInstance;
  }
}

let scriptPromise: Promise<void> | null = null;

function loadCheckoutScript(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  if (scriptPromise) return scriptPromise;
  const pending = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => window.Razorpay ? resolve() : reject(new Error('Razorpay checkout did not initialize.'));
    script.onerror = () => reject(new Error('Could not load Razorpay checkout.'));
    document.head.appendChild(script);
  });
  scriptPromise = pending.catch((error: unknown) => {
    scriptPromise = null;
    throw error;
  });
  return scriptPromise;
}

export async function openRazorpayCheckout(options: Omit<RazorpayCheckoutOptions, 'handler' | 'modal'>): Promise<RazorpayPaymentSuccess> {
  await loadCheckoutScript();
  const Checkout = window.Razorpay;
  if (!Checkout) throw new Error('Razorpay checkout is unavailable.');

  return new Promise((resolve, reject) => {
    const checkout = new Checkout({
      ...options,
      handler: resolve,
      modal: { ondismiss: () => reject(new Error('Payment was not completed. You can try again when ready.')) },
    });
    checkout.on('payment.failed', (response) => {
      reject(new Error(response.error?.description || 'Payment was not completed. Please try again.'));
    });
    checkout.open();
  });
}
