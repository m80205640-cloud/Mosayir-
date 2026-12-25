import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  BellRing,
  Calendar,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Eye,
  FileSpreadsheet,
  LogIn,
  MessageSquarePlus,
  Printer,
  RefreshCw,
  UserCheck,
  Users,
} from 'lucide-react';
import { AccountModal, type AccountModalCloudProps } from './components/AccountModal';
import { AuthGateView } from './components/AuthGateView';
import { CaptureView } from './components/CaptureView';
import { HourlyGridView } from './components/HourlyGridView';
import { ManagementView } from './components/ManagementView';
import { NoticesView } from './components/NoticesView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallPrompt } from './components/PWAInstallModal';
import { ReportPrintView } from './components/ReportPrintView';
import { SmartScheduleModal, type SmartScheduleTabId } from './components/SmartScheduleModal';
import { StaffView } from './components/StaffView';
import { TeacherNotesModal, type NoteRecipientOption } from './components/TeacherNotesModal';
import { YesterdayView } from './components/YesterdayView';
import {
  deleteTeacherNote,
  isNoteUnreadForTeacher,
  markTeacherNoteRead,
  markTeacherNoteSeenByRecipient,
  replyToTeacherNote,
  sendTeacherNote,
  subscribeMyTeacherNotes,
  subscribeTeacherNotesForAdmin,
  type TeacherNoteCategory,
  type TeacherNoteDoc,
} from './services/teacherNotesService';
import { getSubjectVisualMeta } from './data/schoolData';
import { auth } from './lib/firebase';
import type {
  AppState,
  AuditLogAction,
  AuditLogEntry,
  DailyRecord,
  NoticeStage,
  PeriodCheckInfo,
  QuickSlotEditInput,
  ResidenceType,
  ShiftType,
  Student,
  StudentAbsenceEntry,
  SupervisorAbsenceEntry,
  TabId,
  Teacher,
  TeacherAbsenceEntry,
  TeacherSwapMode,
  ToastMessage,
} from './types/attendance';
import {
  STORAGE_KEY,
  addClassInState,
  addDaysISO,
  addOfficialTeacherInState,
  addRoomInState,
  addSupervisorInState,
  archiveClassInState,
  archiveRoomInState,
  buildDailyReportSummary,
  buildShiftPeriods,
  compareClassIds,
  computeShiftAndHoursFromPeriods,
  computeStudentNotices,
  createEmptyDailyRecord,
  diffDaysISO,
  editOfficialTeacherInState,
  editStudentNameInState,
  editSupervisorInState,
  findCarryOverSourceDate,
  formatArabicDateLine,
  formatArabicFullDateTitle,
  getDefaultPeriodIndex,
  getOfficialStaffDirectory,
  getPreviousSchoolDay,
  getTeacherDutyStatus,
  getTodayISO,
  getUnbrokenAbsenceDates,
  loadAppState,
  matchOfficialStaffMember,
  normalizeStaffIdentityName,
  removeOfficialTeacherInState,
  removeSupervisorInState,
  renameClassInState,
  renameRoomInState,
  resetScheduleCustomizationsInState,
  resolveAbsencePeriods,
  resolveTeachers,
  restoreClassInState,
  restoreRoomInState,
  revokeTeacherSubstitutionInState,
  setOfficialTeacherStatusInState,
  setSupervisorStatusInState,
  swapOrReplaceTeachersInState,
  swapScheduleSlotsInState,
  syncAutoCarryOverForDate,
  updateQuickSlotInState,
  upsertTeacherSubstitutionInState,
  type TeacherDutyStatus,
} from './utils/attendanceLogic';
import {
  parseSmartBackupOrTimetableText,
  readTextFileSmart,
  serializeArabicBackupTxt,
  serializePortableBackupJson,
} from './utils/backupCodec';
import {
  type CloudMemberDoc,
  type CloudWorkspaceDoc,
  type MemberPermissions,
  type PublicStaffDirectoryEntry,
  type SnapshotSyncMeta,
  SCHOOL_WORKSPACE_ID,
  bootstrapMissingWorkspaceConfigIfAdmin,
  clearClassAbsencesOptionA,
  completeGoogleRedirectSignIn,
  computeAssignedClassesForMember,
  decodeScheduleMapToMatrix,
  encryptPinBackup,
  ensureAdminAndWorkspace,
  fetchPublicStaffDirectory,
  fetchSchoolWorkspace,
  forceFetchOptionAConfigAndRosters,
  forceFetchOptionADayState,
  isBootstrappedAdminEmail,
  isBootstrappedOwnerUser,
  isCloudUserReadyAuth,
  isNativeAndroidWebView,
  justifyStudentAbsencesOptionA,
  loadStoredSecretKey,
  loadStoredSenderLabel,
  normalizeStaffLoginName,
  pushAllClassRosters,
  pushAppConfigNotices,
  pushAppConfigSchedule,
  pushClassRoster,
  pushPeriodCheckOptionA,
  pushPublicStaffDirectory,
  pushStaffSummaryOptionA,
  recordAuditLogOptionA,
  removeMemberAccess,
  requestCollectorMembership,
  resolveMemberPermissions,
  rotateWorkspaceE2eeKey,
  saveStoredSecretKey,
  setDismissedCarryOverOptionA,
  signInWithStaffNameAndPin,
  signOutCloudSync,
  subscribeOptionAAppConfig,
  subscribeOptionAClassRosters,
  subscribeOptionADayAbsences,
  subscribeOptionADayAuditLogs,
  subscribeOptionADismissed,
  subscribeOptionAPeriodChecks,
  subscribeOptionAStaffSummary,
  subscribeOwnMemberDoc,
  subscribeSchoolMembersForAdmin,
  subscribeWorkspaceHeader,
  syncAllMembersAssignedClasses,
  syncApkAdminBackfillOnMembers,
  syncStudentAllPeriodsOptionA,
  syncStudentPeriodAbsenceOptionA,
  updateMemberAccess,
} from './utils/cloudSyncService';
import type { ImportedDocxStudent } from './utils/docxImporter';
import { computeSecretKeyFingerprint } from './utils/e2eeCrypto';
import {
  shareTextViaNativeBridgeIfAvailable,
  triggerPrintOrAndroidPdf,
} from './utils/pdfExport';

const CACHED_CLOUD_SESSION_KEY = 'cem_cached_cloud_auth_v1';
const OFFLINE_TIMESTAMPS_KEY = 'cem_offline_timestamps_v1';

function loadOfflineTimestamps(): Record<
  string,
  { updated: Record<string, number>; cleared: Record<string, number> }
