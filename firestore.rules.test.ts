import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const rulesText = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
const blueprint = JSON.parse(fs.readFileSync(path.join(root, 'firebase-blueprint.json'), 'utf8'));

// 1. Global Default-Deny & Eight Pillars Static Checks
assert.ok(rulesText.includes("rules_version = '2';"), 'Rules v2 required');
assert.ok(
  rulesText.includes('match /{document=**} {\n      allow read, write: if false;\n    }'),
  'Global default-deny catch-all must be first block'
);
assert.ok(
  rulesText.includes('request.auth.token.email_verified == true'),
  'Verified email guard required against Email Spoof Attack'
);
assert.ok(
  rulesText.includes("incoming().role == 'collector' && incoming().status == 'pending'") &&
    rulesText.includes("!('assignedClasses' in incoming())"),
  'Self-assigned admin/class escalation guard required'
);
assert.ok(
  rulesText.includes('keys().hasOnly(') && rulesText.includes('affectedKeys().hasOnly('),
  'Strict shadow-field protection required'
);
assert.ok(rulesText.includes('isValidId('), 'Document ID regex & length guard required');
assert.ok(
  rulesText.includes('incoming().updatedAt == request.time') &&
    rulesText.includes('incoming().createdAt == existing().createdAt'),
  'Server timestamp integrity required'
);
assert.ok(rulesText.includes("existing().status != 'revoked'"), 'Revoked lock required');
assert.ok(rulesText.includes('schoolExists(schoolId)'), 'Orphaned subcollection guard required');

// 2. Every Blueprint Collection Has Matching Rule Block
const expectedPaths = [
  '/admins/{adminUid}',
  '/users/{userId}',
  '/schools/{schoolId}',
  '/schools/{schoolId}/members/{memberUid}',
  '/schools/{schoolId}/publicDirectory/{dirId}',
  '/schools/{schoolId}/appConfig/{configId}',
  '/schools/{schoolId}/classRosters/{classDocId}',
  '/schools/{schoolId}/days/{dayId}/absences/{absenceDocId}',
  '/schools/{schoolId}/days/{dayId}/periodChecks/{checkDocId}',
  '/schools/{schoolId}/days/{dayId}/dismissed/{dismissedDocId}',
  '/schools/{schoolId}/days/{dayId}/staffSummary/{summaryId}',
  '/schools/{schoolId}/days/{dayId}/auditLogs/{logId}',
  '/schools/{schoolId}/configs/{configId}',
  '/schools/{schoolId}/days/{dayId}/slices/{sliceId}',
];
const collectionPaths = Object.keys(blueprint.firestore || {});
for (const p of expectedPaths) {
  assert.ok(collectionPaths.includes(p), `Blueprint missing ${p}`);
}

const expectedMatches = [
  'match /admins/{adminUid}',
  'match /users/{userId}',
  'match /schools/{schoolId}',
  'match /members/{memberUid}',
  'match /publicDirectory/{dirId}',
  'match /appConfig/{configId}',
  'match /classRosters/{classDocId}',
  'match /days/{dayId}/absences/{absenceDocId}',
  'match /days/{dayId}/periodChecks/{checkDocId}',
  'match /days/{dayId}/dismissed/{dismissedDocId}',
  'match /days/{dayId}/staffSummary/{summaryId}',
  'match /days/{dayId}/auditLogs/{logId}',
  'match /configs/{configId}',
  'match /days/{dayId}/slices/{sliceId}',
];
for (const m of expectedMatches) {
  assert.ok(rulesText.includes(m), `firestore.rules missing ${m}`);
}

// 3. Option A Specific Invariants: Class Isolation, Creator Ownership + Justification Exception, Immutable Audit Logs
assert.ok(
  rulesText.includes('function isAssignedToClass(schoolId, classId)') &&
    rulesText.includes('memberDoc(schoolId).assignedClasses'),
  'Teacher class isolation via assignedClasses helper required'
);
assert.ok(
  rulesText.includes("existing().recordedByUid == request.auth.uid") &&
    rulesText.includes("'justified', 'justifiedByUid', 'justifiedBy', 'justifiedAtMs'"),
  'Per-period creator ownership and justification-only colleague exception required'
);
assert.ok(
  rulesText.includes('match /days/{dayId}/auditLogs/{logId}') &&
    rulesText.includes('allow update, delete: if false;'),
  'Audit logs must be strictly append-only (no update/delete)'
);
assert.ok(
  rulesText.includes('match /classRosters/{classDocId}') &&
    rulesText.includes('allow list: if false;'),
  'Class rosters must disable allow list and restrict allow get to assigned classes'
);

