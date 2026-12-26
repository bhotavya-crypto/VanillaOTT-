# Security Summary

- **Reviewed Files**: 11 (`index.html`, `admin.html`, `vercel.json`, `database.rules.json`, `deploy/package.json`, `api/_utils.js`, `api/health.js`, `api/validate-coupon.js`, `api/create-order.js`, `api/verify-payment.js`, `api/activate-trial.js`)
- **Issues Resolved**: 5
- **Dependency Audit**: 0 vulnerabilities found across 344 packages

### Issues Resolved

| Area | File(s) | Hardening Applied |
| :--- | :--- | :--- |
| Wildcard cross-origin header | `api/health.js` | Replaced unrestricted `Access-Control-Allow-Origin: *` with the shared `applyCors()` allowlist helper and `sendJson()`. |
| Unfiltered media URLs | `index.html`, `admin.html` | Added `safeMediaUrl()` to allow only `https:`, `http:`, or single-slash relative paths (`/assets/...`), blocking `javascript:`, `data:`, and protocol-relative (`//`) URLs on posters, backdrops, galleries, video links, and admin thumbnails. |
| Service account cold-start safety | `api/_utils.js`, `api/create-order.js`, `api/verify-payment.js`, `api/activate-trial.js` | Added `parseServiceAccount()` reading `FIREBASE_SERVICE_ACCOUNT` (with fallback to `FIREBASE_SERVICE_ACCOUNT_JSON`) inside `try/catch` and validating `client_email`/`private_key`, plus lazy `getFirebaseAdminApp()` initialization so missing packages or malformed credentials never crash cold starts. |
| Payment order error handling | `api/create-order.js` | Scoped the dynamic `import('razorpay')` fallback strictly to module loading so real Razorpay API errors surface immediately as HTTP 502 instead of retrying silently. |
| Deployment headers & DB rules | `vercel.json`, `database.rules.json`, `deploy/package.json` | Added `Permissions-Policy` and `Strict-Transport-Security` headers in `vercel.json`, added admin-only validation rules for `users/$uid/banned` and `users/$uid/bannedReason` in `database.rules.json`, and created a minimal `deploy/package.json` containing only `firebase-admin` and `razorpay`. |

### Safeguards Verified

| Check | Status | Details |
| :--- | :--- | :--- |
| Zero secret leakage | Verified | Confirmed `RAZORPAY_KEY_SECRET`, `FIREBASE_SERVICE_ACCOUNT`, `private_key`, and Razorpay key prefixes never appear in `index.html` or `admin.html`. |
| Server-side pricing & signatures | Verified | Plan prices and coupon discounts are recalculated in paise on the server; `verify-payment.js` validates `razorpay_signature` via HMAC-SHA256 before activating subscriptions or incrementing coupon usage. |
| Authenticated API endpoints | Verified | `validate-coupon`, `create-order`, `verify-payment`, and `activate-trial` enforce Google ID token verification before reading or updating user records. |
| Syntax & configuration integrity | Verified | All 6 `/api/*.js` files, both HTML module scripts, and JSON configs (`vercel.json`, `database.rules.json`, `deploy/package.json`) pass syntax checks. |

## PoC Verification

Each check below was executed locally with Node.js against the updated files:

1. **Malformed `FIREBASE_SERVICE_ACCOUNT` cold-start test**: Set `FIREBASE_SERVICE_ACCOUNT="{bad-json"` and invoked `parseServiceAccount()` and `getFirebaseAdminApp()` from `api/_utils.js`. Both returned `null` without throwing.
2. **Unauthenticated payment & trial API requests**: Sent `POST` requests without an `Authorization` header to `validate-coupon`, `create-order`, `verify-payment`, and `activate-trial`. Every endpoint returned HTTP `401` (`Authentication required. Please sign in with Google.`).
3. **Unsafe media URL injection test**: Ran `safeMediaUrl()` extracted from both `index.html` and `admin.html` against `javascript:alert(1)`, `data:text/html,<script>alert(1)</script>`, and `//evil.example/a.png`. All were rejected (returned `""`), while `https://`, `http://`, and `/assets/...` paths were preserved.
4. **Cross-origin health check test**: Sent `GET /api/health` with `Origin: https://evil.example`. Returned HTTP `200` with `{"status":"ok",...}` and no `Access-Control-Allow-Origin` header.
