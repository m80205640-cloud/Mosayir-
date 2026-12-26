import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ClipboardPaste,
  Copy,
  Download,
  Eye,
  EyeOff,
  HelpCircle,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Upload,
  UserCheck,
  UserCog,
  UserX,
  Users,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { AppState } from '../types/attendance';
import {
  MEMBER_PERMISSION_ITEMS,
  decryptPinBackup,
  deriveRoleFromPermissions,
  getDefaultPermissionsForRole,
  loadStoredSecretKey,
  normalizeStaffLoginName,
  resolveMemberPermissions,
  type CloudMemberDoc,
  type CloudMemberRole,
  type CloudWorkspaceDoc,
  type MemberPermissions,
  type PublicStaffDirectoryEntry,
} from '../utils/cloudSyncService';
import {
  matchOfficialStaffMember,
  normalizeArabicText,
  resolveSupervisors,
  resolveTeachers,
} from '../utils/attendanceLogic';
import { parseTeachersCsvOrText } from '../utils/csvImporter';

const USERNAME_STORAGE_KEY = 'cem_sync_sender_name';

export interface AccountModalCloudProps {
  user: User | null;
  workspace: CloudWorkspaceDoc | null;
  member: CloudMemberDoc | null;
  teamMembers: CloudMemberDoc[];
  publicStaffEntries?: PublicStaffDirectoryEntry[];
  e2eeSecretKey?: string;
  keyMatchesWorkspace?: boolean;
  cloudReady: boolean;
  cloudBusy: boolean;
  cloudError: string | null;
  isAdminUser: boolean;
  isRootOwner: boolean;
  pendingTeamCount: number;
  isRefreshingCloud?: boolean;
  onRefreshCloud?: () => Promise<void>;
  onStaffPinAuth: (params: {
    staffName: string;
    pin: string;
    mode: 'auto' | 'signin' | 'register' | 'recovery';
  }) => Promise<void>;
  onRetryAdminSetup: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onRequestJoin: (displayLabel: string) => Promise<void>;
  onUpdateMemberStatus: (
    memberUid: string,
    status: 'approved' | 'revoked',
    role: CloudMemberRole,
    displayLabel: string,
    permissions?: MemberPermissions
  ) => Promise<void>;
  onRemoveMember: (memberUid: string, displayLabel: string) => Promise<void>;
  onRenameMember?: (memberUid: string, newLabel: string) => Promise<void>;
  onAddOfficialTeacher: (name: string, subject: string) => void;
  onRemoveOfficialTeacher: (teacherId: string, teacherName: string) => void;
  onImportTeachersBulk?: (
    rows: Array<{ name: string; subject: string }>,
    mode: 'merge' | 'replace'
  ) => void;
  onAddSupervisor: (name: string) => void;
  onEditSupervisor?: (supervisorId: string, name: string) => void;
  onRemoveSupervisor: (supervisorId: string, supervisorName: string) => void;
  onDownloadFullBackupBeforeKeyChange?: () => void;
  onSaveE2eeSecretKey?: (nextKey: string) => Promise<{ ok: boolean; error?: string }>;
  previewTeacherId?: string | null;
  onSetPreviewTeacherId?: (teacherId: string | null) => void;
}

interface AccountModalProps {
  isOpen: boolean;
  onClose: () => void;
  state: AppState;
  cloudSync: AccountModalCloudProps;
}

