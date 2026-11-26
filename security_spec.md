# Security Specification — SEWAin Aja Freezer SOC

## 1. Data Invariants
1. **Strict Tenant Isolation**: Every document across all 13 collections resides under `/users/{userId}/{collection}/{docId}` and MUST contain `userId == request.auth.uid`. No user may read, list, create, update, or delete another user's records.
2. **Verified Google Auth Only**: Anonymous and unverified accounts (`request.auth.token.email_verified != true`) are denied all access.
3. **Path Variable Hardening**: Every single-document operation (`get`, `create`, `update`, `delete`) validates `isValidId(docId)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars).
4. **Anti-Update-Gap & Strict Schema Keys**: Every `create` and `update` passes through `isValid[Entity](incoming())`, enforcing allowed/required keys (`hasAll` + `hasOnly`), string `.size()` bounds, array `.size()` bounds, and immutable `userId` and `createdAt`.
5. **Temporal Integrity**: `createdAt == request.time` on create; `updatedAt == request.time` and `createdAt == existing().createdAt` on update.
6. **Secure List Queries**: Every `allow list` verifies `isVerifiedOwner(userId) && resource.data.userId == request.auth.uid`, ensuring client queries cannot scrape unauthorized documents without invoking `get()`.
7. **PII Isolation**: Customer NIK, phone numbers, addresses, and KTP photos reside strictly inside `/users/{userId}/customers/{docId}` with owner-only read/write rules.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Cross-Tenant Read**: User B attempts `get` on `/users/userA/customers/cust1`.
2. **Unverified Email Write**: Authenticated user with `email_verified: false` writes to `/users/{uid}/freezer_units/u1`.
3. **Identity Spoofing**: User A creates `/users/userA/customers/c1` with `userId: "userB"`.
4. **Shadow Ghost Field**: User A injects `{ isAdmin: true }` into `/users/userA/company_settings/default`.
5. **ID Poisoning**: User A writes to `/users/userA/freezer_units/../../../admin` or a 200-char docId.
6. **Denial-of-Wallet String Overflow**: User A writes a 2MB string into `catatan` (limit 1000 chars).
7. **Immutable Field Tampering**: User A updates `createdAt` or `userId` on an existing transaction.
8. **Client-Forged Timestamp**: User A creates a unit with `createdAt: "2020-01-01"` instead of `serverTimestamp()`.
9. **Invalid Enum Injection**: User A sets `statusUnit: "HACKED_STATUS"` on a freezer unit.
10. **Unbounded Array Bomb**: User A writes 500 entries into `fotoSlots` (limit 4).
11. **Terminal State Bypass**: User A modifies a cancelled (`Dibatalkan`) transaction's financial totals directly without valid action keys.
12. **Blanket List Query**: User B executes collection list on `/users/userA/transactions`.