> {
  try {
    const raw = localStorage.getItem(OFFLINE_TIMESTAMPS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveOfflineTimestamps(
  buckets: Record<string, { updated: Record<string, number>; cleared: Record<string, number> }>
): void {
  try {
    const cutoff = addDaysISO(getTodayISO(), -14);
    const compacted: typeof buckets = {};
    for (const [dKey, val] of Object.entries(buckets)) {
      if (dKey >= cutoff) compacted[dKey] = val;
    }
    localStorage.setItem(OFFLINE_TIMESTAMPS_KEY, JSON.stringify(compacted));
  } catch {
    // ignore
  }
}

function loadCachedCloudSession(uid: string): {
  workspace: CloudWorkspaceDoc;
  member: CloudMemberDoc | null;
} | null {
  try {
    const raw = localStorage.getItem(CACHED_CLOUD_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      uid?: string;
      workspace?: CloudWorkspaceDoc;
      member?: CloudMemberDoc | null;
    };
    if (parsed?.uid === uid && parsed.workspace) {
      return { workspace: parsed.workspace, member: parsed.member ?? null };
    }
  } catch {
    // ignore
  }
  return null;
}

function saveCachedCloudSession(
  uid: string,
  workspace: CloudWorkspaceDoc,
  member: CloudMemberDoc | null
): void {
  try {
    localStorage.setItem(
      CACHED_CLOUD_SESSION_KEY,
      JSON.stringify({ uid, workspace, member })
    );
  } catch {
    // ignore
  }
}

function clearCachedCloudSession(): void {
  try {
    localStorage.removeItem(CACHED_CLOUD_SESSION_KEY);
  } catch {
    // ignore
  }
}

export default function App() {
  const [state, setState] = useState<AppState>(() =>
    syncAutoCarryOverForDate(loadAppState(), getTodayISO())
  );
  const [activeDate, setActiveDate] = useState<string>(getTodayISO);
  const [activeTab, setActiveTab] = useState<TabId>('capture');
  const [followupSubTab, setFollowupSubTab] = useState<'yesterday' | 'hourly' | 'notices'>('yesterday');
  const [reportSubTab, setReportSubTab] = useState<'sheet' | 'staff'>('sheet');
  const [dateBarOpen, setDateBarOpen] = useState<boolean>(false);
  const [selectedClassId, setSelectedClassId] = useState<string>(() => state.classes[0] || '1م1');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [accountOpen, setAccountOpen] = useState(false);
  const [notesModalOpen, setNotesModalOpen] = useState(false);
  const [teacherNotes, setTeacherNotes] = useState<TeacherNoteDoc[]>([]);
  const [smartScheduleOpen, setSmartScheduleOpen] = useState(false);
  const [smartScheduleTab, setSmartScheduleTab] = useState<SmartScheduleTabId>('teachers');
  const [smartScheduleClassId, setSmartScheduleClassId] = useState<string | undefined>(undefined);
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [authInitialized, setAuthInitialized] = useState<boolean>(false);
  const [memberHydratedUid, setMemberHydratedUid] = useState<string | null>(null);
  const [cloudWorkspace, setCloudWorkspace] = useState<CloudWorkspaceDoc | null>(null);
  const [cloudMember, setCloudMember] = useState<CloudMemberDoc | null>(null);
  const [teamMembers, setTeamMembers] = useState<CloudMemberDoc[]>([]);
  const [publicStaffEntries, setPublicStaffEntries] = useState<PublicStaffDirectoryEntry[]>([]);
  const [e2eeSecretKey, setE2eeSecretKey] = useState<string>(loadStoredSecretKey);
  const [keyMatchesWorkspace, setKeyMatchesWorkspace] = useState<boolean>(false);
  const [cloudBusy, setCloudBusy] = useState<boolean>(false);
  const [cloudRefreshing, setCloudRefreshing] = useState<boolean>(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [cloudWriteAlert, setCloudWriteAlert] = useState<string | null>(null);
  const [previewTeacherId, setPreviewTeacherId] = useState<string | null>(null);
  const [teacherClassOverride, setTeacherClassOverride] = useState<string | null>(null);
  const [teacherRoomsToggleSignal, setTeacherRoomsToggleSignal] = useState<number>(0);

  const stateRef = useRef<AppState>(state);
  stateRef.current = state;
  const activeDateRef = useRef<string>(activeDate);
  activeDateRef.current = activeDate;
  const publicStaffEntriesRef = useRef<PublicStaffDirectoryEntry[]>(publicStaffEntries);
  publicStaffEntriesRef.current = publicStaffEntries;
  const teamMembersRef = useRef<CloudMemberDoc[]>(teamMembers);
  teamMembersRef.current = teamMembers;
  const studentTimestampsRef = useRef<
    Record<string, { updated: Record<string, number>; cleared: Record<string, number> }>
  >(loadOfflineTimestamps());
  const pendingAbsenceSyncRef = useRef<Map<string, number>>(new Map());
  const pendingClassSyncPromisesRef = useRef<Map<string, Set<Promise<boolean>>>>(new Map());
  const dayAbsencesShadowRef = useRef<Record<string, Record<string, StudentAbsenceEntry>>>({});
  const seenPendingUidsRef = useRef<Set<string>>(new Set());
  const seenRecoveryUidsRef = useRef<Set<string>>(new Set());
  const pendingSeededRef = useRef<boolean>(false);
  const bootstrappedConfigRef = useRef<boolean>(false);
  const lastFocusSyncAtRef = useRef<number>(0);
  const lastAppliedConfigMsRef = useRef<{ schedule: number; roster: number }>({
    schedule: 0,
    roster: 0,
  });

  useEffect(() => {
    dayAbsencesShadowRef.current = {};
  }, [state]);

  const getLiveDayAbsencesSnap = useCallback(
    (dayId: string): Record<string, StudentAbsenceEntry> =>
      dayAbsencesShadowRef.current[dayId] ??
      stateRef.current.dailyRecords[dayId]?.studentAbsences ??
      {},
    []
  );

  const setLiveDayAbsencesShadow = useCallback(
    (dayId: string, nextAbsences: Record<string, StudentAbsenceEntry>) => {
      dayAbsencesShadowRef.current[dayId] = nextAbsences;
    },
    []
  );

  const [dutyNow, setDutyNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const refreshClock = () => setDutyNow(new Date());
    const timer = window.setInterval(refreshClock, 30000);
    const onVis = () => {
      if (!document.hidden) refreshClock();
    };
    window.addEventListener('focus', onVis);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onVis);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  // Automatically synchronize carried-over unjustified absentees whenever activeDate or records change
  useEffect(() => {
    setState((prev) => syncAutoCarryOverForDate(prev, activeDate));
  }, [activeDate]);

  useEffect(() => {
    const saveCompacted = () => {
      try {
        const latest = stateRef.current;
        const cutoffISO = addDaysISO(getTodayISO(), -30);
        const compactedRecords: Record<string, DailyRecord> = {};
        for (const [dKey, rec] of Object.entries(latest.dailyRecords)) {
          if (dKey < cutoffISO && (rec.periodChecks || rec.dismissedCarryOverIds)) {
            const { periodChecks: _pc, dismissedCarryOverIds: _dc, ...rest } = rec;
            compactedRecords[dKey] = rest;
          } else {
            compactedRecords[dKey] = rec;
          }
        }
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ ...latest, dailyRecords: compactedRecords })
        );
      } catch {
        // Ignore storage quota errors cleanly
      }
    };

    const timer = window.setTimeout(saveCompacted, 750);
    const handleHide = () => {
      if (document.hidden) saveCompacted();
    };
    window.addEventListener('pagehide', saveCompacted);
    document.addEventListener('visibilitychange', handleHide);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pagehide', saveCompacted);
      document.removeEventListener('visibilitychange', handleHide);
    };
  }, [state]);

  const notify = useCallback((text: string, tone: ToastMessage['tone'] = 'info') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-2), { id, text, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3200);
  }, []);

  const notifyRef = useRef(notify);
  notifyRef.current = notify;
  const captureBackHandlerRef = useRef<(() => boolean) | null>(null);
  const accountOpenRef = useRef<boolean>(accountOpen);
  accountOpenRef.current = accountOpen;
  const notesModalOpenRef = useRef<boolean>(notesModalOpen);
  notesModalOpenRef.current = notesModalOpen;
  const smartScheduleOpenRef = useRef<boolean>(smartScheduleOpen);
  smartScheduleOpenRef.current = smartScheduleOpen;
  const dateBarOpenRef = useRef<boolean>(dateBarOpen);
  dateBarOpenRef.current = dateBarOpen;
  const followupSubTabRef = useRef<'yesterday' | 'hourly' | 'notices'>(followupSubTab);
  followupSubTabRef.current = followupSubTab;
  const activeTabRef = useRef<TabId>(activeTab);
  activeTabRef.current = activeTab;
  const lastBackExitWarnRef = useRef<number>(0);
  const lastBackHandledAtRef = useRef<number>(0);
  const bypassBackExitRef = useRef<boolean>(false);

  const layerToHash = useCallback((layerKey: string): string => {
    if (layerKey === 'modal:account') return '#account';
    if (layerKey === 'modal:notes') return '#notes';
    if (layerKey === 'modal:schedule') return '#schedule';
    if (layerKey === 'bar:date') return '#date';
    if (layerKey === 'capture:search') return '#search';
    if (layerKey === 'capture:edit') return '#edit';
    if (layerKey === 'capture:detail') return '#room';
    if (layerKey.startsWith('tab:')) return `#${layerKey.slice(4)}`;
    return '#app';
  }, []);

  const activeLayerKeyRef = useRef<string>('root');
  activeLayerKeyRef.current = accountOpen
    ? 'modal:account'
    : notesModalOpen
      ? 'modal:notes'
      : smartScheduleOpen
        ? 'modal:schedule'
        : dateBarOpen
          ? 'bar:date'
          : activeTab !== 'capture'
            ? `tab:${activeTab}`
            : 'root';

  const ensureBackGuard = useCallback(
    (layerKey?: string) => {
      if (typeof window === 'undefined') return;
      try {
        const cur = window.history.state as { cemBack?: boolean; layerKey?: string } | null;
        const targetLayer = layerKey || activeLayerKeyRef.current || 'root';
        const basePath = `${window.location.pathname}${window.location.search}`;
        if (!cur || !cur.cemBack) {
          // Only push during real user interactions — Chrome skips unactivated entries
          window.history.pushState(
            { cemBack: true, layerKey: 'root' },
            '',
            `${basePath}#app`
          );
          if (targetLayer !== 'root') {
            window.history.pushState(
              { cemBack: true, layerKey: targetLayer },
              '',
              `${basePath}${layerToHash(targetLayer)}`
            );
          }
          return;
        }
        if (targetLayer !== 'root' && cur.layerKey !== targetLayer) {
          window.history.pushState(
            { cemBack: true, layerKey: targetLayer },
            '',
            `${basePath}${layerToHash(targetLayer)}`
          );
        }
      } catch {
        // ignore restricted history environments
      }
    },
    [layerToHash]
  );

  const registerCaptureBackHandler = useCallback((fn: (() => boolean) | null) => {
    captureBackHandlerRef.current = fn;
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    // Clear any stale hash on reload without adding a skippable history entry
    if (window.location.hash && window.location.hash !== '#') {
      try {
        const basePath = `${window.location.pathname}${window.location.search}`;
        window.history.replaceState(null, '', basePath);
      } catch {
        // ignore
      }
    }

    const armFromUserGesture = () => {
      ensureBackGuard(activeLayerKeyRef.current);
    };

    const handleBackNavigation = () => {
      if (bypassBackExitRef.current) {
        bypassBackExitRef.current = false;
        return;
      }
      const now = Date.now();
      if (now - lastBackHandledAtRef.current < 40) return;
      lastBackHandledAtRef.current = now;

      if (accountOpenRef.current) {
        setAccountOpen(false);
        return;
      }
      if (notesModalOpenRef.current) {
        setNotesModalOpen(false);
        return;
      }
      if (smartScheduleOpenRef.current) {
        setSmartScheduleOpen(false);
        return;
      }
      if (dateBarOpenRef.current) {
        setDateBarOpen(false);
        return;
      }
      if (activeTabRef.current === 'capture' && captureBackHandlerRef.current?.()) {
        return;
      }
      if (activeTabRef.current === 'followup' && followupSubTabRef.current !== 'yesterday') {
        setFollowupSubTab('yesterday');
        return;
      }
      if (activeTabRef.current !== 'capture') {
        setActiveTab('capture');
        return;
      }

      if (now - lastBackExitWarnRef.current > 2500) {
        lastBackExitWarnRef.current = now;
        notifyRef.current('اضغط زر الرجوع مرة أخرى للخروج من التطبيق', 'info');
        try {
          const basePath = `${window.location.pathname}${window.location.search}`;
          window.history.pushState({ cemBack: true, layerKey: 'root' }, '', `${basePath}#app`);
        } catch {
          // ignore
        }
      } else {
        bypassBackExitRef.current = true;
        try {
          window.history.back();
        } catch {
          // ignore
        }
        window.setTimeout(() => {
          bypassBackExitRef.current = false;
        }, 600);
      }
    };

    window.addEventListener('pointerup', armFromUserGesture, { capture: true, passive: true });
    window.addEventListener('touchend', armFromUserGesture, { capture: true, passive: true });
    window.addEventListener('click', armFromUserGesture, { capture: true, passive: true });
    window.addEventListener('keydown', armFromUserGesture, { capture: true, passive: true });
    window.addEventListener('popstate', handleBackNavigation);
    window.addEventListener('hashchange', handleBackNavigation);
    return () => {
      window.removeEventListener('pointerup', armFromUserGesture, true);
      window.removeEventListener('touchend', armFromUserGesture, true);
      window.removeEventListener('click', armFromUserGesture, true);
      window.removeEventListener('keydown', armFromUserGesture, true);
      window.removeEventListener('popstate', handleBackNavigation);
      window.removeEventListener('hashchange', handleBackNavigation);
    };
  }, [ensureBackGuard]);

  useEffect(() => {
    const cur =
      typeof window !== 'undefined'
        ? (window.history.state as { cemBack?: boolean } | null)
        : null;
    if (!cur?.cemBack) return;
    if (accountOpen) {
      ensureBackGuard('modal:account');
    } else if (notesModalOpen) {
      ensureBackGuard('modal:notes');
    } else if (smartScheduleOpen) {
      ensureBackGuard('modal:schedule');
    } else if (dateBarOpen) {
      ensureBackGuard('bar:date');
    } else if (activeTab !== 'capture') {
      ensureBackGuard(`tab:${activeTab}`);
    }
  }, [accountOpen, notesModalOpen, smartScheduleOpen, dateBarOpen, activeTab, ensureBackGuard]);

  const lastCloudSyncWarnAtRef = useRef<number>(0);
  const reportCloudSyncWriteError = useCallback(
    (error: unknown) => {
      const rawMsg = (error instanceof Error ? error.message : String(error || '')).toLowerCase();
      if (rawMsg.includes('creator_only_undo')) {
        notify(
          'هذا الغياب سُجّل بواسطة زميل آخر؛ يمكنك تبريره فقط أو طلب حذفه من الإدارة/المستشار 🔒',
          'warning'
        );
        return;
      }
      const isPerm =
        rawMsg.includes('permission') ||
        rawMsg.includes('permission_denied') ||
        rawMsg.includes('insufficient permissions');
      const isOfflineErr =
        rawMsg.includes('offline') ||
        rawMsg.includes('unavailable') ||
        rawMsg.includes('network');

      if (isPerm) {
        setCloudWriteAlert(
          isFullOptionAAccessRef.current
            ? 'تعذر حفظ أو قراءة الغيابات في السحابة (رفض الصلاحية). تأكد من تحديث التطبيق وإعادة الدخول أو مراجعة المالك.'
            : 'تعذر إرسال الغياب للسحابة: تأكد أن المالك فعّل لك صلاحية «مستشار» أو «كل القاعات» في «حسابي»، ثم حدّث الصفحة.'
        );
      }

      const now = Date.now();
      if (now - lastCloudSyncWarnAtRef.current < 4000) return;
      lastCloudSyncWarnAtRef.current = now;
      if (isPerm) {
        notify(
          isFullOptionAAccessRef.current
            ? 'تعذر مزامنة الغياب مع السحابة (رفض الصلاحية) — حدّث التطبيق أو راجع المالك.'
            : 'تعذر مزامنة الغياب مع السحابة: تأكد من تفعيل صلاحية «مستشار» أو «كل القاعات» لحسابك في «حسابي».',
          'warning'
        );
      } else if (isOfflineErr) {
        notify(
          'أنت غير متصل بالإنترنت — حُفظ الغياب محليًا وسيُرسل تلقائيًا فور عودة الاتصال.',
          'warning'
        );
      } else {
        notify('تعذر إرسال التحديث للسحابة حاليًا — أعد المحاولة.', 'warning');
      }
    },
    [notify]
  );
  const reportCloudSyncWriteErrorRef = useRef(reportCloudSyncWriteError);
  reportCloudSyncWriteErrorRef.current = reportCloudSyncWriteError;
  const handleManualCloudRefreshRef = useRef<(silent?: boolean) => Promise<void>>(async () => {});

  const trackStudentSync = useCallback(
    (
      dayId: string,
      studentId: string,
      op: Promise<void>,
      classId?: string
    ): Promise<boolean> => {
      const key = `${dayId}::${studentId}`;
      const classKey = classId ? `${dayId}::${classId}` : null;
      pendingAbsenceSyncRef.current.set(key, (pendingAbsenceSyncRef.current.get(key) || 0) + 1);
      const trackedPromise: Promise<boolean> = op
        .then(() => {
          setCloudWriteAlert(null);
          return true;
        })
        .catch((err) => {
          const rawMsg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
          const isOfflineErr =
            rawMsg.includes('offline') ||
            rawMsg.includes('unavailable') ||
            rawMsg.includes('network');
          if (!isOfflineErr) {
            const bucket = studentTimestampsRef.current[dayId];
            if (bucket) {
              delete bucket.updated[studentId];
              delete bucket.cleared[studentId];
              saveOfflineTimestamps(studentTimestampsRef.current);
            }
          }
          reportCloudSyncWriteErrorRef.current(err);
          if (!isOfflineErr) {
            void handleManualCloudRefreshRef.current(true);
          }
          return false;
        })
        .finally(() => {
          const cur = pendingAbsenceSyncRef.current.get(key) || 0;
          if (cur <= 1) pendingAbsenceSyncRef.current.delete(key);
          else pendingAbsenceSyncRef.current.set(key, cur - 1);
          if (classKey) {
            const setForClass = pendingClassSyncPromisesRef.current.get(classKey);
            if (setForClass) {
              setForClass.delete(trackedPromise);
              if (setForClass.size === 0) {
                pendingClassSyncPromisesRef.current.delete(classKey);
              }
            }
          }
        });

      if (classKey) {
        let setForClass = pendingClassSyncPromisesRef.current.get(classKey);
        if (!setForClass) {
          setForClass = new Set();
          pendingClassSyncPromisesRef.current.set(classKey, setForClass);
        }
        setForClass.add(trackedPromise);
      }

      return trackedPromise;
    },
    []
  );

  const isRootOwner = useMemo(
    () => isBootstrappedOwnerUser(cloudUser),
    [cloudUser]
  );

  const isApkWorkspaceAdmin = useMemo(
    () =>
      !!cloudUser &&
      !!cloudWorkspace?.apkAdminUid &&
      cloudWorkspace.apkAdminUid === cloudUser.uid &&
      cloudMember?.status === 'approved' &&
      cloudMember?.role === 'admin',
    [cloudUser, cloudWorkspace?.apkAdminUid, cloudMember?.status, cloudMember?.role]
  );

  const isCloudAdminUser = useMemo(
    () => isRootOwner || isApkWorkspaceAdmin,
    [isRootOwner, isApkWorkspaceAdmin]
  );

  const effectivePermissions = useMemo(
    () => resolveMemberPermissions(cloudMember, isCloudAdminUser),
    [cloudMember, isCloudAdminUser]
  );

  const canRecordStudentAbsences = effectivePermissions.recordStudentAbsences;
  const canBypassDutyLock = effectivePermissions.bypassDutyLock;
  const canViewReportAndPrint = effectivePermissions.viewDailyReport;
  const canManageNoticesAndYesterday = effectivePermissions.manageNoticesAndYesterday;
  const canManageStudentsAndRoster = effectivePermissions.manageStudentsAndRoster;
  const canManageRoomsAndSchedules = effectivePermissions.manageRoomsAndSchedules;

  const canManageStaffAbsences = effectivePermissions.manageStaffAbsences;

  const canManageAdminEdits = canManageStudentsAndRoster || canManageRoomsAndSchedules;
  const canAccessReportTab = canViewReportAndPrint || canManageStaffAbsences;

  const isAdvisorUser = useMemo(
    () =>
      !isCloudAdminUser &&
      cloudMember?.status === 'approved' &&
      cloudMember.role === 'staff_admin',
    [isCloudAdminUser, cloudMember?.status, cloudMember?.role]
  );

  const isCloudFullStaffUser = useMemo(
    () =>
      isCloudAdminUser ||
      isAdvisorUser ||
      canViewReportAndPrint ||
      effectivePermissions.manageStaffAbsences ||
      canManageNoticesAndYesterday ||
      canManageStudentsAndRoster ||
      canManageRoomsAndSchedules,
    [
      isCloudAdminUser,
      isAdvisorUser,
      canViewReportAndPrint,
      effectivePermissions.manageStaffAbsences,
      canManageNoticesAndYesterday,
      canManageStudentsAndRoster,
      canManageRoomsAndSchedules,
    ]
  );

  const isCloudCollector = useMemo(
    () => !!cloudUser && !isCloudFullStaffUser,
    [cloudUser, isCloudFullStaffUser]
  );

  const canViewTeacherNotes = effectivePermissions.viewTeacherNotes;

  const isNoteReviewer = useMemo(
    () => isCloudAdminUser || canViewTeacherNotes,
    [isCloudAdminUser, canViewTeacherNotes]
  );

  const seenAutoPopupNoteIdsRef = useRef<Set<string>>(new Set());

  const noteRecipientOptions = useMemo<NoteRecipientOption[]>(() => {
    const myUid = cloudUser?.uid;
    const teacherMembers = teamMembers.filter(
      (m) => m.status === 'approved' && m.role === 'collector' && m.uid !== myUid
    );
    const memberByNormName = new Map<string, CloudMemberDoc>();
    for (const m of teacherMembers) {
      const norm = normalizeStaffIdentityName(m.displayLabel);
      if (norm && !memberByNormName.has(norm)) {
        memberByNormName.set(norm, m);
      }
    }

    return resolveTeachers(state)
      .map((t) => {
        const norm = normalizeStaffIdentityName(t.name);
        const matched = norm ? memberByNormName.get(norm) : undefined;
        return {
          teacherId: t.id,
          uid: matched?.uid || '',
          label: t.name.trim(),
          subject: t.subject || '',
          registered: !!matched,
        };
      })
      .sort((a, b) => {
        if (a.registered !== b.registered) return a.registered ? -1 : 1;
        return a.label.localeCompare(b.label, 'ar');
      });
  }, [state, teamMembers, cloudUser?.uid]);

  const unreadTeacherNotesCount = useMemo(() => {
    const uid = cloudUser?.uid || '';
    if (isNoteReviewer && !previewTeacherId) {
      return teacherNotes.filter(
        (n) => n.status === 'unread' && !n.recipientUid && n.authorUid !== uid
      ).length;
    }
    return teacherNotes.filter((n) => isNoteUnreadForTeacher(n, uid)).length;
  }, [teacherNotes, isNoteReviewer, previewTeacherId, cloudUser?.uid]);

  useEffect(() => {
    const schoolId = cloudWorkspace?.schoolId;
    const uid = cloudUser?.uid;
    const unlocked = !!uid && !!schoolId && (isCloudAdminUser || cloudMember?.status === 'approved');
    if (!unlocked) {
      setTeacherNotes([]);
      return;
    }
    const handleList = (items: TeacherNoteDoc[]) => {
      setTeacherNotes(items);
      if (isNoteReviewer && !previewTeacherId) {
        const freshUnread = items.filter(
          (n) =>
            n.status === 'unread' &&
            !n.recipientUid &&
            n.authorUid !== uid &&
            !seenAutoPopupNoteIdsRef.current.has(n.noteId)
        );
        if (freshUnread.length > 0) {
          for (const n of freshUnread) seenAutoPopupNoteIdsRef.current.add(n.noteId);
          setNotesModalOpen(true);
        }
      } else {
        const freshForTeacher = items.filter(
          (n) =>
            isNoteUnreadForTeacher(n, uid) &&
            !seenAutoPopupNoteIdsRef.current.has(`${n.noteId}:${n.replyAtMs || n.createdAtMs}`)
        );
        if (freshForTeacher.length > 0) {
          for (const n of freshForTeacher) {
            seenAutoPopupNoteIdsRef.current.add(`${n.noteId}:${n.replyAtMs || n.createdAtMs}`);
          }
          notify('لديك ملاحظة أو رد جديد من الإدارة — افتح تبويب «ملاحظة».', 'info');
        }
      }
    };
    const unsub = isNoteReviewer
      ? subscribeTeacherNotesForAdmin(schoolId, handleList)
      : subscribeMyTeacherNotes(schoolId, uid, handleList);
    return () => {
      unsub();
    };
  }, [
    cloudWorkspace?.schoolId,
    cloudUser?.uid,
    cloudMember?.status,
    isCloudAdminUser,
    isNoteReviewer,
    previewTeacherId,
    notify,
  ]);


  const handleMarkTeacherNoteRead = useCallback(
    async (noteId: string): Promise<void> => {
      const schoolId = cloudWorkspace?.schoolId;
      const uid = cloudUser?.uid;
      if (!schoolId || !uid) return;
      const readByName =
        cloudMember?.displayLabel || cloudUser?.displayName || (isCloudAdminUser ? 'المالك' : 'المستشار');
      try {
        await markTeacherNoteRead({ schoolId, noteId, readByUid: uid, readByName });
      } catch {
        notify('تعذّر تحديث حالة الرسالة.', 'warning');
      }
    },
    [cloudWorkspace?.schoolId, cloudUser?.uid, cloudUser?.displayName, cloudMember?.displayLabel, isCloudAdminUser, notify]
  );

  const handleMarkAllTeacherNotesRead = useCallback(async (): Promise<void> => {
    const uid = cloudUser?.uid || '';
    const unread = teacherNotes.filter(
      (n) => n.status === 'unread' && !n.recipientUid && n.authorUid !== uid
    );
    await Promise.all(unread.map((n) => handleMarkTeacherNoteRead(n.noteId)));
  }, [teacherNotes, cloudUser?.uid, handleMarkTeacherNoteRead]);

  const handleReplyTeacherNote = useCallback(
    async (noteId: string, replyMessage: string): Promise<boolean> => {
      const schoolId = cloudWorkspace?.schoolId;
      const uid = cloudUser?.uid;
      if (!schoolId || !uid) return false;
      const replyByName =
        cloudMember?.displayLabel || cloudUser?.displayName || (isCloudAdminUser ? 'المالك' : 'المستشار');
      try {
        await replyToTeacherNote({
          schoolId,
          noteId,
          replyMessage,
          replyByUid: uid,
          replyByName,
        });
        notify('تم إرسال الرد إلى الأستاذ بنجاح ✓', 'success');
        return true;
      } catch {
        notify('تعذّر إرسال الرد، تحقّق من الاتصال بالإنترنت.', 'warning');
        return false;
      }
    },
    [cloudWorkspace?.schoolId, cloudUser?.uid, cloudUser?.displayName, cloudMember?.displayLabel, isCloudAdminUser, notify]
  );

  const handleMarkTeacherNoteSeenByRecipient = useCallback(
    async (noteId: string): Promise<void> => {
      const schoolId = cloudWorkspace?.schoolId;
      if (!schoolId) return;
      try {
        await markTeacherNoteSeenByRecipient({ schoolId, noteId });
      } catch {
        notify('تعذّر تحديث حالة القراءة.', 'warning');
      }
    },
    [cloudWorkspace?.schoolId, notify]
  );

  const handleDeleteTeacherNote = useCallback(
    async (noteId: string): Promise<void> => {
      const schoolId = cloudWorkspace?.schoolId;
      if (!schoolId) return;
      try {
        await deleteTeacherNote(schoolId, noteId);
        notify('تم حذف الرسالة.', 'info');
      } catch {
        notify('تعذّر حذف الرسالة.', 'warning');
      }
    },
    [cloudWorkspace?.schoolId, notify]
  );

  const canRecordStudentAbsencesRef = useRef<boolean>(canRecordStudentAbsences);
  canRecordStudentAbsencesRef.current = canRecordStudentAbsences;

  const canManageStaffAbsencesRef = useRef<boolean>(canManageStaffAbsences);
  canManageStaffAbsencesRef.current = canManageStaffAbsences;

  const canManageNoticesAndYesterdayRef = useRef<boolean>(canManageNoticesAndYesterday);
  canManageNoticesAndYesterdayRef.current = canManageNoticesAndYesterday;

  const canManageStudentsAndRosterRef = useRef<boolean>(canManageStudentsAndRoster);
  canManageStudentsAndRosterRef.current = canManageStudentsAndRoster;

  const canManageRoomsAndSchedulesRef = useRef<boolean>(canManageRoomsAndSchedules);
  canManageRoomsAndSchedulesRef.current = canManageRoomsAndSchedules;

  const allTeachersList = useMemo(() => resolveTeachers(state), [state]);

  const previewTeacher = useMemo(() => {
    if (!isCloudAdminUser || !previewTeacherId) return null;
    return allTeachersList.find((t) => t.id === previewTeacherId) || null;
  }, [isCloudAdminUser, previewTeacherId, allTeachersList]);

  const isPreviewingAsTeacher = !!previewTeacher;

  useEffect(() => {
    if (!isCloudAdminUser && previewTeacherId !== null) {
      setPreviewTeacherId(null);
    }
  }, [isCloudAdminUser, previewTeacherId]);

  useEffect(() => {
    if (isPreviewingAsTeacher && activeTab !== 'capture') {
      setActiveTab('capture');
    }
  }, [isPreviewingAsTeacher, activeTab]);

  const matchedStaffIdentity = useMemo(() => {
    if (isCloudAdminUser || cloudMember?.status !== 'approved' || canBypassDutyLock) {
      return null;
    }
    return matchOfficialStaffMember(cloudMember.displayLabel, state);
  }, [isCloudAdminUser, cloudMember?.status, cloudMember?.displayLabel, canBypassDutyLock, state]);

  const teacherDuty: TeacherDutyStatus | null = useMemo(() => {
    if (previewTeacher) {
      const duty = getTeacherDutyStatus(previewTeacher, activeDate, state, dutyNow);
      return {
        ...duty,
        isWithinDuty: duty.hasClassesToday ? true : false,
      };
    }
    if (
      !matchedStaffIdentity ||
      matchedStaffIdentity.kind !== 'teacher' ||
      !matchedStaffIdentity.teacher
    ) {
      return null;
    }
    return getTeacherDutyStatus(matchedStaffIdentity.teacher, activeDate, state, dutyNow);
  }, [previewTeacher, matchedStaffIdentity, activeDate, state, dutyNow]);

  const teacherDutyRef = useRef<TeacherDutyStatus | null>(teacherDuty);
  teacherDutyRef.current = teacherDuty;
  const teacherClassOverrideRef = useRef<string | null>(teacherClassOverride);
  teacherClassOverrideRef.current = teacherClassOverride;

  const handleSendTeacherNote = useCallback(
    async (payload: {
      category: TeacherNoteCategory;
      message: string;
      room?: string;
      classId?: string;
      recipientUid?: string;
      recipientName?: string;
    }): Promise<boolean> => {
      const schoolId = cloudWorkspace?.schoolId;
      const uid = cloudUser?.uid;
      if (!schoolId || !uid) {
        notify('يرجى تسجيل الدخول لإرسال الملاحظة.', 'warning');
        return false;
      }
      const authorName =
        previewTeacher?.name ||
        cloudMember?.displayLabel ||
        cloudUser?.displayName ||
        (isCloudAdminUser ? 'المالك' : 'عضو الفريق');
      const authorRole = isCloudAdminUser
        ? 'المالك'
        : isAdvisorUser
          ? 'المستشار'
          : teacherDuty
            ? 'أستاذ'
            : 'مشرف';
      try {
        await sendTeacherNote({
          schoolId,
          authorUid: uid,
          authorName,
          authorRole,
          room: payload.room,
          classId: payload.classId,
          category: payload.category,
          message: payload.message,
          recipientUid: payload.recipientUid,
          recipientName: payload.recipientName,
        });
        notify(
          payload.recipientName
            ? `تم إرسال ملاحظتك إلى ${payload.recipientName} بنجاح ✓`
            : 'تم إرسال رسالتك إلى المالك والمستشار بنجاح ✓',
          'success'
        );
        return true;
      } catch {
        notify('تعذّر إرسال الرسالة، تحقّق من الاتصال بالإنترنت.', 'warning');
        return false;
      }
    },
    [
      cloudWorkspace?.schoolId,
      cloudUser?.uid,
      cloudUser?.displayName,
      cloudMember?.displayLabel,
      previewTeacher?.name,
      isCloudAdminUser,
      isAdvisorUser,
      teacherDuty,
      notify,
    ]
  );

  const isFullOptionAAccess =
    isCloudAdminUser || isCloudFullStaffUser || canBypassDutyLock;
  const isFullOptionAAccessRef = useRef<boolean>(isFullOptionAAccess);
  isFullOptionAAccessRef.current = isFullOptionAAccess;

  const canOverrideColleagueAbsence =
    isCloudAdminUser ||
    isAdvisorUser ||
    canManageNoticesAndYesterday ||
    (canBypassDutyLock && canRecordStudentAbsences);
  const canOverrideColleagueAbsenceRef = useRef<boolean>(canOverrideColleagueAbsence);
  canOverrideColleagueAbsenceRef.current = canOverrideColleagueAbsence;

  const canReadNoticesConfig =
    isCloudAdminUser || canManageNoticesAndYesterday || canManageStudentsAndRoster;
  const canReadNoticesConfigRef = useRef<boolean>(canReadNoticesConfig);
  canReadNoticesConfigRef.current = canReadNoticesConfig;

  const canReadStaffSummaryDoc =
    isCloudAdminUser || isAdvisorUser || canManageStaffAbsences || canViewReportAndPrint;
  const canReadStaffSummaryDocRef = useRef<boolean>(canReadStaffSummaryDoc);
  canReadStaffSummaryDocRef.current = canReadStaffSummaryDoc;

  const optionAAssignedClasses = useMemo(() => {
    if (isFullOptionAAccess) return state.classes;
    if (cloudMember?.assignedClasses && cloudMember.assignedClasses.length > 0) {
      return cloudMember.assignedClasses;
    }
    if (matchedStaffIdentity?.kind === 'teacher' && matchedStaffIdentity.teacher) {
      return computeAssignedClassesForMember(matchedStaffIdentity.canonicalLabel, state);
    }
    return [] as string[];
  }, [isFullOptionAAccess, state, cloudMember?.assignedClasses, matchedStaffIdentity]);

  const currentActorLabel = useMemo(() => {
    if (teacherDuty) {
      return `أ. ${teacherDuty.teacher.name}`;
    }
    if (isCloudAdminUser) {
      return 'المشرف';
    }
    const raw = (cloudMember?.displayLabel || '').trim();
    if (isAdvisorUser) {
      if (!raw) return 'المستشار';
      return raw.includes('مستشار') ? raw : `المستشار ${raw}`;
    }
    if (raw) {
      if (raw.startsWith('المشرف') || raw.startsWith('مشرف')) return raw;
      return `المشرف ${raw}`;
    }
    return 'المشرف';
  }, [teacherDuty, isCloudAdminUser, isAdvisorUser, cloudMember?.displayLabel]);

  const currentActorLabelRef = useRef<string>(currentActorLabel);
  currentActorLabelRef.current = currentActorLabel;

  useEffect(() => {
    setTeacherClassOverride(null);
  }, [teacherDuty?.teacher.id, activeDate]);

  // Individual teachers remain locked to today's live date (unless Owner is previewing)
  useEffect(() => {
    if (teacherDuty && !isPreviewingAsTeacher) {
      const today = getTodayISO();
      if (activeDate !== today) {
        setActiveDate(today);
      }
    }
  }, [teacherDuty, isPreviewingAsTeacher, activeDate]);

  const cloudReady = useMemo(
    () =>
      isCloudUserReadyAuth(cloudUser) &&
      !!cloudWorkspace &&
      (isCloudAdminUser || cloudMember?.status === 'approved'),
    [cloudUser, cloudWorkspace, isCloudAdminUser, cloudMember?.status]
  );

  const cloudReadyRef = useRef<boolean>(cloudReady);
  cloudReadyRef.current = cloudReady;
  const cloudWorkspaceRef = useRef<CloudWorkspaceDoc | null>(cloudWorkspace);
  cloudWorkspaceRef.current = cloudWorkspace;
  const cloudUserRef = useRef<User | null>(cloudUser);
  cloudUserRef.current = cloudUser;
  const cloudMemberRef = useRef<CloudMemberDoc | null>(cloudMember);
  cloudMemberRef.current = cloudMember;
  const e2eeSecretKeyRef = useRef<string>(e2eeSecretKey);
  e2eeSecretKeyRef.current = e2eeSecretKey;

  useEffect(() => {
    if (cloudUser && cloudWorkspace && (isCloudAdminUser || cloudMember?.status === 'approved')) {
      saveCachedCloudSession(cloudUser.uid, cloudWorkspace, cloudMember);
    }
  }, [cloudUser, cloudWorkspace, cloudMember, isCloudAdminUser]);

  const getLocalTimestampBucket = useCallback((dayId: string) => {
    if (!studentTimestampsRef.current[dayId]) {
      studentTimestampsRef.current[dayId] = { updated: {}, cleared: {} };
    }
    return studentTimestampsRef.current[dayId];
  }, []);

  const markStudentUpdatedLocal = useCallback(
    (dayId: string, studentId: string) => {
      const bucket = getLocalTimestampBucket(dayId);
      bucket.updated[studentId] = Date.now();
      saveOfflineTimestamps(studentTimestampsRef.current);
    },
    [getLocalTimestampBucket]
  );

  const markStudentClearedLocal = useCallback(
    (dayId: string, studentId: string) => {
      const bucket = getLocalTimestampBucket(dayId);
      bucket.cleared[studentId] = Date.now();
      saveOfflineTimestamps(studentTimestampsRef.current);
    },
    [getLocalTimestampBucket]
  );

  const scheduleCloudStaffPush = useCallback((dayOverride?: string) => {
    if (!cloudUserRef.current || !canManageStaffAbsencesRef.current || !cloudReadyRef.current) return;
    const dayId = dayOverride || activeDateRef.current;
    const rec = stateRef.current.dailyRecords[dayId];
    if (rec) {
      void pushStaffSummaryOptionA({
        schoolId: SCHOOL_WORKSPACE_ID,
        dayId,
        record: rec,
      }).catch((err) => reportCloudSyncWriteErrorRef.current(err));
    }
  }, []);

  const scheduleCloudConfigPush = useCallback((configId: 'schedule' | 'roster') => {
    const canPush =
      configId === 'schedule'
        ? canManageRoomsAndSchedulesRef.current
        : canManageStudentsAndRosterRef.current || canManageNoticesAndYesterdayRef.current;
    if (!cloudUserRef.current || !canPush || !cloudReadyRef.current) return;

    const latestState = stateRef.current;
    const ws = cloudWorkspaceRef.current;
    if (configId === 'schedule') {
      void pushAppConfigSchedule({
        schoolId: SCHOOL_WORKSPACE_ID,
        state: latestState,
      }).catch((err) => reportCloudSyncWriteErrorRef.current(err));
      const dirEntries: PublicStaffDirectoryEntry[] = getOfficialStaffDirectory(latestState);
      if (dirEntries.length > 0) {
        setPublicStaffEntries(dirEntries);
        void pushPublicStaffDirectory({
          schoolId: SCHOOL_WORKSPACE_ID,
          entries: dirEntries,
        }).catch(() => {});
      }
    } else if (ws) {
      void pushAppConfigNotices({
        schoolId: SCHOOL_WORKSPACE_ID,
        state: latestState,
      }).catch((err) => reportCloudSyncWriteErrorRef.current(err));
      void pushAllClassRosters({
        schoolId: SCHOOL_WORKSPACE_ID,
        state: latestState,
        workspace: ws,
      }).catch((err) => reportCloudSyncWriteErrorRef.current(err));
    }
  }, []);

  // Auth listener + redirect completion
  useEffect(() => {
    let active = true;
    void completeGoogleRedirectSignIn()
      .then(async (redirectUser) => {
        if (!active || !redirectUser) return;
        if (!redirectUser.emailVerified) {
          setCloudError('حساب جوجل غير موثّق بالبريد الإلكتروني.');
          return;
        }
        if (!isBootstrappedAdminEmail(redirectUser.email)) {
          const ws = await fetchSchoolWorkspace(SCHOOL_WORKSPACE_ID);
          if (!active) return;
          setCloudWorkspace(ws);
          if (ws) {
            const req = await requestCollectorMembership({
              user: redirectUser,
              displayLabel: loadStoredSenderLabel(redirectUser.displayName || 'موظف غيابات'),
              workspace: ws,
            });
            if (!active) return;
            setCloudMember(req);
            notify(
              req.status === 'approved'
                ? 'تم تسجيل الدخول السحابي بنجاح ✓'
                : 'تم إرسال طلب الانضمام للمدير للموافقة عليه.',
              'info'
            );
          }
        }
      })
      .catch((err) => {
        if (!active) return;
        const msg = err instanceof Error ? err.message : '';
        if (msg === 'UNAUTHORIZED_DOMAIN') {
          setCloudError(
            'هذا الرابط غير مضاف ضمن نطاقات جوجل المعتمدة؛ افتح النسخة السحابية الرسمية في متصفح Chrome.'
          );
        }
      });

    const unsub = onAuthStateChanged(auth, async (user) => {
      setCloudUser(user);
      setAuthInitialized(true);
      setCloudError(null);
      if (!user) {
        clearCachedCloudSession();
        setCloudMember(null);
        setTeamMembers([]);
        setMemberHydratedUid(null);
        return;
      }
      if (!isCloudUserReadyAuth(user)) {
        setCloudError('حساب غير موثّق بالبريد الإلكتروني.');
        setMemberHydratedUid(user.uid);
        return;
      }
      // Hydrate offline cache immediately so previously signed-in teachers/staff enter cleanly offline
      const cached = loadCachedCloudSession(user.uid);
      if (cached) {
        setCloudWorkspace((prev) => prev || cached.workspace);
        if (cached.member) {
          setCloudMember((prev) => prev || cached.member);
          setMemberHydratedUid(user.uid);
        }
      }
      if (isBootstrappedOwnerUser(user)) {
        try {
          const { workspace, secretKey, member } = await ensureAdminAndWorkspace({
            user,
            schoolTitle: stateRef.current.schoolName,
            displayLabel: loadStoredSenderLabel(user.displayName || 'ih31'),
          });
          setCloudWorkspace(workspace);
          setCloudMember(member);
          setMemberHydratedUid(user.uid);
          if (secretKey) setE2eeSecretKey(secretKey);
        } catch (err) {
          setMemberHydratedUid(user.uid);
          if (cached) return;
          const rawMsg = err instanceof Error ? err.message : '';
          setCloudError(
            rawMsg.includes('permission') || rawMsg.includes('PERMISSION_DENIED')
              ? 'تعذر تفعيل حساب المالك الآن — اضغط «تفعيل حساب المالك الآن».'
              : 'تعذر الاتصال السحابي. تحقق من الإنترنت وأعد المحاولة.'
          );
        }
      } else {
        try {
          const ws = await fetchSchoolWorkspace(SCHOOL_WORKSPACE_ID);
          if (ws) setCloudWorkspace(ws);
        } catch {
          // Offline fallback handled cleanly by cached session
        }
      }
    });
    return () => {
      active = false;
      unsub();
    };
  }, [notify]);

  // Subscribe to workspace header & user's own member status
  const cloudUserUid = cloudUser?.uid || '';
  useEffect(() => {
    if (!isCloudUserReadyAuth(cloudUser) || !cloudUser) return;
    const unsubWs = subscribeWorkspaceHeader(SCHOOL_WORKSPACE_ID, (nextWs) => {
      setCloudWorkspace((prev) => {
        if (
          prev &&
          nextWs &&
          prev.schoolId === nextWs.schoolId &&
          prev.ownerUid === nextWs.ownerUid &&
          prev.apkAdminUid === nextWs.apkAdminUid &&
          prev.schoolTitle === nextWs.schoolTitle &&
          prev.keyFingerprint === nextWs.keyFingerprint
        ) {
          return prev;
        }
        return nextWs;
      });
    });
    const unsubMember = subscribeOwnMemberDoc(SCHOOL_WORKSPACE_ID, cloudUser.uid, (mem) => {
      setCloudMember(mem);
      setMemberHydratedUid(cloudUser.uid);
    });
    return () => {
      unsubWs();
      unsubMember();
    };
  }, [cloudUserUid, cloudUser]);

  // Admin (Root Owner OR Delegated APK Owner): subscribe to team member list
  useEffect(() => {
    if (!cloudUser || !cloudWorkspace || !isCloudAdminUser) {
      setTeamMembers([]);
      pendingSeededRef.current = false;
      seenPendingUidsRef.current.clear();
      seenRecoveryUidsRef.current.clear();
      return;
    }
    const mode = isRootOwner
      ? 'boot'
      : cloudUser.emailVerified && cloudWorkspace.ownerUid === cloudUser.uid
        ? 'owner'
        : cloudWorkspace.apkAdminUid === cloudUser.uid
          ? 'apk_admin'
          : null;
    if (!mode) {
      setTeamMembers([]);
      return;
    }
    const callerUid = mode === 'apk_admin' ? cloudUser.uid : cloudWorkspace.ownerUid;
    const unsub = subscribeSchoolMembersForAdmin(
      SCHOOL_WORKSPACE_ID,
      callerUid,
      mode,
      setTeamMembers
    );
    return () => unsub();
  }, [cloudUser, cloudWorkspace, isCloudAdminUser, isRootOwner]);

  // Root Owner: keep apkAdminUid synchronized onto existing member docs
  useEffect(() => {
    if (!isRootOwner || !cloudWorkspace?.apkAdminUid || teamMembers.length === 0) return;
    const missing = teamMembers
      .filter((m) => m.apkAdminUid !== cloudWorkspace.apkAdminUid)
      .map((m) => m.uid);
    if (missing.length === 0) return;
    void syncApkAdminBackfillOnMembers({
      schoolId: SCHOOL_WORKSPACE_ID,
      apkAdminUid: cloudWorkspace.apkAdminUid,
      memberUids: missing,
    });
  }, [isRootOwner, cloudWorkspace?.apkAdminUid, teamMembers]);

  // Notify admin inside APK/Browser whenever a new staff/teacher registration or PIN recovery arrives
  const pendingTeamCount = useMemo(
    () =>
      isCloudAdminUser
        ? teamMembers.filter((m) => m.status === 'pending' || !!m.recoveryRequest).length
        : 0,
    [isCloudAdminUser, teamMembers]
  );

  useEffect(() => {
    if (!isCloudAdminUser) return;
    const currentPending = teamMembers.filter((m) => m.status === 'pending');
    const currentRecovery = teamMembers.filter((m) => !!m.recoveryRequest);
    if (!pendingSeededRef.current) {
      for (const m of currentPending) {
        seenPendingUidsRef.current.add(m.uid);
      }
      for (const m of currentRecovery) {
        seenRecoveryUidsRef.current.add(m.uid);
      }
      if (teamMembers.length > 0) {
        pendingSeededRef.current = true;
      }
      return;
    }
    for (const m of currentRecovery) {
      if (!seenRecoveryUidsRef.current.has(m.uid)) {
        seenRecoveryUidsRef.current.add(m.uid);
        seenPendingUidsRef.current.add(m.uid);
        notify(
          `طلب استرجاع كلمة السر من «${m.displayLabel}» — افتح «حسابي» ← معلومات الأساتذة لتزويده بالرقم السري أو تفعيله.`,
          'warning'
        );
      }
    }
    for (const m of currentPending) {
      if (!seenPendingUidsRef.current.has(m.uid)) {
        seenPendingUidsRef.current.add(m.uid);
        notify(`طلب تسجيل جديد من «${m.displayLabel}» — افتح «حسابي» بالأسفل للموافقة عليه.`, 'warning');
      }
    }
  }, [isCloudAdminUser, teamMembers, notify]);

  // Fetch pre-login non-PII staff directory for teacher/supervisor sign-in dropdown
  useEffect(() => {
    let cancelled = false;
    void fetchPublicStaffDirectory(SCHOOL_WORKSPACE_ID)
      .then((entries) => {
        if (!cancelled && entries.length > 0) {
          setPublicStaffEntries(entries);
        }
      })
      .catch(() => {
        // Offline fallback handled cleanly
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Verify local E2EE key matches workspace SHA-256 fingerprint
  useEffect(() => {
    let cancelled = false;
    if (!e2eeSecretKey || !cloudWorkspace?.keyFingerprint) {
      setKeyMatchesWorkspace(false);
      return;
    }
    void computeSecretKeyFingerprint(e2eeSecretKey)
      .then((fp) => {
        if (!cancelled) {
          setKeyMatchesWorkspace(fp === cloudWorkspace.keyFingerprint);
        }
      })
      .catch(() => {
        if (!cancelled) setKeyMatchesWorkspace(false);
      });
    return () => {
      cancelled = true;
    };
  }, [e2eeSecretKey, cloudWorkspace?.keyFingerprint]);

  // Option A Real-time Firestore Subscriptions (AppConfig, ClassRosters, Period Absences, Checks, Dismissed, AuditLogs, StaffSummary)
  const optionAClassIds = useMemo(
    () => (isFullOptionAAccess ? state.classes : optionAAssignedClasses),
    [isFullOptionAAccess, state.classes, optionAAssignedClasses]
  );
  const optionAClassIdsKey = useMemo(() => optionAClassIds.join('|'), [optionAClassIds]);
  const cloudWorkspaceId = cloudWorkspace?.schoolId || '';

  const mergeRemoteDayAbsences = useCallback(
    (
      dayId: string,
      remoteAbsences: Record<string, StudentAbsenceEntry>,
      meta?: SnapshotSyncMeta
    ) => {
      const currentUid = cloudUserRef.current?.uid || '';
      const fullAccessNow = isFullOptionAAccessRef.current;
      const allowedSet = new Set(optionAClassIdsKey ? optionAClassIdsKey.split('|').filter(Boolean) : []);
      const bucket = getLocalTimestampBucket(dayId);
      const nowMs = Date.now();
      const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;

      setState((prev) => {
        const isNew = !prev.dailyRecords[dayId];
        const existingRec =
          prev.dailyRecords[dayId] ||
          createEmptyDailyRecord(
            dayId,
            Math.max(prev.nextReportNumber, Object.keys(prev.dailyRecords).length + 1)
          );
        const nextAbsences: DailyRecord['studentAbsences'] = {};
        if (!fullAccessNow) {
          for (const [sid, entry] of Object.entries(existingRec.studentAbsences)) {
            if (!allowedSet.has(entry.classId)) {
              nextAbsences[sid] = entry;
            }
          }
        }
        for (const [sid, entry] of Object.entries(remoteAbsences)) {
          const clearedAt = bucket.cleared[sid] || 0;
          const updatedAt = bucket.updated[sid] || 0;
          const syncKey = `${dayId}::${sid}`;
          const hasInFlight = (pendingAbsenceSyncRef.current.get(syncKey) || 0) > 0;
          const isSameCreator = !entry.recordedByUid || entry.recordedByUid === currentUid;
          const remoteRecordedAt = entry.recordedAtMs || 0;
          // Only suppress an entry being actively cleared by this device; never drop another user's synced absence due to clock skew or unrelated pending writes
          if (
            clearedAt > updatedAt &&
            (hasInFlight ||
              isOffline ||
              (isSameCreator &&
                (meta?.hasPendingWrites || (clearedAt > remoteRecordedAt && nowMs - clearedAt < 15000))))
          ) {
            continue;
          }
          nextAbsences[sid] = entry;
        }
        // Keep local optimistic marks only while write is actively in flight/offline or within short 15s grace
        for (const [sid, localEntry] of Object.entries(existingRec.studentAbsences)) {
          if (nextAbsences[sid]) continue;
          const updatedAt = bucket.updated[sid] || 0;
          const clearedAt = bucket.cleared[sid] || 0;
          if (clearedAt > updatedAt) continue;
          const syncKey = `${dayId}::${sid}`;
          const hasInFlight = (pendingAbsenceSyncRef.current.get(syncKey) || 0) > 0;
          const withinGrace = updatedAt > 0 && nowMs - updatedAt < 15000;
          if (hasInFlight || isOffline || withinGrace) {
            nextAbsences[sid] = localEntry;
          }
        }
        return syncAutoCarryOverForDate(
          {
            ...prev,
            nextReportNumber: isNew
              ? Math.max(prev.nextReportNumber, existingRec.reportNumber + 1)
              : prev.nextReportNumber,
            dailyRecords: {
              ...prev.dailyRecords,
              [dayId]: {
                ...existingRec,
                studentAbsences: nextAbsences,
              },
            },
          },
          activeDateRef.current
        );
      });
    },
    [getLocalTimestampBucket, optionAClassIdsKey]
  );

  const handleManualCloudRefresh = useCallback(
    async (silent = false) => {
      if (!cloudReadyRef.current || !cloudUserRef.current || !cloudWorkspaceRef.current) {
        if (!silent) {
          notify('تأكد من تسجيل الدخول والاتصال بالإنترنت أولًا.', 'warning');
        }
        return;
      }
      const targetDate = activeDateRef.current;
      const prevDay1 = getPreviousSchoolDay(targetDate);
      const classFilterList = optionAClassIdsKey ? optionAClassIdsKey.split('|').filter(Boolean) : [];
      const fullAccessNow = isFullOptionAAccessRef.current;
      const allowedSet = new Set(classFilterList);
      if (!silent) setCloudRefreshing(true);
      try {
        const [res, cfgRes] = await Promise.all([
          forceFetchOptionADayState({
            schoolId: SCHOOL_WORKSPACE_ID,
            dayId: targetDate,
            prevDayId: prevDay1,
            isFullAccess: fullAccessNow,
            assignedClasses: classFilterList,
            includeStaffSummary: canReadStaffSummaryDocRef.current,
          }),
          forceFetchOptionAConfigAndRosters({
            schoolId: SCHOOL_WORKSPACE_ID,
            classIds: classFilterList,
            includeNotices: canReadNoticesConfigRef.current,
          }).catch(() => null),
        ]);

        if (cfgRes) {
          const schedDoc = cfgRes.schedule;
          const noticesDoc = cfgRes.notices;
          const rosters = cfgRes.rosters;
          const decodedSchedules = schedDoc
            ? decodeScheduleMapToMatrix(schedDoc.scheduleSlots)
            : undefined;
          if (schedDoc?.updatedAtMs && schedDoc.updatedAtMs > lastAppliedConfigMsRef.current.schedule) {
            lastAppliedConfigMsRef.current.schedule = schedDoc.updatedAtMs;
          }
          setState((prev) => {
            let nextStudents = prev.students;
            if (rosters.length > 0) {
              const updatedByClass = new Map(rosters.map((r) => [r.classId, r.students]));
              const keptOthers = prev.students.filter((s) => !updatedByClass.has(s.classId));
              nextStudents = [...keptOthers, ...rosters.flatMap((r) => r.students)];
            }
            return {
              ...prev,
              ...(schedDoc
                ? {
                    schoolName: schedDoc.schoolName || prev.schoolName,
                    directorateName: schedDoc.directorateName || prev.directorateName,
                    classes:
                      Array.isArray(schedDoc.classes) && schedDoc.classes.length > 0
                        ? schedDoc.classes
                        : prev.classes,
                    supervisors:
                      Array.isArray(schedDoc.supervisors) && schedDoc.supervisors.length > 0
                        ? schedDoc.supervisors
                        : prev.supervisors,
                    customTeachers:
                      Array.isArray(schedDoc.customTeachers) && schedDoc.customTeachers.length > 0
                        ? schedDoc.customTeachers
                        : prev.customTeachers,
                    customAssignments:
                      schedDoc.customAssignments &&
                      Object.keys(schedDoc.customAssignments).length > 0
                        ? schedDoc.customAssignments
                        : prev.customAssignments,
                    ...(decodedSchedules ? { customClassSchedules: decodedSchedules } : {}),
                    customRooms:
                      Array.isArray(schedDoc.customRooms) && schedDoc.customRooms.length > 0
                        ? schedDoc.customRooms
                        : prev.customRooms,
                    ...(schedDoc.archivedClasses
                      ? { archivedClasses: schedDoc.archivedClasses }
                      : {}),
                    ...(schedDoc.archivedRooms ? { archivedRooms: schedDoc.archivedRooms } : {}),
                    ...(Array.isArray(schedDoc.teacherSubstitutions)
                      ? { teacherSubstitutions: schedDoc.teacherSubstitutions }
                      : {}),
                  }
                : {}),
              ...(noticesDoc
                ? {
                    archivedStudents: noticesDoc.archivedStudents || prev.archivedStudents,
                    issuedNotices: noticesDoc.issuedNotices || prev.issuedNotices,
                  }
                : {}),
              students: nextStudents,
            };
          });
        }

        mergeRemoteDayAbsences(targetDate, res.todayAbsences);
        mergeRemoteDayAbsences(prevDay1, res.prevAbsences);

        setState((prev) => {
          const rec =
            prev.dailyRecords[targetDate] ||
            createEmptyDailyRecord(targetDate, prev.nextReportNumber);

          let reconciledChecks: Record<string, PeriodCheckInfo>;
          if (fullAccessNow) {
            reconciledChecks = { ...res.periodChecks };
          } else {
            reconciledChecks = {};
            for (const [k, info] of Object.entries(rec.periodChecks || {})) {
              if (!allowedSet.has(info.classId)) {
                reconciledChecks[k] = info;
              }
            }
            Object.assign(reconciledChecks, res.periodChecks);
          }

          const nextChecked = { ...rec.classChecked };
          for (const info of Object.values(reconciledChecks)) {
            nextChecked[info.classId] = true;
          }
          const remoteIds = new Set(res.auditLogs.map((l) => l.id));
          const preservedLocalAdmin = (rec.auditLogs || []).filter(
            (l) => l.action.startsWith('admin_') && !remoteIds.has(l.id)
          );
          const mergedLogs = [...preservedLocalAdmin, ...res.auditLogs]
            .sort((a, b) => a.timestampMs - b.timestampMs)
            .slice(-250);

          const updatedRec: DailyRecord = {
            ...rec,
            classChecked: nextChecked,
            periodChecks: reconciledChecks,
            dismissedCarryOverIds: fullAccessNow
              ? res.dismissed
              : {
                  ...(rec.dismissedCarryOverIds || {}),
                  ...res.dismissed,
                },
            auditLogs: mergedLogs,
            ...(res.staffSummary
              ? {
                  teacherAbsences: res.staffSummary.teacherAbsences || rec.teacherAbsences,
                  supervisorAbsences:
                    res.staffSummary.supervisorAbsences || rec.supervisorAbsences,
                  actionsTaken: res.staffSummary.actionsTaken ?? rec.actionsTaken,
                  studentAbsenceNotes:
                    res.staffSummary.studentAbsenceNotes ?? rec.studentAbsenceNotes,
                  advisorNotes: res.staffSummary.advisorNotes ?? rec.advisorNotes,
                  vicePrincipalNotes:
                    res.staffSummary.vicePrincipalNotes ?? rec.vicePrincipalNotes,
                  principalNotes: res.staffSummary.principalNotes ?? rec.principalNotes,
                  hourlyVolumePerStudent:
                    res.staffSummary.hourlyVolumePerStudent || rec.hourlyVolumePerStudent,
                }
              : {}),
          };

          return syncAutoCarryOverForDate(
            {
              ...prev,
              dailyRecords: {
                ...prev.dailyRecords,
                [targetDate]: updatedRec,
              },
            },
            targetDate
          );
        });

        setCloudWriteAlert(null);
        if (!silent) {
          const count = Object.values(res.todayAbsences).filter((a) => !a.justified).length;
          notify(`تمت المزامنة مع السحابة بنجاح (${count} غياب مسجل اليوم) ✓`, 'success');
        }
      } catch (err) {
        if (!silent) {
          reportCloudSyncWriteErrorRef.current(err);
        }
      } finally {
        if (!silent) setCloudRefreshing(false);
      }
    },
    [mergeRemoteDayAbsences, notify, optionAClassIdsKey]
  );
  handleManualCloudRefreshRef.current = handleManualCloudRefresh;

  // Automatically catch up from server when app regains focus or network reconnects
  useEffect(() => {
    if (!cloudReady) return;
    const triggerResumeSync = () => {
      if (document.hidden) return;
      const now = Date.now();
      if (now - lastFocusSyncAtRef.current < 45000) return;
      lastFocusSyncAtRef.current = now;
      void handleManualCloudRefresh(true);
    };
    window.addEventListener('online', triggerResumeSync);
    window.addEventListener('focus', triggerResumeSync);
    document.addEventListener('visibilitychange', triggerResumeSync);
    return () => {
      window.removeEventListener('online', triggerResumeSync);
      window.removeEventListener('focus', triggerResumeSync);
      document.removeEventListener('visibilitychange', triggerResumeSync);
    };
  }, [cloudReady, handleManualCloudRefresh]);

  useEffect(() => {
    if (!cloudReady || !cloudUserUid || !cloudWorkspaceId) return;
    const classFilterList = optionAClassIdsKey ? optionAClassIdsKey.split('|').filter(Boolean) : [];
    const prevDay1 = getPreviousSchoolDay(activeDate);

    const unsubAppCfg = subscribeOptionAAppConfig({
      schoolId: SCHOOL_WORKSPACE_ID,
      includeNotices: canReadNoticesConfig,
      onError: () => {},
      onSchedule: (docData, isRemoteWrite) => {
        if (docData.updatedAtMs && docData.updatedAtMs <= lastAppliedConfigMsRef.current.schedule) {
          return;
        }
        if (docData.updatedAtMs) {
          lastAppliedConfigMsRef.current.schedule = docData.updatedAtMs;
        }
        const decodedSchedules = decodeScheduleMapToMatrix(docData.scheduleSlots);
        setState((prev) => ({
          ...prev,
          schoolName: docData.schoolName || prev.schoolName,
          directorateName: docData.directorateName || prev.directorateName,
          classes:
            Array.isArray(docData.classes) && docData.classes.length > 0
              ? docData.classes
              : prev.classes,
          supervisors:
            Array.isArray(docData.supervisors) && docData.supervisors.length > 0
              ? docData.supervisors
              : prev.supervisors,
          customTeachers:
            Array.isArray(docData.customTeachers) && docData.customTeachers.length > 0
              ? docData.customTeachers
              : prev.customTeachers,
          customAssignments:
            docData.customAssignments && Object.keys(docData.customAssignments).length > 0
              ? docData.customAssignments
              : prev.customAssignments,
          ...(decodedSchedules ? { customClassSchedules: decodedSchedules } : {}),
          customRooms:
            Array.isArray(docData.customRooms) && docData.customRooms.length > 0
              ? docData.customRooms
              : prev.customRooms,
          ...(docData.archivedClasses ? { archivedClasses: docData.archivedClasses } : {}),
          ...(docData.archivedRooms ? { archivedRooms: docData.archivedRooms } : {}),
          ...(Array.isArray(docData.teacherSubstitutions)
            ? { teacherSubstitutions: docData.teacherSubstitutions }
            : {}),
        }));
        if (isRemoteWrite) {
          notify('تم تحديث القاعات والجداول من الإدارة ✓', 'info');
        }
      },
      onNotices: (docData) => {
        setState((prev) => ({
          ...prev,
          archivedStudents: docData.archivedStudents || prev.archivedStudents,
          issuedNotices: docData.issuedNotices || prev.issuedNotices,
        }));
      },
    });

    const unsubRosters = subscribeOptionAClassRosters({
      schoolId: SCHOOL_WORKSPACE_ID,
      classIds: classFilterList,
      onError: () => {},
      onRosterUpdate: (classId, classStudents) => {
        setState((prev) => {
          const others = prev.students.filter((s) => s.classId !== classId);
          return {
            ...prev,
            students: [...others, ...classStudents],
          };
        });
      },
    });

    const unsubAbsToday = subscribeOptionADayAbsences({
      schoolId: SCHOOL_WORKSPACE_ID,
      dayId: activeDate,
      isFullAccess: isFullOptionAAccess,
      assignedClasses: classFilterList,
      onAbsences: (absences, _docs, meta) => mergeRemoteDayAbsences(activeDate, absences, meta),
      onError: (err) => reportCloudSyncWriteErrorRef.current(err),
    });

    const unsubAbsPrev = subscribeOptionADayAbsences({
      schoolId: SCHOOL_WORKSPACE_ID,
      dayId: prevDay1,
      isFullAccess: isFullOptionAAccess,
      assignedClasses: classFilterList,
      onAbsences: (absences, _docs, meta) => mergeRemoteDayAbsences(prevDay1, absences, meta),
      onError: (err) => reportCloudSyncWriteErrorRef.current(err),
    });

    const allowedSet = new Set(classFilterList);
    const unsubChecks = subscribeOptionAPeriodChecks({
      schoolId: SCHOOL_WORKSPACE_ID,
      dayId: activeDate,
      isFullAccess: isFullOptionAAccess,
      assignedClasses: classFilterList,
      onError: (err) => reportCloudSyncWriteErrorRef.current(err),
      onPeriodChecks: (checks) => {
        setState((prev) => {
          const rec =
            prev.dailyRecords[activeDate] ||
            createEmptyDailyRecord(activeDate, prev.nextReportNumber);
          let nextPeriodChecks: Record<string, PeriodCheckInfo>;
          if (isFullOptionAAccess) {
            nextPeriodChecks = { ...checks };
          } else {
            nextPeriodChecks = {};
            for (const [k, info] of Object.entries(rec.periodChecks || {})) {
              if (!allowedSet.has(info.classId)) {
                nextPeriodChecks[k] = info;
              }
            }
            Object.assign(nextPeriodChecks, checks);
          }
          const nextChecked = { ...rec.classChecked };
          for (const info of Object.values(nextPeriodChecks)) {
            nextChecked[info.classId] = true;
          }
          return {
            ...prev,
            dailyRecords: {
              ...prev.dailyRecords,
              [activeDate]: {
                ...rec,
                classChecked: nextChecked,
                periodChecks: nextPeriodChecks,
              },
            },
          };
        });
      },
    });

    const unsubDismissed = subscribeOptionADismissed({
      schoolId: SCHOOL_WORKSPACE_ID,
      dayId: activeDate,
      isFullAccess: isFullOptionAAccess,
      assignedClasses: classFilterList,
      onError: () => {},
      onDismissed: (dismissed) => {
        setState((prev) => {
          const rec =
            prev.dailyRecords[activeDate] ||
            createEmptyDailyRecord(activeDate, prev.nextReportNumber);
          return syncAutoCarryOverForDate(
            {
              ...prev,
              dailyRecords: {
                ...prev.dailyRecords,
                [activeDate]: {
                  ...rec,
                  dismissedCarryOverIds: {
                    ...(rec.dismissedCarryOverIds || {}),
                    ...dismissed,
                  },
                },
              },
            },
            activeDate
          );
        });
      },
    });

    const unsubLogs = subscribeOptionADayAuditLogs({
      schoolId: SCHOOL_WORKSPACE_ID,
      dayId: activeDate,
      isFullAccess: isFullOptionAAccess,
      assignedClasses: classFilterList,
      onError: () => {},
      onLogs: (logs) => {
        setState((prev) => {
          const rec =
            prev.dailyRecords[activeDate] ||
            createEmptyDailyRecord(activeDate, prev.nextReportNumber);
          const remoteIds = new Set(logs.map((l) => l.id));
          const preservedLocalAdmin = (rec.auditLogs || []).filter(
            (l) => l.action.startsWith('admin_') && !remoteIds.has(l.id)
          );
          const mergedLogs = [...preservedLocalAdmin, ...logs]
            .sort((a, b) => a.timestampMs - b.timestampMs)
            .slice(-250);
          return {
            ...prev,
            dailyRecords: {
              ...prev.dailyRecords,
              [activeDate]: {
                ...rec,
                auditLogs: mergedLogs,
              },
            },
          };
        });
      },
    });

    let unsubStaff: (() => void) | null = null;
    if (canReadStaffSummaryDoc) {
      unsubStaff = subscribeOptionAStaffSummary({
        schoolId: SCHOOL_WORKSPACE_ID,
        dayId: activeDate,
        onError: () => {},
        onSummary: (docData) => {
          setState((prev) => {
            const rec =
              prev.dailyRecords[activeDate] ||
              createEmptyDailyRecord(activeDate, prev.nextReportNumber);
            return {
              ...prev,
              dailyRecords: {
                ...prev.dailyRecords,
                [activeDate]: {
                  ...rec,
                  teacherAbsences: docData.teacherAbsences || rec.teacherAbsences,
                  supervisorAbsences: docData.supervisorAbsences || rec.supervisorAbsences,
                  actionsTaken: docData.actionsTaken ?? rec.actionsTaken,
                  studentAbsenceNotes: docData.studentAbsenceNotes ?? rec.studentAbsenceNotes,
                  advisorNotes: docData.advisorNotes ?? rec.advisorNotes,
                  vicePrincipalNotes: docData.vicePrincipalNotes ?? rec.vicePrincipalNotes,
                  principalNotes: docData.principalNotes ?? rec.principalNotes,
                  hourlyVolumePerStudent:
                    docData.hourlyVolumePerStudent || rec.hourlyVolumePerStudent,
                },
              },
            };
          });
        },
      });
    }

    return () => {
      unsubAppCfg();
      unsubRosters();
      unsubAbsToday();
      unsubAbsPrev();
      unsubChecks();
      unsubDismissed();
      unsubLogs();
      if (unsubStaff) unsubStaff();
    };
  }, [
    cloudReady,
    cloudUserUid,
    cloudWorkspaceId,
    activeDate,
    isFullOptionAAccess,
    canReadNoticesConfig,
    canReadStaffSummaryDoc,
    optionAClassIdsKey,
    mergeRemoteDayAbsences,
    notify,
  ]);

  // Owner: seed missing schedule / public staff directory / class rosters once per session if empty on server
  useEffect(() => {
    if (!isCloudAdminUser || !cloudReady || !cloudWorkspace) return;
    if (bootstrappedConfigRef.current) return;
    bootstrappedConfigRef.current = true;
    const latestState = stateRef.current;
    const entries = getOfficialStaffDirectory(latestState);
    if (entries.length > 0) {
      setPublicStaffEntries((prev) => (prev.length > 0 ? prev : entries));
    }
    void bootstrapMissingWorkspaceConfigIfAdmin({
      schoolId: SCHOOL_WORKSPACE_ID,
      state: latestState,
      workspace: cloudWorkspace,
      staffEntries: entries,
    });
  }, [isCloudAdminUser, cloudReady, cloudWorkspace]);

  // Admin: keep members' assignedClasses synced whenever teamMembers or schedules update (not on attendance clicks)
  const scheduleSyncFingerprint = useMemo(
    () =>
      JSON.stringify({
        classesCount: state.classes.length,
        teachers: state.customTeachers,
        assignments: state.customAssignments,
        schedules: state.customClassSchedules,
        subs: state.teacherSubstitutions,
        members: teamMembers.map((m) => `${m.uid}:${m.status}:${m.role}:${m.displayLabel}`),
      }),
    [
      state.classes.length,
      state.customTeachers,
      state.customAssignments,
      state.customClassSchedules,
      state.teacherSubstitutions,
      teamMembers,
    ]
  );

  useEffect(() => {
    if (!isCloudAdminUser || !cloudReady || teamMembers.length === 0 || stateRef.current.classes.length === 0) {
      return;
    }
    void syncAllMembersAssignedClasses({
      schoolId: SCHOOL_WORKSPACE_ID,
      members: teamMembers,
      state: stateRef.current,
    });
  }, [isCloudAdminUser, cloudReady, scheduleSyncFingerprint, teamMembers]);

  const ensureRecord = useCallback((appState: AppState, dateISO: string): DailyRecord => {
    if (appState.dailyRecords[dateISO]) return appState.dailyRecords[dateISO];
    const existingCount = Object.keys(appState.dailyRecords).length;
    return createEmptyDailyRecord(
      dateISO,
      Math.max(appState.nextReportNumber, existingCount + 1)
    );
  }, []);

  const activeRecord = useMemo(
    () =>
      state.dailyRecords[activeDate] ||
      createEmptyDailyRecord(
        activeDate,
        Math.max(state.nextReportNumber, Object.keys(state.dailyRecords).length + 1)
      ),
    [state.dailyRecords, state.nextReportNumber, activeDate]
  );

  const reportSummary = useMemo(
    () => buildDailyReportSummary(state, activeDate),
    [state, activeDate]
  );

  const noticeEvaluations = useMemo(
    () => computeStudentNotices(state, activeDate),
    [state, activeDate]
  );

  const pendingNoticesCount = useMemo(
    () => noticeEvaluations.filter((item) => !item.isCurrentStageRegistered).length,
    [noticeEvaluations]
  );

  const updateDailyRecord = useCallback(
    (dateISO: string, updater: (rec: DailyRecord) => DailyRecord) => {
      setState((prev) => {
        const isNew = !prev.dailyRecords[dateISO];
        const current = ensureRecord(prev, dateISO);
        const updated = updater(current);
        return {
          ...prev,
          nextReportNumber: isNew
            ? Math.max(prev.nextReportNumber, current.reportNumber + 1)
            : prev.nextReportNumber,
          dailyRecords: {
            ...prev.dailyRecords,
            [dateISO]: updated,
          },
        };
      });
    },
    [ensureRecord]
  );

  const canTeacherMutateClassPeriod = useCallback(
    (classId: string, pIdx?: number): boolean => {
      if (!canRecordStudentAbsencesRef.current) {
        notify('صلاحية تسجيل وتعديل غياب التلاميذ مقيدة من طرف المالك 🔒', 'warning');
        return false;
      }
      const duty = teacherDutyRef.current;
      if (!duty) return true;
      if (!duty.isWithinDuty) {
        notify(
          `تسجيل الغيابات مقفل خارج أوقات دوامك اليوم (${duty.dutyWindowLabel}) 🔒`,
          'warning'
        );
        return false;
      }
      const matchesOverride = teacherClassOverrideRef.current === classId;
      const allowed =
        matchesOverride ||
        duty.dayPeriods.some(
          (dp) => dp.classId === classId && (pIdx === undefined || dp.periodIndex === pIdx)
        );
      if (!allowed) {
        notify('يمكنك تسجيل الغياب فقط في الحصة والقاعة المبرمجة لك أو بعد اختيارها عبر «تغيير» 🔒', 'warning');
        return false;
      }
      return true;
    },
    [notify]
  );

  const appendAuditEntries = (
    existingLogs: AuditLogEntry[] | undefined,
    additions: AuditLogEntry[]
  ): AuditLogEntry[] => {
    const next = [...(existingLogs || []), ...additions];
    return next.slice(-250);
  };

  const makeLocalAuditEntry = useCallback(
    (params: {
      dayId: string;
      studentId: string;
      studentName: string;
      classId: string;
      periodIndex?: number;
      action: AuditLogAction;
      details?: string;
    }): AuditLogEntry => ({
      id: `loc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      schoolId: SCHOOL_WORKSPACE_ID,
      dayId: params.dayId,
      studentId: params.studentId,
      studentName: params.studentName,
      classId: params.classId,
      ...(params.periodIndex !== undefined ? { periodIndex: params.periodIndex } : {}),
      action: params.action,
      actorUid: cloudUserRef.current?.uid || 'local',
      actorName: currentActorLabelRef.current,
      timestampMs: Date.now(),
      ...(params.details ? { details: params.details } : {}),
    }),
    []
  );

  const dispatchOptionAAuditLog = useCallback(
    (params: {
      dayId: string;
      studentId: string;
      studentName: string;
      classId: string;
      periodIndex?: number;
      action: AuditLogAction;
      details?: string;
    }) => {
      if (!cloudReadyRef.current) return;
      void recordAuditLogOptionA({
        schoolId: SCHOOL_WORKSPACE_ID,
        dayId: params.dayId,
        studentId: params.studentId,
        studentName: params.studentName,
        classId: params.classId,
        periodIndex: params.periodIndex,
        action: params.action,
        actorName: currentActorLabelRef.current,
        details: params.details,
      }).catch(() => {});
    },
    []
  );

  const recordManagementAuditLog = useCallback(
    (params: {
      action: 'admin_student' | 'admin_teacher' | 'admin_room' | 'admin_schedule';
      entityId: string;
      entityName: string;
      classId?: string;
      details: string;
      periodIndex?: number;
    }) => {
      const targetClassId = params.classId || 'إدارة';
      const entry = makeLocalAuditEntry({
        dayId: activeDate,
        studentId: params.entityId,
        studentName: params.entityName,
        classId: targetClassId,
        periodIndex: params.periodIndex,
        action: params.action,
        details: params.details,
      });
      updateDailyRecord(activeDate, (rec) => ({
        ...rec,
        auditLogs: appendAuditEntries(rec.auditLogs, [entry]),
      }));
      dispatchOptionAAuditLog({
        dayId: activeDate,
        studentId: params.entityId,
        studentName: params.entityName,
        classId: targetClassId,
        periodIndex: params.periodIndex,
        action: params.action,
        details: params.details,
      });
    },
    [activeDate, makeLocalAuditEntry, updateDailyRecord, dispatchOptionAAuditLog]
  );

  const handleToggleStudentPeriod = useCallback(
    (student: Student, periodIndex: number) => {
      if (periodIndex < 0 || periodIndex > 7) return;
      if (!canTeacherMutateClassPeriod(student.classId, periodIndex)) return;

      // Compute outcome synchronously BEFORE setState using live shadow map so rapid taps never read stale state
      const prevSnap = stateRef.current;
      const liveAbsencesSnap = getLiveDayAbsencesSnap(activeDate);
      const existingSnap = liveAbsencesSnap[student.id];
      const actorLabel = currentActorLabelRef.current;
      const nowMs = Date.now();
      const actorUid = cloudUserRef.current?.uid || 'local';

      let willRemove = false;
      let nextPeriodActive = true;
      let syncedEntrySnap: StudentAbsenceEntry | undefined;
      const wasCarriedOver = !!existingSnap?.carriedFromDate;

      if (existingSnap && !existingSnap.justified) {
        const nextPeriods = resolveAbsencePeriods(existingSnap, activeDate, prevSnap);
        nextPeriods[periodIndex] = !nextPeriods[periodIndex];
        nextPeriodActive = nextPeriods[periodIndex];
        if (!nextPeriods.some(Boolean)) {
          willRemove = true;
        } else {
          const computed = computeShiftAndHoursFromPeriods(nextPeriods);
          syncedEntrySnap = {
            ...existingSnap,
            periods: nextPeriods,
            shift: computed.shift,
            hours: computed.hours,
            updatedByUid: actorUid,
            updatedByName: actorLabel,
          };
        }
      } else {
        const nextPeriods = Array(8).fill(false) as boolean[];
        nextPeriods[periodIndex] = true;
        nextPeriodActive = true;
        const computed = computeShiftAndHoursFromPeriods(nextPeriods);
        syncedEntrySnap = {
          studentId: student.id,
          classId: student.classId,
          shift: computed.shift,
          hours: computed.hours,
          periods: nextPeriods,
          justified: false,
          note: existingSnap?.note || '',
          recordedByUid: actorUid,
          recordedByName: actorLabel,
          recordedAtMs: nowMs,
          updatedByUid: actorUid,
          updatedByName: actorLabel,
        };
      }

      const nextAbsencesShadow = { ...liveAbsencesSnap };
      if (willRemove || !syncedEntrySnap) {
        delete nextAbsencesShadow[student.id];
      } else {
        nextAbsencesShadow[student.id] = syncedEntrySnap;
      }
      setLiveDayAbsencesShadow(activeDate, nextAbsencesShadow);
      const classAbsentAfter = Object.values(nextAbsencesShadow).filter(
        (a) => a.classId === student.classId && !a.justified
      ).length;

      const auditAction: AuditLogAction = willRemove
        ? 'undo'
        : nextPeriodActive
          ? 'mark_absent'
          : 'update_periods';
      const auditDetails = `ح${periodIndex + 1}`;
      const localAudit = makeLocalAuditEntry({
        dayId: activeDate,
        studentId: student.id,
        studentName: student.name,
        classId: student.classId,
        periodIndex,
        action: auditAction,
        details: auditDetails,
      });

      const willTouchTodayCarryOver =
        activeDate < getTodayISO() &&
        (!willRemove || !!prevSnap.dailyRecords[getTodayISO()]);

      setState((prev) => {
        const isNew = !prev.dailyRecords[activeDate];
        const rec = ensureRecord(prev, activeDate);
        const existing = rec.studentAbsences[student.id];
        const nextAbsences = { ...rec.studentAbsences };
        const nextDismissed = { ...(rec.dismissedCarryOverIds || {}) };
        const nextJustLogs = { ...(rec.justificationLogs || {}) };

        if (existing && !existing.justified) {
          const nextPeriods = resolveAbsencePeriods(existing, activeDate, prev);
          nextPeriods[periodIndex] = !nextPeriods[periodIndex];
          if (!nextPeriods.some(Boolean)) {
            delete nextAbsences[student.id];
            if (existing.carriedFromDate) {
              nextDismissed[student.id] = true;
            }
          } else {
            const computed = computeShiftAndHoursFromPeriods(nextPeriods);
            nextAbsences[student.id] = {
              ...existing,
              periods: nextPeriods,
              shift: computed.shift,
              hours: computed.hours,
              updatedByUid: actorUid,
              updatedByName: actorLabel,
            };
          }
        } else {
          delete nextDismissed[student.id];
          delete nextJustLogs[student.id];
          const nextPeriods = Array(8).fill(false) as boolean[];
          nextPeriods[periodIndex] = true;
          const computed = computeShiftAndHoursFromPeriods(nextPeriods);
          nextAbsences[student.id] = {
            studentId: student.id,
            classId: student.classId,
            shift: computed.shift,
            hours: computed.hours,
            periods: nextPeriods,
            justified: false,
            note: existing?.note || '',
            recordedByUid: actorUid,
            recordedByName: actorLabel,
            recordedAtMs: nowMs,
            updatedByUid: actorUid,
            updatedByName: actorLabel,
          };
        }

        const classAbsentCount = Object.values(nextAbsences).filter(
          (a) => a.classId === student.classId && !a.justified
        ).length;
        const nextPeriodChecks: Record<string, PeriodCheckInfo> = {
          ...(rec.periodChecks || {}),
          [`${student.classId}::${periodIndex}`]: {
            classId: student.classId,
            periodIndex,
            checkedByUid: actorUid,
            checkedByName: actorLabel,
            checkedAtMs: nowMs,
            absentCount: classAbsentCount,
          },
        };

        const updated: DailyRecord = {
          ...rec,
          classChecked: { ...rec.classChecked, [student.classId]: true },
          studentAbsences: nextAbsences,
          dismissedCarryOverIds: nextDismissed,
          periodChecks: nextPeriodChecks,
          justificationLogs: nextJustLogs,
          auditLogs: appendAuditEntries(rec.auditLogs, [localAudit]),
        };

        const nextState: AppState = {
          ...prev,
          nextReportNumber: isNew
            ? Math.max(prev.nextReportNumber, rec.reportNumber + 1)
            : prev.nextReportNumber,
          dailyRecords: {
            ...prev.dailyRecords,
            [activeDate]: updated,
          },
        };
        const todayISO = getTodayISO();
        if (activeDate < todayISO && (!!nextAbsences[student.id] || !!nextState.dailyRecords[todayISO])) {
          return syncAutoCarryOverForDate(nextState, todayISO);
        }
        return nextState;
      });

      if (willRemove) markStudentClearedLocal(activeDate, student.id);
      else markStudentUpdatedLocal(activeDate, student.id);

      if (cloudReadyRef.current) {
        if (willRemove && wasCarriedOver) {
          void setDismissedCarryOverOptionA({
            schoolId: SCHOOL_WORKSPACE_ID,
            dayId: activeDate,
            studentId: student.id,
            classId: student.classId,
            dismissed: true,
          }).catch(() => {});
        } else if (!willRemove) {
          void setDismissedCarryOverOptionA({
            schoolId: SCHOOL_WORKSPACE_ID,
            dayId: activeDate,
            studentId: student.id,
            classId: student.classId,
            dismissed: false,
          }).catch(() => {});
        }
        void trackStudentSync(
          activeDate,
          student.id,
          syncStudentPeriodAbsenceOptionA({
            schoolId: SCHOOL_WORKSPACE_ID,
            dayId: activeDate,
            student,
            periodIndex,
            isAbsentInPeriod: nextPeriodActive,
            entry: syncedEntrySnap,
            actorName: actorLabel,
            isAdminOrFullStaff: canOverrideColleagueAbsenceRef.current,
          }),
          student.classId
        ).then((syncedOk) => {
          if (!syncedOk) return;
          void pushPeriodCheckOptionA({
            schoolId: SCHOOL_WORKSPACE_ID,
            dayId: activeDate,
            info: {
              classId: student.classId,
              periodIndex,
              checkedByUid: actorUid,
              checkedByName: actorLabel,
              checkedAtMs: nowMs,
              absentCount: classAbsentAfter,
            },
          }).catch((err) => reportCloudSyncWriteErrorRef.current(err));

          dispatchOptionAAuditLog({
            dayId: activeDate,
            studentId: student.id,
            studentName: student.name,
            classId: student.classId,
            periodIndex,
            action: auditAction,
            details: auditDetails,
          });
        });
      }

      const todayISO = getTodayISO();
      if (willTouchTodayCarryOver) {
        if (willRemove) markStudentClearedLocal(todayISO, student.id);
        else markStudentUpdatedLocal(todayISO, student.id);
      }
    },
    [
      activeDate,
      canTeacherMutateClassPeriod,
      ensureRecord,
      getLiveDayAbsencesSnap,
      setLiveDayAbsencesShadow,
      makeLocalAuditEntry,
      markStudentClearedLocal,
      markStudentUpdatedLocal,
      dispatchOptionAAuditLog,
      trackStudentSync,
    ]
  );

  const handleToggleStudentAbsence = useCallback(
    (student: Student, shift: ShiftType, hours: number, periodIndex?: number) => {
      if (periodIndex !== undefined) {
        handleToggleStudentPeriod(student, periodIndex);
        return;
      }
      if (!canTeacherMutateClassPeriod(student.classId)) return;

      const prevSnap = stateRef.current;
      const liveAbsencesSnap = getLiveDayAbsencesSnap(activeDate);
      const existingSnap = liveAbsencesSnap[student.id];
      const fallbackPeriod = getDefaultPeriodIndex();
      const actorLabel = currentActorLabelRef.current;
      const actorUid = cloudUserRef.current?.uid || 'local';
      const nowMs = Date.now();

      const willRemove = !!(existingSnap && !existingSnap.justified);
      const wasCarriedOver = !!existingSnap?.carriedFromDate;
      const nextPeriods = willRemove
        ? (Array(8).fill(false) as boolean[])
        : buildShiftPeriods(student.classId, activeDate, shift, prevSnap);
      const syncedEntrySnap: StudentAbsenceEntry | undefined = willRemove
        ? undefined
        : {
            studentId: student.id,
            classId: student.classId,
            shift,
            hours,
            periods: nextPeriods,
            justified: false,
            note: existingSnap?.note || '',
            recordedByUid: actorUid,
            recordedByName: actorLabel,
            recordedAtMs: nowMs,
            updatedByUid: actorUid,
            updatedByName: actorLabel,
          };

      const nextAbsencesShadow = { ...liveAbsencesSnap };
      if (willRemove || !syncedEntrySnap) {
        delete nextAbsencesShadow[student.id];
      } else {
        nextAbsencesShadow[student.id] = syncedEntrySnap;
      }
      setLiveDayAbsencesShadow(activeDate, nextAbsencesShadow);
      const classAbsentAfter = Object.values(nextAbsencesShadow).filter(
        (a) => a.classId === student.classId && !a.justified
      ).length;

      const auditAction: AuditLogAction = willRemove ? 'undo' : 'mark_absent';
      const localAudit = makeLocalAuditEntry({
        dayId: activeDate,
        studentId: student.id,
        studentName: student.name,
        classId: student.classId,
        periodIndex: fallbackPeriod,
        action: auditAction,
        details: willRemove ? 'تراجع عن الغياب' : `غياب (${hours} سا)`,
      });

      const willTouchTodayCarryOver =
        activeDate < getTodayISO() &&
        (!willRemove || !!prevSnap.dailyRecords[getTodayISO()]);

      setState((prev) => {
        const isNew = !prev.dailyRecords[activeDate];
        const rec = ensureRecord(prev, activeDate);
        const existing = rec.studentAbsences[student.id];
        const nextAbsences = { ...rec.studentAbsences };
        const nextDismissed = { ...(rec.dismissedCarryOverIds || {}) };
        const nextJustLogs = { ...(rec.justificationLogs || {}) };

        if (existing && !existing.justified) {
          delete nextAbsences[student.id];
          if (existing.carriedFromDate) {
            nextDismissed[student.id] = true;
          }
        } else {
          delete nextDismissed[student.id];
          delete nextJustLogs[student.id];
          const periods = buildShiftPeriods(student.classId, activeDate, shift, prev);
          nextAbsences[student.id] = {
            studentId: student.id,
            classId: student.classId,
            shift,
            hours,
            periods,
            justified: false,
            note: existing?.note || '',
            recordedByUid: actorUid,
            recordedByName: actorLabel,
            recordedAtMs: nowMs,
            updatedByUid: actorUid,
            updatedByName: actorLabel,
          };
        }

        const classAbsentCount = Object.values(nextAbsences).filter(
          (a) => a.classId === student.classId && !a.justified
        ).length;
        const nextPeriodChecks: Record<string, PeriodCheckInfo> = {
          ...(rec.periodChecks || {}),
          [`${student.classId}::${fallbackPeriod}`]: {
            classId: student.classId,
            periodIndex: fallbackPeriod,
            checkedByUid: actorUid,
            checkedByName: actorLabel,
            checkedAtMs: nowMs,
            absentCount: classAbsentCount,
          },
        };

        const updated: DailyRecord = {
          ...rec,
          classChecked: { ...rec.classChecked, [student.classId]: true },
          studentAbsences: nextAbsences,
          dismissedCarryOverIds: nextDismissed,
          periodChecks: nextPeriodChecks,
          justificationLogs: nextJustLogs,
          auditLogs: appendAuditEntries(rec.auditLogs, [localAudit]),
        };

        const nextState: AppState = {
          ...prev,
          nextReportNumber: isNew
            ? Math.max(prev.nextReportNumber, rec.reportNumber + 1)
            : prev.nextReportNumber,
          dailyRecords: {
            ...prev.dailyRecords,
            [activeDate]: updated,
          },
        };
        const todayISO = getTodayISO();
        if (activeDate < todayISO && (!willRemove || !!nextState.dailyRecords[todayISO])) {
          return syncAutoCarryOverForDate(nextState, todayISO);
        }
        return nextState;
      });

      if (willRemove) markStudentClearedLocal(activeDate, student.id);
      else markStudentUpdatedLocal(activeDate, student.id);

      if (cloudReadyRef.current) {
        if (willRemove && wasCarriedOver) {
          void setDismissedCarryOverOptionA({
            schoolId: SCHOOL_WORKSPACE_ID,
            dayId: activeDate,
            studentId: student.id,
            classId: student.classId,
            dismissed: true,
          }).catch(() => {});
        } else if (!willRemove) {
          void setDismissedCarryOverOptionA({
            schoolId: SCHOOL_WORKSPACE_ID,
            dayId: activeDate,
            studentId: student.id,
            classId: student.classId,
            dismissed: false,
          }).catch(() => {});
        }
        void trackStudentSync(
          activeDate,
          student.id,
          syncStudentAllPeriodsOptionA({
            schoolId: SCHOOL_WORKSPACE_ID,
            dayId: activeDate,
            student,
            entry: syncedEntrySnap,
            actorName: actorLabel,
            isAdminOrFullStaff: canOverrideColleagueAbsenceRef.current,
          }),
          student.classId
        ).then((syncedOk) => {
          if (!syncedOk) return;
          void pushPeriodCheckOptionA({
            schoolId: SCHOOL_WORKSPACE_ID,
            dayId: activeDate,
            info: {
              classId: student.classId,
              periodIndex: fallbackPeriod,
              checkedByUid: actorUid,
              checkedByName: actorLabel,
              checkedAtMs: nowMs,
              absentCount: classAbsentAfter,
            },
          }).catch((err) => reportCloudSyncWriteErrorRef.current(err));

          dispatchOptionAAuditLog({
            dayId: activeDate,
            studentId: student.id,
            studentName: student.name,
            classId: student.classId,
            periodIndex: fallbackPeriod,
            action: auditAction,
            details: localAudit.details,
          });
        });
      }

      const todayISO = getTodayISO();
      if (willTouchTodayCarryOver) {
        if (willRemove) markStudentClearedLocal(todayISO, student.id);
        else markStudentUpdatedLocal(todayISO, student.id);
      }
    },
    [
      activeDate,
      canTeacherMutateClassPeriod,
      ensureRecord,
      getLiveDayAbsencesSnap,
      setLiveDayAbsencesShadow,
      handleToggleStudentPeriod,
      makeLocalAuditEntry,
      markStudentClearedLocal,
      markStudentUpdatedLocal,
      dispatchOptionAAuditLog,
      trackStudentSync,
    ]
  );

  const handleCarryOverPreviousPeriodInClass = useCallback(
    (classId: string, targetPeriodIndex: number) => {
      if (targetPeriodIndex <= 0 || targetPeriodIndex > 7) return;
      if (!canTeacherMutateClassPeriod(classId, targetPeriodIndex)) return;

      const prevSnap = stateRef.current;
      const liveAbsencesSnap = getLiveDayAbsencesSnap(activeDate);
      const sourcePeriodIndex = targetPeriodIndex - 1;
      const studentMap = new Map(prevSnap.students.map((s) => [s.id, s]));
      const actorLabel = currentActorLabelRef.current;
      const actorUid = cloudUserRef.current?.uid || 'local';
      const nowMs = Date.now();

      const copiedEntries: Array<{ student: Student; entry: StudentAbsenceEntry }> = [];
      for (const entry of Object.values(liveAbsencesSnap)) {
        if (entry.classId !== classId || entry.justified) continue;
        const periods = resolveAbsencePeriods(entry, activeDate, prevSnap);
        if (!periods[sourcePeriodIndex] || periods[targetPeriodIndex]) continue;
        const stu = studentMap.get(entry.studentId);
        if (!stu) continue;
        const nextPeriods = [...periods];
        nextPeriods[targetPeriodIndex] = true;
        const computed = computeShiftAndHoursFromPeriods(nextPeriods);
        copiedEntries.push({
          student: stu,
          entry: {
            ...entry,
            periods: nextPeriods,
            shift: computed.shift,
            hours: computed.hours,
            updatedByUid: actorUid,
            updatedByName: actorLabel,
          },
        });
      }

      if (copiedEntries.length === 0) {
        notify(`لا يوجد غائبون غير مبرّرين في الحصة ح${sourcePeriodIndex + 1} بحاجة للمواصلة.`, 'info');
        return;
      }

      const nextAbsencesShadow = { ...liveAbsencesSnap };
      for (const { student, entry } of copiedEntries) {
        nextAbsencesShadow[student.id] = entry;
      }
      setLiveDayAbsencesShadow(activeDate, nextAbsencesShadow);
      const classAbsentAfterCarry = Object.values(nextAbsencesShadow).filter(
        (a) => a.classId === classId && !a.justified
      ).length;

      const localAudits = copiedEntries.map(({ student }) =>
        makeLocalAuditEntry({
          dayId: activeDate,
          studentId: student.id,
          studentName: student.name,
          classId: student.classId,
          periodIndex: targetPeriodIndex,
          action: 'carry_over',
          details: `مواصلة من ح${sourcePeriodIndex + 1} إلى ح${targetPeriodIndex + 1}`,
        })
      );

      setState((prev) => {
        const isNew = !prev.dailyRecords[activeDate];
        const rec = ensureRecord(prev, activeDate);
        const nextAbsences = { ...rec.studentAbsences };
        for (const { student, entry } of copiedEntries) {
          nextAbsences[student.id] = entry;
        }
        const classAbsentCount = Object.values(nextAbsences).filter(
          (a) => a.classId === classId && !a.justified
        ).length;
        const updated: DailyRecord = {
          ...rec,
          classChecked: { ...rec.classChecked, [classId]: true },
          studentAbsences: nextAbsences,
          periodChecks: {
            ...(rec.periodChecks || {}),
            [`${classId}::${targetPeriodIndex}`]: {
              classId,
              periodIndex: targetPeriodIndex,
              checkedByUid: actorUid,
              checkedByName: actorLabel,
              checkedAtMs: nowMs,
              absentCount: classAbsentCount,
            },
          },
          auditLogs: appendAuditEntries(rec.auditLogs, localAudits),
        };
        return {
          ...prev,
          nextReportNumber: isNew
            ? Math.max(prev.nextReportNumber, rec.reportNumber + 1)
            : prev.nextReportNumber,
          dailyRecords: {
            ...prev.dailyRecords,
            [activeDate]: updated,
          },
        };
      });

      const syncOps: Array<Promise<boolean>> = [];
      for (const { student, entry } of copiedEntries) {
        markStudentUpdatedLocal(activeDate, student.id);
        if (cloudReadyRef.current) {
          syncOps.push(
            trackStudentSync(
              activeDate,
              student.id,
              syncStudentPeriodAbsenceOptionA({
                schoolId: SCHOOL_WORKSPACE_ID,
                dayId: activeDate,
                student,
                periodIndex: targetPeriodIndex,
                isAbsentInPeriod: true,
                entry,
                actorName: actorLabel,
                isAdminOrFullStaff: canOverrideColleagueAbsenceRef.current,
              }),
              classId
            ).then((syncedOk) => {
              if (syncedOk) {
                dispatchOptionAAuditLog({
                  dayId: activeDate,
                  studentId: student.id,
                  studentName: student.name,
                  classId: student.classId,
                  periodIndex: targetPeriodIndex,
                  action: 'carry_over',
                  details: `مواصلة من ح${sourcePeriodIndex + 1} إلى ح${targetPeriodIndex + 1}`,
                });
              }
              return syncedOk;
            })
          );
        }
      }
      if (cloudReadyRef.current && syncOps.length > 0) {
        void Promise.all(syncOps).then((results) => {
          if (!results.some(Boolean)) return;
          void pushPeriodCheckOptionA({
            schoolId: SCHOOL_WORKSPACE_ID,
            dayId: activeDate,
            info: {
              classId,
              periodIndex: targetPeriodIndex,
              checkedByUid: actorUid,
              checkedByName: actorLabel,
              checkedAtMs: nowMs,
              absentCount: classAbsentAfterCarry,
            },
          }).catch((err) => reportCloudSyncWriteErrorRef.current(err));
        });
      }
      notify(
        `تمت مواصلة غياب ${copiedEntries.length} تلميذ من الحصة ح${sourcePeriodIndex + 1} إلى ح${targetPeriodIndex + 1} ✓`,
        'success'
      );
    },
    [
      activeDate,
      canTeacherMutateClassPeriod,
      ensureRecord,
      getLiveDayAbsencesSnap,
      setLiveDayAbsencesShadow,
      makeLocalAuditEntry,
      markStudentUpdatedLocal,
      dispatchOptionAAuditLog,
      notify,
      trackStudentSync,
    ]
  );

  const handleUpdateAbsenceDetails = useCallback(
    (
      studentId: string,
      patch: Partial<{ shift: ShiftType; hours: number; note: string; periods: boolean[] }>
    ) => {
      const targetStu = stateRef.current.students.find((s) => s.id === studentId);
      if (targetStu && !canTeacherMutateClassPeriod(targetStu.classId)) return;

      const prevSnap = stateRef.current;
      const liveAbsencesSnap = getLiveDayAbsencesSnap(activeDate);
      const existingSnap = liveAbsencesSnap[studentId];
      if (!existingSnap) return;

      const affectedClassId = existingSnap.classId;
      const actorLabel = currentActorLabelRef.current;
      const actorUid = cloudUserRef.current?.uid || 'local';
      let cleared = false;
      let nextEntrySnap: StudentAbsenceEntry | undefined;

      if (patch.periods) {
        if (!patch.periods.some(Boolean)) {
          cleared = true;
        } else {
          const computed = computeShiftAndHoursFromPeriods(patch.periods);
          nextEntrySnap = {
            ...existingSnap,
            ...patch,
            periods: [...patch.periods],
            shift: computed.shift,
            hours: computed.hours,
            updatedByUid: actorUid,
            updatedByName: actorLabel,
          };
        }
      } else if (patch.shift && patch.shift !== existingSnap.shift) {
        const periods = buildShiftPeriods(existingSnap.classId, activeDate, patch.shift, prevSnap);
        nextEntrySnap = {
          ...existingSnap,
          ...patch,
          periods,
          updatedByUid: actorUid,
          updatedByName: actorLabel,
        };
      } else {
        nextEntrySnap = {
          ...existingSnap,
          ...patch,
          updatedByUid: actorUid,
          updatedByName: actorLabel,
        };
      }

      const nextAbsencesShadow = { ...liveAbsencesSnap };
      if (cleared || !nextEntrySnap) {
        delete nextAbsencesShadow[studentId];
      } else {
        nextAbsencesShadow[studentId] = nextEntrySnap;
      }
      setLiveDayAbsencesShadow(activeDate, nextAbsencesShadow);

      const localAudit = targetStu
        ? makeLocalAuditEntry({
            dayId: activeDate,
            studentId,
            studentName: targetStu.name,
            classId: affectedClassId,
            action: cleared ? 'undo' : 'update_periods',
            details: patch.note !== undefined ? 'تحديث الملاحظة/الحصص' : 'تحديث حصص الغياب',
          })
        : null;

      setState((prev) => {
        const rec = prev.dailyRecords[activeDate];
        const existing = rec?.studentAbsences[studentId];
        if (!rec || !existing) return prev;

        const nextAbsences = { ...rec.studentAbsences };
        const nextDismissed = { ...(rec.dismissedCarryOverIds || {}) };

        if (patch.periods) {
          if (!patch.periods.some(Boolean)) {
            delete nextAbsences[studentId];
            if (existing.carriedFromDate) {
              nextDismissed[studentId] = true;
            }
          } else {
            const computed = computeShiftAndHoursFromPeriods(patch.periods);
            nextAbsences[studentId] = {
              ...existing,
              ...patch,
              periods: [...patch.periods],
              shift: computed.shift,
              hours: computed.hours,
              updatedByUid: actorUid,
              updatedByName: actorLabel,
            };
          }
        } else if (patch.shift && patch.shift !== existing.shift) {
          const periods = buildShiftPeriods(existing.classId, activeDate, patch.shift, prev);
          nextAbsences[studentId] = {
            ...existing,
            ...patch,
            periods,
            updatedByUid: actorUid,
            updatedByName: actorLabel,
          };
        } else {
          nextAbsences[studentId] = {
            ...existing,
            ...patch,
            updatedByUid: actorUid,
            updatedByName: actorLabel,
          };
        }

        return {
          ...prev,
          dailyRecords: {
            ...prev.dailyRecords,
            [activeDate]: {
              ...rec,
              studentAbsences: nextAbsences,
              dismissedCarryOverIds: nextDismissed,
              ...(localAudit ? { auditLogs: appendAuditEntries(rec.auditLogs, [localAudit]) } : {}),
            },
          },
        };
      });

      if (cleared) markStudentClearedLocal(activeDate, studentId);
      else markStudentUpdatedLocal(activeDate, studentId);

      if (cloudReadyRef.current && targetStu) {
        void trackStudentSync(
          activeDate,
          studentId,
          syncStudentAllPeriodsOptionA({
            schoolId: SCHOOL_WORKSPACE_ID,
            dayId: activeDate,
            student: targetStu,
            entry: nextEntrySnap,
            actorName: actorLabel,
            isAdminOrFullStaff: canOverrideColleagueAbsenceRef.current,
          }),
          affectedClassId
        ).then((syncedOk) => {
          if (!syncedOk) return;
          dispatchOptionAAuditLog({
            dayId: activeDate,
            studentId,
            studentName: targetStu.name,
            classId: affectedClassId,
            action: cleared ? 'undo' : 'update_periods',
            details: localAudit?.details,
          });
        });
      }
    },
    [
      activeDate,
      canTeacherMutateClassPeriod,
      getLiveDayAbsencesSnap,
      setLiveDayAbsencesShadow,
      makeLocalAuditEntry,
      markStudentClearedLocal,
      markStudentUpdatedLocal,
      dispatchOptionAAuditLog,
      trackStudentSync,
    ]
  );

  /**
   * One-tap in-place justification from the room collector (or Notices tab):
   * 1) Marks student PRESENT today (removes today's absence + adds to dismissedCarryOverIds).
   * 2) Automatically marks yesterday's (and the unbroken consecutive chain's) absences as JUSTIFIED.
   */
  const justifyStudentChainFromToday = useCallback(
    (studentIds: string[]) => {
      if (studentIds.length === 0) return;
      if (!canRecordStudentAbsencesRef.current && !canManageNoticesAndYesterdayRef.current) {
        notify('صلاحية تعديل غياب التلاميذ مقيدة من طرف المالك 🔒', 'warning');
        return;
      }
      const duty = teacherDutyRef.current;
      if (duty) {
        if (!duty.isWithinDuty) {
          notify(
            `تسجيل الغيابات مقفل خارج أوقات دوامك اليوم (${duty.dutyWindowLabel}) 🔒`,
            'warning'
          );
          return;
        }
        const stuClsMap = new Map(stateRef.current.students.map((s) => [s.id, s.classId]));
        const allowedClasses = new Set(duty.dayPeriods.map((dp) => dp.classId));
        if (teacherClassOverrideRef.current) {
          allowedClasses.add(teacherClassOverrideRef.current);
        }
        const hasDisallowed = studentIds.some((sid) => {
          const cls = stuClsMap.get(sid);
          return !cls || !allowedClasses.has(cls);
        });
        if (hasDisallowed) {
          notify('يمكنك تبرير وتعديل غياب أقسامك المبرمجة اليوم أو القسم المختار عبر «تغيير» 🔒', 'warning');
          return;
        }
      }

      const actorLabel = currentActorLabelRef.current;
      const actorUid = cloudUserRef.current?.uid || 'local';
      const nowMs = Date.now();

      // Snapshot chain dates BEFORE setState for clean deterministic sync
      const prevSnap = stateRef.current;
      const stuMapSnap = new Map(prevSnap.students.map((s) => [s.id, s]));
      const chainDatesByStudent: Record<string, string[]> = {};
      const localAuditsToday: AuditLogEntry[] = [];
      for (const sid of studentIds) {
        chainDatesByStudent[sid] = getUnbrokenAbsenceDates(prevSnap.dailyRecords, activeDate, sid);
        const stu = stuMapSnap.get(sid);
        if (stu) {
          localAuditsToday.push(
            makeLocalAuditEntry({
              dayId: activeDate,
              studentId: sid,
              studentName: stu.name,
              classId: stu.classId,
              action: 'justify',
              details: 'التحق بالقسم / تبرير متسلسل',
            })
          );
        }
      }

      setState((prev) => {
        const nextRecords = { ...prev.dailyRecords };
        const todayIsNew = !nextRecords[activeDate];
        const todayRec = ensureRecord(prev, activeDate);
        const nextTodayAbsences = { ...todayRec.studentAbsences };
        const nextDismissed = { ...(todayRec.dismissedCarryOverIds || {}) };
        const nextChecked = { ...todayRec.classChecked };
        const nextJustLogs = { ...(todayRec.justificationLogs || {}) };

        const studentMap = new Map(prev.students.map((s) => [s.id, s]));

        for (const studentId of studentIds) {
          delete nextTodayAbsences[studentId];
          nextDismissed[studentId] = true;
          const stu = studentMap.get(studentId);
          if (stu) {
            nextChecked[stu.classId] = true;
            nextJustLogs[studentId] = {
              studentId,
              studentName: stu.name,
              classId: stu.classId,
              byName: actorLabel,
              atMs: nowMs,
              source: 'yesterday',
            };
          }

          const chainDates = getUnbrokenAbsenceDates(nextRecords, activeDate, studentId);
          for (const prevDate of chainDates) {
            const prevRec = nextRecords[prevDate];
            const prevEntry = prevRec?.studentAbsences[studentId];
            if (prevEntry && !prevEntry.justified) {
              nextRecords[prevDate] = {
                ...prevRec,
                studentAbsences: {
                  ...prevRec.studentAbsences,
                  [studentId]: {
                    ...prevEntry,
                    justified: true,
                    justifiedByUid: actorUid,
                    justifiedBy: actorLabel,
                    justifiedAtMs: nowMs,
                    note: prevEntry.note || 'مبرّر (التحق بالقسم)',
                  },
                },
              };
            }
          }
        }

        nextRecords[activeDate] = {
          ...todayRec,
          classChecked: nextChecked,
          studentAbsences: nextTodayAbsences,
          dismissedCarryOverIds: nextDismissed,
          justificationLogs: nextJustLogs,
          auditLogs: appendAuditEntries(todayRec.auditLogs, localAuditsToday),
        };

        return {
          ...prev,
          nextReportNumber: todayIsNew
            ? Math.max(prev.nextReportNumber, todayRec.reportNumber + 1)
            : prev.nextReportNumber,
          dailyRecords: nextRecords,
        };
      });

      const nextShadowJustify = { ...getLiveDayAbsencesSnap(activeDate) };
      for (const sid of studentIds) {
        delete nextShadowJustify[sid];
      }
      setLiveDayAbsencesShadow(activeDate, nextShadowJustify);

      for (const sid of studentIds) {
        markStudentClearedLocal(activeDate, sid);
        const stu = stuMapSnap.get(sid);
        if (!stu) continue;

        if (cloudReadyRef.current) {
          void setDismissedCarryOverOptionA({
            schoolId: SCHOOL_WORKSPACE_ID,
            dayId: activeDate,
            studentId: sid,
            classId: stu.classId,
            dismissed: true,
          }).catch(() => {});
          void trackStudentSync(
            activeDate,
            sid,
            syncStudentAllPeriodsOptionA({
              schoolId: SCHOOL_WORKSPACE_ID,
              dayId: activeDate,
              student: stu,
              entry: undefined,
              actorName: actorLabel,
              isAdminOrFullStaff: canOverrideColleagueAbsenceRef.current,
            }),
            stu.classId
          ).then((syncedOk) => {
            if (!syncedOk) return;
            dispatchOptionAAuditLog({
              dayId: activeDate,
              studentId: sid,
              studentName: stu.name,
              classId: stu.classId,
              action: 'justify',
              details: 'التحق بالقسم / تبرير متسلسل',
            });
          });
        }

        for (const prevDate of chainDatesByStudent[sid] || []) {
          markStudentUpdatedLocal(prevDate, sid);
          if (cloudReadyRef.current) {
            void trackStudentSync(
              prevDate,
              sid,
              justifyStudentAbsencesOptionA({
                schoolId: SCHOOL_WORKSPACE_ID,
                dayId: prevDate,
                studentId: sid,
                classId: stu.classId,
                justified: true,
                actorName: actorLabel,
              }),
              stu.classId
            );
          }
        }
      }
    },
    [
      activeDate,
      ensureRecord,
      getLiveDayAbsencesSnap,
      setLiveDayAbsencesShadow,
      makeLocalAuditEntry,
      markStudentClearedLocal,
      markStudentUpdatedLocal,
      notify,
      dispatchOptionAAuditLog,
      trackStudentSync,
    ]
  );

  const handleJustifySingleCarryOver = useCallback(
    (studentId: string) => {
      justifyStudentChainFromToday([studentId]);
    },
    [justifyStudentChainFromToday]
  );

  const handleRestoreCarryOverAbsent = useCallback(
    (student: Student, hours: number) => {
      if (!canTeacherMutateClassPeriod(student.classId)) return;
      const actorLabel = currentActorLabelRef.current;
      const actorUid = cloudUserRef.current?.uid || 'local';
      const prevSnap = stateRef.current;
      const priorDates = Object.keys(prevSnap.dailyRecords)
        .filter((d) => d < activeDate && diffDaysISO(d, activeDate) <= 120)
        .sort()
        .reverse();
      let latestSource: string | null = null;
      let matchedAtMs: number | undefined;
      const unjustifyDates: string[] = [];
      for (const d of priorDates) {
        const rec = prevSnap.dailyRecords[d];
        if (!rec) continue;
        if (rec.dismissedCarryOverIds?.[student.id]) break;
        const entry = rec.studentAbsences?.[student.id];
        if (!entry) continue;
        if (!latestSource) latestSource = d;
        if (!entry.justified) continue;
        if (matchedAtMs === undefined) matchedAtMs = entry.justifiedAtMs;
        else if (entry.justifiedAtMs !== matchedAtMs) break;
        unjustifyDates.push(d);
        if (matchedAtMs === undefined) break;
      }
      const prevSourceSnap = latestSource || findCarryOverSourceDate(prevSnap.dailyRecords, activeDate);
      const restoredEntrySnap: StudentAbsenceEntry = {
        studentId: student.id,
        classId: student.classId,
        shift: 'full',
        hours,
        periods: buildShiftPeriods(student.classId, activeDate, 'full', prevSnap),
        justified: false,
        note: '',
        carriedFromDate: prevSourceSnap || undefined,
        recordedByUid: actorUid,
        recordedByName: actorLabel,
        recordedAtMs: Date.now(),
        updatedByUid: actorUid,
        updatedByName: actorLabel,
      };
      const localAudit = makeLocalAuditEntry({
        dayId: activeDate,
        studentId: student.id,
        studentName: student.name,
        classId: student.classId,
        action: 'restore',
        details: 'استرجاع التمديد وإلغاء التبرير',
      });

      setState((prev) => {
        const nextRecords = { ...prev.dailyRecords };
        const todayRec = ensureRecord(prev, activeDate);
        const nextDismissed = { ...(todayRec.dismissedCarryOverIds || {}) };
        delete nextDismissed[student.id];
        const nextJustLogs = { ...(todayRec.justificationLogs || {}) };
        delete nextJustLogs[student.id];

        for (const d of unjustifyDates) {
          const rec = nextRecords[d];
          const entry = rec?.studentAbsences?.[student.id];
          if (!rec || !entry) continue;
          const { justifiedBy: _jb, justifiedByUid: _ju, justifiedAtMs: _ja, ...restPrevEntry } = entry;
          nextRecords[d] = {
            ...rec,
            studentAbsences: {
              ...rec.studentAbsences,
              [student.id]: {
                ...restPrevEntry,
                justified: false,
                note: entry.note === 'مبرّر (التحق بالقسم)' ? '' : entry.note,
              },
            },
          };
        }

        nextRecords[activeDate] = {
          ...todayRec,
          classChecked: { ...todayRec.classChecked, [student.classId]: true },
          dismissedCarryOverIds: nextDismissed,
          justificationLogs: nextJustLogs,
          auditLogs: appendAuditEntries(todayRec.auditLogs, [localAudit]),
          studentAbsences: {
            ...todayRec.studentAbsences,
            [student.id]: restoredEntrySnap,
          },
        };

        return {
          ...prev,
          dailyRecords: nextRecords,
        };
      });

      const nextShadowRestore = {
        ...getLiveDayAbsencesSnap(activeDate),
        [student.id]: restoredEntrySnap,
      };
      setLiveDayAbsencesShadow(activeDate, nextShadowRestore);
      markStudentUpdatedLocal(activeDate, student.id);
      if (cloudReadyRef.current) {
        void setDismissedCarryOverOptionA({
          schoolId: SCHOOL_WORKSPACE_ID,
          dayId: activeDate,
          studentId: student.id,
          classId: student.classId,
          dismissed: false,
        }).catch(() => {});
        for (const d of unjustifyDates) {
          void trackStudentSync(
            d,
            student.id,
            justifyStudentAbsencesOptionA({
              schoolId: SCHOOL_WORKSPACE_ID,
              dayId: d,
              studentId: student.id,
              classId: student.classId,
              justified: false,
              actorName: actorLabel,
            }),
            student.classId
          );
        }
        void trackStudentSync(
          activeDate,
          student.id,
          syncStudentAllPeriodsOptionA({
            schoolId: SCHOOL_WORKSPACE_ID,
            dayId: activeDate,
            student,
            entry: restoredEntrySnap,
            actorName: actorLabel,
            isAdminOrFullStaff: canOverrideColleagueAbsenceRef.current,
          }),
          student.classId
        ).then((syncedOk) => {
          if (!syncedOk) return;
          dispatchOptionAAuditLog({
            dayId: activeDate,
            studentId: student.id,
            studentName: student.name,
            classId: student.classId,
            action: 'restore',
            details: 'استرجاع التمديد وإلغاء التبرير',
          });
        });
      }
    },
    [
      activeDate,
      ensureRecord,
      getLiveDayAbsencesSnap,
      setLiveDayAbsencesShadow,
      makeLocalAuditEntry,
      markStudentUpdatedLocal,
      canTeacherMutateClassPeriod,
      dispatchOptionAAuditLog,
      trackStudentSync,
    ]
  );

  const handleConfirmClassChecked = useCallback(
    (classId: string, periodIndex?: number, room?: string) => {
      const pIdx = periodIndex ?? getDefaultPeriodIndex();
      if (!canTeacherMutateClassPeriod(classId, pIdx)) return;
      const actorLabel = currentActorLabelRef.current;
      const actorUid = cloudUserRef.current?.uid || 'local';
      const nowMs = Date.now();
      const liveAbsencesSnap = getLiveDayAbsencesSnap(activeDate);
      const classAbsentCountSnap = Object.values(liveAbsencesSnap).filter(
        (a) => a.classId === classId && !a.justified
      ).length;
      const checkInfo: PeriodCheckInfo = {
        classId,
        periodIndex: pIdx,
        room,
        checkedByUid: actorUid,
        checkedByName: actorLabel,
        checkedAtMs: nowMs,
        absentCount: classAbsentCountSnap,
      };
      updateDailyRecord(activeDate, (rec) => {
        const classAbsentCount = Object.values(rec.studentAbsences).filter(
          (a) => a.classId === classId && !a.justified
        ).length;
        return {
          ...rec,
          classChecked: { ...rec.classChecked, [classId]: true },
          periodChecks: {
            ...(rec.periodChecks || {}),
            [`${classId}::${pIdx}`]: {
              ...checkInfo,
              absentCount: classAbsentCount,
            },
          },
        };
      });
      if (cloudReadyRef.current) {
        const pendingSet = pendingClassSyncPromisesRef.current.get(`${activeDate}::${classId}`);
        const inFlight = pendingSet ? Array.from(pendingSet) : [];
        void Promise.allSettled(inFlight).then(() => {
          const resolvedAbsences = getLiveDayAbsencesSnap(activeDate);
          const resolvedAbsentCount = Object.values(resolvedAbsences).filter(
            (a) => a.classId === classId && !a.justified
          ).length;
          return pushPeriodCheckOptionA({
            schoolId: SCHOOL_WORKSPACE_ID,
            dayId: activeDate,
            info: {
              ...checkInfo,
              absentCount: resolvedAbsentCount,
            },
          });
        }).catch((err) => reportCloudSyncWriteErrorRef.current(err));
      }
    },
    [activeDate, updateDailyRecord, canTeacherMutateClassPeriod, getLiveDayAbsencesSnap]
  );

  const handleClearClassAbsences = useCallback(
    (classId: string) => {
      if (!canTeacherMutateClassPeriod(classId)) return;
      const prevSnap = stateRef.current;
      const recSnap = prevSnap.dailyRecords[activeDate];
      const liveAbsencesSnap = getLiveDayAbsencesSnap(activeDate);
      const removedIds: string[] = [];
      const carriedOverIds: string[] = [];
      const studentMap = new Map(prevSnap.students.map((s) => [s.id, s]));
      const localAudits: AuditLogEntry[] = [];
      const nextShadowAbsences: DailyRecord['studentAbsences'] = {};
      for (const [id, entry] of Object.entries(liveAbsencesSnap)) {
        if (entry.classId === classId) {
          removedIds.push(id);
          if (entry.carriedFromDate) carriedOverIds.push(id);
          const stu = studentMap.get(id);
          if (stu) {
            localAudits.push(
              makeLocalAuditEntry({
                dayId: activeDate,
                studentId: id,
                studentName: stu.name,
                classId,
                action: 'clear_class',
                details: 'تصفير غيابات القسم',
              })
            );
          }
        } else {
          nextShadowAbsences[id] = entry;
        }
      }
      setLiveDayAbsencesShadow(activeDate, nextShadowAbsences);

      const actorLabel = currentActorLabelRef.current;
      const actorUid = cloudUserRef.current?.uid || 'local';
      const nowMs = Date.now();
      const zeroedPeriodChecks: PeriodCheckInfo[] = Object.values(recSnap?.periodChecks || {})
        .filter((info) => info.classId === classId)
        .map((info) => ({
          ...info,
          checkedByUid: actorUid,
          checkedByName: actorLabel,
          checkedAtMs: nowMs,
          absentCount: 0,
        }));

      updateDailyRecord(activeDate, (rec) => {
        const nextAbsences: DailyRecord['studentAbsences'] = {};
        const nextDismissed = { ...(rec.dismissedCarryOverIds || {}) };
        for (const [id, entry] of Object.entries(rec.studentAbsences)) {
          if (entry.classId !== classId) {
            nextAbsences[id] = entry;
          } else if (entry.carriedFromDate) {
            nextDismissed[id] = true;
          }
        }
        const nextPeriodChecks = { ...(rec.periodChecks || {}) };
        for (const [key, info] of Object.entries(nextPeriodChecks)) {
          if (info.classId === classId) {
            nextPeriodChecks[key] = {
              ...info,
              checkedByUid: actorUid,
              checkedByName: actorLabel,
              checkedAtMs: nowMs,
              absentCount: 0,
            };
          }
        }
        return {
          ...rec,
          classChecked: { ...rec.classChecked, [classId]: true },
          studentAbsences: nextAbsences,
          dismissedCarryOverIds: nextDismissed,
          periodChecks: nextPeriodChecks,
          auditLogs: appendAuditEntries(rec.auditLogs, localAudits),
        };
      });
      for (const id of removedIds) markStudentClearedLocal(activeDate, id);
      if (cloudReadyRef.current && (removedIds.length > 0 || zeroedPeriodChecks.length > 0)) {
        const clearPromise =
          removedIds.length > 0
            ? clearClassAbsencesOptionA({
                schoolId: SCHOOL_WORKSPACE_ID,
                dayId: activeDate,
                classId,
                studentIds: removedIds,
                isAdminOrFullStaff: canOverrideColleagueAbsenceRef.current,
              })
            : Promise.resolve();

        void clearPromise
          .then(() => {
            setCloudWriteAlert(null);
            for (const info of zeroedPeriodChecks) {
              void pushPeriodCheckOptionA({
                schoolId: SCHOOL_WORKSPACE_ID,
                dayId: activeDate,
                info,
              }).catch((err) => reportCloudSyncWriteErrorRef.current(err));
            }
            for (const id of carriedOverIds) {
              void setDismissedCarryOverOptionA({
                schoolId: SCHOOL_WORKSPACE_ID,
                dayId: activeDate,
                studentId: id,
                classId,
                dismissed: true,
              }).catch(() => {});
            }
            for (const a of localAudits) {
              dispatchOptionAAuditLog({
                dayId: activeDate,
                studentId: a.studentId,
                studentName: a.studentName,
                classId,
                action: 'clear_class',
                details: 'تصفير غيابات القسم',
              });
            }
          })
          .catch((err) => {
            const rawMsg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
            const isOfflineErr =
              rawMsg.includes('offline') ||
              rawMsg.includes('unavailable') ||
              rawMsg.includes('network');
            if (!isOfflineErr) {
              const bucket = studentTimestampsRef.current[activeDate];
              if (bucket) {
                for (const id of removedIds) {
                  delete bucket.updated[id];
                  delete bucket.cleared[id];
                }
                saveOfflineTimestamps(studentTimestampsRef.current);
              }
              void handleManualCloudRefreshRef.current(true);
            }
            reportCloudSyncWriteErrorRef.current(err);
          });
      }
    },
    [
      activeDate,
      updateDailyRecord,
      getLiveDayAbsencesSnap,
      setLiveDayAbsencesShadow,
      makeLocalAuditEntry,
      markStudentClearedLocal,
      canTeacherMutateClassPeriod,
      dispatchOptionAAuditLog,
    ]
  );

  const handleClearTodayStudentAbsence = useCallback(
    (student: Student, currentPeriodIndex: number) => {
      if (!canTeacherMutateClassPeriod(student.classId, currentPeriodIndex)) return;
      const actorLabel = currentActorLabelRef.current;
      const actorUid = cloudUserRef.current?.uid || 'local';
      const nowMs = Date.now();
      const liveAbsencesSnap = getLiveDayAbsencesSnap(activeDate);
      const existingSnap = liveAbsencesSnap[student.id];
      const wasCarried = !!existingSnap?.carriedFromDate;
      const nextAbsencesShadow = { ...liveAbsencesSnap };
      delete nextAbsencesShadow[student.id];
      setLiveDayAbsencesShadow(activeDate, nextAbsencesShadow);
      const classAbsentAfter = Object.values(nextAbsencesShadow).filter(
        (a) => a.classId === student.classId && !a.justified
      ).length;

      const localAudit = makeLocalAuditEntry({
        dayId: activeDate,
        studentId: student.id,
        studentName: student.name,
        classId: student.classId,
        periodIndex: currentPeriodIndex,
        action: 'undo',
        details: wasCarried ? 'التحق بالقسم / مسح التمديد' : 'تراجع / مسح غياب اليوم',
      });

      updateDailyRecord(activeDate, (rec) => {
        const nextAbsences = { ...rec.studentAbsences };
        const existing = nextAbsences[student.id];
        delete nextAbsences[student.id];
        const nextDismissed = { ...(rec.dismissedCarryOverIds || {}) };
        if (existing?.carriedFromDate) {
          nextDismissed[student.id] = true;
        }
        const classAbsentCount = Object.values(nextAbsences).filter(
          (a) => a.classId === student.classId && !a.justified
        ).length;
        return {
          ...rec,
          classChecked: { ...rec.classChecked, [student.classId]: true },
          studentAbsences: nextAbsences,
          dismissedCarryOverIds: nextDismissed,
          auditLogs: appendAuditEntries(rec.auditLogs, [localAudit]),
          justificationLogs: {
            ...(rec.justificationLogs || {}),
            [student.id]: {
              studentId: student.id,
              studentName: student.name,
              classId: student.classId,
              byName: actorLabel,
              atMs: nowMs,
              source: existing?.carriedFromDate ? 'yesterday' : 'today',
            },
          },
          periodChecks: {
            ...(rec.periodChecks || {}),
            [`${student.classId}::${currentPeriodIndex}`]: {
              classId: student.classId,
              periodIndex: currentPeriodIndex,
              checkedByUid: actorUid,
              checkedByName: actorLabel,
              checkedAtMs: nowMs,
              absentCount: classAbsentCount,
            },
          },
        };
      });
      markStudentClearedLocal(activeDate, student.id);
      if (cloudReadyRef.current) {
        if (wasCarried) {
          void setDismissedCarryOverOptionA({
            schoolId: SCHOOL_WORKSPACE_ID,
            dayId: activeDate,
            studentId: student.id,
            classId: student.classId,
            dismissed: true,
          }).catch(() => {});
        }
        void trackStudentSync(
          activeDate,
          student.id,
          syncStudentAllPeriodsOptionA({
            schoolId: SCHOOL_WORKSPACE_ID,
            dayId: activeDate,
            student,
            entry: undefined,
            actorName: actorLabel,
            isAdminOrFullStaff: canOverrideColleagueAbsenceRef.current,
          }),
          student.classId
        ).then((syncedOk) => {
          if (!syncedOk) return;
          void pushPeriodCheckOptionA({
            schoolId: SCHOOL_WORKSPACE_ID,
            dayId: activeDate,
            info: {
              classId: student.classId,
              periodIndex: currentPeriodIndex,
              checkedByUid: actorUid,
              checkedByName: actorLabel,
              checkedAtMs: nowMs,
              absentCount: classAbsentAfter,
            },
          }).catch((err) => reportCloudSyncWriteErrorRef.current(err));

          dispatchOptionAAuditLog({
            dayId: activeDate,
            studentId: student.id,
            studentName: student.name,
            classId: student.classId,
            periodIndex: currentPeriodIndex,
            action: 'undo',
            details: localAudit.details,
          });
        });
      }
    },
    [
      activeDate,
      canTeacherMutateClassPeriod,
      getLiveDayAbsencesSnap,
      setLiveDayAbsencesShadow,
      makeLocalAuditEntry,
      updateDailyRecord,
      markStudentClearedLocal,
      dispatchOptionAAuditLog,
      trackStudentSync,
    ]
  );

  const handleRestoreTodayStudentAbsence = useCallback(
    (student: Student, entry: StudentAbsenceEntry) => {
      if (!canTeacherMutateClassPeriod(student.classId)) return;
      const actorLabel = currentActorLabelRef.current;
      const nextShadow = {
        ...getLiveDayAbsencesSnap(activeDate),
        [student.id]: entry,
      };
      setLiveDayAbsencesShadow(activeDate, nextShadow);
      const localAudit = makeLocalAuditEntry({
        dayId: activeDate,
        studentId: student.id,
        studentName: student.name,
        classId: student.classId,
        action: 'restore',
        details: 'التراجع عن الحذف / إعادة الغياب',
      });
      updateDailyRecord(activeDate, (rec) => {
        const nextDismissed = { ...(rec.dismissedCarryOverIds || {}) };
        delete nextDismissed[student.id];
        const nextJustLogs = { ...(rec.justificationLogs || {}) };
        delete nextJustLogs[student.id];
        return {
          ...rec,
          classChecked: { ...rec.classChecked, [student.classId]: true },
          dismissedCarryOverIds: nextDismissed,
          justificationLogs: nextJustLogs,
          auditLogs: appendAuditEntries(rec.auditLogs, [localAudit]),
          studentAbsences: {
            ...rec.studentAbsences,
            [student.id]: entry,
          },
        };
      });
      markStudentUpdatedLocal(activeDate, student.id);
      if (cloudReadyRef.current) {
        void setDismissedCarryOverOptionA({
          schoolId: SCHOOL_WORKSPACE_ID,
          dayId: activeDate,
          studentId: student.id,
          classId: student.classId,
          dismissed: false,
        }).catch(() => {});
        void trackStudentSync(
          activeDate,
          student.id,
          syncStudentAllPeriodsOptionA({
            schoolId: SCHOOL_WORKSPACE_ID,
            dayId: activeDate,
            student,
            entry,
            actorName: actorLabel,
            isAdminOrFullStaff: canOverrideColleagueAbsenceRef.current,
          }),
          student.classId
        ).then((syncedOk) => {
          if (!syncedOk) return;
          dispatchOptionAAuditLog({
            dayId: activeDate,
            studentId: student.id,
            studentName: student.name,
            classId: student.classId,
            action: 'restore',
            details: localAudit.details,
          });
        });
      }
    },
    [
      activeDate,
      canTeacherMutateClassPeriod,
      getLiveDayAbsencesSnap,
      setLiveDayAbsencesShadow,
      makeLocalAuditEntry,
      updateDailyRecord,
      markStudentUpdatedLocal,
      dispatchOptionAAuditLog,
      trackStudentSync,
    ]
  );

  const handleSetYesterdayJustified = useCallback(
    (dateISO: string, studentId: string, justified: boolean, note?: string) => {
      if (!canManageNoticesAndYesterdayRef.current && !canRecordStudentAbsencesRef.current) {
        notify('صلاحية تبرير الغيابات مقيدة من طرف المالك 🔒', 'warning');
        return;
      }
      const actorLabel = currentActorLabelRef.current;
      const actorUid = cloudUserRef.current?.uid || 'local';
      const nowMs = Date.now();
      const stuSnap = stateRef.current.students.find((s) => s.id === studentId);
      const action: AuditLogAction = justified ? 'justify' : 'unjustify';
      const details = justified ? `تبرير غياب ${dateISO}` : `إلغاء تبرير ${dateISO}`;
      const localAudit = stuSnap
        ? makeLocalAuditEntry({
            dayId: activeDate,
            studentId,
            studentName: stuSnap.name,
            classId: stuSnap.classId,
            action,
            details,
          })
        : null;

      setState((prev) => {
        const rec = prev.dailyRecords[dateISO];
        const entry = rec?.studentAbsences[studentId];
        if (!rec || !entry) return prev;

        const stu = prev.students.find((s) => s.id === studentId);
        const { justifiedBy: _oldBy, justifiedByUid: _oldUid, justifiedAtMs: _oldAt, ...baseEntry } = entry;
        const nextRecords: Record<string, DailyRecord> = {
          ...prev.dailyRecords,
          [dateISO]: {
            ...rec,
            studentAbsences: {
              ...rec.studentAbsences,
              [studentId]: {
                ...baseEntry,
                justified,
                ...(justified
                  ? { justifiedBy: actorLabel, justifiedByUid: actorUid, justifiedAtMs: nowMs }
                  : {}),
                note: note !== undefined ? note : entry.note,
                updatedByUid: actorUid,
                updatedByName: actorLabel,
              },
            },
          },
        };

        const activeRec = nextRecords[activeDate];
        if (activeRec && activeDate > dateISO) {
          const nextLogs = { ...(activeRec.justificationLogs || {}) };
          if (justified) {
            if (stu) {
              nextLogs[studentId] = {
                studentId,
                studentName: stu.name,
                classId: stu.classId,
                byName: actorLabel,
                atMs: nowMs,
                source: 'yesterday',
              };
            }
            if (activeRec.studentAbsences[studentId]?.carriedFromDate === dateISO) {
              const nextActiveAbsences = { ...activeRec.studentAbsences };
              delete nextActiveAbsences[studentId];
              nextRecords[activeDate] = {
                ...activeRec,
                studentAbsences: nextActiveAbsences,
                dismissedCarryOverIds: {
                  ...(activeRec.dismissedCarryOverIds || {}),
                  [studentId]: true,
                },
                justificationLogs: nextLogs,
                ...(localAudit ? { auditLogs: appendAuditEntries(activeRec.auditLogs, [localAudit]) } : {}),
              };
            } else {
              nextRecords[activeDate] = {
                ...activeRec,
                justificationLogs: nextLogs,
                ...(localAudit ? { auditLogs: appendAuditEntries(activeRec.auditLogs, [localAudit]) } : {}),
              };
            }
          } else {
            delete nextLogs[studentId];
            nextRecords[activeDate] = {
              ...activeRec,
              justificationLogs: nextLogs,
              ...(localAudit ? { auditLogs: appendAuditEntries(activeRec.auditLogs, [localAudit]) } : {}),
            };
          }
        }

        return syncAutoCarryOverForDate({ ...prev, dailyRecords: nextRecords }, activeDate);
      });

      if (stuSnap) {
        if (justified) {
          markStudentClearedLocal(activeDate, studentId);
          const nextShadow = { ...getLiveDayAbsencesSnap(activeDate) };
          if (nextShadow[studentId]?.carriedFromDate === dateISO) {
            delete nextShadow[studentId];
            setLiveDayAbsencesShadow(activeDate, nextShadow);
          }
        } else {
          markStudentUpdatedLocal(activeDate, studentId);
        }
        if (cloudReadyRef.current) {
          void trackStudentSync(
            dateISO,
            studentId,
            justifyStudentAbsencesOptionA({
              schoolId: SCHOOL_WORKSPACE_ID,
              dayId: dateISO,
              studentId,
              classId: stuSnap.classId,
              justified,
              actorName: actorLabel,
            }),
            stuSnap.classId
          ).then((syncedOk) => {
            if (!syncedOk) return;
            dispatchOptionAAuditLog({
              dayId: activeDate,
              studentId,
              studentName: stuSnap.name,
              classId: stuSnap.classId,
              action,
              details,
            });
          });
          if (justified) {
            void setDismissedCarryOverOptionA({
              schoolId: SCHOOL_WORKSPACE_ID,
              dayId: activeDate,
              studentId,
              classId: stuSnap.classId,
              dismissed: true,
            }).catch(() => {});
            void trackStudentSync(
              activeDate,
              studentId,
              syncStudentAllPeriodsOptionA({
                schoolId: SCHOOL_WORKSPACE_ID,
                dayId: activeDate,
                student: stuSnap,
                entry: undefined,
                actorName: actorLabel,
                isAdminOrFullStaff: canOverrideColleagueAbsenceRef.current,
              }),
              stuSnap.classId
            );
          }
        }
      }
    },
    [
      activeDate,
      getLiveDayAbsencesSnap,
      setLiveDayAbsencesShadow,
      makeLocalAuditEntry,
      markStudentClearedLocal,
      markStudentUpdatedLocal,
      notify,
      dispatchOptionAAuditLog,
      trackStudentSync,
    ]
  );

  const handleCarryForwardToToday = useCallback(
    (student: Student, hours: number) => {
      const prevSnap = stateRef.current;
      const recSnap = ensureRecord(prevSnap, activeDate);
      const actorLabel = currentActorLabelRef.current;
      const actorUid = cloudUserRef.current?.uid || 'local';
      const nowMs = Date.now();
      const entrySnap: StudentAbsenceEntry = {
        studentId: student.id,
        classId: student.classId,
        shift: 'full',
        hours,
        periods: buildShiftPeriods(student.classId, activeDate, 'full', prevSnap),
        justified: false,
        note: recSnap.studentAbsences[student.id]?.note || '',
        recordedByUid: actorUid,
        recordedByName: actorLabel,
        recordedAtMs: nowMs,
        updatedByUid: actorUid,
        updatedByName: actorLabel,
      };
      setState((prev) => {
        const isNew = !prev.dailyRecords[activeDate];
        const rec = ensureRecord(prev, activeDate);
        const nextDismissed = { ...(rec.dismissedCarryOverIds || {}) };
        delete nextDismissed[student.id];
        const updated: DailyRecord = {
          ...rec,
          classChecked: { ...rec.classChecked, [student.classId]: true },
          dismissedCarryOverIds: nextDismissed,
          studentAbsences: {
            ...rec.studentAbsences,
            [student.id]: entrySnap,
          },
        };
        return {
          ...prev,
          nextReportNumber: isNew
            ? Math.max(prev.nextReportNumber, rec.reportNumber + 1)
            : prev.nextReportNumber,
          dailyRecords: { ...prev.dailyRecords, [activeDate]: updated },
        };
      });
      setLiveDayAbsencesShadow(activeDate, {
        ...getLiveDayAbsencesSnap(activeDate),
        [student.id]: entrySnap,
      });
      markStudentUpdatedLocal(activeDate, student.id);
      if (cloudReadyRef.current) {
        void setDismissedCarryOverOptionA({
          schoolId: SCHOOL_WORKSPACE_ID,
          dayId: activeDate,
          studentId: student.id,
          classId: student.classId,
          dismissed: false,
        }).catch(() => {});
        void trackStudentSync(
          activeDate,
          student.id,
          syncStudentAllPeriodsOptionA({
            schoolId: SCHOOL_WORKSPACE_ID,
            dayId: activeDate,
            student,
            entry: entrySnap,
            actorName: actorLabel,
            isAdminOrFullStaff: canOverrideColleagueAbsenceRef.current,
          }),
          student.classId
        );
      }
    },
    [
      activeDate,
      ensureRecord,
      getLiveDayAbsencesSnap,
      setLiveDayAbsencesShadow,
      markStudentUpdatedLocal,
      trackStudentSync,
    ]
  );

  const handleCarryAllUnjustifiedToToday = useCallback(
    (list: Array<{ student: Student; hours: number }>) => {
      if (list.length === 0) return;
      const prevSnap = stateRef.current;
      const recSnap = ensureRecord(prevSnap, activeDate);
      const actorLabel = currentActorLabelRef.current;
      const actorUid = cloudUserRef.current?.uid || 'local';
      const nowMs = Date.now();
      const entriesToSync = list.map(({ student, hours }) => ({
        student,
        entry: {
          studentId: student.id,
          classId: student.classId,
          shift: 'full' as ShiftType,
          hours,
          periods: buildShiftPeriods(student.classId, activeDate, 'full', prevSnap),
          justified: false,
          note: recSnap.studentAbsences[student.id]?.note || '',
          recordedByUid: actorUid,
          recordedByName: actorLabel,
          recordedAtMs: nowMs,
          updatedByUid: actorUid,
          updatedByName: actorLabel,
        } satisfies StudentAbsenceEntry,
      }));
      const nextShadow = { ...getLiveDayAbsencesSnap(activeDate) };
      for (const { student, entry } of entriesToSync) {
        nextShadow[student.id] = entry;
      }
      setLiveDayAbsencesShadow(activeDate, nextShadow);

      setState((prev) => {
        const isNew = !prev.dailyRecords[activeDate];
        const rec = ensureRecord(prev, activeDate);
        const nextAbsences = { ...rec.studentAbsences };
        const nextChecked = { ...rec.classChecked };
        const nextDismissed = { ...(rec.dismissedCarryOverIds || {}) };
        for (const { student, entry } of entriesToSync) {
          nextChecked[student.classId] = true;
          delete nextDismissed[student.id];
          nextAbsences[student.id] = entry;
        }
        const updated: DailyRecord = {
          ...rec,
          classChecked: nextChecked,
          studentAbsences: nextAbsences,
          dismissedCarryOverIds: nextDismissed,
        };
        return {
          ...prev,
          nextReportNumber: isNew
            ? Math.max(prev.nextReportNumber, rec.reportNumber + 1)
            : prev.nextReportNumber,
          dailyRecords: { ...prev.dailyRecords, [activeDate]: updated },
        };
      });
      for (const { student, entry } of entriesToSync) {
        markStudentUpdatedLocal(activeDate, student.id);
        if (cloudReadyRef.current) {
          void setDismissedCarryOverOptionA({
            schoolId: SCHOOL_WORKSPACE_ID,
            dayId: activeDate,
            studentId: student.id,
            classId: student.classId,
            dismissed: false,
          }).catch(() => {});
          void trackStudentSync(
            activeDate,
            student.id,
            syncStudentAllPeriodsOptionA({
              schoolId: SCHOOL_WORKSPACE_ID,
              dayId: activeDate,
              student,
              entry,
              actorName: actorLabel,
              isAdminOrFullStaff: canOverrideColleagueAbsenceRef.current,
            }),
            student.classId
          );
        }
      }
    },
    [
      activeDate,
      ensureRecord,
      getLiveDayAbsencesSnap,
      setLiveDayAbsencesShadow,
      markStudentUpdatedLocal,
      trackStudentSync,
    ]
  );

  const handleToggleNoticeRegistered = useCallback(
    (noticeKey: string, stage: NoticeStage, registered: boolean) => {
      if (!canManageNoticesAndYesterdayRef.current) {
        notify('صلاحية متابعة الإشعارات مقيدة من طرف المالك 🔒', 'warning');
        return;
      }
      setState((prev) => {
        const currentMap = { ...(prev.issuedNotices || {}) };
        const entry = { ...(currentMap[noticeKey] || {}) };
        if (registered) {
          entry[stage] = activeDate;
        } else {
          delete entry[stage];
        }
        if (Object.keys(entry).length === 0) {
          delete currentMap[noticeKey];
        } else {
          currentMap[noticeKey] = entry;
        }
        return {
          ...prev,
          issuedNotices: currentMap,
        };
      });
      scheduleCloudConfigPush('roster');
    },
    [activeDate, notify, scheduleCloudConfigPush]
  );

  const handleRegisterDueNoticesBulk = useCallback(
    (items: Array<{ noticeKey: string; stage: NoticeStage }>) => {
      if (!canManageNoticesAndYesterdayRef.current) {
        notify('صلاحية متابعة الإشعارات مقيدة من طرف المالك 🔒', 'warning');
        return;
      }
      setState((prev) => {
        const currentMap = { ...(prev.issuedNotices || {}) };
        for (const { noticeKey, stage } of items) {
          currentMap[noticeKey] = {
            ...(currentMap[noticeKey] || {}),
            [stage]: activeDate,
          };
        }
        return {
          ...prev,
          issuedNotices: currentMap,
        };
      });
      scheduleCloudConfigPush('roster');
    },
    [activeDate, notify, scheduleCloudConfigPush]
  );

  const handleAddTeacherAbsence = useCallback(
    (entry: Omit<TeacherAbsenceEntry, 'id'>) => {
      if (!canManageStaffAbsencesRef.current) {
        notify('قفل الإدارة مفعّل: صلاحيتك مقتصرة على تسجيل التلاميذ فقط 🔒', 'warning');
        return;
      }
      const id = `ta_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      updateDailyRecord(activeDate, (rec) => ({
        ...rec,
        teacherAbsences: [...rec.teacherAbsences, { ...entry, id }],
      }));
      scheduleCloudStaffPush(activeDate);
    },
    [activeDate, updateDailyRecord, scheduleCloudStaffPush, notify]
  );

  const handleToggleTeacherInRoom = useCallback(
    (
      teacherId: string,
      teacherName: string,
      subject: string,
      periodIndex: number,
      absent?: boolean
    ) => {
      if (!canManageStaffAbsencesRef.current) {
        notify('قفل الإدارة مفعّل: صلاحيتك مقتصرة على تسجيل التلاميذ فقط 🔒', 'warning');
        return;
      }
      updateDailyRecord(activeDate, (rec) => {
        const existing = rec.teacherAbsences.find((t) => t.teacherId === teacherId);
        if (!existing) {
          if (absent === false) return rec;
          const periods = Array(8).fill(false);
          periods[periodIndex] = true;
          const id = `ta_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          return {
            ...rec,
            teacherAbsences: [
              ...rec.teacherAbsences,
              { id, teacherId, teacherName, subject, periods, note: '' },
            ],
          };
        }
        const nextPeriods = [...existing.periods];
        nextPeriods[periodIndex] = absent !== undefined ? absent : !nextPeriods[periodIndex];
        const anyPeriod = nextPeriods.some(Boolean);
        return {
          ...rec,
          teacherAbsences: anyPeriod
            ? rec.teacherAbsences.map((t) =>
                t.id === existing.id ? { ...t, periods: nextPeriods } : t
              )
            : rec.teacherAbsences.filter((t) => t.id !== existing.id),
        };
      });
      scheduleCloudStaffPush(activeDate);
    },
    [activeDate, updateDailyRecord, scheduleCloudStaffPush, notify]
  );

  const handleUpdateTeacherAbsence = useCallback(
    (id: string, patch: Partial<TeacherAbsenceEntry>) => {
      if (!canManageStaffAbsencesRef.current) {
        notify('قفل الإدارة مفعّل: صلاحيتك مقتصرة على تسجيل التلاميذ فقط 🔒', 'warning');
        return;
      }
      updateDailyRecord(activeDate, (rec) => ({
        ...rec,
        teacherAbsences: rec.teacherAbsences.map((t) => (t.id === id ? { ...t, ...patch } : t)),
      }));
      scheduleCloudStaffPush(activeDate);
    },
    [activeDate, updateDailyRecord, scheduleCloudStaffPush, notify]
  );

  const handleRemoveTeacherAbsence = useCallback(
    (id: string) => {
      if (!canManageStaffAbsencesRef.current) {
        notify('قفل الإدارة مفعّل: صلاحيتك مقتصرة على تسجيل التلاميذ فقط 🔒', 'warning');
        return;
      }
      updateDailyRecord(activeDate, (rec) => ({
        ...rec,
        teacherAbsences: rec.teacherAbsences.filter((t) => t.id !== id),
      }));
      scheduleCloudStaffPush(activeDate);
    },
    [activeDate, updateDailyRecord, scheduleCloudStaffPush, notify]
  );

  const handleAddSupervisorAbsence = useCallback(
    (entry: Omit<SupervisorAbsenceEntry, 'id'>) => {
      if (!canManageStaffAbsencesRef.current) {
        notify('قفل الإدارة مفعّل: صلاحيتك مقتصرة على تسجيل التلاميذ فقط 🔒', 'warning');
        return;
      }
      const id = `sa_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      updateDailyRecord(activeDate, (rec) => ({
        ...rec,
        supervisorAbsences: [...rec.supervisorAbsences, { ...entry, id }],
      }));
      scheduleCloudStaffPush(activeDate);
    },
    [activeDate, updateDailyRecord, scheduleCloudStaffPush, notify]
  );

  const handleUpdateSupervisorAbsence = useCallback(
    (id: string, patch: Partial<SupervisorAbsenceEntry>) => {
      if (!canManageStaffAbsencesRef.current) {
        notify('قفل الإدارة مفعّل: صلاحيتك مقتصرة على تسجيل التلاميذ فقط 🔒', 'warning');
        return;
      }
      updateDailyRecord(activeDate, (rec) => ({
        ...rec,
        supervisorAbsences: rec.supervisorAbsences.map((s) =>
          s.id === id ? { ...s, ...patch } : s
        ),
      }));
      scheduleCloudStaffPush(activeDate);
    },
    [activeDate, updateDailyRecord, scheduleCloudStaffPush, notify]
  );

  const handleRemoveSupervisorAbsence = useCallback(
    (id: string) => {
      if (!canManageStaffAbsencesRef.current) {
        notify('قفل الإدارة مفعّل: صلاحيتك مقتصرة على تسجيل التلاميذ فقط 🔒', 'warning');
        return;
      }
      updateDailyRecord(activeDate, (rec) => ({
        ...rec,
        supervisorAbsences: rec.supervisorAbsences.filter((s) => s.id !== id),
      }));
      scheduleCloudStaffPush(activeDate);
    },
    [activeDate, updateDailyRecord, scheduleCloudStaffPush, notify]
  );

  const handleUpdateSupervisorsList = useCallback(
    (names: string[]) => {
      if (!canManageRoomsAndSchedulesRef.current) {
        notify('تعديل قائمة المشرفين مقتصر على المخوّلين بتعديل الجداول فقط 🔒', 'warning');
        return;
      }
      setState((prev) => {
        const preservedInactive = (prev.supervisors || []).filter(
          (s) => s.archived || s.suspended
        );
        const activeUpdated = names.map((name, idx) => ({
          id:
            prev.supervisors.find((s) => s.name.trim() === name.trim())?.id ||
            prev.supervisors[idx]?.id ||
            `sup_${Date.now().toString(36)}_${idx + 1}`,
          name,
        }));
        const activeIds = new Set(activeUpdated.map((s) => s.id));
        return {
          ...prev,
          supervisors: [
            ...activeUpdated,
            ...preservedInactive.filter((s) => !activeIds.has(s.id)),
          ],
        };
      });
      scheduleCloudConfigPush('schedule');
      recordManagementAuditLog({
        action: 'admin_teacher',
        entityId: 'supervisors_bulk',
        entityName: 'قائمة المشرفين التربويين',
        details: `تحديث قائمة المشرفين (${names.length} مشرفًا)`,
      });
    },
    [notify, scheduleCloudConfigPush, recordManagementAuditLog]
  );

  const handleAddSupervisor = useCallback(
    (name: string) => {
      if (!canManageRoomsAndSchedulesRef.current) {
        notify('إضافة المشرفين مقتصرة على المخوّلين فقط 🔒', 'warning');
        return;
      }
      const clean = name.trim();
      if (clean.length < 2) return;
      const next = addSupervisorInState(stateRef.current, clean);
      stateRef.current = next;
      setState(next);
      scheduleCloudConfigPush('schedule');
      recordManagementAuditLog({
        action: 'admin_teacher',
        entityId: `sup_${Date.now().toString(36)}`,
        entityName: clean,
        details: 'إضافة مشرف تربوي جديد',
      });
      notify(`تمت إضافة المشرف «${clean}» بنجاح ✓`, 'success');
    },
    [notify, scheduleCloudConfigPush, recordManagementAuditLog]
  );

  const handleRemoveSupervisor = useCallback(
    (supervisorId: string, supervisorName: string) => {
      if (!canManageRoomsAndSchedulesRef.current) {
        notify('أرشفة المشرفين مقتصرة على المخوّلين فقط 🔒', 'warning');
        return;
      }
      const next = removeSupervisorInState(stateRef.current, supervisorId);
      stateRef.current = next;
      setState(next);
      scheduleCloudConfigPush('schedule');
      recordManagementAuditLog({
        action: 'admin_teacher',
        entityId: supervisorId,
        entityName: supervisorName,
        details: 'أرشفة مشرف تربوي (مع بقاء سجلاته السابقة)',
      });
      notify(`تمت أرشفة المشرف «${supervisorName}» ✓`, 'info');
    },
    [notify, scheduleCloudConfigPush, recordManagementAuditLog]
  );

  const handleEditSupervisor = useCallback(
    (supervisorId: string, name: string) => {
      if (!canManageRoomsAndSchedulesRef.current) {
        notify('تعديل المشرفين مقتصر على المخوّلين فقط 🔒', 'warning');
        return;
      }
      const clean = name.trim().slice(0, 80);
      if (clean.length < 2) {
        notify('يجب أن يتكون اسم المشرف من حرفين على الأقل.', 'warning');
        return;
      }
      const prevSup = stateRef.current.supervisors.find((s) => s.id === supervisorId);
      const next = editSupervisorInState(stateRef.current, supervisorId, clean);
      stateRef.current = next;
      setState(next);
      scheduleCloudConfigPush('schedule');

      if (prevSup && normalizeStaffLoginName(prevSup.name) !== normalizeStaffLoginName(clean)) {
        const oldNorm = normalizeStaffLoginName(prevSup.name);
        const matchingMembers = teamMembersRef.current.filter(
          (m) => m.role !== 'admin' && normalizeStaffLoginName(m.displayLabel) === oldNorm
        );
        for (const mem of matchingMembers) {
          void updateMemberAccess({
            schoolId: SCHOOL_WORKSPACE_ID,
            memberUid: mem.uid,
            status: mem.status,
            role: mem.role,
            displayLabel: clean,
            ...(mem.permissions ? { permissions: mem.permissions } : {}),
            ...(mem.assignedClasses !== undefined ? { assignedClasses: mem.assignedClasses } : {}),
          }).catch(() => {});
        }
      }

      recordManagementAuditLog({
        action: 'admin_teacher',
        entityId: supervisorId,
        entityName: clean,
        details: prevSup ? `تعديل اسم المشرف من «${prevSup.name}» إلى «${clean}»` : 'تعديل اسم مشرف',
      });
      notify(`تم تحديث اسم المشرف إلى «${clean}» ✓`, 'success');
    },
    [notify, scheduleCloudConfigPush, recordManagementAuditLog]
  );

  const handleSetSupervisorStatus = useCallback(
    (supervisorId: string, patch: { suspended?: boolean; archived?: boolean }) => {
      if (!canManageRoomsAndSchedulesRef.current) {
        notify('تغيير حالة المشرفين مقتصر على المخوّلين فقط 🔒', 'warning');
        return;
      }
      const target = stateRef.current.supervisors.find((s) => s.id === supervisorId);
      setState((prev) => setSupervisorStatusInState(prev, supervisorId, patch));
      scheduleCloudConfigPush('schedule');
      const statusText =
        patch.archived === true
          ? 'أرشفة مشرف تربوي'
          : patch.archived === false
            ? 'استرجاع مشرف من الأرشيف'
            : patch.suspended
              ? 'إيقاف مؤقت لمشرف تربوي'
              : 'إعادة تفعيل مشرف تربوي';
      recordManagementAuditLog({
        action: 'admin_teacher',
        entityId: supervisorId,
        entityName: target?.name || supervisorId,
        details: statusText,
      });
      notify(`${statusText} ✓`, 'info');
    },
    [notify, scheduleCloudConfigPush, recordManagementAuditLog]
  );

  const handleUpdateReportFields = useCallback(
    (
      patch: Partial<
        Pick<
          DailyRecord,
          | 'actionsTaken'
          | 'studentAbsenceNotes'
          | 'advisorNotes'
          | 'vicePrincipalNotes'
          | 'principalNotes'
          | 'hourlyVolumePerStudent'
        >
      >
    ) => {
      if (!canManageStaffAbsencesRef.current) {
        notify('تعديل الملاحظات والتقرير الإداري مقيد من طرف المالك 🔒', 'warning');
        return;
      }
      updateDailyRecord(activeDate, (rec) => ({ ...rec, ...patch }));
      scheduleCloudStaffPush(activeDate);
    },
    [activeDate, notify, updateDailyRecord, scheduleCloudStaffPush]
  );

  const handleToggleResidence = useCallback(
    (studentId: string) => {
      if (!canManageStudentsAndRosterRef.current) {
        notify('صلاحية تعديل قوائم التلاميذ مقيدة من طرف المالك 🔒', 'warning');
        return;
      }
      const target = stateRef.current.students.find((s) => s.id === studentId);
      setState((prev) => ({
        ...prev,
        students: prev.students.map((s) =>
          s.id === studentId ? { ...s, residence: s.residence === 'خ' ? 'ن' : 'خ' } : s
        ),
      }));
      scheduleCloudConfigPush('roster');
      if (target) {
        recordManagementAuditLog({
          action: 'admin_student',
          entityId: target.id,
          entityName: target.name,
          classId: target.classId,
          details: `تبديل صفة التلميذ إلى ${target.residence === 'خ' ? 'نصف داخلي (ن)' : 'خارجي (خ)'}`,
        });
      }
    },
    [notify, scheduleCloudConfigPush, recordManagementAuditLog]
  );

  const handleAddStudent = useCallback(
    (name: string, classId: string, residence: ResidenceType) => {
      if (!canManageStudentsAndRosterRef.current) {
        notify('صلاحية إضافة التلاميذ مقيدة من طرف المالك 🔒', 'warning');
        return;
      }
      const id = `stu_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      setState((prev) => ({
        ...prev,
        students: [...prev.students, { id, name, classId, residence }],
      }));
      scheduleCloudConfigPush('roster');
      recordManagementAuditLog({
        action: 'admin_student',
        entityId: id,
        entityName: name,
        classId,
        details: `إضافة تلميذ جديد (${residence === 'ن' ? 'نصف داخلي' : 'خارجي'})`,
      });
    },
    [notify, scheduleCloudConfigPush, recordManagementAuditLog]
  );

  const handleEditStudentName = useCallback(
    (studentId: string, newName: string) => {
      if (!canManageStudentsAndRosterRef.current) {
        notify('صلاحية تعديل أسماء التلاميذ مقيدة من طرف المالك 🔒', 'warning');
        return;
      }
      const clean = newName.trim();
      if (clean.length < 2) {
        notify('أدخل اسم التلميذ الكامل (حرفين على الأقل).', 'warning');
        return;
      }
      const target = stateRef.current.students.find((s) => s.id === studentId);
      if (!target || target.name === clean) return;
      setState((prev) => editStudentNameInState(prev, studentId, clean));
      scheduleCloudConfigPush('roster');
      recordManagementAuditLog({
        action: 'admin_student',
        entityId: studentId,
        entityName: clean,
        classId: target.classId,
        details: `تعديل اسم التلميذ من «${target.name}» إلى «${clean}»`,
      });
      notify(`تم تعديل اسم التلميذ إلى «${clean}» ✓`, 'success');
    },
    [notify, scheduleCloudConfigPush, recordManagementAuditLog]
  );

  const handleTransferStudentClass = useCallback(
    (studentId: string, newClassId: string) => {
      if (!canManageStudentsAndRosterRef.current) {
        notify('صلاحية تحويل التلاميذ مقيدة من طرف المالك 🔒', 'warning');
        return;
      }
      const prevSnap = stateRef.current;
      const target = prevSnap.students.find((s) => s.id === studentId);
      if (!target || target.classId === newClassId) return;
      const prevAbsence = prevSnap.dailyRecords[activeDate]?.studentAbsences[studentId];

      setState((prev) => {
        const curTarget = prev.students.find((s) => s.id === studentId);
        if (!curTarget || curTarget.classId === newClassId) return prev;
        const nextRecords = { ...prev.dailyRecords };
        const rec = nextRecords[activeDate];
        if (rec?.studentAbsences[studentId]) {
          nextRecords[activeDate] = {
            ...rec,
            studentAbsences: {
              ...rec.studentAbsences,
              [studentId]: {
                ...rec.studentAbsences[studentId],
                classId: newClassId,
              },
            },
          };
        }
        return {
          ...prev,
          students: prev.students.map((s) =>
            s.id === studentId ? { ...s, classId: newClassId } : s
          ),
          dailyRecords: nextRecords,
        };
      });
      scheduleCloudConfigPush('roster');
      recordManagementAuditLog({
        action: 'admin_student',
        entityId: target.id,
        entityName: target.name,
        classId: newClassId,
        details: `نقل التلميذ من قسم ${target.classId} إلى قسم ${newClassId}`,
      });
      markStudentClearedLocal(activeDate, studentId);
      if (cloudReadyRef.current && prevAbsence) {
        const actorLabel = currentActorLabelRef.current;
        trackStudentSync(
          activeDate,
          studentId,
          syncStudentAllPeriodsOptionA({
            schoolId: SCHOOL_WORKSPACE_ID,
            dayId: activeDate,
            student: target,
            entry: undefined,
            actorName: actorLabel,
            isAdminOrFullStaff: canOverrideColleagueAbsenceRef.current,
          })
        );
        trackStudentSync(
          activeDate,
          studentId,
          syncStudentAllPeriodsOptionA({
            schoolId: SCHOOL_WORKSPACE_ID,
            dayId: activeDate,
            student: { ...target, classId: newClassId },
            entry: { ...prevAbsence, classId: newClassId },
            actorName: actorLabel,
            isAdminOrFullStaff: canOverrideColleagueAbsenceRef.current,
          })
        );
      }
    },
    [
      activeDate,
      notify,
      scheduleCloudConfigPush,
      recordManagementAuditLog,
      markStudentClearedLocal,
      trackStudentSync,
    ]
  );

  const handleArchiveStudent = useCallback(
    (studentId: string, reason: 'removal' | 'transfer_out') => {
      if (!canManageStudentsAndRosterRef.current && !canManageNoticesAndYesterdayRef.current) {
        notify('صلاحية شطب التلاميذ مقيدة من طرف المالك 🔒', 'warning');
        return;
      }
      const prevSnap = stateRef.current;
      const target = prevSnap.students.find((s) => s.id === studentId);
      if (!target) return;
      const hadAbsenceToday = !!prevSnap.dailyRecords[activeDate]?.studentAbsences[studentId];

      setState((prev) => {
        const curTarget = prev.students.find((s) => s.id === studentId);
        if (!curTarget) return prev;
        const nextRecords = { ...prev.dailyRecords };
        const rec = nextRecords[activeDate];
        if (rec) {
          const nextAbsences = { ...rec.studentAbsences };
          delete nextAbsences[studentId];
          nextRecords[activeDate] = {
            ...rec,
            studentAbsences: nextAbsences,
            dismissedCarryOverIds: {
              ...(rec.dismissedCarryOverIds || {}),
              [studentId]: true,
            },
          };
        }
        return {
          ...prev,
          students: prev.students.filter((s) => s.id !== studentId),
          archivedStudents: {
            ...(prev.archivedStudents || {}),
            [studentId]: {
              id: curTarget.id,
              name: curTarget.name,
              classId: curTarget.classId,
              residence: curTarget.residence,
              reason,
              date: activeDate,
            },
          },
          dailyRecords: nextRecords,
        };
      });
      scheduleCloudConfigPush('roster');
      recordManagementAuditLog({
        action: 'admin_student',
        entityId: target.id,
        entityName: target.name,
        classId: target.classId,
        details:
          reason === 'transfer_out'
            ? 'شطب تلميذ مع الأرشفة (انتقال لمؤسسة أخرى) — السجلات السابقة محفوظة'
            : 'شطب تلميذ مع الأرشفة (انقطاع / ترك) — السجلات السابقة محفوظة',
      });
      markStudentClearedLocal(activeDate, studentId);
      if (cloudReadyRef.current && hadAbsenceToday) {
        void setDismissedCarryOverOptionA({
          schoolId: SCHOOL_WORKSPACE_ID,
          dayId: activeDate,
          studentId,
          classId: target.classId,
          dismissed: true,
        }).catch(() => {});
        trackStudentSync(
          activeDate,
          studentId,
          syncStudentAllPeriodsOptionA({
            schoolId: SCHOOL_WORKSPACE_ID,
            dayId: activeDate,
            student: target,
            entry: undefined,
            actorName: currentActorLabelRef.current,
            isAdminOrFullStaff: canOverrideColleagueAbsenceRef.current,
          })
        );
      }
    },
    [
      activeDate,
      notify,
      scheduleCloudConfigPush,
      recordManagementAuditLog,
      markStudentClearedLocal,
      trackStudentSync,
    ]
  );

  const handleRestoreArchivedStudent = useCallback(
    (studentId: string) => {
      if (!canManageStudentsAndRosterRef.current) {
        notify('صلاحية استرجاع التلاميذ مقيدة من طرف المالك 🔒', 'warning');
        return;
      }
      const archived = stateRef.current.archivedStudents?.[studentId];
      setState((prev) => {
        const ar = prev.archivedStudents?.[studentId];
        if (!ar) return prev;
        const nextArchived = { ...(prev.archivedStudents || {}) };
        delete nextArchived[studentId];
        const exists = prev.students.some((s) => s.id === studentId);
        const nextStudents = exists
          ? prev.students
          : [
              ...prev.students,
              {
                id: ar.id,
                name: ar.name,
                classId: ar.classId,
                residence: ar.residence,
              },
            ];
        return {
          ...prev,
          students: nextStudents,
          archivedStudents: nextArchived,
        };
      });
      scheduleCloudConfigPush('roster');
      if (archived) {
        recordManagementAuditLog({
          action: 'admin_student',
          entityId: archived.id,
          entityName: archived.name,
          classId: archived.classId,
          details: 'استرجاع تلميذ من الأرشيف إلى القائمة النشطة',
        });
      }
    },
    [notify, scheduleCloudConfigPush, recordManagementAuditLog]
  );

  const handleReplaceStudentsFromDocx = useCallback(
    (list: ImportedDocxStudent[]) => {
      if (!canManageStudentsAndRosterRef.current) {
        notify('صلاحية استيراد قوائم التلاميذ مقيدة من طرف المالك 🔒', 'warning');
        return;
      }
      setState((prev) => {
        const residenceMap = new Map<string, ResidenceType>();
        for (const st of prev.students) {
          residenceMap.set(`${st.classId}::${st.name.trim()}`, st.residence);
        }
        return {
          ...prev,
          students: list.map((item, idx) => ({
            id: `stu_doc_${idx + 1}`,
            name: item.name,
            classId: item.classId,
            residence: residenceMap.get(`${item.classId}::${item.name.trim()}`) || 'خ',
          })),
        };
      });
      scheduleCloudConfigPush('roster');
      recordManagementAuditLog({
        action: 'admin_student',
        entityId: 'docx_import',
        entityName: 'استيراد Word للتلاميذ',
        details: `استيراد وتحديث قوائم التلاميذ (${list.length} تلميذًا)`,
      });
    },
    [notify, scheduleCloudConfigPush, recordManagementAuditLog]
  );

  const handleExportBackupJson = useCallback(async () => {
    const arabicTxt = serializeArabicBackupTxt(state, activeDate);
    const fileName = `نسخة-احتياطية-الغيابات-${activeDate}.txt`;
    const file = new File([arabicTxt], fileName, { type: 'text/plain;charset=utf-8' });

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      const canShareFiles =
        typeof navigator.canShare === 'function' ? navigator.canShare({ files: [file] }) : true;
      if (canShareFiles) {
        try {
          await navigator.share({
            files: [file],
            title: `نسخة احتياطية مسيّر الغيابات ${activeDate}`,
            text: `ملف النسخة الاحتياطية بالعربية ليوم ${formatArabicFullDateTitle(activeDate)}`,
          });
          notify('تم إرسال ملف النسخة الاحتياطية (.txt) بنجاح ✓', 'success');
          return;
        } catch (err) {
          if ((err as Error)?.name === 'AbortError') return;
        }
      }
    }

    if (isNativeAndroidWebView()) {
      try {
        await navigator.clipboard?.writeText(arabicTxt);
      } catch {
        // ignore clipboard failure
      }
      if (
        shareTextViaNativeBridgeIfAvailable(
          arabicTxt,
          `نسخة احتياطية مسيّر الغيابات ${activeDate}`
        )
      ) {
        notify('تم تجهيز النسخة الاحتياطية العربية وفتح المشاركة ✓', 'success');
        return;
      }
    }

    const blob = new Blob([arabicTxt], {
      type: 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    notify(`تم حفظ ملف النسخة الاحتياطية (${fileName}) ✓`, 'success');
  }, [state, activeDate, notify]);

  const handleShareOrCopyBackupJson = useCallback(async () => {
    const arabicTxt = serializeArabicBackupTxt(state, activeDate);
    const fileName = `نسخة-احتياطية-الغيابات-${activeDate}.txt`;
    try {
      await navigator.clipboard?.writeText(arabicTxt);
    } catch {
      // Clipboard write may require user gesture on some WebViews
    }

    if (
      shareTextViaNativeBridgeIfAvailable(
        arabicTxt,
        `نسخة احتياطية مسيّر الغيابات ${activeDate}`
      )
    ) {
      notify('تم نسخ النسخة العربية الواضحة وفتح المشاركة ✓', 'success');
      return;
    }

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      const file = new File([arabicTxt], fileName, { type: 'text/plain;charset=utf-8' });
      const canShareFiles =
        typeof navigator.canShare === 'function' ? navigator.canShare({ files: [file] }) : true;
      if (canShareFiles) {
        try {
          await navigator.share({
            files: [file],
            title: `نسخة احتياطية مسيّر الغيابات ${activeDate}`,
            text: `ملف النسخة الاحتياطية بالعربية (${activeDate})`,
          });
          notify('تمت مشاركة ملف النسخة الاحتياطية (.txt) ✓', 'success');
          return;
        } catch (err) {
          if ((err as Error)?.name === 'AbortError') return;
        }
      }
    }

    try {
      await navigator.clipboard.writeText(arabicTxt);
      notify('تم نسخ نص النسخة الاحتياطية بالعربية الواضحة ✓', 'success');
    } catch {
      handleExportBackupJson();
    }
  }, [state, activeDate, notify, handleExportBackupJson]);

  const applyParsedBackupOutcome = useCallback(
    (rawText: string): { ok: boolean; error?: string } => {
      if (!canManageRoomsAndSchedulesRef.current && !canManageStudentsAndRosterRef.current) {
        const errMsg = 'استعادة النسخة أو تعديل الجداول مقيد من طرف المالك 🔒';
        notify(errMsg, 'warning');
        return { ok: false, error: errMsg };
      }
      const outcome = parseSmartBackupOrTimetableText(rawText, state, activeDate);
      if (!outcome.ok) {
        notify(outcome.error, 'warning');
        return { ok: false, error: outcome.error };
      }
      setState(outcome.nextState);
      if (canManageRoomsAndSchedulesRef.current) scheduleCloudConfigPush('schedule');
      if (canManageStudentsAndRosterRef.current) scheduleCloudConfigPush('roster');
      notify(outcome.message, 'success');
      return { ok: true };
    },
    [state, activeDate, notify, scheduleCloudConfigPush]
  );

  const handleImportBackupJson = useCallback(
    async (file: File) => {
      try {
        const text = await readTextFileSmart(file);
        applyParsedBackupOutcome(text);
      } catch (err) {
        if (err instanceof Error && err.message === 'DOCX_OR_ZIP') {
          notify('هذا الملف بصيغة Word (.docx) وليس JSON — استخدم زر استيراد قوائم Word.', 'warning');
        } else {
          notify('تعذر قراءة ملف النسخة الاحتياطية.', 'warning');
        }
      }
    },
    [applyParsedBackupOutcome, notify]
  );

  const handleImportBackupText = useCallback(
    (rawText: string): { ok: boolean; error?: string } => applyParsedBackupOutcome(rawText),
    [applyParsedBackupOutcome]
  );

  const handleOpenSmartSchedule = useCallback(
    (initialTab: SmartScheduleTabId = 'teachers', classId?: string) => {
      if (!canManageRoomsAndSchedulesRef.current) {
        notify('تعديل القاعات والجداول مقتصر على المالك فقط 🔒', 'warning');
        return;
      }
      setSmartScheduleTab(initialTab);
      setSmartScheduleClassId(classId);
      setSmartScheduleOpen(true);
    },
    [notify]
  );

  const handleSaveQuickSlot = useCallback(
    (input: QuickSlotEditInput) => {
      if (!canManageRoomsAndSchedulesRef.current) {
        notify('تعديل الحصص والقاعات مقتصر على المخوّلين فقط 🔒', 'warning');
        return;
      }
      const nextState = updateQuickSlotInState(stateRef.current, input);
      stateRef.current = nextState;
      setState(nextState);
      scheduleCloudConfigPush('schedule');
      recordManagementAuditLog({
        action: 'admin_schedule',
        entityId: `slot_${input.classId}_${input.dayIndex}_${input.periodIndex}`,
        entityName: input.clearSlot ? 'إفراغ حصة' : `تعديل حصة (${input.subject})`,
        classId: input.classId,
        periodIndex: input.periodIndex,
        details: input.clearSlot
          ? `إفراغ الحصة ح${input.periodIndex + 1} لقسم ${input.classId}`
          : `تحديث المادة «${input.subject}» والقاعة «${input.room || 'غير محددة'}» لقسم ${input.classId}`,
      });
      notify(
        input.clearSlot
          ? `تم إفراغ الحصة في قسم ${input.classId} ✓ (سيصل التحديث لباقي الهواتف)`
          : input.applyTeacherWholeWeek && input.teacherId
            ? `تم تحديث الحصة وإسناد ${input.classId} لكامل الأسبوع ✓ (سيصل التحديث لباقي الهواتف)`
            : `تم تحديث بيانات وقاعة ${input.classId} ✓ (سيصل التحديث لباقي الهواتف)`,
        'success'
      );
    },
    [notify, scheduleCloudConfigPush, recordManagementAuditLog]
  );

  const handleSwapScheduleSlots = useCallback(
    (
      classId: string,
      slotA: { dayIndex: number; periodIndex: number },
      slotB: { dayIndex: number; periodIndex: number }
    ) => {
      if (!canManageRoomsAndSchedulesRef.current) {
        notify('تبديل الحصص مقتصر على المخوّلين فقط 🔒', 'warning');
        return;
      }
      setState((prev) => swapScheduleSlotsInState(prev, classId, slotA, slotB));
      scheduleCloudConfigPush('schedule');
      recordManagementAuditLog({
        action: 'admin_schedule',
        entityId: `swap_${classId}`,
        entityName: `تبديل حصتين لقسم ${classId}`,
        classId,
        periodIndex: slotA.periodIndex,
        details: `تبديل ح${slotA.periodIndex + 1} (يوم ${slotA.dayIndex + 1}) مع ح${slotB.periodIndex + 1} (يوم ${slotB.dayIndex + 1})`,
      });
      notify(`تم تبديل الحصتين في جدول قسم ${classId} ✓`, 'success');
    },
    [notify, scheduleCloudConfigPush, recordManagementAuditLog]
  );

  const handleSwapOrReplaceTeachers = useCallback(
    (
      fromTeacherId: string,
      toTeacherId: string,
      mode: TeacherSwapMode,
      assignmentKeysToMove?: string[]
    ) => {
      if (!canManageRoomsAndSchedulesRef.current) {
        notify('تبديل الأساتذة مقتصر على المخوّلين فقط 🔒', 'warning');
        return;
      }
      const teachersList = resolveTeachers(state);
      const fromName = teachersList.find((t) => t.id === fromTeacherId)?.name || '';
      const toName = teachersList.find((t) => t.id === toTeacherId)?.name || '';
      const { nextState, affectedAssignments } = swapOrReplaceTeachersInState(
        state,
        fromTeacherId,
        toTeacherId,
        mode,
        assignmentKeysToMove
      );
      if (affectedAssignments === 0) {
        notify('لم يتم العثور على أقسام متأثرة بهذا التغيير.', 'warning');
        return;
      }
      setState(nextState);
      scheduleCloudConfigPush('schedule');
      recordManagementAuditLog({
        action: 'admin_schedule',
        entityId: `${fromTeacherId}_${toTeacherId}`,
        entityName: `${fromName} ⇄ ${toName}`,
        details:
          mode === 'swap'
            ? `تبادل الإسناد الأسبوعي (${affectedAssignments} إسناد)`
            : `نقل/إحلال الإسناد إلى ${toName} مكان ${fromName} (${affectedAssignments} إسناد)`,
      });
      notify(
        mode === 'swap'
          ? `تم تبادل الإسناد بين ${fromName} و${toName} لكامل الأسبوع (${affectedAssignments} إسناد) ✓`
          : `تم تحديث إسناد ${toName} مكان ${fromName} لكامل الأسبوع (${affectedAssignments} إسناد) ✓`,
        'success'
      );
    },
    [state, notify, scheduleCloudConfigPush, recordManagementAuditLog]
  );

  const handleResetScheduleCustomizations = useCallback(() => {
    if (!canManageRoomsAndSchedulesRef.current) {
      notify('استعادة الجدول مقتصرة على المخوّلين فقط 🔒', 'warning');
      return;
    }
    setState((prev) => resetScheduleCustomizationsInState(prev));
    scheduleCloudConfigPush('schedule');
    recordManagementAuditLog({
      action: 'admin_schedule',
      entityId: 'reset_schedule',
      entityName: 'استعادة الجدول الافتراضي',
      details: 'إرجاع الإسناد والجدول إلى الحالة الافتراضية',
    });
    notify('تمت استعادة الجدول والإسناد الافتراضي الأصلي ✓', 'info');
  }, [notify, scheduleCloudConfigPush, recordManagementAuditLog]);

  const handleAddOfficialTeacher = useCallback(
    (name: string, subject: string, assignedClassIds?: string[]) => {
      if (!canManageRoomsAndSchedulesRef.current) {
        notify('إضافة الأساتذة للقائمة الرسمية مقتصر على المخوّلين فقط 🔒', 'warning');
        return;
      }
      setState((prev) => {
        let next = addOfficialTeacherInState(prev, name, subject);
        if (assignedClassIds && assignedClassIds.length > 0) {
          const added = resolveTeachers(next, true).find(
            (t) =>
              normalizeStaffIdentityName(t.name) === normalizeStaffIdentityName(name)
          );
          if (added) {
            next = editOfficialTeacherInState(
              next,
              added.id,
              added.name,
              added.subject,
              assignedClassIds
            );
          }
        }
        return next;
      });
      scheduleCloudConfigPush('schedule');
      recordManagementAuditLog({
        action: 'admin_teacher',
        entityId: `tch_${Date.now().toString(36)}`,
        entityName: name,
        details: `إضافة أستاذ جديد (${subject})${
          assignedClassIds && assignedClassIds.length > 0
            ? ` · الأقسام: ${assignedClassIds.join('، ')}`
            : ''
        }`,
      });
      notify(`تمت إضافة «${name}» إلى قائمة الأساتذة ✓`, 'success');
    },
    [notify, scheduleCloudConfigPush, recordManagementAuditLog]
  );

  const handleEditTeacher = useCallback(
    (teacherId: string, name: string, subject: string, assignedClassIds: string[]) => {
      if (!canManageRoomsAndSchedulesRef.current) {
        notify('تعديل بيانات الأساتذة مقتصر على المخوّلين فقط 🔒', 'warning');
        return;
      }
      const cleanName = name.trim();
      const cleanSubject = subject.trim() || 'مادة عامة';
      if (cleanName.length < 2) {
        notify('أدخل اسم الأستاذ الكامل (حرفين على الأقل).', 'warning');
        return;
      }
      setState((prev) =>
        editOfficialTeacherInState(prev, teacherId, cleanName, cleanSubject, assignedClassIds)
      );
      scheduleCloudConfigPush('schedule');
      recordManagementAuditLog({
        action: 'admin_teacher',
        entityId: teacherId,
        entityName: cleanName,
        details: `تعديل بيانات الأستاذ: المادة «${cleanSubject}» · الأقسام (${assignedClassIds.join('، ') || 'بدون أقسام'})`,
      });
      notify(`تم حفظ تعديلات الأستاذ «${cleanName}» ✓`, 'success');
    },
    [notify, scheduleCloudConfigPush, recordManagementAuditLog]
  );

  const handleSetTeacherStatus = useCallback(
    (teacherId: string, patch: { suspended?: boolean; archived?: boolean }) => {
      if (!canManageRoomsAndSchedulesRef.current) {
        notify('تغيير حالة الأساتذة مقتصر على المخوّلين فقط 🔒', 'warning');
        return;
      }
      const target = resolveTeachers(stateRef.current, true).find((t) => t.id === teacherId);
      setState((prev) => setOfficialTeacherStatusInState(prev, teacherId, patch));
      scheduleCloudConfigPush('schedule');
      const statusText =
        patch.archived === true
          ? 'أرشفة أستاذ (مع بقاء تقاريره السابقة)'
          : patch.archived === false
            ? 'استرجاع أستاذ من الأرشيف'
            : patch.suspended
              ? 'إيقاف مؤقت لأستاذ'
              : 'إعادة تفعيل أستاذ';
      recordManagementAuditLog({
        action: 'admin_teacher',
        entityId: teacherId,
        entityName: target?.name || teacherId,
        details: statusText,
      });
      notify(`${statusText} ✓`, 'info');
    },
    [notify, scheduleCloudConfigPush, recordManagementAuditLog]
  );

  const handleRemoveOfficialTeacher = useCallback(
    (teacherId: string, teacherName: string) => {
      if (!canManageRoomsAndSchedulesRef.current) {
        notify('أرشفة الأساتذة من القائمة الرسمية مقتصرة على المخوّلين فقط 🔒', 'warning');
        return;
      }
      setState((prev) => removeOfficialTeacherInState(prev, teacherId));
      scheduleCloudConfigPush('schedule');
      recordManagementAuditLog({
        action: 'admin_teacher',
        entityId: teacherId,
        entityName: teacherName,
        details: 'أرشفة أستاذ مع الإبقاء على تقاريره السابقة',
      });
      notify(`تمت أرشفة «${teacherName}» من قائمة الأساتذة النشطين ✓`, 'info');
    },
    [notify, scheduleCloudConfigPush, recordManagementAuditLog]
  );

  const handleImportTeachersBulk = useCallback(
    (rows: Array<{ name: string; subject: string }>, mode: 'merge' | 'replace') => {
      if (!canManageRoomsAndSchedulesRef.current) {
        notify('استيراد قائمة الأساتذة مقتصر على المخوّلين فقط 🔒', 'warning');
        return;
      }
      setState((prev) => {
        const existingAll = resolveTeachers(prev, true);
        const importedNorms = new Set(
          rows.map((r) => normalizeStaffIdentityName(r.name)).filter(Boolean)
        );
        const baseTeachers: Teacher[] =
          mode === 'replace'
            ? existingAll.map((t) =>
                importedNorms.has(normalizeStaffIdentityName(t.name))
                  ? { ...t, archived: false, suspended: false, archivedAt: undefined }
                  : { ...t, archived: true, archivedAt: t.archivedAt || getTodayISO() }
              )
            : existingAll;
        const byNorm = new Map<string, Teacher>();
        for (const t of baseTeachers) {
          byNorm.set(normalizeStaffIdentityName(t.name), t);
        }
        const resultList: Teacher[] = [...baseTeachers];
        for (let i = 0; i < rows.length; i++) {
          const cleanName = rows[i].name.trim();
          const cleanSubj = rows[i].subject.trim() || 'غير ذلك';
          if (cleanName.length < 2) continue;
          const norm = normalizeStaffIdentityName(cleanName);
          const existing = byNorm.get(norm);
          if (existing) {
            const idx = resultList.findIndex((x) => x.id === existing.id);
            if (idx >= 0) {
              resultList[idx] = {
                ...existing,
                name: cleanName,
                subject: cleanSubj,
                archived: false,
                archivedAt: undefined,
              };
            }
          } else {
            const created: Teacher = {
              id: `tch_csv_${Date.now().toString(36)}_${i + 1}`,
              name: cleanName,
              subject: cleanSubj,
            };
            resultList.push(created);
            byNorm.set(norm, created);
          }
        }
        return {
          ...prev,
          customTeachers: resultList,
        };
      });
      scheduleCloudConfigPush('schedule');
      recordManagementAuditLog({
        action: 'admin_teacher',
        entityId: 'teachers_csv',
        entityName: 'استيراد قائمة الأساتذة',
        details: `استيراد ${rows.length} أستاذًا (${mode === 'replace' ? 'تحديث مع أرشفة غير المدرجين' : 'دمج'})`,
      });
      notify(`تم استيراد ${rows.length} أستاذًا وحفظهم في السحابة ✓`, 'success');
    },
    [notify, scheduleCloudConfigPush, recordManagementAuditLog]
  );

  const handleAddClass = useCallback(
    (classId: string) => {
      if (!canManageRoomsAndSchedulesRef.current) {
        notify('إضافة الأقسام مقتصرة على المخوّلين فقط 🔒', 'warning');
        return;
      }
      const clean = classId.trim();
      if (!clean) return;
      if (stateRef.current.classes.includes(clean)) {
        notify(`القسم «${clean}» موجود مسبقًا.`, 'warning');
        return;
      }
      setState((prev) => addClassInState(prev, clean));
      scheduleCloudConfigPush('schedule');
      recordManagementAuditLog({
        action: 'admin_room',
        entityId: `cls_${clean}`,
        entityName: `قسم ${clean}`,
        classId: clean,
        details: 'إضافة قسم تربوي جديد',
      });
      notify(`تمت إضافة القسم «${clean}» ✓`, 'success');
    },
    [notify, scheduleCloudConfigPush, recordManagementAuditLog]
  );

  const handleRenameClass = useCallback(
    (oldClassId: string, newClassId: string) => {
      if (!canManageRoomsAndSchedulesRef.current) {
        notify('تعديل الأقسام مقتصر على المخوّلين فقط 🔒', 'warning');
        return;
      }
      const newClean = newClassId.trim();
      if (!newClean || oldClassId === newClean) return;
      if (stateRef.current.classes.includes(newClean)) {
        notify(`يوجد قسم آخر بالاسم «${newClean}».`, 'warning');
        return;
      }
      setState((prev) => renameClassInState(prev, oldClassId, newClean));
      scheduleCloudConfigPush('schedule');
      scheduleCloudConfigPush('roster');
      recordManagementAuditLog({
        action: 'admin_room',
        entityId: `cls_${newClean}`,
        entityName: `قسم ${newClean}`,
        classId: newClean,
        details: `تعديل اسم القسم من ${oldClassId} إلى ${newClean}`,
      });
      notify(`تم تغيير اسم القسم من «${oldClassId}» إلى «${newClean}» ✓`, 'success');
    },
    [notify, scheduleCloudConfigPush, recordManagementAuditLog]
  );

  const handleArchiveClass = useCallback(
    (classId: string, reason?: string) => {
      if (!canManageRoomsAndSchedulesRef.current) {
        notify('أرشفة الأقسام مقتصرة على المخوّلين فقط 🔒', 'warning');
        return;
      }
      setState((prev) => archiveClassInState(prev, classId, reason));
      scheduleCloudConfigPush('schedule');
      recordManagementAuditLog({
        action: 'admin_room',
        entityId: `cls_${classId}`,
        entityName: `قسم ${classId}`,
        classId,
        details: reason ? `أرشفة القسم (${reason}) دون حذف التاريخ` : 'أرشفة القسم دون حذف التاريخ',
      });
      notify(`تمت أرشفة القسم «${classId}» ✓`, 'info');
    },
    [notify, scheduleCloudConfigPush, recordManagementAuditLog]
  );

  const handleRestoreClass = useCallback(
    (classId: string) => {
      if (!canManageRoomsAndSchedulesRef.current) {
        notify('استرجاع الأقسام مقتصر على المخوّلين فقط 🔒', 'warning');
        return;
      }
      setState((prev) => restoreClassInState(prev, classId));
      scheduleCloudConfigPush('schedule');
      recordManagementAuditLog({
        action: 'admin_room',
        entityId: `cls_${classId}`,
        entityName: `قسم ${classId}`,
        classId,
        details: 'استرجاع القسم من الأرشيف',
      });
      notify(`تم استرجاع القسم «${classId}» ✓`, 'success');
    },
    [notify, scheduleCloudConfigPush, recordManagementAuditLog]
  );

  const handleAddRoom = useCallback(
    (roomName: string) => {
      if (!canManageRoomsAndSchedulesRef.current) {
        notify('إضافة القاعات مقتصرة على المخوّلين فقط 🔒', 'warning');
        return;
      }
      const clean = roomName.trim();
      if (!clean) return;
      setState((prev) => addRoomInState(prev, clean));
      scheduleCloudConfigPush('schedule');
      recordManagementAuditLog({
        action: 'admin_room',
        entityId: `room_${Date.now().toString(36)}`,
        entityName: clean,
        details: 'إضافة قاعة أو مخبر جديد',
      });
      notify(`تمت إضافة القاعة «${clean}» ✓`, 'success');
    },
    [notify, scheduleCloudConfigPush, recordManagementAuditLog]
  );

  const handleRenameRoom = useCallback(
    (oldRoom: string, newRoom: string) => {
      if (!canManageRoomsAndSchedulesRef.current) {
        notify('تعديل القاعات مقتصر على المخوّلين فقط 🔒', 'warning');
        return;
      }
      const newClean = newRoom.trim();
      if (!newClean || oldRoom === newClean) return;
      setState((prev) => renameRoomInState(prev, oldRoom, newClean));
      scheduleCloudConfigPush('schedule');
      recordManagementAuditLog({
        action: 'admin_room',
        entityId: `room_${Date.now().toString(36)}`,
        entityName: newClean,
        details: `تعديل اسم القاعة من «${oldRoom}» إلى «${newClean}»`,
      });
      notify(`تم تعديل اسم القاعة إلى «${newClean}» ✓`, 'success');
    },
    [notify, scheduleCloudConfigPush, recordManagementAuditLog]
  );

  const handleArchiveRoom = useCallback(
    (roomName: string, reason?: string) => {
      if (!canManageRoomsAndSchedulesRef.current) {
        notify('أرشفة القاعات مقتصرة على المخوّلين فقط 🔒', 'warning');
        return;
      }
      setState((prev) => archiveRoomInState(prev, roomName, reason));
      scheduleCloudConfigPush('schedule');
      recordManagementAuditLog({
        action: 'admin_room',
        entityId: `room_${Date.now().toString(36)}`,
        entityName: roomName,
        details: 'أرشفة قاعة (مع حفظ سجل الحصص السابقة)',
      });
      notify(`تمت أرشفة القاعة «${roomName}» ✓`, 'info');
    },
    [notify, scheduleCloudConfigPush, recordManagementAuditLog]
  );

  const handleRestoreRoom = useCallback(
    (roomName: string) => {
      if (!canManageRoomsAndSchedulesRef.current) {
        notify('استرجاع القاعات مقتصر على المخوّلين فقط 🔒', 'warning');
        return;
      }
      setState((prev) => restoreRoomInState(prev, roomName));
      scheduleCloudConfigPush('schedule');
      recordManagementAuditLog({
        action: 'admin_room',
        entityId: `room_${Date.now().toString(36)}`,
        entityName: roomName,
        details: 'استرجاع قاعة من الأرشيف',
      });
      notify(`تم استرجاع القاعة «${roomName}» ✓`, 'success');
    },
    [notify, scheduleCloudConfigPush, recordManagementAuditLog]
  );

  const handleSaveSubstitution = useCallback(
    (input: {
      dateISO: string;
      absentTeacherId: string;
      substituteTeacherId: string;
      periodIndices?: number[];
      note?: string;
    }) => {
      if (!canManageRoomsAndSchedulesRef.current) {
        notify('تعيين الاستخلاف المؤقت مقتصر على المخوّلين فقط 🔒', 'warning');
        return;
      }
      const allT = resolveTeachers(stateRef.current, true);
      const absentName = allT.find((t) => t.id === input.absentTeacherId)?.name || input.absentTeacherId;
      const subName =
        allT.find((t) => t.id === input.substituteTeacherId)?.name || input.substituteTeacherId;
      setState((prev) =>
        upsertTeacherSubstitutionInState(prev, {
          ...input,
          createdByName: currentActorLabelRef.current,
        })
      );
      scheduleCloudConfigPush('schedule');
      recordManagementAuditLog({
        action: 'admin_teacher',
        entityId: `sub_${input.dateISO}`,
        entityName: `${subName} بدل ${absentName}`,
        details: `استخلاف مؤقت ليوم ${input.dateISO}${
          input.periodIndices && input.periodIndices.length > 0
            ? ` (الحصص: ${input.periodIndices.map((p) => `ح${p + 1}`).join('، ')})`
            : ' (كامل اليوم)'
        }${input.note ? ` · ${input.note}` : ''}`,
      });
      notify(`تم تعيين «${subName}» مستخلفًا لـ «${absentName}» يوم ${input.dateISO} ✓`, 'success');
    },
    [notify, scheduleCloudConfigPush, recordManagementAuditLog]
  );

  const handleRevokeSubstitution = useCallback(
    (subId: string) => {
      if (!canManageRoomsAndSchedulesRef.current) {
        notify('إنهاء الاستخلاف مقتصر على المخوّلين فقط 🔒', 'warning');
        return;
      }
      const targetSub = (stateRef.current.teacherSubstitutions || []).find((s) => s.id === subId);
      setState((prev) =>
        revokeTeacherSubstitutionInState(prev, subId, currentActorLabelRef.current)
      );
      scheduleCloudConfigPush('schedule');
      if (targetSub) {
        const allT = resolveTeachers(stateRef.current, true);
        const absentName =
          allT.find((t) => t.id === targetSub.absentTeacherId)?.name || targetSub.absentTeacherId;
        const subName =
          allT.find((t) => t.id === targetSub.substituteTeacherId)?.name ||
          targetSub.substituteTeacherId;
        recordManagementAuditLog({
          action: 'admin_teacher',
          entityId: subId,
          entityName: `${subName} بدل ${absentName}`,
          details: `إنهاء الاستخلاف المؤقت ليوم ${targetSub.dateISO} (محفوظ في السجل)`,
        });
      }
      notify('تم إنهاء الاستخلاف المؤقت مع حفظه في السجل ✓', 'info');
    },
    [notify, scheduleCloudConfigPush, recordManagementAuditLog]
  );

  const handleImportStudentsBulk = useCallback(
    (
      rows: Array<{ name: string; classId: string; residence: ResidenceType }>,
      mode: 'merge' | 'replace'
    ) => {
      if (!canManageStudentsAndRosterRef.current) {
        notify('استيراد قوائم التلاميذ مقتصر على المالك والمخوّلين فقط 🔒', 'warning');
        return;
      }
      setState((prev) => {
        const existingMap = new Map<string, Student>();
        if (mode === 'merge') {
          for (const st of prev.students) {
            existingMap.set(`${st.classId}::${normalizeStaffIdentityName(st.name)}`, st);
          }
        }
        const nextStudents: Student[] = mode === 'merge' ? [...prev.students] : [];
        const classSet = new Set(prev.classes);

        for (let i = 0; i < rows.length; i++) {
          const r = rows[i];
          const cleanName = r.name.trim();
          const cls = r.classId.trim();
          if (cleanName.length < 2 || !cls) continue;
          classSet.add(cls);
          const key = `${cls}::${normalizeStaffIdentityName(cleanName)}`;
          if (existingMap.has(key)) {
            const idx = nextStudents.findIndex((s) => s.id === existingMap.get(key)!.id);
            if (idx >= 0) {
              nextStudents[idx] = {
                ...nextStudents[idx],
                name: cleanName,
                classId: cls,
                residence: r.residence,
              };
            }
          } else {
            const created: Student = {
              id: `stu_csv_${Date.now().toString(36)}_${i + 1}`,
              name: cleanName,
              classId: cls,
              residence: r.residence,
            };
            nextStudents.push(created);
            existingMap.set(key, created);
          }
        }

        const nextClasses = Array.from(classSet).sort(compareClassIds);
        return {
          ...prev,
          classes: nextClasses,
          students: nextStudents,
        };
      });
      scheduleCloudConfigPush('roster');
      scheduleCloudConfigPush('schedule');
      recordManagementAuditLog({
        action: 'admin_student',
        entityId: 'students_csv',
        entityName: 'استيراد قائمة التلاميذ',
        details: `استيراد ${rows.length} تلميذًا (${mode === 'replace' ? 'استبدال القائمة النشطة' : 'دمج'})`,
      });
      notify(`تم استيراد ${rows.length} تلميذًا ومزامنتهم مع Firestore ✓`, 'success');
    },
    [notify, scheduleCloudConfigPush, recordManagementAuditLog]
  );

  const handleDownloadFullBackupBeforeKeyChange = useCallback(() => {
    const latest = stateRef.current;
    const downloadFile = (content: string, fileName: string, mime: string) => {
      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    };
    const arabicTxt = serializeArabicBackupTxt(latest, activeDate);
    downloadFile(arabicTxt, `backup-arabic-${activeDate}.txt`, 'text/plain;charset=utf-8');
    const jsonText = serializePortableBackupJson(latest, false);
    setTimeout(() => {
      downloadFile(jsonText, `backup-full-${activeDate}.json`, 'application/json;charset=utf-8');
    }, 250);
    notify('تم تنزيل النسختين الاحتياطيتين (.txt و .json) على جهازك ✓', 'success');
  }, [activeDate, notify]);

  const handleSaveE2eeSecretKey = useCallback(
    async (nextKey: string): Promise<{ ok: boolean; error?: string }> => {
      const cleaned = nextKey.trim();
      if (cleaned.length < 6) {
        return { ok: false, error: 'يجب أن يحتوي مفتاح التشفير على 6 أحرف أو أرقام على الأقل.' };
      }
      if (!isRootOwner && !isCloudAdminUser) {
        saveStoredSecretKey(cleaned);
        setE2eeSecretKey(cleaned);
        notify('تم حفظ مفتاح التشفير محليًا على هذا الجهاز ✓', 'success');
        return { ok: true };
      }

      try {
        const res = await rotateWorkspaceE2eeKey({
          newSecretKey: cleaned,
          schoolTitle: stateRef.current.schoolName,
        });
        saveStoredSecretKey(res.secretKey);
        setE2eeSecretKey(res.secretKey);
        setCloudWorkspace((prev) =>
          prev
            ? { ...prev, keyFingerprint: res.keyFingerprint, schemaVersion: 2 }
            : prev
        );
        notify('تم اعتماد مفتاح التشفير الجديد وتحديث مساحة العمل السحابية ✓', 'success');
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'تعذر تحديث مفتاح التشفير السحابي. تحقق من الشبكة.',
        };
      }
    },
    [isRootOwner, isCloudAdminUser, notify]
  );


  const handleNavTabClick = useCallback(
    (tabId: TabId) => {
      if (tabId === 'capture' && activeTab === 'capture') {
        setTeacherRoomsToggleSignal((n) => n + 1);
      }
      setActiveTab(tabId);
    },
    [activeTab]
  );

  const isToday = activeDate === getTodayISO();

  const navTabs = useMemo(() => {
    const list: Array<{
      id: TabId;
      label: string;
      icon: React.ComponentType<{ className?: string }>;
      emoji?: string;
      badgeCount?: number;
    }> = [
      {
        id: 'capture',
        label: teacherDuty ? 'قاعاتي' : 'القاعات',
        icon: ClipboardCheck,
        emoji: teacherDuty
          ? getSubjectVisualMeta(teacherDuty.teacher.subject, teacherDuty.teacher.name).emoji
          : undefined,
      },
    ];

    if (!isPreviewingAsTeacher && canManageNoticesAndYesterday) {
      list.push({
        id: 'followup',
        label: 'المتابعة',
        icon: BellRing,
        badgeCount: pendingNoticesCount,
      });
    }
    if (!isPreviewingAsTeacher && canAccessReportTab) {
      list.push({
        id: 'report',
        label: canViewReportAndPrint ? 'التقرير' : 'الأساتذة',
        icon: FileSpreadsheet,
      });
    }
    if (!isPreviewingAsTeacher && canManageAdminEdits) {
      list.push({ id: 'students', label: 'الإدارة', icon: Users });
    }
    return list;
  }, [
    teacherDuty,
    isPreviewingAsTeacher,
    canManageNoticesAndYesterday,
    pendingNoticesCount,
    canAccessReportTab,
    canViewReportAndPrint,
    canManageAdminEdits,
  ]);

  // Reset activeTab and reportSubTab safely whenever permissions narrow
  useEffect(() => {
    if (!navTabs.some((t) => t.id === activeTab)) {
      setActiveTab('capture');
    }
  }, [navTabs, activeTab]);

  useEffect(() => {
    if (reportSubTab === 'sheet' && !canViewReportAndPrint && canManageStaffAbsences) {
      setReportSubTab('staff');
    } else if (reportSubTab === 'staff' && !canManageStaffAbsences && canViewReportAndPrint) {
      setReportSubTab('sheet');
    }
  }, [reportSubTab, canViewReportAndPrint, canManageStaffAbsences]);

  const accountModalProps: AccountModalCloudProps = useMemo(
    () => ({
      user: cloudUser,
      workspace: cloudWorkspace,
      member: cloudMember,
      teamMembers,
      publicStaffEntries,
      e2eeSecretKey,
      keyMatchesWorkspace,
      cloudReady,
      cloudBusy,
      cloudError,
      isAdminUser: isCloudAdminUser,
      isRootOwner,
      pendingTeamCount,
      onStaffPinAuth: async ({ staffName, pin, mode }) => {
        setCloudBusy(true);
        setCloudError(null);
        try {
          let resolvedStaffName = staffName.trim();
          const matched = matchOfficialStaffMember(resolvedStaffName, stateRef.current);
          const normInput = normalizeStaffLoginName(resolvedStaffName);
          const publicMatch = !matched
            ? publicStaffEntriesRef.current.find(
                (entry) => normalizeStaffLoginName(entry.label) === normInput
              )
            : undefined;

          const isOfficialAllowed =
            (!!matched && matched.kind !== 'owner') || !!publicMatch;

          if (mode === 'register' || mode === 'recovery') {
            if (!isOfficialAllowed) {
              setCloudError(
                'التسجيل واسترجاع الحساب مقتصران فقط على الأساتذة والمشرفين المدرجين في قائمة المؤسسة.'
              );
              return;
            }
            resolvedStaffName = matched?.canonicalLabel || publicMatch?.label || resolvedStaffName;
          } else if (mode === 'auto') {
            if (!matched && !publicMatch) {
              setCloudError(
                'التسجيل مقتصر فقط على الأساتذة والمشرفين المدرجين في قائمة المؤسسة.'
              );
              return;
            }
            resolvedStaffName = matched?.canonicalLabel || publicMatch?.label || resolvedStaffName;
          } else if (matched || publicMatch) {
            resolvedStaffName = matched?.canonicalLabel || publicMatch?.label || resolvedStaffName;
          }

          const allowAutoRegister = isOfficialAllowed;
          const { user, isRecovery } = await signInWithStaffNameAndPin({
            staffName: resolvedStaffName,
            pin,
            mode,
            allowAutoRegister,
          });
          if (isBootstrappedOwnerUser(user)) {
            const res = await ensureAdminAndWorkspace({
              user,
              schoolTitle: stateRef.current.schoolName,
              displayLabel: resolvedStaffName || 'ih31',
            });
            setCloudWorkspace(res.workspace);
            setCloudMember(res.member);
            setMemberHydratedUid(user.uid);
            if (res.secretKey) setE2eeSecretKey(res.secretKey);
            notify('مرحبًا بك — تم تفعيل لوحة الإدارة الكاملة ✓', 'success');
            return;
          }
          const ws = await fetchSchoolWorkspace(SCHOOL_WORKSPACE_ID);
          setCloudWorkspace(ws);
          if (ws) {
            const pinCipher = e2eeSecretKeyRef.current
              ? await encryptPinBackup(e2eeSecretKeyRef.current, pin)
              : undefined;
            const mem = await requestCollectorMembership({
              user,
              displayLabel: resolvedStaffName || user.displayName || 'موظف غيابات',
              workspace: ws,
              pinCipher,
              isRecovery,
            });
            setCloudMember(mem);
            setMemberHydratedUid(user.uid);
            notify(
              mem.status === 'approved'
                ? `مرحبًا ${mem.displayLabel} — تم تسجيل الدخول بنجاح ✓`
                : isRecovery
                  ? 'مرحبًا بك — تم إرسال طلب استرجاع كلمة السر، انتظر حتى يتم قبولك وتفعيل حسابك.'
                  : 'مرحبًا بك — انتظر حتى يتم قبولك وتفعيل حسابك.',
              mem.status === 'approved' ? 'success' : 'info'
            );
          } else {
            notify('مرحبًا بك — الحساب بانتظار التفعيل من الإدارة.', 'info');
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : '';
          if (msg === 'NAME_TOO_SHORT') {
            setCloudError('أدخل اسم المستخدم أولًا (حرفان على الأقل).');
          } else if (msg === 'PIN_TOO_SHORT') {
            setCloudError('يجب أن يتكون الرقم السري من 6 أرقام أو أحرف على الأقل.');
          } else if (msg === 'STAFF_NOT_IN_ROSTER') {
            setCloudError('التسجيل مقتصر فقط على الأساتذة والمشرفين المدرجين في قائمة المؤسسة.');
          } else if (msg === 'WRONG_PIN_FOR_EXISTING_ACCOUNT') {
            setCloudError(
              'الرقم السري غير صحيح لهذا الحساب. إذا نسيته اضغط «هل نسيت كلمة السر؟» بالأسفل.'
            );
          } else if (msg === 'NAME_ALREADY_REGISTERED') {
            setCloudError(
              'هذا الاسم مسجّل مسبقًا؛ اضغط «دخول» إن كان حسابك، أو اختر «هل نسيت كلمة السر؟» بالأسفل.'
            );
          } else if (msg === 'AUTH_NOT_FOUND_OR_WRONG_PIN') {
            setCloudError('اسم المستخدم أو الرقم السري غير صحيح. إذا نسيته اضغط «هل نسيت كلمة السر؟» بالأسفل.');
          } else if (msg === 'TOO_MANY_REQUESTS') {
            setCloudError('تم تجاوز عدد المحاولات؛ انتظر قليلاً ثم أعد المحاولة.');
          } else if (msg === 'NETWORK_ERROR') {
            setCloudError('تعذر الاتصال بالإنترنت. تحقق من الشبكة وأعد المحاولة.');
          } else {
            setCloudError('تعذر تسجيل الدخول. تأكد من الاتصال بالإنترنت.');
          }
        } finally {
          setCloudBusy(false);
        }
      },
      onRetryAdminSetup: async () => {
        if (!cloudUser || !isBootstrappedOwnerUser(cloudUser)) return;
        setCloudBusy(true);
        setCloudError(null);
        try {
          const res = await ensureAdminAndWorkspace({
            user: cloudUser,
            schoolTitle: stateRef.current.schoolName,
            displayLabel: loadStoredSenderLabel(cloudUser.displayName || 'ih31'),
          });
          setCloudWorkspace(res.workspace);
          setCloudMember(res.member);
          if (res.secretKey) setE2eeSecretKey(res.secretKey);
          notify('تم فتح وتفعيل حساب الإدارة ✓', 'success');
        } catch {
          setCloudError('تعذر التفعيل. تأكد من اتصال الإنترنت وأعد المحاولة.');
        } finally {
          setCloudBusy(false);
        }
      },
      onSignOut: async () => {
        clearCachedCloudSession();
        await signOutCloudSync();
        notify('تم تسجيل الخروج.', 'info');
      },
      onRequestJoin: async (displayLabel: string) => {
        if (!cloudUser || !cloudWorkspace) return;
        setCloudBusy(true);
        try {
          const mem = await requestCollectorMembership({
            user: cloudUser,
            displayLabel: displayLabel || cloudUser.displayName || 'موظف غيابات',
            workspace: cloudWorkspace,
          });
          setCloudMember(mem);
          notify('تم إرسال طلبك بنجاح — انتظر حتى يتم قبولك ✓', 'success');
        } finally {
          setCloudBusy(false);
        }
      },
      onUpdateMemberStatus: async (memberUid, status, role, displayLabel, permissions) => {
        setCloudBusy(true);
        try {
          const targetMem = teamMembers.find((m) => m.uid === memberUid);
          const targetNorm = normalizeStaffLoginName(displayLabel || targetMem?.displayLabel || '');
          const supersededOldDocs =
            status === 'approved' && targetNorm
              ? teamMembers.filter(
                  (m) =>
                    m.uid !== memberUid &&
                    m.role !== 'admin' &&
                    m.uid !== cloudWorkspace?.ownerUid &&
                    normalizeStaffLoginName(m.displayLabel) === targetNorm
                )
              : [];
          const inheritedOld =
            supersededOldDocs.find((m) => m.status === 'approved') || supersededOldDocs[0];
          const effectiveRole =
            !permissions && targetMem?.recoveryRequest && inheritedOld
              ? inheritedOld.role
              : role;
          const effectivePermissions =
            !permissions && targetMem?.recoveryRequest && inheritedOld?.permissions
              ? inheritedOld.permissions
              : permissions;
          const computedAssignedClasses = computeAssignedClassesForMember(
            displayLabel || targetMem?.displayLabel || '',
            stateRef.current
          );

          await updateMemberAccess({
            schoolId: SCHOOL_WORKSPACE_ID,
            memberUid,
            status,
            role: effectiveRole,
            displayLabel,
            permissions: effectivePermissions,
            assignedClasses: computedAssignedClasses,
            recoveryRequest: false,
          });

          if (status === 'approved' && supersededOldDocs.length > 0) {
            for (const oldDoc of supersededOldDocs) {
              try {
                await removeMemberAccess(SCHOOL_WORKSPACE_ID, oldDoc.uid);
              } catch {
                // ignore stale removal errors
              }
            }
          }

          if (status === 'revoked') {
            notify(`تم إيقاف صلاحية «${displayLabel}»`, 'warning');
          } else if (permissions) {
            if (
              effectiveRole === 'collector' &&
              !effectivePermissions?.bypassDutyLock &&
              !effectivePermissions?.viewDailyReport &&
              computedAssignedClasses.length === 0
            ) {
              notify(
                `تم حفظ صلاحيات «${displayLabel}» — تنبيه: لا توجد أقسام مسندة له؛ فعّل «مستشار» أو «كل القاعات» لتعمل مزامنة الغياب.`,
                'warning'
              );
            } else {
              notify(`تم حفظ صلاحيات «${displayLabel}» المخصصة ✓`, 'success');
            }
          } else if (effectiveRole === 'staff_admin' || effectiveRole === 'admin') {
            notify(`تمت ترقية «${displayLabel}» كمستشار (كامل الصلاحيات عدا القاعات) ✓`, 'success');
          } else if (
            effectiveRole === 'collector' &&
            !effectivePermissions?.bypassDutyLock &&
            computedAssignedClasses.length === 0
          ) {
            notify(
              `تم تفعيل «${displayLabel}» — ملاحظة: افتح «الصلاحيات» واختر «مستشار» أو «كل القاعات» حتى تصل غياباته للسحابة.`,
              'warning'
            );
          } else {
            notify(`تم تفعيل «${displayLabel}» بنجاح ✓`, 'success');
          }
        } finally {
          setCloudBusy(false);
        }
      },
      onRenameMember: async (memberUid, newLabel) => {
        const clean = newLabel.trim().slice(0, 80);
        if (clean.length < 2) {
          notify('يجب أن يتكون الاسم من حرفين على الأقل.', 'warning');
          return;
        }
        const targetMem = teamMembers.find((m) => m.uid === memberUid);
        if (!targetMem) return;
        setCloudBusy(true);
        try {
          await updateMemberAccess({
            schoolId: SCHOOL_WORKSPACE_ID,
            memberUid,
            status: targetMem.status,
            role: targetMem.role,
            displayLabel: clean,
            ...(targetMem.permissions ? { permissions: targetMem.permissions } : {}),
            ...(targetMem.assignedClasses !== undefined
              ? { assignedClasses: targetMem.assignedClasses }
              : {}),
          });
          const oldNorm = normalizeStaffLoginName(targetMem.displayLabel);
          if (oldNorm) {
            const matchingSup = stateRef.current.supervisors.find(
              (s) => normalizeStaffLoginName(s.name) === oldNorm
            );
            if (matchingSup && matchingSup.name.trim() !== clean) {
              const next = editSupervisorInState(stateRef.current, matchingSup.id, clean);
              stateRef.current = next;
              setState(next);
              scheduleCloudConfigPush('schedule');
            }
          }
          notify(`تم تعديل الاسم إلى «${clean}» ✓`, 'success');
        } catch {
          setCloudError('تعذر تعديل الاسم. تأكد من الاتصال بالإنترنت.');
        } finally {
          setCloudBusy(false);
        }
      },
      onRemoveMember: async (memberUid, displayLabel) => {
        setCloudBusy(true);
        try {
          await removeMemberAccess(SCHOOL_WORKSPACE_ID, memberUid);
          notify(`تم حذف «${displayLabel}» من قائمة الطاقم نهائيًا ✓`, 'info');
        } catch {
          setCloudError('تعذر حذف هذا العضو. حاول مجددًا.');
        } finally {
          setCloudBusy(false);
        }
      },
      onAddOfficialTeacher: handleAddOfficialTeacher,
      onRemoveOfficialTeacher: handleRemoveOfficialTeacher,
      onImportTeachersBulk: handleImportTeachersBulk,
      onAddSupervisor: handleAddSupervisor,
      onEditSupervisor: handleEditSupervisor,
      onRemoveSupervisor: handleRemoveSupervisor,
      onDownloadFullBackupBeforeKeyChange: handleDownloadFullBackupBeforeKeyChange,
      onSaveE2eeSecretKey: handleSaveE2eeSecretKey,
      onRefreshCloud: () => handleManualCloudRefresh(false),
      isRefreshingCloud: cloudRefreshing,
      previewTeacherId,
      onSetPreviewTeacherId: isCloudAdminUser
        ? (tId: string | null) => {
            setPreviewTeacherId(tId);
            if (tId) {
              setActiveTab('capture');
              const tObj = allTeachersList.find((x) => x.id === tId);
              if (tObj) {
                notify(`تم تفعيل معاينة واجهة الأستاذ: ${tObj.name} 👁️`, 'info');
              }
            } else {
              notify('تم الرجوع إلى واجهة المالك الكاملة ✓', 'success');
            }
          }
        : undefined,
    }),
    [
      cloudUser,
      cloudWorkspace,
      cloudMember,
      teamMembers,
      publicStaffEntries,
      e2eeSecretKey,
      keyMatchesWorkspace,
      cloudReady,
      cloudBusy,
      cloudRefreshing,
      cloudError,
      isCloudAdminUser,
      isRootOwner,
      pendingTeamCount,
      notify,
      scheduleCloudConfigPush,
      handleManualCloudRefresh,
      handleAddOfficialTeacher,
      handleRemoveOfficialTeacher,
      handleImportTeachersBulk,
      handleAddSupervisor,
      handleEditSupervisor,
      handleRemoveSupervisor,
      handleDownloadFullBackupBeforeKeyChange,
      handleSaveE2eeSecretKey,
      previewTeacherId,
      allTeachersList,
    ]
  );

  const isWaitingSessionHydration =
    !authInitialized ||
    (!!cloudUser &&
      isCloudUserReadyAuth(cloudUser) &&
      !isCloudAdminUser &&
      !cloudMember &&
      memberHydratedUid !== cloudUser.uid);

  const isAppUnlocked =
    !!cloudUser &&
    isCloudUserReadyAuth(cloudUser) &&
    (isCloudAdminUser ? !!cloudWorkspace : cloudMember?.status === 'approved');

  if (isWaitingSessionHydration) {
    return (
      <div
        dir="rtl"
        className="min-h-dvh bg-[#080c14] text-slate-100 flex flex-col items-center justify-center px-6 gap-4"
      >
        <img
          src="/pwa-192x192.png"
          alt="مسيّر الغيابات"
          className="w-16 h-16 rounded-2xl border border-emerald-400/40 shadow-xl object-cover animate-pulse"
        />
        <div className="text-center space-y-1">
          <h2 className="text-base font-extrabold text-white">مسيّر الغيابات</h2>
          <p className="text-xs font-bold text-slate-400">جاري فتح حسابك تلقائيًا...</p>
        </div>
        <PWAInstallPrompt routeAutoOnly />
      </div>
    );
  }

  if (!isAppUnlocked) {
    return (
      <>
        <AuthGateView
          state={state}
          publicStaffEntries={publicStaffEntries}
          user={cloudUser}
          workspace={cloudWorkspace}
          member={cloudMember}
          isAdminUser={isCloudAdminUser}
          cloudBusy={cloudBusy}
          cloudError={cloudError}
          onStaffPinAuth={accountModalProps.onStaffPinAuth}
          onRequestJoin={accountModalProps.onRequestJoin}
          onRetryAdminSetup={accountModalProps.onRetryAdminSetup}
          onSignOut={accountModalProps.onSignOut}
        />
        {toasts.length > 0 && (
          <div className="no-print fixed bottom-5 left-4 right-4 md:left-auto md:w-96 z-50 space-y-2 pointer-events-none">
            {toasts.map((t) => (
              <div
                key={t.id}
                className={`px-4 py-2.5 rounded-xl shadow-lg text-xs font-extrabold border ${
                  t.tone === 'success'
                    ? 'bg-emerald-950 border-emerald-500/50 text-emerald-200'
                    : t.tone === 'warning'
                      ? 'bg-amber-950 border-amber-500/50 text-amber-200'
                      : 'bg-slate-900 border-slate-700 text-white'
                }`}
              >
                {t.text}
              </div>
            ))}
          </div>
        )}
        <OfflineIndicator />
      </>
    );
  }

  return (
    <div className="theme-dark relative isolate min-h-dvh flex flex-col bg-[#04060d] text-[#f1f5ff]">
      <div className="no-print aurora-bg" aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
      <header className="no-print sticky top-0 z-40 backdrop-blur-xl border-b bg-[#060a14]/75 border-white/10 text-slate-100">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-2 sm:gap-6">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-sm font-extrabold whitespace-nowrap hidden sm:inline text-white">
              مسيّر الغيابات
            </span>
            {teacherDuty ? (
              <div className="min-h-[38px] px-3 rounded-[14px] aurora-glass text-xs font-bold flex items-center gap-1.5 whitespace-nowrap text-slate-100">
                <Calendar className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
                <span>{formatArabicDateLine(activeDate)}</span>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setDateBarOpen((v) => !v)}
                className={`min-h-[38px] px-3 rounded-[14px] text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                  !isToday
                    ? 'bg-amber-500/20 border border-amber-400/70 text-amber-200'
                    : 'aurora-glass text-slate-100 hover:border-white/25'
                }`}
                title="اضغط لتغيير التاريخ"
              >
                <Calendar className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
                <span>{formatArabicDateLine(activeDate)}</span>
                {!isToday && <span className="text-[10px] text-amber-300">(تاريخ سابق)</span>}
              </button>
            )}
          </div>

          <nav className="hidden md:flex items-center gap-6 text-xs font-bold text-slate-400">
            {navTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleNavTabClick(tab.id)}
                className={`py-1.5 whitespace-nowrap shrink-0 border-b-2 transition-colors flex items-center gap-1.5 ${
                  activeTab === tab.id
                    ? 'border-emerald-400 text-white'
                    : 'border-transparent hover:text-slate-200'
                }`}
              >
                <span>{tab.emoji && <span className="ml-1">{tab.emoji}</span>}{tab.label}</span>
                {!!tab.badgeCount && tab.badgeCount > 0 && (
                  <span className="font-mono-num text-[11px] font-extrabold text-amber-500">
                    ({tab.badgeCount})
                  </span>
                )}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setNotesModalOpen(true)}
              className={`py-1.5 whitespace-nowrap shrink-0 border-b-2 transition-colors flex items-center gap-1.5 ${
                notesModalOpen
                  ? 'border-emerald-400 text-white'
                  : 'border-transparent hover:text-slate-200'
              }`}
            >
              <span>{isNoteReviewer && !isPreviewingAsTeacher ? 'الملاحظات' : 'ملاحظة'}</span>
              {unreadTeacherNotesCount > 0 && (
                <span className="tabular-nums text-[11px] font-extrabold text-rose-400">
                  ({unreadTeacherNotesCount})
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setAccountOpen(true)}
              className={`py-1.5 whitespace-nowrap shrink-0 border-b-2 transition-colors flex items-center gap-1.5 ${
                cloudUser
                  ? 'border-transparent text-emerald-500 hover:text-emerald-400'
                  : 'border-transparent hover:text-slate-200'
              }`}
            >
              <span>{cloudUser ? 'حسابي' : 'الدخول'}</span>
              {pendingTeamCount > 0 && (
                <span className="font-mono-num text-[11px] font-extrabold text-amber-500">
                  ({pendingTeamCount})
                </span>
              )}
            </button>
          </nav>

          {canViewReportAndPrint && !isPreviewingAsTeacher ? (
            <div className="flex items-center gap-1.5 shrink-0">
              {cloudReady && (
                <button
                  type="button"
                  disabled={cloudRefreshing}
                  onClick={() => void handleManualCloudRefresh(false)}
                  title="تحديث ومزامنة الغيابات من السحابة الآن"
                  aria-label="تحديث ومزامنة الغيابات من السحابة"
                  className="tactile-press min-h-[38px] min-w-[38px] sm:px-3 rounded-[14px] aurora-glass flex items-center justify-center gap-1.5 text-xs font-extrabold transition-colors disabled:opacity-60 text-[#9cc0ff] hover:border-white/25"
                >
                  <RefreshCw className={`w-4 h-4 shrink-0 ${cloudRefreshing ? 'animate-spin' : ''}`} />
                  <span className="hidden sm:inline">مزامنة</span>
                </button>
              )}
              <div className="hidden sm:block">
                <PWAInstallPrompt compact disableAutoOpen />
              </div>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('report');
                  setReportSubTab('sheet');
                  setTimeout(() => triggerPrintOrAndroidPdf(formatArabicFullDateTitle(activeDate)), 150);
                }}
                className="aurora-pdf-btn tactile-press min-h-[38px] px-3 sm:px-4 rounded-[14px] text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5 shrink-0" />
                <span>PDF</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 shrink-0">
              {cloudReady && (
                <button
                  type="button"
                  disabled={cloudRefreshing}
                  onClick={() => void handleManualCloudRefresh(false)}
                  title="تحديث ومزامنة الغيابات من السحابة الآن"
                  aria-label="تحديث ومزامنة الغيابات من السحابة"
                  className="tactile-press min-h-[38px] min-w-[38px] rounded-[14px] aurora-glass flex items-center justify-center transition-colors disabled:opacity-60 text-[#9cc0ff] hover:border-white/25"
                >
                  <RefreshCw className={`w-4 h-4 shrink-0 ${cloudRefreshing ? 'animate-spin' : ''}`} />
                </button>
              )}
              <div className="hidden sm:block">
                <PWAInstallPrompt compact disableAutoOpen />
              </div>
              <div className="text-[11px] font-extrabold truncate max-w-[140px] text-slate-200">
                {previewTeacher ? `أ. ${previewTeacher.name}` : cloudMember?.displayLabel}
              </div>
            </div>
          )}
        </div>

        {isPreviewingAsTeacher && previewTeacher && (
          <div className="border-t border-sky-500/40 bg-gradient-to-l from-sky-950/90 via-slate-900 to-slate-950 px-3 sm:px-6 py-2">
            <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="inline-flex items-center gap-1.5 font-extrabold text-sky-200">
                  <Eye className="w-4 h-4 text-sky-400 shrink-0" />
                  <span>معاينة واجهة الأستاذ:</span>
                </span>
                <select
                  aria-label="تبديل الأستاذ في المعاينة"
                  value={previewTeacher.id}
                  onChange={(e) => setPreviewTeacherId(e.target.value || null)}
                  className="min-h-[34px] px-2 rounded-lg bg-slate-900 border border-slate-700 text-xs font-bold text-white"
                >
                  {allTeachersList.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.subject})
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  aria-label="تاريخ المعاينة"
                  value={activeDate}
                  onChange={(e) => {
                    if (e.target.value) setActiveDate(e.target.value);
                  }}
                  className="min-h-[34px] px-2 rounded-lg bg-slate-900 border border-slate-700 text-xs font-mono-num font-bold text-slate-200"
                />
              </div>

              <button
                type="button"
                onClick={() => {
                  setPreviewTeacherId(null);
                  setActiveDate(getTodayISO());
                  notify('تم الرجوع إلى واجهة المالك الكاملة ✓', 'success');
                }}
                className="min-h-[36px] px-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold whitespace-nowrap shadow-sm"
              >
                الرجوع لواجهة المالك
              </button>
            </div>
          </div>
        )}

        {!teacherDuty && (dateBarOpen || !isToday) && (
          <div className="border-t border-slate-800/80 bg-[#0b1120] px-3 sm:px-6 py-2">
            <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="اليوم السابق"
                  onClick={() => setActiveDate((d) => addDaysISO(d, -1))}
                  className="min-h-[36px] min-w-[36px] rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 text-white flex items-center justify-center"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <input
                  type="date"
                  value={activeDate}
                  onChange={(e) => {
                    if (e.target.value) setActiveDate(e.target.value);
                  }}
                  className="min-h-[36px] px-2.5 rounded-xl border border-slate-700 bg-slate-900 font-mono-num font-bold text-white"
                />
                <button
                  type="button"
                  aria-label="اليوم الموالي"
                  onClick={() => setActiveDate((d) => addDaysISO(d, 1))}
                  className="min-h-[36px] min-w-[36px] rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 text-white flex items-center justify-center"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                {!isToday && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveDate(getTodayISO());
                      setDateBarOpen(false);
                    }}
                    className="min-h-[36px] px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold whitespace-nowrap"
                  >
                    العودة لليوم
                  </button>
                )}
              </div>
              <span className="font-mono-num text-emerald-400 font-bold">
                تقرير #{activeRecord.reportNumber}
              </span>
            </div>
          </div>
        )}
      </header>

      <main className="relative z-10 flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-3 sm:py-4 pb-24 md:pb-8">
        {cloudWriteAlert && (
          <div className="no-print mb-3 rounded-2xl bg-amber-950/85 border border-amber-500/70 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-extrabold text-amber-100 shadow-lg">
            <span>{cloudWriteAlert}</span>
            <button
              type="button"
              onClick={() => setCloudWriteAlert(null)}
              className="px-2 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 text-[11px] shrink-0"
            >
              إغلاق
            </button>
          </div>
        )}
        {activeTab === 'capture' && (
          <CaptureView
            state={state}
            activeDate={activeDate}
            record={activeRecord}
            selectedClassId={selectedClassId}
            currentUserUid={cloudUser?.uid}
            assignedCloudClasses={isFullOptionAAccess ? undefined : optionAAssignedClasses}
            isOwnerUser={isCloudAdminUser}
            canRecordStudentAbsences={canRecordStudentAbsences}
            canManageStaffAbsences={canManageStaffAbsences}
            canManageRoomsAndSchedules={canManageRoomsAndSchedules}
            teacherDuty={teacherDuty}
            teacherRoomsToggleSignal={teacherRoomsToggleSignal}
            onTeacherClassOverrideChange={setTeacherClassOverride}
            onSelectClass={setSelectedClassId}
            onToggleStudentAbsence={handleToggleStudentAbsence}
            onToggleStudentPeriod={handleToggleStudentPeriod}
            onCarryOverPreviousPeriod={handleCarryOverPreviousPeriodInClass}
            onToggleTeacherInRoom={handleToggleTeacherInRoom}
            onUpdateAbsenceDetails={handleUpdateAbsenceDetails}
            onJustifyCarryOverAndMarkPresent={handleJustifySingleCarryOver}
            onJustifyAllCarryOverInClass={justifyStudentChainFromToday}
            onRestoreCarryOverAbsent={handleRestoreCarryOverAbsent}
            onClearTodayStudentAbsence={handleClearTodayStudentAbsence}
            onRestoreTodayStudentAbsence={handleRestoreTodayStudentAbsence}
            onConfirmClassChecked={handleConfirmClassChecked}
            onClearClassAbsences={handleClearClassAbsences}
            onSaveQuickSlot={handleSaveQuickSlot}
            onOpenSmartSchedule={handleOpenSmartSchedule}
            registerBackHandler={registerCaptureBackHandler}
            onEnsureBackGuard={ensureBackGuard}
            onNotify={notify}
          />
        )}

        {activeTab === 'followup' && canManageNoticesAndYesterday && (
          <div className="space-y-3">
            <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs dark:shadow-none">
              <button
                type="button"
                onClick={() => setFollowupSubTab('yesterday')}
                className={`min-h-[38px] px-3.5 rounded-lg text-xs font-extrabold whitespace-nowrap transition-colors ${
                  followupSubTab === 'yesterday'
                    ? 'bg-blue-600 text-white dark:bg-emerald-500 dark:text-slate-950 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                غائبو الأمس والتبرير
              </button>
              <button
                type="button"
                onClick={() => setFollowupSubTab('hourly')}
                className={`min-h-[38px] px-3.5 rounded-lg text-xs font-extrabold whitespace-nowrap transition-colors ${
                  followupSubTab === 'hourly'
                    ? 'bg-blue-600 text-white dark:bg-emerald-500 dark:text-slate-950 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                جدول الحصص والنسبة
              </button>
              <button
                type="button"
                onClick={() => setFollowupSubTab('notices')}
                className={`min-h-[38px] px-3.5 rounded-lg text-xs font-extrabold whitespace-nowrap flex items-center gap-1.5 transition-colors ${
                  followupSubTab === 'notices'
                    ? 'bg-blue-600 text-white dark:bg-emerald-500 dark:text-slate-950 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                <span>الإشعارات الرسمية</span>
                {pendingNoticesCount > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-md font-mono-num text-[10px] leading-none ${
                      followupSubTab === 'notices'
                        ? 'bg-white/20 text-white dark:bg-slate-950 dark:text-emerald-300'
                        : 'bg-amber-500 text-slate-950'
                    }`}
                  >
                    {pendingNoticesCount}
                  </span>
                )}
              </button>
            </div>

            {followupSubTab === 'yesterday' ? (
              <YesterdayView
                state={state}
                activeDate={activeDate}
                canViewAuditLog={isCloudFullStaffUser || isCloudAdminUser}
                onSetYesterdayJustified={handleSetYesterdayJustified}
                onCarryForwardToToday={handleCarryForwardToToday}
                onCarryAllUnjustifiedToToday={handleCarryAllUnjustifiedToToday}
                onNotify={notify}
              />
            ) : followupSubTab === 'hourly' ? (
              <HourlyGridView
                state={state}
                activeDate={activeDate}
                record={activeRecord}
                onToggleStudentPeriod={handleToggleStudentPeriod}
              />
            ) : (
              <NoticesView
                state={state}
                activeDate={activeDate}
                onSwitchToToday={() => setActiveDate(getTodayISO())}
                onToggleNoticeRegistered={handleToggleNoticeRegistered}
                onRegisterDueNoticesBulk={handleRegisterDueNoticesBulk}
                onJustifyStudentPresentToday={handleJustifySingleCarryOver}
                onDropStudentFromSchool={(stuId) => handleArchiveStudent(stuId, 'removal')}
                onNotify={notify}
              />
            )}
          </div>
        )}

        {activeTab === 'report' && canAccessReportTab && (
          <div className="space-y-3">
            {canViewReportAndPrint && canManageStaffAbsences && (
              <div className="no-print inline-flex items-center gap-1 p-1 bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs dark:shadow-none">
                <button
                  type="button"
                  onClick={() => setReportSubTab('sheet')}
                  className={`min-h-[38px] px-4 rounded-lg text-xs font-extrabold whitespace-nowrap transition-colors ${
                    reportSubTab === 'sheet'
                      ? 'bg-blue-600 text-white dark:bg-emerald-500 dark:text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  معاينة وطباعة PDF
                </button>
                <button
                  type="button"
                  onClick={() => setReportSubTab('staff')}
                  className={`min-h-[38px] px-4 rounded-lg text-xs font-extrabold whitespace-nowrap transition-colors ${
                    reportSubTab === 'staff'
                      ? 'bg-blue-600 text-white dark:bg-emerald-500 dark:text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  غياب الأساتذة والطاقم
                </button>
              </div>
            )}

            {reportSubTab === 'sheet' && canViewReportAndPrint ? (
              <ReportPrintView
                state={state}
                record={activeRecord}
                report={reportSummary}
                onNotify={notify}
              />
            ) : (
              <StaffView
                state={state}
                activeDate={activeDate}
                record={activeRecord}
                onAddTeacherAbsence={handleAddTeacherAbsence}
                onUpdateTeacherAbsence={handleUpdateTeacherAbsence}
                onRemoveTeacherAbsence={handleRemoveTeacherAbsence}
                onAddSupervisorAbsence={handleAddSupervisorAbsence}
                onUpdateSupervisorAbsence={handleUpdateSupervisorAbsence}
                onRemoveSupervisorAbsence={handleRemoveSupervisorAbsence}
                onUpdateSupervisorsList={handleUpdateSupervisorsList}
                onAddSupervisor={handleAddSupervisor}
                onRemoveSupervisor={handleRemoveSupervisor}
                onUpdateReportFields={handleUpdateReportFields}
                canManageStaffAbsences={canManageStaffAbsences}
                canManageRoomsAndSchedules={canManageRoomsAndSchedules}
                onOpenSmartSchedule={handleOpenSmartSchedule}
                onNotify={notify}
              />
            )}
          </div>
        )}

        {activeTab === 'students' && canManageAdminEdits && (
          <ManagementView
            state={state}
            activeDate={activeDate}
            canManageStudentsAndRoster={canManageStudentsAndRoster}
            canManageRoomsAndSchedules={canManageRoomsAndSchedules}
            onToggleResidence={handleToggleResidence}
            onAddStudent={handleAddStudent}
            onEditStudentName={handleEditStudentName}
            onTransferStudentClass={handleTransferStudentClass}
            onArchiveStudent={handleArchiveStudent}
            onRestoreArchivedStudent={handleRestoreArchivedStudent}
            onReplaceStudentsFromDocx={handleReplaceStudentsFromDocx}
            onImportStudentsBulk={handleImportStudentsBulk}
            onExportBackupJson={handleExportBackupJson}
            onShareOrCopyBackupJson={handleShareOrCopyBackupJson}
            onImportBackupJson={handleImportBackupJson}
            onImportBackupText={handleImportBackupText}
            onOpenSmartSchedule={handleOpenSmartSchedule}
            onUpdateSupervisorsList={handleUpdateSupervisorsList}
            onAddOfficialTeacher={handleAddOfficialTeacher}
            onEditTeacher={handleEditTeacher}
            onSetTeacherStatus={handleSetTeacherStatus}
            onImportTeachersBulk={handleImportTeachersBulk}
            onAddSupervisor={handleAddSupervisor}
            onEditSupervisor={handleEditSupervisor}
            onSetSupervisorStatus={handleSetSupervisorStatus}
            onAddClass={handleAddClass}
            onRenameClass={handleRenameClass}
            onArchiveClass={handleArchiveClass}
            onRestoreClass={handleRestoreClass}
            onAddRoom={handleAddRoom}
            onRenameRoom={handleRenameRoom}
            onArchiveRoom={handleArchiveRoom}
            onRestoreRoom={handleRestoreRoom}
            onSaveSubstitution={handleSaveSubstitution}
            onRevokeSubstitution={handleRevokeSubstitution}
            onSaveSlot={handleSaveQuickSlot}
            onSwapScheduleSlots={handleSwapScheduleSlots}
            onSwapTeachers={handleSwapOrReplaceTeachers}
            onResetScheduleCustomizations={handleResetScheduleCustomizations}
            onNotify={notify}
          />
        )}
      </main>

      <nav className="no-print md:hidden fixed bottom-3 inset-x-3 z-40 rounded-[24px] p-1.5 aurora-dock">
        <div className="flex items-center gap-0.5">
          {navTabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleNavTabClick(tab.id)}
                className={`relative flex-1 min-w-0 min-h-[50px] py-1.5 rounded-[18px] flex flex-col items-center justify-center gap-0.5 transition-all ${
                  active
                    ? 'aurora-dock-active text-white font-extrabold'
                    : 'text-slate-400 hover:text-slate-200 font-semibold'
                }`}
              >
                <div className="relative">
                  {tab.emoji ? (
                    <span className="text-[19px] leading-none block" aria-hidden="true">
                      {tab.emoji}
                    </span>
                  ) : (
                    <Icon
                      className={`w-[19px] h-[19px] transition-colors ${
                        active ? 'text-[#2dd4a0] drop-shadow-[0_0_8px_rgba(45,212,160,0.55)]' : ''
                      }`}
                    />
                  )}
                  {!!tab.badgeCount && tab.badgeCount > 0 && (
                    <span className="absolute -top-1.5 -left-2.5 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-slate-950 text-[10px] font-extrabold font-mono-num flex items-center justify-center leading-none">
                      {tab.badgeCount}
                    </span>
                  )}
                </div>
                <span className="text-[10.5px] tracking-tight whitespace-nowrap truncate max-w-full px-0.5">
                  {tab.label}
                </span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setNotesModalOpen(true)}
            className={`relative flex-1 min-w-0 min-h-[50px] py-1.5 rounded-[18px] flex flex-col items-center justify-center gap-0.5 transition-all ${
              notesModalOpen
                ? 'aurora-dock-active text-white font-extrabold'
                : 'text-slate-400 hover:text-slate-200 font-semibold'
            }`}
          >
            <div className="relative">
              <MessageSquarePlus
                className={`w-[19px] h-[19px] transition-colors ${
                  notesModalOpen ? 'text-[#2dd4a0] drop-shadow-[0_0_8px_rgba(45,212,160,0.55)]' : ''
                }`}
              />
              {unreadTeacherNotesCount > 0 && (
                <span className="absolute -top-1.5 -left-2.5 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-extrabold tabular-nums flex items-center justify-center leading-none">
                  {unreadTeacherNotesCount}
                </span>
              )}
            </div>
            <span className="text-[10.5px] tracking-tight whitespace-nowrap truncate max-w-full px-0.5">
              {isNoteReviewer && !isPreviewingAsTeacher ? 'الملاحظات' : 'ملاحظة'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setAccountOpen(true)}
            className={`relative flex-1 min-w-0 min-h-[50px] py-1.5 rounded-[18px] flex flex-col items-center justify-center gap-0.5 transition-all ${
              accountOpen
                ? 'aurora-dock-active text-white font-extrabold'
                : cloudUser
                  ? 'text-[#2dd4a0] font-semibold'
                  : 'text-slate-400 hover:text-slate-200 font-semibold'
            }`}
          >
            <div className="relative">
              {cloudUser ? (
                <UserCheck className="w-[19px] h-[19px]" />
              ) : (
                <LogIn className="w-[19px] h-[19px]" />
              )}
              {pendingTeamCount > 0 && (
                <span className="absolute -top-1.5 -left-2.5 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-slate-950 text-[10px] font-extrabold font-mono-num flex items-center justify-center leading-none">
                  {pendingTeamCount}
                </span>
              )}
            </div>
            <span className="text-[10.5px] tracking-tight whitespace-nowrap truncate max-w-full px-0.5">
              {cloudUser ? 'حسابي' : 'الدخول'}
            </span>
          </button>
        </div>
      </nav>

      <AccountModal
        isOpen={accountOpen}
        onClose={() => setAccountOpen(false)}
        state={state}
        cloudSync={accountModalProps}
      />

      <TeacherNotesModal
        isOpen={notesModalOpen}
        onClose={() => setNotesModalOpen(false)}
        isReviewer={isNoteReviewer && !isPreviewingAsTeacher}
        currentUid={cloudUser?.uid || ''}
        notes={teacherNotes}
        unreadCount={unreadTeacherNotesCount}
        defaultAuthorName={
          previewTeacher?.name ||
          cloudMember?.displayLabel ||
          cloudUser?.displayName ||
          (isCloudAdminUser ? 'المالك' : 'عضو الفريق')
        }
        defaultAuthorRole={
          isCloudAdminUser
            ? 'المالك'
            : isAdvisorUser
              ? 'المستشار'
              : teacherDuty
                ? 'أستاذ'
                : 'مشرف'
        }
        contextClassId={selectedClassId}
        recipientOptions={isNoteReviewer && !isPreviewingAsTeacher ? noteRecipientOptions : []}
        onSend={handleSendTeacherNote}
        onMarkRead={handleMarkTeacherNoteRead}
        onMarkAllRead={handleMarkAllTeacherNotesRead}
        onReply={handleReplyTeacherNote}
        onMarkRecipientSeen={handleMarkTeacherNoteSeenByRecipient}
        onDelete={handleDeleteTeacherNote}
      />

      <SmartScheduleModal
        isOpen={smartScheduleOpen}
        onClose={() => setSmartScheduleOpen(false)}
        state={state}
        initialTab={smartScheduleTab}
        initialClassId={smartScheduleClassId}
        onSwapTeachers={handleSwapOrReplaceTeachers}
        onSaveSlot={handleSaveQuickSlot}
        onResetCustomizations={handleResetScheduleCustomizations}
        onNotify={notify}
      />

      {toasts.length > 0 && (
        <div className="no-print fixed bottom-18 md:bottom-5 left-4 right-4 md:left-auto md:w-96 z-50 space-y-2 pointer-events-none">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`px-4 py-2.5 rounded-xl shadow-lg text-xs font-extrabold border ${
                t.tone === 'success'
                  ? 'bg-emerald-950 border-emerald-500/50 text-emerald-200'
                  : t.tone === 'warning'
                    ? 'bg-amber-950 border-amber-500/50 text-amber-200'
                    : 'bg-slate-900 border-slate-700 text-white'
              }`}
            >
              {t.text}
            </div>
          ))}
        </div>
      )}
      <OfflineIndicator />
      <PWAInstallPrompt routeAutoOnly />
    </div>
  );
}
