import crypto from 'node:crypto';
import {
  activatePaidSubscriptionAndIncrementCoupon,
  applyCors,
  fetchUserProfile,
  getFirebaseAdminApp,
  readJsonBody,
  sanitizeBilling,
  sanitizeCouponCode,
  sanitizePlanId,
  sendJson,
  verifyFirebaseIdToken,
} from './_utils.js';

export default async function handler(req, res) {
  applyCors(req, res, 'POST, OPTIONS');
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method Not Allowed' });
  }

  try {
    await getFirebaseAdminApp();
    const authUser = await verifyFirebaseIdToken(req);

    const keyId = (process.env.RAZORPAY_KEY_ID || '').trim();
    const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
    if (!keyId || !keySecret) {
      return sendJson(res, 503, { error: 'Razorpay credentials are not configured on the server.' });
    }

    const body = await readJsonBody(req);
    const orderId = typeof body.razorpay_order_id === 'string' ? body.razorpay_order_id.trim() : '';
    const paymentId = typeof body.razorpay_payment_id === 'string' ? body.razorpay_payment_id.trim() : '';
    const signature = typeof body.razorpay_signature === 'string' ? body.razorpay_signature.trim() : '';

    if (!orderId || !paymentId || !signature || !/^order_[A-Za-z0-9]+$/.test(orderId) || !/^pay_[A-Za-z0-9]+$/.test(paymentId)) {
      return sendJson(res, 400, { verified: false, error: 'Missing or invalid Razorpay payment identifiers.' });
    }

    // 1) Verify HMAC-SHA256 signature with constant-time comparison
    const expectedSig = crypto
      .createHmac('sha256', keySecret)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');

    const sigBuf = Buffer.from(signature, 'utf8');
    const expBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return sendJson(res, 400, { verified: false, error: 'Invalid payment signature.' });
    }

    // 2) Fetch authoritative order metadata from Razorpay to verify ownership & paid status
    const basicAuth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const orderRes = await fetch(`https://api.razorpay.com/v1/orders/${encodeURIComponent(orderId)}`, {
      headers: { Authorization: `Basic ${basicAuth}` },
    });
    if (!orderRes.ok) {
      return sendJson(res, 502, { verified: false, error: 'Unable to confirm order details with Razorpay.' });
    }
    const order = await orderRes.json();
    if (order?.notes?.uid !== authUser.uid) {
      return sendJson(res, 403, { verified: false, error: 'Order does not belong to the signed-in account.' });
    }
    if (order.status !== 'paid') {
      return sendJson(res, 409, { verified: false, error: 'Order is not marked paid yet.' });
    }

    // 3) Idempotency check so the same orderId cannot extend subscription or bump coupon twice
    const existingProfile = await fetchUserProfile(authUser.uid, authUser.idToken);
    if (existingProfile?.lastOrderId === orderId) {
      return sendJson(res, 200, {
        verified: true,
        alreadyProcessed: true,
        subscriptionStatus: existingProfile.subscriptionStatus,
        planId: existingProfile.planId,
        billing: existingProfile.billing,
        validUntil: existingProfile.validUntil,
      });
    }

    // 4) Derive plan/billing/coupon strictly from server-created order notes
    const planId = sanitizePlanId(order.notes?.planId);
    const billing = sanitizeBilling(order.notes?.billing);
    const couponCode = sanitizeCouponCode(order.notes?.couponCode || '');
    const days = billing === 'annual' ? 365 : billing === 'quarterly' || planId === 'quarterly' ? 90 : 30;

    const updated = await activatePaidSubscriptionAndIncrementCoupon({
      uid: authUser.uid,
      planId,
      billing,
      orderId,
      couponCode,
      days,
    });

    return sendJson(res, 200, {
      verified: true,
      paymentId,
      orderId,
      ...updated,
    });
  } catch (err) {
    const status = Number(err?.status) || 500;
    return sendJson(res, status, { verified: false, error: err?.message || 'Payment verification failed.' });
  }
}
