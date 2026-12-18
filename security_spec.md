# Security Specification — Option A Class-Isolated Attendance + E2EE PIN Backup

## 1. Core Data Invariants
1. **Default-Deny & Zero Unapproved Access**: Top-level `match /{document=**} { allow read, write: if false; }`. Pending (`status == 'pending'`), revoked (`status == 'revoked'`), or unauthenticated accounts cannot read or write any `appConfig`, `classRosters`, `absences`, `periodChecks`, `dismissed`, `staffSummary`, or `auditLogs`. Only `/schools/{schoolId}/publicDirectory/staff` (containing strictly non-PII staff/teacher names & subjects for the login dropdown) is readable pre-auth via `allow get`.
2. **Strict PII & Class Isolation**:
   - User emails live exclusively in `/users/{userId}`, readable only by `userId == request.auth.uid` or verified Admin.
   - `/schools/{schoolId}/classRosters/{classDocId}` stores student lists per class (`allow list: if false`). Approved restricted teachers can ONLY read classes explicitly listed in their Admin-controlled `assignedClasses` array on `/schools/{schoolId}/members/{uid}`.
   - `/schools/{schoolId}/days/{dayId}/staffSummary/summary` is accessible ONLY to Admin, Advisor (`staff_admin`), or members with `manageStaffAbsences` / `viewDailyReport`.
3. **Per-Period Ownership & Justification-Only Colleague Exception**:
   - `/schools/{schoolId}/days/{dayId}/absences/{absenceDocId}` requires `recordedByUid == request.auth.uid` on `create`.
   - `delete` (Undo) is permitted only to Admin/Advisor/Notice Manager OR the original creator (`existing().recordedByUid == request.auth.uid` within their `assignedClasses`).
   - Approved colleague teachers updating another teacher's absence may modify **ONLY** justification fields (`justified`, `justifiedByUid`, `justifiedBy`, `justifiedAtMs`, `updatedByUid`, `updatedByName`, `updatedAt`) while `recordedByUid`, `hours`, `shift`, `note`, `studentId`, `classId`, and `periodIndex` remain strictly immutable.
4. **Append-Only Immutable Audit Trail**:
   - `/schools/{schoolId}/days/{dayId}/auditLogs/{logId}` enforces `allow update, delete: if false` and `incoming().actorUid == request.auth.uid` with `incoming().createdAt == request.time`.
5. **No Hardcoded Encryption Secrets**: Zero static/default E2EE keys exist anywhere in client source; Owner provides/rotates the school key once (stored only in local WebStorage), with SHA-256 `keyFingerprint` verified on `/schools/{schoolId}`.
6. **Direct Primary Owner & Delegated APK Binding**: Alongside verified Google Admin (`m80205640@gmail.com`), the school owner's dedicated Firebase Authentication UID (`xhyTPrKi1PPaQdkZ72fTssOFcan1`) is bootstrapped via `isPrimaryOwnerAccount()`, with `allow list` on `members` evaluating owner/`apkAdminUid` directly with zero `get()`/`exists()`.

---

## 2. Adversarial Test Matrix (`PERMISSION_DENIED` Expected)
1. **Unverified Admin Email Spoof (`email_verified == false`)** -> Denied on `/schools`, `/admins`, `/users`.
2. **Self-Assigned Admin/Role/Permissions on Join** -> Non-admin `CREATE /members/{uid}` must have `role == 'collector'`, `status == 'pending'`, no `permissions`, no `assignedClasses`.
3. **Shadow / Ghost Field Injection** -> Strict `keys().hasOnly(...)` & `affectedKeys().hasOnly(...)` on every entity.
4. **Pending/Revoked Staff Reading `classRosters`, `appConfig`, or `absences`** -> Denied by `isApprovedMember(schoolId)`.
5. **Cross-Class Teacher Snooping** -> Teacher A (`assignedClasses: ['1م1']`) reading `classRosters/cls_...` or `days/.../absences` for `2م1` -> Denied by `isAssignedToClass()`.
6. **Colleague Deleting or Tampering With Another Teacher's Absence** -> Teacher B attempting `DELETE` or `UPDATE` (`hours`/`note`) on absence where `recordedByUid == Teacher A` -> Denied; only justification fields allowed in Action 3.
7. **Audit Log Tampering** -> Any `UPDATE` or `DELETE` on `/days/{dayId}/auditLogs/{logId}` -> Denied (`allow update, delete: if false`).
8. **Actor Spoofing on Absence or Audit Log** -> `recordedByUid != request.auth.uid` or `actorUid != request.auth.uid` -> Denied.
9. **Teacher Reading `staffSummary` or `appConfig/notices`** -> Denied by `canWriteStaffSlice`/`canViewDailyReports`/`canManageNotices`.
10. **Client Timestamp Forgery** -> Non-`request.time` `createdAt`/`updatedAt` or mutated `createdAt` -> Denied.
