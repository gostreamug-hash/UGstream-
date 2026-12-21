# UGstream Security Specification

## Data Invariants
1. **Admin Authority**: Only Google-authenticated owners with verified emails (`gostreamug@gmail.com` or `lovins256@gmail.com`, `request.auth.token.email_verified == true`) can read all user profiles, modify arbitrary subscriptions/badges/suspensions, list vouchers/pendingGrants, manage streams/notifications, or manually approve/reject payments.
2. **PII Isolation**: User emails and phone numbers live strictly in `/users/{userId}`, `/payments/{paymentId}`, and `/pendingGrants/{grantId}`, never exposed in public list queries. Community leaderboards use non-PII `/publicProfiles/{userId}`.
3. **Self-Elevation Prevention**: Users creating or updating their own `/users/{userId}` profile cannot set or modify `subscriptionPlanId`, `subscriptionExpiresAt`, `downloadsRemaining`, `downloadsUnlimited`, `adultAccess`, `adultExpiresAt`, `badge`, or `isSuspended` unless backed by an atomic single-use voucher redemption (`vouchers/{code}`), an atomic verified pending payment transition (`payments/{ref}` from `pending` -> `completed`), or an atomic owner-created grant claim (`pendingGrants/{grantId}` from `claimed == false` -> `true`).
4. **Payment Integrity**: Users can only create `/payments/{paymentId}` records keyed by `reference` with `status` set to `pending` or `pending_verification` and `uid == request.auth.uid`. Owner-initiated gateway transitions from `pending` -> `completed` happen once atomically alongside `users/{uid}` pass activation; completed/rejected payments are terminal for non-admins.
5. **Immutable Ownership & Server Timestamps**: `uid` and `createdAt` cannot be altered on update, and `createdAt` / `updatedAt` are validated against `request.time`.

## Dirty Dozen Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. User creates `/users/otherUid` with mismatched `uid`.
2. User creates `/users/myUid` with `subscriptionPlanId: "pass_3m"` and `adultAccess: true`.
3. User updates own `/users/myUid` with `{ isSuspended: false, badge: "VIP Cinema" }`.
4. User injects a shadow field `{ isAdmin: true }` into `/users/myUid`.
5. Non-admin calls `list` on `/users`, `/vouchers`, or `/pendingGrants` to scrape emails/phones/codes.
6. Unverified token matching an admin email (`email_verified: false`) attempts to list `/users` or create `/notifications`.
7. User creates `/payments/p1` with `status: "completed"` to fake a payment.
8. User tries to claim an already-used `/vouchers/{code}` or already-claimed `/pendingGrants/{grantId}`, or tries to claim someone else's `email` grant.
9. Non-owner reads `/payments/otherPayment` or `/users/otherUid/watchProgress/m1`.
10. User creates `/notifications/n1` or `/mediaOverrides/m1` impersonating admin.
11. User submits `/ratings/r1` with `stars: 99` or a 10KB comment string.
12. User modifies `createdAt` or `uid` during an update on `/users/myUid/watchProgress/m1`.
