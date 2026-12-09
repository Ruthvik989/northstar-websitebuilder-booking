import { HttpError, requiredEnv } from "./http.ts";

export function razorpayKeyId(): string {
  return requiredEnv("RAZORPAY_KEY_ID");
}

function razorpayKeySecret(): string {
  return requiredEnv("RAZORPAY_KEY_SECRET");
}

function basicAuth(): string {
  return `Basic ${btoa(`${razorpayKeyId()}:${razorpayKeySecret()}`)}`;
}

export async function createRazorpayOrder(input: {
  amount: number;
  receipt: string;
}): Promise<{ id: string; amount: number; currency: string; receipt: string; status: string }> {
  const existing = await findRazorpayOrder(input.receipt, input.amount);
  if (existing) return existing;
  const response = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: { authorization: basicAuth(), "content-type": "application/json" },
    body: JSON.stringify({ amount: input.amount, currency: "INR", receipt: input.receipt }),
  });
  const body = await response.json().catch(() => ({}));
  if (response.ok && typeof body.id === "string") return body;
  const recovered = await findRazorpayOrder(input.receipt, input.amount);
  if (recovered) return recovered;
  throw new HttpError(502, "razorpay_order_failed", "Razorpay could not create the payment order.");
}

async function findRazorpayOrder(
  receipt: string,
  amount: number,
): Promise<{ id: string; amount: number; currency: string; receipt: string; status: string } | null> {
  const response = await fetch(`https://api.razorpay.com/v1/orders?receipt=${encodeURIComponent(receipt)}`, {
    headers: { authorization: basicAuth() },
  });
  if (!response.ok) return null;
  const body = await response.json().catch(() => ({}));
  const order = Array.isArray(body.items)
    ? body.items.find((item: { receipt?: string; amount?: number; currency?: string; id?: string }) =>
      item.receipt === receipt && item.amount === amount && item.currency === "INR" && typeof item.id === "string")
    : undefined;
  if (!order) return null;
  return {
    id: order.id,
    amount: order.amount,
    currency: order.currency,
    receipt: order.receipt,
    status: order.status ?? "created",
  };
}

export async function verifyRazorpaySignature(orderId: string, paymentId: string, signature: string): Promise<boolean> {
  const secret = razorpayKeySecret();
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signatureBytes = new Uint8Array(await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(`${orderId}|${paymentId}`),
  ));
  const expected = Array.from(signatureBytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  if (!/^[\da-f]{64}$/i.test(signature) || signature.length !== expected.length) return false;
  let mismatch = 0;
  for (let index = 0; index < expected.length; index++) {
    mismatch |= expected.charCodeAt(index) ^ signature.toLowerCase().charCodeAt(index);
  }
  return mismatch === 0;
}

export async function fetchRazorpayPayment(paymentId: string): Promise<{
  id: string;
  order_id: string;
  amount: number;
  currency: string;
  status: string;
}> {
  const response = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, {
    headers: { authorization: basicAuth() },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || typeof body.id !== "string") {
    throw new HttpError(502, "razorpay_payment_lookup_failed", "Razorpay payment details could not be verified.");
  }
  return body;
}