export const AccountModal: React.FC<AccountModalProps> = ({
  isOpen,
  onClose,
  state,
  cloudSync,
}) => {
  const [username, setUsername] = useState<string>(() => {
    try {
      return localStorage.getItem(USERNAME_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [pinInput, setPinInput] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [confirmDeleteUid, setConfirmDeleteUid] = useState<string | null>(null);
  const [expandedPermsUid, setExpandedPermsUid] = useState<string | null>(null);
  const [expandedMemberActionsUid, setExpandedMemberActionsUid] = useState<string | null>(null);
  const [rosterOpen, setRosterOpen] = useState(false);
  const [rosterSearch, setRosterSearch] = useState('');
  const [newTeacherName, setNewTeacherName] = useState('');
  const [newTeacherSubject, setNewTeacherSubject] = useState('');
  const [teacherCsvOpen, setTeacherCsvOpen] = useState(false);
  const [teacherCsvText, setTeacherCsvText] = useState('');
  const [confirmDeleteTeacherId, setConfirmDeleteTeacherId] = useState<string | null>(null);
  const [supervisorsRosterOpen, setSupervisorsRosterOpen] = useState(false);
  const [newSupervisorName, setNewSupervisorName] = useState('');
  const [confirmDeleteSupervisorId, setConfirmDeleteSupervisorId] = useState<string | null>(null);
  const [editingMemberUid, setEditingMemberUid] = useState<string | null>(null);
  const [editingMemberName, setEditingMemberName] = useState('');
  const [editingSupervisorId, setEditingSupervisorId] = useState<string | null>(null);
  const [editingSupervisorName, setEditingSupervisorName] = useState('');
  const [selectedPreviewTeacherId, setSelectedPreviewTeacherId] = useState<string>('');
  const [modalForgotMode, setModalForgotMode] = useState<boolean>(false);
  const [decryptedPinsByUid, setDecryptedPinsByUid] = useState<Record<string, string>>({});
  const [revealedPinUids, setRevealedPinUids] = useState<Record<string, boolean>>({});
  const [copiedPinUid, setCopiedPinUid] = useState<string | null>(null);

  // Owner E2EE key state
  const [keyInput, setKeyInput] = useState<string>(cloudSync.e2eeSecretKey || '');
  const [showE2eeKey, setShowE2eeKey] = useState<boolean>(false);
  const [backupDownloadedForKey, setBackupDownloadedForKey] = useState<boolean>(false);
  const [keyActionMsg, setKeyActionMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (cloudSync.e2eeSecretKey) {
      setKeyInput(cloudSync.e2eeSecretKey);
    }
  }, [cloudSync.e2eeSecretKey]);

  const teachersList = useMemo(() => resolveTeachers(state), [state]);
  const activeSupervisorsList = useMemo(() => resolveSupervisors(state), [state]);
  const effectivePreviewChoice =
    selectedPreviewTeacherId ||
    cloudSync.previewTeacherId ||
    teachersList[0]?.id ||
    '';

  const staffNameSuggestions = useMemo(() => {
    const teachers = teachersList.map((t) => t.name);
    const supervisors = activeSupervisorsList.map((s) => s.name);
    const pubNames = (cloudSync.publicStaffEntries || []).map((e) => e.label);
    return Array.from(
      new Set(['ih31', 'المستشار', 'جامع الغيابات', ...supervisors, ...teachers, ...pubNames])
    );
  }, [teachersList, activeSupervisorsList, cloudSync.publicStaffEntries]);

  const filteredRosterTeachers = useMemo(() => {
    const q = normalizeArabicText(rosterSearch);
    if (!q) return teachersList;
    return teachersList.filter(
      (t) =>
        normalizeArabicText(t.name).includes(q) ||
        normalizeArabicText(t.subject || '').includes(q)
    );
  }, [teachersList, rosterSearch]);

  const recoveryMembers = useMemo(
    () =>
      cloudSync.isAdminUser
        ? cloudSync.teamMembers.filter((m) => m.status === 'pending' && !!m.recoveryRequest)
        : [],
    [cloudSync.isAdminUser, cloudSync.teamMembers]
  );

  const parsedCsvTeachers = useMemo(
    () => parseTeachersCsvOrText(teacherCsvText),
    [teacherCsvText]
  );

  useEffect(() => {
    if (!isOpen || !cloudSync.isAdminUser || cloudSync.teamMembers.length === 0) {
      return;
    }
    const secret = cloudSync.e2eeSecretKey || loadStoredSecretKey();
    if (!secret) {
      setDecryptedPinsByUid({});
      return;
    }
    let cancelled = false;
    void (async () => {
      const nextMap: Record<string, string> = {};
      for (const m of cloudSync.teamMembers) {
        if (!m.pinCipher) continue;
        const plain = await decryptPinBackup(secret, m.pinCipher);
        if (plain) nextMap[m.uid] = plain;
      }
      if (!cancelled) {
        setDecryptedPinsByUid(nextMap);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isOpen, cloudSync.isAdminUser, cloudSync.teamMembers, cloudSync.e2eeSecretKey]);

  const copyPinShareText = async (uid: string, name: string, pin: string) => {
    try {
      await navigator.clipboard.writeText(
        `حسابك في تطبيق مسيّر الغيابات:\nالاسم: ${name}\nالرقم السري: ${pin}`
      );
      setCopiedPinUid(uid);
      setTimeout(() => setCopiedPinUid(null), 2200);
    } catch {
      // ignore clipboard errors
    }
  };

  if (!isOpen) return null;

  const handleUsernameChange = (val: string) => {
    setUsername(val);
    try {
      localStorage.setItem(USERNAME_STORAGE_KEY, val);
    } catch {
      // ignore storage failure
    }
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md max-h-[90dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#0f172a] border border-slate-700 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile drag affordance */}
        <div className="sm:hidden pt-2.5 pb-1 flex justify-center bg-[#0b1120]">
          <div className="w-10 h-1 rounded-full bg-slate-700" />
        </div>

        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-3 bg-[#0b1120]">
          <h2 className="text-base font-extrabold text-white flex items-center gap-2">
            {cloudSync.user ? (
              <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
            ) : (
              <LogIn className="w-5 h-5 text-emerald-400 shrink-0" />
            )}
            <span>{cloudSync.user ? 'حسابي والصلاحيات' : 'تسجيل الدخول'}</span>
          </h2>
          <button
            type="button"
            aria-label="إغلاق"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {cloudSync.cloudError && (
            <div className="rounded-xl bg-amber-950/45 border border-amber-500/45 px-3 py-2.5 text-xs font-bold text-amber-200">
              {cloudSync.cloudError}
            </div>
          )}

          {!cloudSync.user ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void cloudSync.onStaffPinAuth({
                  staffName: username,
                  pin: pinInput,
                  mode: modalForgotMode ? 'recovery' : 'auto',
                });
              }}
              className="space-y-3.5"
            >
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-300">اسم المستخدم</label>
                <select
                  value={staffNameSuggestions.includes(username) ? username : ''}
                  onChange={(e) => {
                    if (e.target.value) handleUsernameChange(e.target.value);
                  }}
                  className="w-full min-h-[44px] px-3 bg-slate-950 border border-slate-700 rounded-xl text-xs font-bold text-white"
                >
                  <option value="">-- اختر اسمك بسرعة أو اكتبه بالأسفل --</option>
                  {staffNameSuggestions.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => handleUsernameChange(e.target.value)}
                  placeholder="اختر أو اكتب اسمك المدرج..."
                  className="w-full min-h-[44px] px-3 bg-slate-950 border border-slate-700 rounded-xl text-sm font-bold text-white"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-300">
                  {modalForgotMode ? 'الرقم السري الجديد من اختيارك' : 'الرقم السري من اختيارك'}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type={showPin ? 'text' : 'password'}
                    autoComplete={modalForgotMode ? 'new-password' : 'current-password'}
                    dir="ltr"
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value)}
                    placeholder="••••••••"
                    className="flex-1 min-h-[44px] px-3 bg-slate-950 border border-slate-700 rounded-xl text-sm font-mono-num font-bold text-white"
                  />
                  <button
                    type="button"
                    aria-label={showPin ? 'إخفاء الرقم السري' : 'إظهار الرقم السري'}
                    onClick={() => setShowPin((v) => !v)}
                    className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-950 border border-slate-700 text-slate-300 flex items-center justify-center shrink-0"
                  >
                    {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <button
                  type="submit"
                  disabled={cloudSync.cloudBusy}
                  className={`w-full min-h-[48px] px-4 rounded-xl text-slate-950 text-sm font-extrabold flex items-center justify-center gap-2 transition-colors disabled:opacity-60 ${
                    modalForgotMode
                      ? 'bg-amber-400 hover:bg-amber-300'
                      : 'bg-emerald-500 hover:bg-emerald-400'
                  }`}
                >
                  <KeyRound className="w-4 h-4 shrink-0" />
                  <span>
                    {cloudSync.cloudBusy
                      ? 'جاري المعالجة...'
                      : modalForgotMode
                        ? 'إرسال طلب استرجاع كلمة السر'
                        : 'دخول'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={cloudSync.cloudBusy}
                  onClick={() => {
                    setModalForgotMode((v) => !v);
                    setPinInput('');
                  }}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-amber-300 text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <HelpCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {modalForgotMode
                      ? 'العودة إلى تسجيل الدخول المعتاد'
                      : 'هل نسيت كلمة السر؟ (استرجاع الرقم السري)'}
                  </span>
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              {/* Signed-in identity header */}
              <div className="border-b border-slate-800 pb-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-extrabold text-white truncate">
                      {cloudSync.member?.displayLabel || username || 'حسابك'}
                    </div>
                    <div className="text-xs font-bold leading-snug">
                      {cloudSync.isAdminUser ? (
                        <span className="text-emerald-300">المالك · كل الصلاحيات مفعّلة ✓</span>
                      ) : cloudSync.member?.status === 'revoked' ? (
                        <span className="text-rose-300">الحساب موقوف من الإدارة</span>
                      ) : cloudSync.member?.status === 'pending' ? (
                        <span className="text-amber-300">انتظر حتى يتم قبولك</span>
                      ) : cloudSync.member?.role === 'staff_admin' ? (
                        <span className="text-cyan-300">المستشار · كامل الصلاحيات عدا القاعات ✓</span>
                      ) : (
                        <span className="text-slate-300">أستاذ / جامع غيابات · التلاميذ فقط 🔒</span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {cloudSync.cloudReady && cloudSync.onRefreshCloud && (
                    <button
                      type="button"
                      disabled={cloudSync.isRefreshingCloud || cloudSync.cloudBusy}
                      onClick={() => void cloudSync.onRefreshCloud?.()}
                      className="flex-1 min-h-[36px] px-3 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 disabled:opacity-50 text-sky-200 text-xs font-extrabold flex items-center justify-center gap-1.5"
                      title="جلب أحدث الغيابات من السحابة الآن"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 shrink-0 ${cloudSync.isRefreshingCloud ? 'animate-spin' : ''}`}
                      />
                      <span>{cloudSync.isRefreshingCloud ? 'جاري...' : 'مزامنة'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void cloudSync.onSignOut()}
                    className="flex-1 min-h-[36px] px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-extrabold flex items-center justify-center gap-1.5"
                  >
                    <LogOut className="w-3.5 h-3.5 shrink-0" />
                    <span>خروج</span>
                  </button>
                </div>
              </div>

              {cloudSync.isAdminUser && !cloudSync.workspace && (
                <button
                  type="button"
                  disabled={cloudSync.cloudBusy}
                  onClick={() => void cloudSync.onRetryAdminSetup()}
                  className="w-full min-h-[46px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-extrabold"
                >
                  {cloudSync.cloudBusy ? 'جاري التفعيل...' : 'تفعيل حساب الإدارة الآن ✓'}
                </button>
              )}

              {!cloudSync.isAdminUser && !cloudSync.member && (
                <button
                  type="button"
                  disabled={cloudSync.cloudBusy || !cloudSync.workspace}
                  onClick={() => void cloudSync.onRequestJoin(username)}
                  className="w-full min-h-[46px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-extrabold"
                >
                  {cloudSync.workspace
                    ? 'إرسال طلب التفعيل للإدارة'
                    : 'بانتظار تفعيل مساحة المؤسسة'}
                </button>
              )}

              {!cloudSync.isAdminUser && cloudSync.member?.status === 'pending' && (
                <div className="rounded-xl bg-amber-950/35 border border-amber-500/45 p-3 text-xs font-bold text-amber-200 leading-relaxed">
                  مرحبًا بك! انتظر حتى يتم قبولك — سيُفتح حسابك تلقائيًا فور تفعيله من الإدارة.
                </div>
              )}

              {!cloudSync.isAdminUser && cloudSync.member?.status === 'revoked' && (
                <div className="rounded-xl bg-rose-950/40 border border-rose-500/45 p-3 text-xs font-bold text-rose-200">
                  تم إيقاف صلاحية هذا الحساب من طرف الإدارة.
                </div>
              )}

              {/* Owner Team Approvals & Promotions Panel */}
              {cloudSync.isAdminUser && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-white">
                      طاقم المؤسسة وطلبات التسجيل ({cloudSync.teamMembers.length})
                    </span>
                    <span className="text-[11px] font-bold text-emerald-300 flex items-center gap-1 shrink-0">
                      <Lock className="w-3 h-3 shrink-0" />
                      <span>
                        {cloudSync.pendingTeamCount > 0
                          ? `${cloudSync.pendingTeamCount} طلب جديد`
                          : 'تحديث تلقائي'}
                      </span>
                    </span>
                  </div>

                  {cloudSync.teamMembers.length === 0 ? (
                    <p className="text-xs font-semibold text-slate-400 leading-relaxed">
                      لا توجد طلبات مسجّلة بعد — عندما يسجّل المستشار أو الأساتذة بأسمائهم وأرقامهم السرية ستظهر أسماؤهم هنا للموافقة أو الحذف بضغطة زر.
                    </p>
                  ) : (
                    <>
                      <p className="text-[10px] font-semibold text-slate-400 leading-snug">
                        اضغط على أي عضو مفعّل لإظهار الصلاحيات أو الإيقاف أو الحذف.
                      </p>
                      <div className="divide-y divide-slate-800/85 border-t border-slate-800/85 max-h-[55vh] overflow-y-auto">
                      {cloudSync.teamMembers.map((m) => {
                        const isSelf = m.uid === cloudSync.user?.uid;
                        const isRootOwnerRow = m.uid === cloudSync.workspace?.ownerUid;
                        const canModifyRow =
                          !isSelf && !isRootOwnerRow && (cloudSync.isRootOwner || m.role !== 'admin');
                        const isPermsExpanded = expandedPermsUid === m.uid;
                        const memberPerms = resolveMemberPermissions(
                          { ...m, status: 'approved' },
                          m.role === 'admin'
                        );
                        const enabledCount = Object.values(memberPerms).filter(Boolean).length;
                        const roleSummary =
                          m.role === 'admin'
                            ? 'المالك'
                            : m.role === 'staff_admin'
                              ? 'مستشار / إداري'
                              : memberPerms.bypassDutyLock
                                ? 'جامع غيابات (كل القاعات)'
                                : 'أستاذ (قاعاته فقط)';

                        const applyPermissionsUpdate = (nextPerms: MemberPermissions) => {
                          const nextRole =
                            m.role === 'admin' ? 'admin' : deriveRoleFromPermissions(nextPerms);
                          const nextStatus: 'approved' | 'revoked' =
                            m.status === 'revoked' ? 'revoked' : 'approved';
                          void cloudSync.onUpdateMemberStatus(
                            m.uid,
                            nextStatus,
                            nextRole,
                            m.displayLabel,
                            nextPerms
                          );
                        };

                        const matchedStaff = matchOfficialStaffMember(m.displayLabel, state);
                        const normLabel = normalizeArabicText(m.displayLabel);
                        const looksLikeAdvisor =
                          m.role === 'staff_admin' ||
                          normLabel.includes('مستشار') ||
                          normLabel.includes('مدير') ||
                          normLabel.includes('ناظر');
                        const looksLikeSupervisor =
                          !looksLikeAdvisor &&
                          (matchedStaff?.kind === 'supervisor' ||
                            normLabel.includes('مشرف') ||
                            normLabel.includes('جامع') ||
                            normLabel.includes('مراقب'));
                        const hasAssignedClasses =
                          Array.isArray(m.assignedClasses) && m.assignedClasses.length > 0;
                        const isBrokenUnassignedCollector =
                          m.status === 'approved' &&
                          m.role === 'collector' &&
                          !memberPerms.bypassDutyLock &&
                          !hasAssignedClasses;

                        const suggestedApprovePreset: {
                          role: CloudMemberRole;
                          perms: MemberPermissions;
                          buttonLabel: string;
                        } = m.permissions && m.role === 'staff_admin'
                          ? {
                              role: 'staff_admin',
                              perms: m.permissions,
                              buttonLabel: 'قبول كمستشار',
                            }
                          : looksLikeAdvisor
                            ? {
                                role: 'staff_admin',
                                perms: getDefaultPermissionsForRole('staff_admin'),
                                buttonLabel: 'قبول كمستشار',
                              }
                            : looksLikeSupervisor || matchedStaff?.kind !== 'teacher'
                              ? {
                                  role: 'collector',
                                  perms: getDefaultPermissionsForRole('collector', {
                                    bypassDutyLock: true,
                                  }),
                                  buttonLabel: 'قبول (كل القاعات)',
                                }
                              : {
                                  role: 'collector',
                                  perms: getDefaultPermissionsForRole('collector', {
                                    bypassDutyLock: false,
                                  }),
                                  buttonLabel: 'موافقة (أستاذ)',
                                };

                        const isActionsOpen =
                          m.status !== 'approved' ||
                          expandedMemberActionsUid === m.uid ||
                          isPermsExpanded ||
                          editingMemberUid === m.uid ||
                          confirmDeleteUid === m.uid ||
                          isBrokenUnassignedCollector;

                        return (
                          <div
                            key={m.uid}
                            className="py-2 px-0.5 text-xs space-y-1.5"
                          >
                            <div className="flex flex-col gap-1.5">
                              <div className="w-full space-y-0.5">
                                {editingMemberUid === m.uid ? (
                                  <form
                                    onSubmit={(e) => {
                                      e.preventDefault();
                                      const trimmed = editingMemberName.trim();
                                      if (trimmed.length < 2) return;
                                      setEditingMemberUid(null);
                                      void cloudSync.onRenameMember?.(m.uid, trimmed);
                                    }}
                                    className="flex flex-wrap items-center gap-1.5 mb-1"
                                  >
                                    <input
                                      type="text"
                                      autoFocus
                                      value={editingMemberName}
                                      onChange={(e) => setEditingMemberName(e.target.value)}
                                      placeholder="الاسم الجديد..."
                                      className="min-w-[140px] flex-1 min-h-[34px] px-2.5 rounded-lg bg-slate-950 border border-sky-500/60 text-xs font-bold text-white"
                                    />
                                    <button
                                      type="submit"
                                      disabled={cloudSync.cloudBusy || editingMemberName.trim().length < 2}
                                      className="min-h-[34px] px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-[11px] font-extrabold"
                                    >
                                      حفظ
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingMemberUid(null)}
                                      className="min-h-[34px] px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-bold"
                                    >
                                      إلغاء
                                    </button>
                                  </form>
                                ) : (
                                  <div className="flex items-center justify-between gap-2">
                                    <div
                                      onClick={() => {
                                        if (canModifyRow && m.status === 'approved') {
                                          setExpandedMemberActionsUid(
                                            expandedMemberActionsUid === m.uid ? null : m.uid
                                          );
                                          if (expandedMemberActionsUid === m.uid && isPermsExpanded) {
                                            setExpandedPermsUid(null);
                                          }
                                        }
                                      }}
                                      className={`min-w-0 flex-1 ${canModifyRow && m.status === 'approved' ? 'cursor-pointer' : ''}`}
                                    >
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        <span className="text-sm font-extrabold text-white truncate">
                                          {m.displayLabel}
                                          {isSelf && ' (أنت)'}
                                        </span>
                                        {m.recoveryRequest && m.status === 'pending' && (
                                          <span className="text-amber-300 text-[10px] font-extrabold shrink-0">
                                            · نسي السر 🔑
                                          </span>
                                        )}
                                      </div>
                                      <div className="text-[11px] font-bold text-slate-400 leading-tight truncate">
                                        <span
                                          className={
                                            m.role === 'admin'
                                              ? 'text-emerald-300'
                                              : m.role === 'staff_admin'
                                                ? 'text-cyan-300'
                                                : 'text-slate-300'
                                          }
                                        >
                                          {roleSummary}
                                        </span>{' '}
                                        ·{' '}
                                        <span
                                          className={
                                            m.status === 'approved'
                                              ? 'text-emerald-300'
                                              : m.status === 'pending'
                                                ? 'text-amber-300'
                                                : 'text-rose-300'
                                          }
                                        >
                                          {m.status === 'approved'
                                            ? 'مفعّل'
                                            : m.status === 'pending'
                                              ? 'طلب جديد'
                                              : 'موقوف'}
                                        </span>
                                        {m.role !== 'admin' && (
                                          <span className="text-slate-400 font-mono-num">
                                            {' '}
                                            · {enabledCount}/{MEMBER_PERMISSION_ITEMS.length}
                                          </span>
                                        )}
                                      </div>
                                    </div>

                                    <div className="flex items-center gap-1 shrink-0">
                                      {canModifyRow && cloudSync.onRenameMember && isActionsOpen && (
                                        <button
                                          type="button"
                                          disabled={cloudSync.cloudBusy}
                                          onClick={() => {
                                            setEditingMemberUid(m.uid);
                                            setEditingMemberName(m.displayLabel);
                                          }}
                                          title="تعديل الاسم"
                                          aria-label="تعديل الاسم"
                                          className="min-h-[30px] w-7 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-sky-300 flex items-center justify-center shrink-0"
                                        >
                                          <Pencil className="w-3.5 h-3.5" />
                                        </button>
                                      )}
                                      {canModifyRow && m.status === 'approved' && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setExpandedMemberActionsUid(
                                              isActionsOpen ? null : m.uid
                                            );
                                            if (isActionsOpen && isPermsExpanded) {
                                              setExpandedPermsUid(null);
                                            }
                                          }}
                                          aria-label="إدارة العضو"
                                          title="إدارة العضو"
                                          className={`min-h-[30px] px-2 rounded-lg text-[11px] font-bold flex items-center gap-1 shrink-0 transition-colors ${
                                            isActionsOpen
                                              ? 'bg-sky-500/20 text-sky-200'
                                              : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
                                          }`}
                                        >
                                          <SlidersHorizontal className="w-3 h-3" />
                                          <span>{isActionsOpen ? 'إغلاق' : 'إدارة'}</span>
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                )}
                              </div>

                              {canModifyRow && isActionsOpen && (
                                <div
                                  className={`w-full pt-1 gap-1.5 ${
                                    m.status === 'approved' && confirmDeleteUid !== m.uid
                                      ? 'grid grid-cols-3'
                                      : 'flex flex-wrap items-center'
                                  }`}
                                >
                                  <button
                                    type="button"
                                    disabled={cloudSync.cloudBusy}
                                    onClick={() =>
                                      setExpandedPermsUid(isPermsExpanded ? null : m.uid)
                                    }
                                    className={`min-h-[32px] px-2 rounded-lg border text-[11px] font-extrabold flex items-center justify-center gap-1 whitespace-nowrap transition-colors ${
                                      isPermsExpanded
                                        ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                                        : 'bg-cyan-500/15 hover:bg-cyan-500/25 border-cyan-400/50 text-cyan-200'
                                    }`}
                                  >
                                    <SlidersHorizontal className="w-3 h-3 shrink-0" />
                                    <span>الصلاحيات</span>
                                  </button>

                                  {m.status !== 'approved' ? (
                                    <>
                                      <button
                                        type="button"
                                        disabled={cloudSync.cloudBusy}
                                        onClick={() =>
                                          void cloudSync.onUpdateMemberStatus(
                                            m.uid,
                                            'approved',
                                            suggestedApprovePreset.role,
                                            m.displayLabel,
                                            suggestedApprovePreset.perms
                                          )
                                        }
                                        className="min-h-[32px] px-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-extrabold flex items-center justify-center gap-1 whitespace-nowrap"
                                      >
                                        <UserCheck className="w-3 h-3 shrink-0" />
                                        <span>{suggestedApprovePreset.buttonLabel}</span>
                                      </button>
                                      {suggestedApprovePreset.role !== 'staff_admin' && (
                                        <button
                                          type="button"
                                          disabled={cloudSync.cloudBusy}
                                          onClick={() =>
                                            void cloudSync.onUpdateMemberStatus(
                                              m.uid,
                                              'approved',
                                              'staff_admin',
                                              m.displayLabel,
                                              getDefaultPermissionsForRole('staff_admin')
                                            )
                                          }
                                          className="min-h-[32px] px-2 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/50 text-cyan-200 text-[11px] font-extrabold whitespace-nowrap"
                                        >
                                          كمستشار
                                        </button>
                                      )}
                                    </>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={cloudSync.cloudBusy}
                                      onClick={() =>
                                        void cloudSync.onUpdateMemberStatus(
                                          m.uid,
                                          'revoked',
                                          m.role === 'admin' ? 'collector' : m.role,
                                          m.displayLabel,
                                          memberPerms
                                        )
                                      }
                                      className="min-h-[32px] px-2 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-200 text-[11px] font-extrabold flex items-center justify-center gap-1 whitespace-nowrap"
                                    >
                                      <UserX className="w-3 h-3 shrink-0" />
                                      <span>إيقاف</span>
                                    </button>
                                  )}

                                  {confirmDeleteUid === m.uid ? (
                                    <div className="flex items-center gap-1">
                                      <button
                                        type="button"
                                        disabled={cloudSync.cloudBusy}
                                        onClick={() => {
                                          setConfirmDeleteUid(null);
                                          void cloudSync.onRemoveMember(m.uid, m.displayLabel);
                                        }}
                                        className="min-h-[32px] px-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-extrabold whitespace-nowrap"
                                      >
                                        تأكيد الحذف
                                      </button>
                                      <button
                                        type="button"
                                        disabled={cloudSync.cloudBusy}
                                        onClick={() => setConfirmDeleteUid(null)}
                                        className="min-h-[32px] px-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-bold whitespace-nowrap"
                                      >
                                        إلغاء
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={cloudSync.cloudBusy}
                                      onClick={() => setConfirmDeleteUid(m.uid)}
                                      className="min-h-[32px] px-2 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 border border-rose-500/40 text-rose-200 text-[11px] font-extrabold flex items-center justify-center gap-1 whitespace-nowrap"
                                    >
                                      <Trash2 className="w-3 h-3 shrink-0" />
                                      <span>حذف</span>
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>

                            {canModifyRow && isBrokenUnassignedCollector && (
                              <div className="rounded-lg bg-amber-950/60 border border-amber-500/60 px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                <span className="font-bold text-amber-200">
                                  ⚠ هذا الحساب بدون أقسام مسندة ولن تصل غياباته للسحابة — فعّله:
                                </span>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={cloudSync.cloudBusy}
                                    onClick={() =>
                                      void cloudSync.onUpdateMemberStatus(
                                        m.uid,
                                        'approved',
                                        'staff_admin',
                                        m.displayLabel,
                                        getDefaultPermissionsForRole('staff_admin')
                                      )
                                    }
                                    className="px-2.5 py-1 rounded-md bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-extrabold"
                                  >
                                    تفعيل كمستشار
                                  </button>
                                  <button
                                    type="button"
                                    disabled={cloudSync.cloudBusy}
                                    onClick={() =>
                                      void cloudSync.onUpdateMemberStatus(
                                        m.uid,
                                        'approved',
                                        'collector',
                                        m.displayLabel,
                                        getDefaultPermissionsForRole('collector', {
                                          bypassDutyLock: true,
                                        })
                                      )
                                    }
                                    className="px-2.5 py-1 rounded-md bg-sky-400 hover:bg-sky-300 text-slate-950 font-extrabold"
                                  >
                                    فتح كل القاعات
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* Owner PIN recovery/inspection row for non-root staff */}
                            {canModifyRow && decryptedPinsByUid[m.uid] && (
                              <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-slate-950/80 border border-slate-800/80 text-[11px]">
                                <div className="flex items-center gap-1.5 text-slate-300">
                                  <KeyRound className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                                  <span className="font-bold">الرقم السري:</span>
                                  <span className="font-mono-num font-extrabold text-emerald-300 tracking-wider">
                                    {revealedPinUids[m.uid]
                                      ? decryptedPinsByUid[m.uid]
                                      : '••••••••'}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setRevealedPinUids((prev) => ({
                                        ...prev,
                                        [m.uid]: !prev[m.uid],
                                      }))
                                    }
                                    className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold flex items-center gap-1"
                                  >
                                    {revealedPinUids[m.uid] ? (
                                      <EyeOff className="w-3 h-3" />
                                    ) : (
                                      <Eye className="w-3 h-3" />
                                    )}
                                    <span>{revealedPinUids[m.uid] ? 'إخفاء' : 'إظهار'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void copyPinShareText(
                                        m.uid,
                                        m.displayLabel,
                                        decryptedPinsByUid[m.uid]
                                      )
                                    }
                                    className="px-2 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200 font-extrabold flex items-center gap-1"
                                  >
                                    {copiedPinUid === m.uid ? (
                                      <>
                                        <Check className="w-3 h-3" />
                                        <span>تم النسخ</span>
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="w-3 h-3" />
                                        <span>نسخ للأستاذ</span>
                                      </>
                                    )}
                                  </button>
                                </div>
                              </div>
                            )}

                            {canModifyRow && isPermsExpanded && (
                              <div className="pt-2.5 border-t border-slate-800 space-y-2.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-[11px] font-bold text-slate-400 ml-1">
                                    قوالب جاهزة:
                                  </span>
                                  <button
                                    type="button"
                                    disabled={cloudSync.cloudBusy}
                                    onClick={() =>
                                      applyPermissionsUpdate(
                                        getDefaultPermissionsForRole('collector', {
                                          bypassDutyLock: false,
                                        })
                                      )
                                    }
                                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-extrabold border border-slate-700"
                                  >
                                    أستاذ (قاعاته فقط)
                                  </button>
                                  <button
                                    type="button"
                                    disabled={cloudSync.cloudBusy}
                                    onClick={() =>
                                      applyPermissionsUpdate(
                                        getDefaultPermissionsForRole('collector', {
                                          bypassDutyLock: true,
                                        })
                                      )
                                    }
                                    className="px-2.5 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-200 text-[11px] font-extrabold border border-sky-500/40"
                                  >
                                    جامع غيابات (كل القاعات)
                                  </button>
                                  <button
                                    type="button"
                                    disabled={cloudSync.cloudBusy}
                                    onClick={() =>
                                      applyPermissionsUpdate(
                                        getDefaultPermissionsForRole('staff_admin')
                                      )
                                    }
                                    className="px-2.5 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 text-[11px] font-extrabold border border-cyan-500/40"
                                  >
                                    مستشار (عدا القاعات)
                                  </button>
                                  <button
                                    type="button"
                                    disabled={cloudSync.cloudBusy}
                                    onClick={() =>
                                      applyPermissionsUpdate({
                                        recordStudentAbsences: true,
                                        bypassDutyLock: true,
                                        viewDailyReport: true,
                                        manageStaffAbsences: true,
                                        manageNoticesAndYesterday: true,
                                        manageStudentsAndRoster: true,
                                        manageRoomsAndSchedules: true,
                                        viewTeacherNotes: true,
                                      })
                                    }
                                    className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 text-[11px] font-extrabold border border-emerald-500/50"
                                  >
                                    كل الصلاحيات (8/8)
                                  </button>
                                </div>

                                <div className="grid grid-cols-1 gap-1.5">
                                  {MEMBER_PERMISSION_ITEMS.map((item) => {
                                    const enabled = memberPerms[item.key];
                                    return (
                                      <button
                                        key={item.key}
                                        type="button"
                                        disabled={cloudSync.cloudBusy}
                                        onClick={() => {
                                          const enablingElevated =
                                            !enabled &&
                                            (item.key === 'viewDailyReport' ||
                                              item.key === 'manageStaffAbsences' ||
                                              item.key === 'manageNoticesAndYesterday' ||
                                              item.key === 'manageStudentsAndRoster' ||
                                              item.key === 'manageRoomsAndSchedules');
                                          const nextPerms: MemberPermissions = {
                                            ...memberPerms,
                                            [item.key]: !enabled,
                                            ...(enablingElevated ? { bypassDutyLock: true } : {}),
                                          };
                                          applyPermissionsUpdate(nextPerms);
                                        }}
                                        className={`w-full text-right px-2.5 py-2 rounded-lg border flex items-center justify-between gap-2 transition-colors ${
                                          enabled
                                            ? 'bg-emerald-950/35 border-emerald-500/50 text-white'
                                            : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700'
                                        }`}
                                      >
                                        <div className="min-w-0">
                                          <div className="text-[11px] font-extrabold">
                                            {item.label}
                                          </div>
                                          <div className="text-[10px] text-slate-400 leading-snug">
                                            {item.description}
                                          </div>
                                        </div>
                                        <span
                                          className={`px-2 py-1 rounded-md text-[10px] font-extrabold shrink-0 ${
                                            enabled
                                              ? 'bg-emerald-500 text-slate-950'
                                              : 'bg-slate-800 text-slate-400'
                                          }`}
                                        >
                                          {enabled ? 'مسموح ✓' : 'ممنوع'}
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* Owner-only: Preview as Teacher, Links, Teachers Roster & Supervisors Roster */}
              {cloudSync.isAdminUser && (
                <>
                  {cloudSync.onSetPreviewTeacherId && teachersList.length > 0 && (
                    <div className="rounded-2xl bg-gradient-to-br from-sky-950/60 via-slate-950 to-slate-950 border border-sky-500/40 p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-white flex items-center gap-1.5">
                          <Eye className="w-4 h-4 text-sky-400 shrink-0" />
                          <span>معاينة التطبيق بواجهة الأستاذ</span>
                        </span>
                        {cloudSync.previewTeacherId && (
                          <button
                            type="button"
                            onClick={() => {
                              cloudSync.onSetPreviewTeacherId?.(null);
                              onClose();
                            }}
                            className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-extrabold"
                          >
                            الرجوع لواجهة المالك
                          </button>
                        )}
                      </div>
                      <p className="text-[11px] font-semibold text-slate-300 leading-relaxed">
                        جرّب بنفسك كيف تظهر القاعة المباشرة والتدرج اللوني الصباحي/المسائي وشريط التقدم عند دخول الأستاذ.
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          aria-label="اختر الأستاذ للمعاينة"
                          value={effectivePreviewChoice}
                          onChange={(e) => setSelectedPreviewTeacherId(e.target.value)}
                          className="flex-1 min-w-[160px] min-h-[40px] px-2.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold text-white"
                        >
                          {teachersList.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name} ({t.subject})
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => {
                            if (!effectivePreviewChoice) return;
                            cloudSync.onSetPreviewTeacherId?.(effectivePreviewChoice);
                            onClose();
                          }}
                          className="min-h-[40px] px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap shrink-0"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>دخول كأستاذ</span>
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="rounded-2xl bg-slate-950 border border-slate-800 p-3.5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-white flex items-center gap-1.5">
                        <KeyRound className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span>مفتاح التشفير والبيانات السحابية الآمنة</span>
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold ${
                          cloudSync.e2eeSecretKey && cloudSync.keyMatchesWorkspace
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : cloudSync.e2eeSecretKey
                              ? 'bg-amber-500/20 text-amber-200 border border-amber-500/40'
                              : 'bg-rose-500/20 text-rose-200 border border-rose-500/40'
                        }`}
                      >
                        {cloudSync.e2eeSecretKey && cloudSync.keyMatchesWorkspace
                          ? 'مفعّل ومتطابق ✓'
                          : cloudSync.e2eeSecretKey
                            ? 'غير مطابق للسحابة'
                            : 'غير مُدخل على هذا الجهاز'}
                      </span>
                    </div>

                    <p className="text-[11px] font-semibold text-slate-300 leading-relaxed">
                      يُحفظ مفتاح التشفير على جهازك فقط لحماية النسخ الاحتياطية لأرقام الطاقم. قبل تغيير المفتاح، قم بتنزيل نسخة احتياطية كاملة لحماية سجل المدرسة.
                    </p>

                    {cloudSync.onDownloadFullBackupBeforeKeyChange && (
                      <button
                        type="button"
                        onClick={() => {
                          cloudSync.onDownloadFullBackupBeforeKeyChange?.();
                          setBackupDownloadedForKey(true);
                          setKeyActionMsg({
                            ok: true,
                            text: 'تم تنزيل النسخة الاحتياطية الكاملة (.txt + .json) — يمكنك الآن حفظ المفتاح بأمان ✓',
                          });
                        }}
                        className={`w-full min-h-[40px] px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
                          backupDownloadedForKey
                            ? 'bg-emerald-500/20 border border-emerald-400 text-emerald-200'
                            : 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                        }`}
                      >
                        <Download className="w-4 h-4 shrink-0" />
                        <span>
                          {backupDownloadedForKey
                            ? 'تم حفظ النسخة الاحتياطية الكاملة ✓'
                            : '1. تحميل نسخة احتياطية كاملة (.txt + .json) أولاً'}
                        </span>
                      </button>
                    )}

                    <div className="space-y-2">
                      <label className="block text-[11px] font-bold text-slate-400">
                        مفتاح التشفير الحالي / الجديد للمؤسسة:
                      </label>
                      <div className="flex items-center gap-1.5">
                        <input
                          type={showE2eeKey ? 'text' : 'password'}
                          dir="ltr"
                          value={keyInput}
                          onChange={(e) => setKeyInput(e.target.value)}
                          placeholder="أدخل مفتاح التشفير السري (12 حرفًا فأكثر)..."
                          className="flex-1 min-h-[38px] px-2.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-mono-num font-bold text-white"
                        />
                        <button
                          type="button"
                          onClick={() => setShowE2eeKey((v) => !v)}
                          aria-label={showE2eeKey ? 'إخفاء المفتاح' : 'إظهار المفتاح'}
                          className="min-h-[38px] min-w-[38px] rounded-xl bg-slate-900 border border-slate-700 text-slate-300 flex items-center justify-center"
                        >
                          {showE2eeKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    {keyActionMsg && (
                      <div
                        className={`rounded-xl px-3 py-2 text-[11px] font-bold border ${
                          keyActionMsg.ok
                            ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-200'
                            : 'bg-rose-950/50 border-rose-500/40 text-rose-200'
                        }`}
                      >
                        {keyActionMsg.text}
                      </div>
                    )}

                    {cloudSync.onSaveE2eeSecretKey && (
                      <button
                        type="button"
                        disabled={cloudSync.cloudBusy || !backupDownloadedForKey || keyInput.trim().length < 6}
                        onClick={async () => {
                          if (!cloudSync.onSaveE2eeSecretKey) return;
                          const res = await cloudSync.onSaveE2eeSecretKey(keyInput.trim());
                          setKeyActionMsg({
                            ok: res.ok,
                            text: res.ok
                              ? 'تم حفظ وتفعيل مفتاح التشفير بنجاح ✓'
                              : res.error || 'تعذر حفظ المفتاح.',
                          });
                        }}
                        className="w-full min-h-[38px] px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-45 text-slate-950 text-[11px] font-extrabold flex items-center justify-center gap-1.5"
                      >
                        <Lock className="w-3.5 h-3.5 shrink-0" />
                        <span>2. حفظ وتفعيل المفتاح</span>
                      </button>
                    )}

                    {!backupDownloadedForKey && (
                      <div className="flex items-center gap-1.5 text-[10px] font-bold text-amber-300">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>اضغط أولاً على زر «تحميل نسخة احتياطية كاملة» لتفعيل زر حفظ المفتاح.</span>
                      </div>
                    )}

                  </div>

                  <div className="rounded-2xl bg-slate-950 border border-slate-800 p-3.5 space-y-2.5">
                    <button
                      type="button"
                      onClick={() => setRosterOpen((v) => !v)}
                      className="w-full flex items-center justify-between gap-2 text-right"
                    >
                      <span className="text-xs font-extrabold text-white flex flex-wrap items-center gap-1.5">
                        <Users className="w-4 h-4 text-sky-400 shrink-0" />
                        <span>معلومات الأساتذة وقائمة التسجيل ({teachersList.length})</span>
                        {recoveryMembers.length > 0 && (
                          <span className="px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-400/50 text-amber-200 text-[10px] font-extrabold">
                            {recoveryMembers.length} طلب استرجاع 🔑
                          </span>
                        )}
                      </span>
                      <span className="text-[11px] font-extrabold text-sky-300 shrink-0">
                        {rosterOpen ? 'إغلاق' : 'عرض / إدارة'}
                      </span>
                    </button>

                    {rosterOpen && (
                      <div className="space-y-2.5 pt-2 border-t border-slate-800">
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (newTeacherName.trim().length < 2) return;
                            cloudSync.onAddOfficialTeacher(
                              newTeacherName.trim(),
                              newTeacherSubject.trim() || 'غير ذلك'
                            );
                            setNewTeacherName('');
                            setNewTeacherSubject('');
                          }}
                          className="flex flex-wrap gap-1.5"
                        >
                          <input
                            type="text"
                            value={newTeacherName}
                            onChange={(e) => setNewTeacherName(e.target.value)}
                            placeholder="الاسم واللقب..."
                            className="flex-1 min-w-[120px] min-h-[38px] px-2.5 rounded-lg bg-slate-900 border border-slate-700 text-xs font-bold text-white"
                          />
                          <input
                            type="text"
                            value={newTeacherSubject}
                            onChange={(e) => setNewTeacherSubject(e.target.value)}
                            placeholder="المادة..."
                            className="w-28 min-h-[38px] px-2.5 rounded-lg bg-slate-900 border border-slate-700 text-xs font-bold text-white"
                          />
                          <button
                            type="submit"
                            className="min-h-[38px] px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold flex items-center gap-1 shrink-0"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>إضافة</span>
                          </button>
                        </form>

                        {cloudSync.onImportTeachersBulk && (
                          <div className="space-y-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setTeacherCsvOpen((v) => !v)}
                                className="min-h-[34px] px-2.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/40 text-sky-200 text-[11px] font-extrabold flex items-center gap-1"
                              >
                                <ClipboardPaste className="w-3.5 h-3.5" />
                                <span>{teacherCsvOpen ? 'إغلاق استيراد CSV' : 'استيراد أساتذة (CSV / لصق)'}</span>
                              </button>
                              <label className="min-h-[34px] px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer">
                                <Upload className="w-3.5 h-3.5" />
                                <span>رفع ملف CSV</span>
                                <input
                                  type="file"
                                  accept=".csv,.txt,text/csv,text/plain"
                                  className="hidden"
                                  onChange={async (e) => {
                                    const f = e.target.files?.[0];
                                    if (!f) return;
                                    const txt = await f.text();
                                    setTeacherCsvText(txt);
                                    setTeacherCsvOpen(true);
                                    e.target.value = '';
                                  }}
                                />
                              </label>
                            </div>

                            {teacherCsvOpen && (
                              <div className="rounded-xl bg-slate-900 border border-slate-700 p-2.5 space-y-2">
                                <p className="text-[10px] font-semibold text-slate-300 leading-relaxed">
                                  ألصق سطراً لكل أستاذ بصيغة: <span className="font-mono-num text-emerald-300">الاسم الكامل, المادة</span> (يدعم الفاصلة أو Tab أو شرطة <span className="font-mono-num">-</span>).
                                </p>
                                <textarea
                                  rows={4}
                                  value={teacherCsvText}
                                  onChange={(e) => setTeacherCsvText(e.target.value)}
                                  placeholder={'مثال:\nبن علي محمد, رياضيات\nقاسمي سارة, لغة عربية'}
                                  className="w-full p-2 rounded-lg bg-slate-950 border border-slate-800 text-xs font-semibold text-white"
                                />
                                {parsedCsvTeachers.length > 0 && (
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-[11px] font-extrabold text-emerald-300">
                                      تم رصد {parsedCsvTeachers.length} أستاذًا ✓
                                    </span>
                                    <div className="flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          cloudSync.onImportTeachersBulk?.(parsedCsvTeachers, 'merge');
                                          setTeacherCsvText('');
                                          setTeacherCsvOpen(false);
                                        }}
                                        className="min-h-[32px] px-2.5 rounded-lg bg-emerald-500 text-slate-950 text-[11px] font-extrabold"
                                      >
                                        دمج مع القائمة
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          cloudSync.onImportTeachersBulk?.(parsedCsvTeachers, 'replace');
                                          setTeacherCsvText('');
                                          setTeacherCsvOpen(false);
                                        }}
                                        className="min-h-[32px] px-2.5 rounded-lg bg-amber-500 text-slate-950 text-[11px] font-extrabold"
                                      >
                                        استبدال القائمة
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        <input
                          type="text"
                          value={rosterSearch}
                          onChange={(e) => setRosterSearch(e.target.value)}
                          placeholder="بحث في معلومات الأساتذة..."
                          className="w-full min-h-[36px] px-2.5 rounded-lg bg-slate-900 border border-slate-800 text-xs text-white"
                        />

                        <div className="max-h-64 overflow-y-auto divide-y divide-slate-800 rounded-xl border border-slate-800">
                          {filteredRosterTeachers.map((t) => {
                            const normT = normalizeStaffLoginName(t.name);
                            const matchedMem =
                              cloudSync.teamMembers.find(
                                (m) =>
                                  normalizeStaffLoginName(m.displayLabel) === normT &&
                                  m.status === 'pending' &&
                                  !!m.recoveryRequest
                              ) ||
                              cloudSync.teamMembers.find(
                                (m) =>
                                  normalizeStaffLoginName(m.displayLabel) === normT &&
                                  m.status === 'approved'
                              ) ||
                              cloudSync.teamMembers.find(
                                (m) => normalizeStaffLoginName(m.displayLabel) === normT
                              );
                            const savedPin = matchedMem ? decryptedPinsByUid[matchedMem.uid] : '';
                            const isPinRevealed = matchedMem ? !!revealedPinUids[matchedMem.uid] : false;

                            return (
                              <div
                                key={t.id}
                                className={`px-2.5 py-2 space-y-1.5 text-xs ${
                                  matchedMem?.recoveryRequest && matchedMem.status === 'pending'
                                    ? 'bg-amber-950/30'
                                    : 'bg-slate-900/60'
                                }`}
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="min-w-[160px] flex-1 space-y-0.5">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="font-bold text-white break-words leading-snug">{t.name}</span>
                                      {matchedMem?.recoveryRequest &&
                                        matchedMem.status === 'pending' && (
                                          <span className="px-1.5 py-0.5 rounded bg-amber-500/25 border border-amber-400/50 text-amber-200 text-[10px] font-extrabold">
                                            نسي كلمة السر 🔑
                                          </span>
                                        )}
                                    </div>
                                    <div className="text-[10px] text-slate-400 break-words">
                                      {t.subject}
                                      {matchedMem
                                        ? matchedMem.status === 'approved'
                                          ? ' · حساب مفعّل ✓'
                                          : matchedMem.status === 'pending'
                                            ? ' · بانتظار التفعيل'
                                            : ' · موقوف'
                                        : ' · لم يسجل بعد'}
                                    </div>
                                  </div>
                                  {confirmDeleteTeacherId === t.id ? (
                                    <div className="flex items-center gap-1 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setConfirmDeleteTeacherId(null);
                                          cloudSync.onRemoveOfficialTeacher(t.id, t.name);
                                        }}
                                        className="px-2 py-1 rounded bg-rose-600 text-white text-[10px] font-extrabold"
                                      >
                                        تأكيد
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteTeacherId(null)}
                                        className="px-2 py-1 rounded bg-slate-800 text-slate-300 text-[10px] font-bold"
                                      >
                                        إلغاء
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteTeacherId(t.id)}
                                      className="min-h-[30px] px-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/30 text-rose-200 text-[10px] font-extrabold flex items-center gap-1 shrink-0"
                                      title="أرشفة الأستاذ مع بقاء تقاريره السابقة"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                      <span>أرشفة</span>
                                    </button>
                                  )}
                                </div>

                                {matchedMem && (savedPin || matchedMem.status === 'pending') && (
                                  <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-slate-800/70 text-[10px]">
                                    <div className="flex items-center gap-1.5 text-slate-300">
                                      <KeyRound className="w-3 h-3 text-amber-300 shrink-0" />
                                      {savedPin ? (
                                        <>
                                          <span>الرقم السري:</span>
                                          <span className="font-mono-num font-extrabold text-emerald-300">
                                            {isPinRevealed ? savedPin : '••••••'}
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setRevealedPinUids((prev) => ({
                                                ...prev,
                                                [matchedMem.uid]: !prev[matchedMem.uid],
                                              }))
                                            }
                                            className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold"
                                          >
                                            {isPinRevealed ? 'إخفاء' : 'إظهار'}
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              void copyPinShareText(
                                                matchedMem.uid,
                                                t.name,
                                                savedPin
                                              )
                                            }
                                            className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-200 font-extrabold"
                                          >
                                            {copiedPinUid === matchedMem.uid
                                              ? 'تم النسخ ✓'
                                              : 'نسخ للأستاذ'}
                                          </button>
                                        </>
                                      ) : (
                                        <span className="text-slate-400">
                                          طلب جديد بانتظار الموافقة
                                        </span>
                                      )}
                                    </div>

                                    {matchedMem.status === 'pending' && (() => {
                                      const rosterMatch = matchOfficialStaffMember(
                                        matchedMem.displayLabel,
                                        state
                                      );
                                      const normRosterLabel = normalizeArabicText(
                                        matchedMem.displayLabel
                                      );
                                      const rosterLooksAdvisor =
                                        matchedMem.role === 'staff_admin' ||
                                        normRosterLabel.includes('مستشار') ||
                                        normRosterLabel.includes('مدير') ||
                                        normRosterLabel.includes('ناظر');
                                      const rosterLooksSupervisor =
                                        !rosterLooksAdvisor &&
                                        (rosterMatch?.kind === 'supervisor' ||
                                          normRosterLabel.includes('مشرف') ||
                                          normRosterLabel.includes('جامع') ||
                                          normRosterLabel.includes('مراقب'));
                                      const nextRole: CloudMemberRole = rosterLooksAdvisor
                                        ? 'staff_admin'
                                        : 'collector';
                                      const nextPerms: MemberPermissions = rosterLooksAdvisor
                                        ? matchedMem.permissions && matchedMem.role === 'staff_admin'
                                          ? matchedMem.permissions
                                          : getDefaultPermissionsForRole('staff_admin')
                                        : rosterLooksSupervisor || rosterMatch?.kind !== 'teacher'
                                          ? getDefaultPermissionsForRole('collector', {
                                              bypassDutyLock: true,
                                            })
                                          : getDefaultPermissionsForRole('collector', {
                                              bypassDutyLock: false,
                                            });
                                      const btnText = rosterLooksAdvisor
                                        ? 'قبول كمستشار'
                                        : rosterLooksSupervisor || rosterMatch?.kind !== 'teacher'
                                          ? 'قبول (كل القاعات)'
                                          : 'موافقة وتفعيل';

                                      return (
                                        <button
                                          type="button"
                                          disabled={cloudSync.cloudBusy}
                                          onClick={() =>
                                            void cloudSync.onUpdateMemberStatus(
                                              matchedMem.uid,
                                              'approved',
                                              nextRole,
                                              matchedMem.displayLabel,
                                              nextPerms
                                            )
                                          }
                                          className="px-2 py-1 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold flex items-center gap-1"
                                        >
                                          <UserCheck className="w-3 h-3" />
                                          <span>{btnText}</span>
                                        </button>
                                      );
                                    })()}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="rounded-2xl bg-slate-950 border border-slate-800 p-3.5 space-y-2.5">
                    <button
                      type="button"
                      onClick={() => setSupervisorsRosterOpen((v) => !v)}
                      className="w-full flex items-center justify-between gap-2 text-right"
                    >
                      <span className="text-xs font-extrabold text-white flex items-center gap-1.5">
                        <UserCog className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span>قائمة المشرفين التربويين ({activeSupervisorsList.length})</span>
                      </span>
                      <span className="text-[11px] font-extrabold text-emerald-300">
                        {supervisorsRosterOpen ? 'إغلاق' : 'إدارة (تعديل / إضافة / أرشفة)'}
                      </span>
                    </button>

                    {supervisorsRosterOpen && (
                      <div className="space-y-2.5 pt-2 border-t border-slate-800">
                        <p className="text-[11px] font-semibold text-slate-400">
                          اضغط على اسم أي مشرف لتعديله — يظهر الاسم الجديد فورًا حتى عند أول تسجيل دخول له:
                        </p>
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (newSupervisorName.trim().length < 2) return;
                            cloudSync.onAddSupervisor(newSupervisorName.trim());
                            setNewSupervisorName('');
                          }}
                          className="flex gap-1.5"
                        >
                          <input
                            type="text"
                            value={newSupervisorName}
                            onChange={(e) => setNewSupervisorName(e.target.value)}
                            placeholder="اسم المشرف التربوي الجديد..."
                            className="flex-1 min-h-[38px] px-2.5 rounded-lg bg-slate-900 border border-slate-700 text-xs font-bold text-white"
                          />
                          <button
                            type="submit"
                            className="min-h-[38px] px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold flex items-center gap-1 shrink-0"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>إضافة</span>
                          </button>
                        </form>

                        <div className="max-h-56 overflow-y-auto divide-y divide-slate-800 rounded-xl border border-slate-800">
                          {activeSupervisorsList.map((sup, idx) => (
                            <div
                              key={sup.id}
                              className="px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 bg-slate-900/60 text-xs"
                            >
                              {editingSupervisorId === sup.id ? (
                                <form
                                  onSubmit={(e) => {
                                    e.preventDefault();
                                    const trimmed = editingSupervisorName.trim();
                                    if (trimmed.length < 2) return;
                                    setEditingSupervisorId(null);
                                    cloudSync.onEditSupervisor?.(sup.id, trimmed);
                                  }}
                                  className="flex flex-wrap items-center gap-1.5 w-full"
                                >
                                  <span className="text-[11px] font-mono-num text-slate-400 shrink-0">
                                    {idx + 1}.
                                  </span>
                                  <input
                                    type="text"
                                    autoFocus
                                    value={editingSupervisorName}
                                    onChange={(e) => setEditingSupervisorName(e.target.value)}
                                    placeholder="الاسم الجديد للمشرف..."
                                    className="flex-1 min-w-[130px] min-h-[32px] px-2 rounded-lg bg-slate-950 border border-sky-500/60 text-xs font-bold text-white"
                                  />
                                  <button
                                    type="submit"
                                    disabled={editingSupervisorName.trim().length < 2}
                                    className="min-h-[32px] px-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-[11px] font-extrabold shrink-0"
                                  >
                                    حفظ
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingSupervisorId(null)}
                                    className="min-h-[32px] px-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-bold shrink-0"
                                  >
                                    إلغاء
                                  </button>
                                </form>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setConfirmDeleteSupervisorId(null);
                                      setEditingSupervisorId(sup.id);
                                      setEditingSupervisorName(sup.name);
                                    }}
                                    title="اضغط لتعديل الاسم"
                                    className="min-w-[140px] flex-1 flex items-center gap-2 text-right hover:text-sky-300 transition-colors"
                                  >
                                    <span className="text-[11px] font-mono-num text-slate-400 shrink-0">
                                      {idx + 1}.
                                    </span>
                                    <span className="font-bold text-white break-words leading-snug">
                                      {sup.name}
                                    </span>
                                    <Pencil className="w-3 h-3 text-sky-400 shrink-0" />
                                  </button>
                                  {confirmDeleteSupervisorId === sup.id ? (
                                    <div className="flex items-center gap-1 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setConfirmDeleteSupervisorId(null);
                                          cloudSync.onRemoveSupervisor(sup.id, sup.name);
                                        }}
                                        className="px-2 py-1 rounded bg-rose-600 text-white text-[10px] font-extrabold"
                                      >
                                        تأكيد
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteSupervisorId(null)}
                                        className="px-2 py-1 rounded bg-slate-800 text-slate-300 text-[10px] font-bold"
                                      >
                                        إلغاء
                                      </button>
                                    </div>
                                  ) : (
                                    <div className="flex items-center gap-1 shrink-0">
                                      {cloudSync.onEditSupervisor && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setConfirmDeleteSupervisorId(null);
                                            setEditingSupervisorId(sup.id);
                                            setEditingSupervisorName(sup.name);
                                          }}
                                          className="min-h-[30px] px-2 rounded-lg bg-sky-500/15 hover:bg-sky-500/30 border border-sky-500/30 text-sky-200 text-[10px] font-extrabold flex items-center gap-1 shrink-0"
                                        >
                                          <Pencil className="w-3 h-3" />
                                          <span>تعديل</span>
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteSupervisorId(sup.id)}
                                        className="min-h-[30px] px-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/30 text-rose-200 text-[10px] font-extrabold flex items-center gap-1 shrink-0"
                                      >
                                        <Trash2 className="w-3 h-3" />
                                        <span>أرشفة</span>
                                      </button>
                                    </div>
                                  )}
                                </>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
