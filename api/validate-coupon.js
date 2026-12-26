import {
  applyCors,
  calculateBasePricing,
  fetchCoupon,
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
    const authUser = await verifyFirebaseIdToken(req);
    const body = await readJsonBody(req);
    const code = sanitizeCouponCode(body.couponCode);
    const planId = sanitizePlanId(body.planId);
    const billing = sanitizeBilling(body.billing);

    if (code.length < 3) {
      return sendJson(res, 400, { valid: false, message: 'Enter a valid coupon code (minimum 3 characters).' });
    }

    const base = calculateBasePricing(planId, billing);
    const coupon = await fetchCoupon(code, authUser.idToken);
    const result = validateCouponForPlan(coupon, planId, billing);

    if (!result.valid) {
      return sendJson(res, 400, {
        ...result,
        basePaise: base.basePaise,
        discountPaise: 0,
        finalPaise: base.basePaise,
        baseDisplay: base.baseDisplay,
        discountDisplay: base.discountDisplay,
        finalDisplay: base.finalDisplay,
      });
    }

    return sendJson(res, 200, result);
  } catch (err) {
    const status = Number(err?.status) || 500;
    return sendJson(res, status, { valid: false, error: err?.message || 'Unable to validate coupon.' });
  }
}
