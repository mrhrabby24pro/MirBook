# Security Specification & Payload-First TDD (MirBook)

## 1. Data Invariants
1. **Verified Super Admin Isolation**: `isAdmin()` strictly requires `request.auth.token.email == 'mrhrabby24pro@gmail.com' && request.auth.token.email_verified == true`.
2. **No Self-Approval or Role Escalation**: Email/password signups can ONLY create `/users/{userId}` with `role: "user"` and `status: "pending"`. Users cannot modify their own `role`, `status`, `approvedAt`, or `approvedBy`.
3. **Master Gate Record Protection**: Normal users can only read or write `/users/{userId}/records/{recordId}` if `/users/{userId}` exists and has `status == "active"`.
4. **PII Isolation**: Only the owner (`isOwner(userId)`) or verified Super Admin (`isAdmin()`) can read a `/users/{userId}` document; collection listing (`allow list`) on `/users` is strictly restricted to `isAdmin()`.
5. **Immutable Ownership & Temporal Integrity**: `uid`, `ownerId`, `authProvider`, and `createdAt` are immutable; all timestamps must equal `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Profile Create**: `create /users/u1` with `auth: null`.
2. **Self-Assigned Super Admin Role**: `create /users/u1` with `role: "super_admin"` by non-admin.
3. **Self-Approval on Password Signup**: `create /users/u1` with `authProvider: "password"` and `status: "active"`.
4. **Email Spoofing Admin Bypass**: `list /users` with `email: "mrhrabby24pro@gmail.com"` and `email_verified: false`.
5. **User Escalating Pending Status**: `update /users/u1` by `u1` attempting to set `status: "active"`.
6. **Non-Admin User Enumeration**: `list /users` as regular user `u1`.
7. **Pending User Writing Records**: `create /users/u1/records/r1` while `/users/u1` has `status: "pending"`.
8. **Shadow Field Injection**: `create /users/u1` including `"extraAdminFlag": true`.
9. **Client-Forged Timestamp**: `create /users/u1` with client Date instead of `request.time`.
10. **Path Variable Poisoning**: `create /users/u1/records/bad$id` or 200-char ID.
11. **Cross-User Record Access**: `get /users/u2/records/r1` as regular user `u1`.
12. **Terminal State Bypass by User**: `update /users/u1/records/r1` when `existing.status == "archived"` by `u1`.
