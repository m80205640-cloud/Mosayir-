import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  HelpCircle,
  KeyRound,
  Lock,
  LogOut,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { AppState } from '../types/attendance';
import {
  getOfficialStaffDirectory,
  matchOfficialStaffMember,
  normalizeStaffIdentityName,
} from '../utils/attendanceLogic';
import type {
  CloudMemberDoc,
  CloudWorkspaceDoc,
  PublicStaffDirectoryEntry,
} from '../utils/cloudSyncService';
import { PWAInstallPrompt } from './PWAInstallModal';

const USERNAME_STORAGE_KEY = 'cem_sync_sender_name';
const HERO_IMAGE_SRC = '/src/assets/images/school_attendance_hero_1795940324232.jpg';
const APP_ICON_SRC = '/pwa-192x192.png';

interface AuthGateViewProps {
  state: AppState;
  publicStaffEntries?: PublicStaffDirectoryEntry[];
  user: User | null;
  workspace: CloudWorkspaceDoc | null;
  member: CloudMemberDoc | null;
  isAdminUser: boolean;
  cloudBusy: boolean;
  cloudError: string | null;
  onStaffPinAuth: (params: {
    staffName: string;
    pin: string;
    mode: 'auto' | 'signin' | 'register' | 'recovery';
  }) => Promise<void>;
  onRequestJoin: (displayLabel: string) => Promise<void>;
  onRetryAdminSetup: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

export const AuthGateView: React.FC<AuthGateViewProps> = ({
  state,
  publicStaffEntries = [],
  user,
  workspace,
  member,
  isAdminUser,
  cloudBusy,
  cloudError,
  onStaffPinAuth,
  onRequestJoin,
  onRetryAdminSetup,
  onSignOut,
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
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [appIconFailed, setAppIconFailed] = useState(false);
  const [rosterFilterOpen, setRosterFilterOpen] = useState(false);
  const [forgotMode, setForgotMode] = useState(false);

  const officialDirectory = useMemo(() => {
    const localEntries = getOfficialStaffDirectory(state);
    if (publicStaffEntries.length === 0) return localEntries;
    const seen = new Set(localEntries.map((e) => normalizeStaffIdentityName(e.label)));
    const merged = [...localEntries];
    for (const pub of publicStaffEntries) {
      const norm = normalizeStaffIdentityName(pub.label);
      if (!norm || seen.has(norm)) continue;
      seen.add(norm);
      merged.push({
        id: pub.id,
        label: pub.label,
        subtitle: pub.subtitle || (pub.roleHint === 'teacher' ? 'أستاذ' : pub.roleHint === 'supervisor' ? 'مشرف تربوي' : 'طاقم المؤسسة'),
        roleHint: pub.roleHint,
      });
    }
    return merged;
  }, [state, publicStaffEntries]);

  const matchedEntry = useMemo(() => {
    const localMatch = matchOfficialStaffMember(username, state);
    if (localMatch) return localMatch;
    const norm = normalizeStaffIdentityName(username);
    if (!norm) return null;
    const pub = publicStaffEntries.find((e) => normalizeStaffIdentityName(e.label) === norm);
    if (!pub) return null;
    const subj = pub.subtitle?.replace(/^أستاذ\s*·\s*/, '').trim() || '';
    return {
      kind: pub.roleHint,
      canonicalLabel: pub.label,
      ...(pub.roleHint === 'teacher'
        ? { teacher: { id: pub.id, name: pub.label, subject: subj } }
        : {}),
    };
  }, [username, state, publicStaffEntries]);

  const filteredRoster = useMemo(() => {
    const q = normalizeStaffIdentityName(username);
    if (!q || matchedEntry) return officialDirectory;
    return officialDirectory.filter(
      (entry) =>
        normalizeStaffIdentityName(entry.label).includes(q) ||
        normalizeStaffIdentityName(entry.subtitle).includes(q)
    );
  }, [officialDirectory, username, matchedEntry]);

  const handleUsernameChange = (val: string) => {
    setUsername(val);
    try {
      localStorage.setItem(USERNAME_STORAGE_KEY, val);
    } catch {
      // ignore storage quota errors
    }
  };

  const isPending = !!user && !isAdminUser && (!member || member.status === 'pending');
  const isRevoked = !!user && !isAdminUser && member?.status === 'revoked';

  return (
    <div
      dir="rtl"
      className="min-h-dvh bg-[#080c14] text-slate-100 flex flex-col justify-center px-3 py-5 sm:px-6 sm:py-8"
    >
      <div className="max-w-5xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Right/Top Hero Visual Card */}
        <section className="keep-white-ink lg:col-span-6 relative rounded-3xl overflow-hidden border border-slate-800 bg-[#0b1120] min-h-[220px] sm:min-h-[280px] lg:min-h-[520px] flex flex-col justify-end shadow-2xl">
          {!heroImgFailed ? (
            <img
              src={HERO_IMAGE_SRC}
              alt="متوسطة أبو بكر علي بوعمامة 2 - وهران"
              referrerPolicy="no-referrer"
              onError={() => setHeroImgFailed(true)}
              className="absolute inset-0 w-full h-full object-cover object-center"
            />
          ) : (
            <div className="absolute inset-0 bg-gradient-to-br from-emerald-950 via-slate-900 to-[#080c14] flex items-center justify-center">
              <ShieldCheck className="w-20 h-20 text-emerald-500/30" />
            </div>
          )}

          {/* Measured dark gradient scrim so Arabic title stays crisp */}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'linear-gradient(to top, rgba(8,12,20,0.96) 0%, rgba(8,12,20,0.72) 48%, rgba(8,12,20,0.22) 100%)',
            }}
          />

          <div className="relative z-10 p-5 sm:p-7 space-y-2.5">
            <div className="inline-flex items-center gap-2 text-xs font-extrabold text-emerald-300">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>بوابة الدخول الرسمية للطاقم والأساتذة</span>
            </div>

            <h1 className="text-xl sm:text-2xl font-extrabold text-white leading-snug">
              {state.schoolName}
            </h1>
            <p className="text-xs sm:text-sm font-semibold text-slate-300 leading-relaxed max-w-md">
              مسيّر الغيابات اليومي والتقرير التربوي — تسجيل فوري حسب القاعة والحصة الزمنية ومتابعة
              مباشرة للتلاميذ.
            </p>
          </div>
        </section>

        {/* Left/Bottom Auth or Approval Gate Card */}
        <section className="lg:col-span-6 rounded-3xl border border-slate-800 bg-[#0f172a] p-5 sm:p-7 flex flex-col justify-center shadow-2xl">
          {!user ? (
            <div className="space-y-4">
              <PWAInstallPrompt />

              {/* Brand App Icon + Title */}
              <div className="flex items-start gap-3.5 pt-1">
                {!appIconFailed ? (
                  <img
                    src={APP_ICON_SRC}
                    alt="أيقونة مسيّر الغيابات"
                    onError={() => setAppIconFailed(true)}
                    className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl border border-emerald-400/40 shadow-lg shadow-emerald-950/50 shrink-0 object-cover"
                  />
                ) : (
                  <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-emerald-500 to-sky-600 flex items-center justify-center shadow-lg shrink-0">
                    <Sparkles className="w-6 h-6 text-white" />
                  </div>
                )}

                <div className="space-y-1 min-w-0">
                  <h2 className="text-lg sm:text-xl font-extrabold text-white">
                    {forgotMode ? 'استرجاع أو تعيين رقم سري جديد' : 'تسجيل الدخول'}
                  </h2>
                  <p className="text-xs font-semibold text-slate-400 leading-relaxed">
                    {forgotMode
                      ? 'اختر اسمك من قائمة المؤسسة وأدخل رقمًا سريًا جديدًا من اختيارك، وسيُرسل طلبك لتزويدك برقمك أو تفعيل دخولك فورًا.'
                      : 'اختر اسمك من القائمة وأدخل رقمًا سريًا من اختيارك (لأول مرة أو عند الدخول المعتاد) ثم اضغط «دخول» — يكفي الدخول مرة واحدة فقط.'}
                  </p>
                </div>
              </div>

              {cloudError && (
                <div className="rounded-xl bg-amber-950/50 border border-amber-500/50 px-3.5 py-2.5 text-xs font-bold text-amber-200 leading-relaxed">
                  {cloudError}
                </div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void onStaffPinAuth({
                    staffName: username,
                    pin: pinInput,
                    mode: forgotMode ? 'recovery' : 'auto',
                  });
                }}
                className="space-y-4"
              >
                {/* Username selector (restricted to school roster or owner code) */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-extrabold text-slate-200">
                      اسم الأستاذ أو المشرف
                    </label>
                    <button
                      type="button"
                      onClick={() => setRosterFilterOpen((v) => !v)}
                      className="text-[11px] font-extrabold text-emerald-300 hover:text-emerald-200 flex items-center gap-1"
                    >
                      <Users className="w-3.5 h-3.5" />
                      <span>
                        {rosterFilterOpen
                          ? 'إخفاء القائمة'
                          : `اختر من القائمة (${officialDirectory.length})`}
                      </span>
                    </button>
                  </div>

                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      autoComplete="username"
                      value={username}
                      onChange={(e) => {
                        handleUsernameChange(e.target.value);
                        if (!rosterFilterOpen && e.target.value.trim().length > 0) {
                          setRosterFilterOpen(true);
                        }
                      }}
                      placeholder="اكتب أو اختر اسمك المدرج في المؤسسة..."
                      className="w-full min-h-[48px] pr-10 pl-3 bg-slate-950 border border-slate-700 focus:border-emerald-400 rounded-xl text-sm font-bold text-white placeholder:text-slate-500 outline-none transition-colors"
                    />
                  </div>

                  {matchedEntry && (
                    <div className="text-[11px] font-bold text-emerald-300 flex items-center gap-1.5 px-1">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {matchedEntry.kind === 'owner'
                          ? 'تم التعرف على حساب الإدارة الرئيسي ✓'
                          : matchedEntry.teacher
                            ? `أستاذ مدرج: ${matchedEntry.canonicalLabel} (${matchedEntry.teacher.subject})`
                            : `عضو مدرج: ${matchedEntry.canonicalLabel}`}
                      </span>
                    </div>
                  )}

                  {!matchedEntry && username.trim().length >= 2 && (
                    <div className="text-[11px] font-bold text-amber-300 px-1">
                      اختر اسمك المطابق من القائمة أدناه (التسجيل مقتصر على طاقم المؤسسة فقط).
                    </div>
                  )}

                  {rosterFilterOpen && (
                    <div className="rounded-xl bg-slate-950 border border-slate-700 max-h-48 overflow-y-auto divide-y divide-slate-800/80">
                      {filteredRoster.length === 0 ? (
                        <div className="p-3 text-xs font-semibold text-slate-400 text-center">
                          لا يوجد اسم مطابق في قائمة أساتذة المؤسسة.
                        </div>
                      ) : (
                        filteredRoster.map((entry) => {
                          const selected =
                            normalizeStaffIdentityName(username) ===
                            normalizeStaffIdentityName(entry.label);
                          return (
                            <button
                              key={entry.id}
                              type="button"
                              onClick={() => {
                                handleUsernameChange(entry.label);
                                setRosterFilterOpen(false);
                              }}
                              className={`w-full px-3 py-2.5 text-right flex items-center justify-between gap-2 text-xs transition-colors ${
                                selected
                                  ? 'bg-emerald-500/20 text-emerald-200 font-extrabold'
                                  : 'hover:bg-slate-900 text-white font-bold'
                              }`}
                            >
                              <span className="truncate">{entry.label}</span>
                              <span className="text-[11px] text-slate-400 font-semibold shrink-0">
                                {entry.subtitle}
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>

                {/* Chosen Password / PIN */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-extrabold text-slate-200">
                    {forgotMode
                      ? 'الرقم السري الجديد من اختيارك (6 أرقام أو أحرف على الأقل)'
                      : 'الرقم السري من اختيارك (6 أرقام أو أحرف على الأقل)'}
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type={showPin ? 'text' : 'password'}
                      autoComplete={forgotMode ? 'new-password' : 'current-password'}
                      dir="ltr"
                      value={pinInput}
                      onChange={(e) => setPinInput(e.target.value)}
                      placeholder="••••••••"
                      className="flex-1 min-h-[48px] px-3.5 bg-slate-950 border border-slate-700 focus:border-emerald-400 rounded-xl text-sm font-mono-num font-bold text-white outline-none transition-colors"
                    />
                    <button
                      type="button"
                      aria-label={showPin ? 'إخفاء الرقم السري' : 'إظهار الرقم السري'}
                      onClick={() => setShowPin((v) => !v)}
                      className="min-h-[48px] min-w-[48px] rounded-xl bg-slate-950 border border-slate-700 hover:border-slate-500 text-slate-300 flex items-center justify-center shrink-0"
                    >
                      {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-2.5 pt-1">
                  <button
                    type="submit"
                    disabled={cloudBusy}
                    className={`w-full min-h-[50px] px-4 rounded-xl text-slate-950 text-sm font-extrabold flex items-center justify-center gap-2 transition-colors shadow-lg disabled:opacity-60 ${
                      forgotMode
                        ? 'bg-amber-400 hover:bg-amber-300'
                        : 'bg-emerald-500 hover:bg-emerald-400'
                    }`}
                  >
                    <KeyRound className="w-4 h-4 shrink-0" />
                    <span>
                      {cloudBusy
                        ? 'جاري المعالجة...'
                        : forgotMode
                          ? 'إرسال طلب استرجاع كلمة السر'
                          : 'دخول'}
                    </span>
                  </button>

                  {!forgotMode ? (
                    <button
                      type="button"
                      disabled={cloudBusy}
                      onClick={() => {
                        setForgotMode(true);
                        setPinInput('');
                      }}
                      className="w-full min-h-[42px] px-3 rounded-xl bg-slate-900/70 hover:bg-slate-800 border border-slate-800 text-amber-300 hover:text-amber-200 text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <HelpCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>هل نسيت كلمة السر؟ (استرجاع أو تغيير الرقم السري)</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={cloudBusy}
                      onClick={() => {
                        setForgotMode(false);
                        setPinInput('');
                      }}
                      className="w-full min-h-[42px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                      <span>العودة إلى تسجيل الدخول المعتاد</span>
                    </button>
                  )}
                </div>
              </form>
            </div>
          ) : isAdminUser && !workspace ? (
            <div className="space-y-4">
              <div className="flex items-center gap-2.5 text-emerald-300">
                <ShieldCheck className="w-6 h-6 shrink-0" />
                <h2 className="text-lg font-extrabold text-white">تفعيل مساحة المؤسسة</h2>
              </div>
              {cloudError && (
                <div className="rounded-xl bg-amber-950/50 border border-amber-500/50 px-3.5 py-2.5 text-xs font-bold text-amber-200">
                  {cloudError}
                </div>
              )}
              <button
                type="button"
                disabled={cloudBusy}
                onClick={() => void onRetryAdminSetup()}
                className="w-full min-h-[48px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-sm font-extrabold"
              >
                {cloudBusy ? 'جاري التفعيل...' : 'فتح وتفعيل حساب الإدارة الآن ✓'}
              </button>
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="w-full min-h-[44px] px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold flex items-center justify-center gap-2"
              >
                <LogOut className="w-4 h-4" />
                <span>خروج</span>
              </button>
            </div>
          ) : isRevoked ? (
            <div className="space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-rose-500/15 border border-rose-500/40 flex items-center justify-center text-rose-400">
                <ShieldAlert className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-lg font-extrabold text-white">
                  تم إيقاف صلاحية هذا الحساب
                </h2>
                <p className="text-xs sm:text-sm font-semibold text-rose-200 leading-relaxed">
                  حساب «{member?.displayLabel || username}» موقوف حاليًا من طرف إدارة المؤسسة ولا
                  يمكنه الدخول إلا بعد إعادة التفعيل.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="w-full min-h-[46px] px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs font-extrabold flex items-center justify-center gap-2"
              >
                <LogOut className="w-4 h-4" />
                <span>تسجيل الخروج / تبديل الحساب</span>
              </button>
            </div>
          ) : (
            /* Pending Approval Screen — ZERO mention of المالك */
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                {!appIconFailed ? (
                  <img
                    src={APP_ICON_SRC}
                    alt="مسيّر الغيابات"
                    onError={() => setAppIconFailed(true)}
                    className="w-12 h-12 rounded-2xl border border-amber-400/40 shadow-lg shrink-0 object-cover"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-300 shrink-0">
                    <Clock className="w-6 h-6" />
                  </div>
                )}
                <div>
                  <span className="text-[11px] font-extrabold text-amber-300 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    <span>في انتظار التفعيل</span>
                  </span>
                  <h2 className="text-lg sm:text-xl font-extrabold text-white">
                    {member?.recoveryRequest
                      ? 'مرحبًا! طلب استرجاع كلمة السر قيد المراجعة'
                      : 'مرحبًا بك! انتظر حتى يتم قبولك'}
                  </h2>
                </div>
              </div>

              <div className="rounded-2xl bg-slate-950/80 border border-slate-800 p-4 space-y-2">
                <p className="text-xs sm:text-sm font-semibold text-slate-200 leading-relaxed">
                  أهلاً وسهلاً{' '}
                  <strong className="text-emerald-300 font-extrabold">
                    {member?.displayLabel || username}
                  </strong>{' '}
                  — تم تسجيل طلبك بنجاح. انتظر حتى يتم قبولك من طرف الإدارة، وسيُفتح لك التطبيق
                  تلقائيًا فور تفعيل حسابك دون الحاجة لإعادة إدخال الرقم السري.
                </p>
              </div>

              {isPending && !member && workspace && (
                <button
                  type="button"
                  disabled={cloudBusy}
                  onClick={() => void onRequestJoin(username)}
                  className="w-full min-h-[46px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-extrabold"
                >
                  تأكيد إرسال طلب الانضمام للإدارة
                </button>
              )}

              <div className="rounded-xl bg-slate-950 border border-slate-800 p-3.5 text-xs font-bold text-slate-400 flex items-center gap-2">
                <Lock className="w-4 h-4 text-amber-400 shrink-0" />
                <span>جاري التحقق التلقائي من تفعيل الحساب...</span>
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={async () => {
                    await onSignOut();
                    setForgotMode(true);
                  }}
                  className="w-full min-h-[44px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-amber-300 text-xs font-extrabold flex items-center justify-center gap-2"
                >
                  <HelpCircle className="w-4 h-4 shrink-0" />
                  <span>هل نسيت كلمة السر؟ تغيير الرقم السري</span>
                </button>

                <button
                  type="button"
                  onClick={() => void onSignOut()}
                  className="w-full min-h-[46px] px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-extrabold flex items-center justify-center gap-2"
                >
                  <LogOut className="w-4 h-4" />
                  <span>خروج / تبديل الحساب</span>
                </button>
              </div>
            </div>
          )}

          {user && (
            <div className="mt-4 pt-3 border-t border-slate-800/80">
              <PWAInstallPrompt disableAutoOpen />
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
