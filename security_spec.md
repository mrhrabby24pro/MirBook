# Security Specification & Payload-First TDD

## 1. Data Invariants
1. **User Isolation & PII Protection**: `/users/{userId}` documents contain PII (`email`) and are strictly restricted to the verified owner (`request.auth.uid == userId`). Collection-level listing on `/users` is permanently denied (`allow list: if false`) to prevent account enumeration.
2. **Master Gate Parent Coupling**: Every single-document operation (`get`, `create`, `update`, `delete`) on `/users/{userId}/records/{recordId}` verifies that the parent `/users/{userId}` document exists and belongs to `request.auth.uid`.
3. **Immutable Ownership & Temporal Integrity**: `uid`, `ownerId`, and `createdAt` cannot be modified after creation. All `createdAt` and `updatedAt` fields must equal `request.time`.
4. **Verified Identity Requirement**: All writes require `request.auth != null && request.auth.token.email_verified == true`.
5. **Terminal State Locking**: Once a `WorkspaceRecord` transitions to `status: "archived"`, all subsequent updates are rejected.
6. **Strict Schema & Size Boundaries**: Every write validates exact required/allowed key sets (`hasAll` + `hasOnly`) and explicit string length bounds (`title` 1–120 chars, `notes` <= 2000 chars, IDs `^[a-zA-Z0-9_-]+$` <= 128 chars).

## 2. The "Dirty Dozen" Adversarial Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Profile Create**: `create /users/userA` with `auth: null`.
2. **Identity Spoofing on Profile Create**: `create /users/userB` as `userA` (`uid: "userB"` or `uid: "userA"` mismatched to path).
3. **Shadow Field Injection on Profile**: `create /users/userA` including `"role": "admin"` or `"isAdmin": true`.
4. **Unverified Email Spoof**: `create /users/userA` with `email_verified: false`.
5. **Client-Forged Timestamp**: `create /users/userA` with `createdAt: "2020-01-01T00:00:00Z"` instead of server `request.time`.
6. **Cross-User Profile Enumeration (`list`)**: `list /users` as authenticated `userA`.
7. **Orphaned Record Write**: `create /users/userA/records/rec1` when `/users/userA` does not exist.
8. **Cross-User Record Read/Write**: `get` or `create` `/users/userB/records/rec1` as `userA`.
9. **Path Variable Poisoning**: `create /users/userA/records/bad$id..` or 200-char ID.
10. **Payload Size Exhaustion**: `create /users/userA/records/rec1` with 5,000-char `notes` or 300-char `title`.
11. **Owner Mutation on Update**: `update /users/userA/records/rec1` attempting to alter `ownerId` or `createdAt`.
12. **Terminal State Bypass**: `update /users/userA/records/rec1` when `existing.status == "archived"`.