// 4. Primary Owner & Delegated APK Checks
assert.ok(
  rulesText.includes('function isPrimaryOwnerAccount()') &&
    rulesText.includes("request.auth.uid == 'xhyTPrKi1PPaQdkZ72fTssOFcan1'") &&
    rulesText.includes('function isWorkspaceAdmin(schoolId)') &&
    rulesText.includes('apkAdminUid == request.auth.uid'),
  'Primary Owner UID & Delegated APK workspace admin guards required'
);

// 5. Legacy configs & slices write restriction to isAdmin() only
const configsSection = rulesText.slice(
  rulesText.indexOf('match /configs/{configId}'),
  rulesText.indexOf('match /days/{dayId}/slices/{sliceId}')
);
assert.ok(
  !configsSection.includes('allow create: if') ||
    (!configsSection.slice(configsSection.indexOf('allow create:')).includes('isSchoolOwner') &&
      configsSection.slice(configsSection.indexOf('allow create:')).includes('isAdmin();')),
  'Legacy configs create/update must be restricted to isAdmin() only'
);

const slicesSection = rulesText.slice(rulesText.indexOf('match /days/{dayId}/slices/{sliceId}'));
assert.ok(
  !slicesSection.includes('canWriteSlice(') &&
    slicesSection.slice(slicesSection.indexOf('allow create:')).includes('isAdmin();') &&
    slicesSection.slice(slicesSection.indexOf('allow update:')).includes('isAdmin();'),
  'Legacy slices create/update must be restricted to isAdmin() only'
);

// 6. Management Tab Non-Destructive Fields & Scoped Audit Logs
assert.ok(
  rulesText.includes("'archivedClasses', 'archivedRooms', 'teacherSubstitutions'") &&
    rulesText.includes("'admin_student', 'admin_teacher', 'admin_room', 'admin_schedule'") &&
    (rulesText.includes("incoming().action == 'admin_student'") ||
      rulesText.includes("action == 'admin_student'")) &&
    (rulesText.includes("canWriteRoster(schoolId)") || rulesText.includes("memCanWriteRoster(m)")),
  'Management tab archival fields and permission-scoped admin_* audit log guards required'
);

// 7. No clock-skew date window mismatch between absences and periodChecks
assert.ok(
  !rulesText.includes('isRecentAbsenceDay(') &&
    rulesText.includes('canBypassDuty(schoolId)') &&
    (rulesText.includes('isAssignedToClass(schoolId, incoming().classId)') ||
      rulesText.includes('memIsAssignedToClass(memberRes(schoolId)')),
  'absences must not diverge from periodChecks via isRecentAbsenceDay clock-skew rejection'
);

// 8. Bounded single-fetch lookup check (prevent >10 get()/exists() limit PERMISSION_DENIED errors)
assert.ok(
  rulesText.includes('function memberRes(schoolId)') &&
    rulesText.includes('function memCanBypassDuty(m)') &&
    rulesText.includes('function canReadStaffSummaryWithMem(m)'),
  'Single-fetch memberRes RBAC helpers required to stay well below Firestore 10-lookup limit'
);

const absencesMatchStart = rulesText.indexOf('match /days/{dayId}/absences/{absenceDocId}');
const absencesMatchEnd = rulesText.indexOf('match /days/{dayId}/periodChecks/{checkDocId}');
const absencesBlock = rulesText.slice(absencesMatchStart, absencesMatchEnd);
assert.ok(
  !absencesBlock.includes('canBypassDuty(') && !absencesBlock.includes('canWriteStudentSlices('),
  'absences rules must use single-fetch memberRes helpers instead of cascading multi-lookup helpers'
);

console.log('firestore.rules.test.ts: All Option A Security Specs & Eight Pillars assertions passed.');
