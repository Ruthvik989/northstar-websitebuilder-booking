import {
  corsHeaders,
  fail,
  HttpError,
  json,
  readJson,
  requireMethod,
  requiredEnv,
  requireOwner,
  rpc,
  safeInteger,
  sha256Hex,
  uuid,
  uuidFromHex,
} from "../_shared/http.ts";
import { createRazorpayOrder, razorpayKeyId } from "../_shared/razorpay.ts";

type PaymentOrder = {
  id: string;
  booking_id: string;
  idempotency_key: string;
  amount_paise: number;
  currency: string;
  razorpay_order_id: string | null;
  status: string;
};

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  let paymentOrder: PaymentOrder | null = null;
  try {
    requireMethod(request);
    await requireOwner(request);
    const body = await readJson(request);
    const bookingId = uuid(body.bookingId, "bookingId");
    const amountPaise = safeInteger(body.amountPaise, "amountPaise", 100, 100_000_000);
    requiredEnv("RAZORPAY_KEY_SECRET");
    const suppliedKey = body.idempotencyKey ?? request.headers.get("idempotency-key");
    const idempotencyKey = suppliedKey === undefined || suppliedKey === null
      ? uuidFromHex(await sha256Hex(`${bookingId}:${amountPaise}`))
      : uuid(suppliedKey, "idempotencyKey");

    paymentOrder = await rpc<PaymentOrder>("prepare_quote_order", {
      p_booking_id: bookingId,
      p_amount_paise: amountPaise,
      p_idempotency_key: idempotencyKey,
    });

    if (paymentOrder.status === "paid") {
      throw new HttpError(409, "already_paid", "This booking's quote has already been paid.");
    }
    if (paymentOrder.razorpay_order_id) {
      return json({
        id: paymentOrder.razorpay_order_id,
        amount: paymentOrder.amount_paise,
        currency: paymentOrder.currency,
        receipt: `ns-${paymentOrder.id}`,
        status: paymentOrder.status,
        key: razorpayKeyId(),
      });
    }
    const order = await createRazorpayOrder({
      amount: paymentOrder.amount_paise,
      receipt: `ns-${paymentOrder.id}`,
    });
    await rpc("set_payment_order_result", {
      p_order_row_id: paymentOrder.id,
      p_status: "created",
      p_razorpay_order_id: order.id,
      p_razorpay_payment_id: null,
    });
    return json({ ...order, key: razorpayKeyId() });
  } catch (error) {
    return fail(error);
  }
});
