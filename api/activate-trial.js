import {
  activateTrialInDb,
  applyCors,
  getFirebaseAdminApp,
  readJsonBody,
  sanitizeBilling,
  sanitizePlanId,
  sendJson,
  TRIAL_DAYS,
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
    const body = await readJsonBody(req);
    const planId = sanitizePlanId(body.planId);
    const billing = sanitizeBilling(body.billing);

    const updated = await activateTrialInDb(authUser, planId, billing);
    return sendJson(res, 200, {
      activated: true,
      trialDays: TRIAL_DAYS,
      ...updated,
      message: `${TRIAL_DAYS}-day free trial activated!`,
    });
  } catch (err) {
    const status = Number(err?.status) || 500;
    return sendJson(res, status, { activated: false, error: err?.message || 'Could not activate trial.' });
  }
}
