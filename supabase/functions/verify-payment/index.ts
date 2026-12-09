import {
  adminJson,
  corsHeaders,
  fail,
  HttpError,
  json,
  readJson,
  requireMethod,
  rpc,
  text,
} from "../_shared/http.ts";
import { fetchRazorpayPayment, verifyRazorpaySignature } from "../_shared/razorpay.ts";

type StoredOrder = {
  id: string;
  booking_id: string;
  amount_paise: number;
  currency: string;
  razorpay_order_id: string;
  razorpay_payment_id: string | null;
  status: "creating" | "created" | "authorized" | "paid" | "failed";
};

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    requireMethod(request);
    const body = await readJson(request);
    const orderId = text(body.orderId, "orderId", 100, true);
    const paymentId = text(body.paymentId, "paymentId", 100, true);
    const signature = text(body.signature, "signature", 128, true);
    if (!/^[\da-f]{64}$/i.test(signature)) throw new HttpError(400, "invalid_signature", "The Razorpay signature is invalid.");

    const rows = await adminJson<StoredOrder[]>(
      `/rest/v1/payment_orders?razorpay_order_id=eq.${encodeURIComponent(orderId)}&select=id,booking_id,amount_paise,currency,razorpay_order_id,razorpay_payment_id,status&limit=1`,
    );
    const stored = rows[0];
    if (!stored) throw new HttpError(404, "order_not_found", "The payment order was not found.");
    if (stored.status === "creating") {
      throw new HttpError(409, "order_not_ready", "This payment order is not ready to verify yet.");
    }
    if (!await verifyRazorpaySignature(orderId, paymentId, signature)) {
      throw new HttpError(400, "invalid_signature", "The Razorpay signature is invalid.");
    }

    const payment = await fetchRazorpayPayment(paymentId);
    if (payment.order_id !== orderId || payment.amount !== stored.amount_paise || payment.currency !== stored.currency) {
      throw new HttpError(400, "payment_mismatch", "The payment does not match the stored order.");
    }

    if (payment.status === "captured") {
      await rpc("finalize_payment", {
        p_payment_order_id: stored.id,
        p_status: "paid",
        p_razorpay_payment_id: paymentId,
      });
      return json({ verified: true, status: "paid", orderId, paymentId });
    }
    if (payment.status === "authorized") {
      await rpc("finalize_payment", {
        p_payment_order_id: stored.id,
        p_status: "authorized",
        p_razorpay_payment_id: paymentId,
      });
      return json({ verified: true, status: "authorized", orderId, paymentId });
    }
    if (payment.status === "failed") {
      return json({ verified: true, status: "failed", orderId, paymentId });
    }
    if (payment.status === "created" || payment.status === "pending") {
      return json({ verified: true, status: "pending", orderId, paymentId });
    }
    throw new HttpError(
      409,
      "payment_not_verifiable",
      "This payment is not in a verifiable state. Contact the studio if your account was charged.",
    );
  } catch (error) {
    return fail(error);
  }
});
