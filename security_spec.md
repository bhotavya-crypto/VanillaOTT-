# ReelBase Firestore Security Specification

## 1. Data Invariants
1. Default-deny catch-all at root (`match /{document=**} { allow read, write: if false; }`).
2. Catalog `/movies/{movieId}` is publicly readable; mutations (`create`, `update`, `delete`) require verified admin (`isAdmin()`).
3. User profiles `/users/{userId}` are strictly private to the owner or admin. Owners cannot self-assign `subscriptionStatus: "active"` (only `"inactive"`, `"expired"`, or a bounded 7-day `"trial"`). Admins can manage full subscription entitlements.
4. Watchlist items `/users/{userId}/watchlist/{movieId}` belong strictly to `userId`, require `exists(/databases/$(database)/documents/movies/$(movieId))` on create, and enforce `userId == request.auth.uid`.
5. Search logs `/analytics/searches/queries/{searchId}` enforce `userId == request.auth.uid` on create, `request.time` timestamp integrity, query bounds (2–120 chars), and restrict reads/lists to `isAdmin() || resource.data.userId == request.auth.uid`.
6. Coupons `/coupons/{couponId}` allow admins full CRUD; signed-in users can read only `active == true`.
7. Notifications `/notifications/{notifId}` allow admins full CRUD; published announcements are publicly readable.
8. Every write validates `email_verified == true`, strict `isValidId()`, `hasAll`/`hasOnly` keys on create, `affectedKeys().hasOnly(...)` on update, immutable `ownerId`/`createdAt`, and server timestamp `request.time`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated Movie Create**: `{ title: "Hack", ... }` without auth.
2. **Non-Admin Movie Delete**: Standard verified user deletes `/movies/monsoon-noir`.
3. **Spoofed Admin Email**: Auth token with `email: "hotavyabhatt444@gmail.com"` and `email_verified: false`.
4. **Shadow Field Injection on Movie**: Admin creates movie with extra ghost field `isVerified: true`.
5. **Client Timestamp Forgery**: Creating a movie with `createdAt: Timestamp(2020-01-01)`.
6. **ID Poisoning**: Creating `/movies/bad$id with spaces!`.
7. **Self-Granted Paid Subscription**: Non-admin user updates `/users/{uid}` to `{ subscriptionStatus: "active", planId: "cinema" }`.
8. **Cross-User Watchlist Write**: User A writes to `/users/{userB}/watchlist/monsoon-noir`.
9. **Orphan Watchlist Reference**: User adds `/users/{uid}/watchlist/non-existent-movie`.
10. **Search Analytics Scraping**: Non-admin runs unfiltered `list` on `/analytics/searches/queries`.
11. **Oversized Array / Blob Injection**: Movie with `gallery` of 25 items or `description` > 2000 chars.
12. **Reading Inactive Coupon**: Non-admin reads `/coupons/{id}` where `active == false`.
