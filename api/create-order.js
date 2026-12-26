import {
  applyCors,
  calculateBasePricing,
  fetchCoupon,
  getFirebaseAdminApp,
  readJsonBody,
  sanitizeBilling,
  sanitizeCouponCode,
  sanitizePlanId,
  sendJson,
  validateCouponForPlan,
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
      return sendJson(res, 503, {
        error: 'Razorpay credentials (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured on the server yet.',
      });
    }

    const body = await readJsonBody(req);
    const planId = sanitizePlanId(body.planId);
    const billing = sanitizeBilling(body.billing);
    const couponCode = sanitizeCouponCode(body.couponCode);

    // Never trust client-supplied prices or uid — compute strictly on the server
    const pricing = calculateBasePricing(planId, billing);
    let finalPaise = pricing.basePaise;
    let discountPaise = 0;
    let appliedCode = '';
    let finalDisplay = pricing.baseDisplay;
    let discountDisplay = '₹0';

    if (couponCode) {
      const coupon = await fetchCoupon(couponCode, authUser.idToken);
      const checked = validateCouponForPlan(coupon, planId, billing);
      if (!checked.valid) {
        return sendJson(res, 400, { error: checked.message });
      }
      finalPaise = checked.finalPaise;
      discountPaise = checked.discountPaise;
      appliedCode = checked.code;
      finalDisplay = checked.finalDisplay;
      discountDisplay = checked.discountDisplay;
    }

    const receipt = `rb_${authUser.uid.slice(0, 10)}_${Date.now()}`.slice(0, 40);
    const orderPayload = {
      amount: finalPaise,
      currency: 'INR',
      receipt,
      notes: {
        uid: authUser.uid,
        planId: pricing.plan.id,
        billing: pricing.billing,
        couponCode: appliedCode,
        days: String(pricing.days),
      },
    };

    let order = null;
    let rzpMod = null;
    try {
      rzpMod = await import('razorpay');
    } catch {
      rzpMod = null;
    }

    if (rzpMod) {
      const RazorpaySdk = rzpMod.default || rzpMod;
      const client = new RazorpaySdk({ key_id: keyId, key_secret: keySecret });
      try {
        order = await client.orders.create(orderPayload);
      } catch (rzpErr) {
        return sendJson(res, 502, {
          error: 'Failed to create Razorpay order.',
          detail: String(rzpErr?.error?.description || rzpErr?.message || '').slice(0, 240),
        });
      }
    } else {
      const basicAuth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
      const orderRes = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basicAuth}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(orderPayload),
      });

      if (!orderRes.ok) {
        const detail = await orderRes.text().catch(() => '');
        return sendJson(res, 502, {
          error: 'Failed to create Razorpay order.',
          detail: detail.slice(0, 240),
        });
      }
      order = await orderRes.json();
    }
    return sendJson(res, 200, {
      orderId: order.id,
      keyId,
      amount: order.amount,
      currency: order.currency || 'INR',
      planId: pricing.plan.id,
      planName: pricing.plan.name,
      billing: pricing.billing,
      couponCode: appliedCode,
      basePaise: pricing.basePaise,
      discountPaise,
      baseDisplay: pricing.baseDisplay,
      discountDisplay,
      finalDisplay,
    });
  } catch (err) {
    const status = Number(err?.status) || 500;
    return sendJson(res, status, { error: err?.message || 'Unable to create order.' });
  }
}
