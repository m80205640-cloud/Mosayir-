import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, CheckCircle2, Lock, Plus, Search, Trash2, UserCog, UserX } from 'lucide-react';
import { ARABIC_LETTERS, getSubjectVisualMeta } from '../data/schoolData';
import type {
  AppState,
  DailyRecord,
  Supervisor,
  SupervisorAbsenceEntry,
  Teacher,
  TeacherAbsenceEntry,
} from '../types/attendance';
import {
  getTeacherDayPeriods,
  getTeacherFirstLetter,
  resolveSupervisors,
  resolveTeachers,
} from '../utils/attendanceLogic';

const TEACHER_REASONS = ['مرضية', 'عذر شخصي', 'تكوين', 'مهمة', 'تأخر', 'غير مبرر'];
const SUPERVISOR_REASONS = ['عطلة أمومة', 'مرضية', 'تكوين', 'تأخر', 'مرخّص'];

interface AutoNoteFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
}

const PresetField: React.FC<AutoNoteFieldProps> = ({ label, value, onChange }) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(68, el.scrollHeight)}px`;
  }, [value]);

  return (
    <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs font-extrabold text-white">{label}</label>
        {value.trim() && (
          <button
            type="button"
            onClick={() => onChange('')}
            className="text-[11px] font-bold text-rose-400 hover:text-rose-300"
          >
            مسح
          </button>
        )}
      </div>
      <textarea
        ref={textareaRef}
        rows={2}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="اكتب الملاحظة هنا..."
        className="w-full min-h-[68px] p-2.5 bg-slate-900 border border-slate-700 rounded-xl text-xs font-semibold text-white placeholder:text-slate-500 leading-relaxed resize-none overflow-hidden"
      />
    </div>
  );
};

interface StaffViewProps {
  state: AppState;
  activeDate: string;
  record: DailyRecord;
  onAddTeacherAbsence: (entry: Omit<TeacherAbsenceEntry, 'id'>) => void;
  onUpdateTeacherAbsence: (id: string, patch: Partial<TeacherAbsenceEntry>) => void;
  onRemoveTeacherAbsence: (id: string) => void;
  onAddSupervisorAbsence: (entry: Omit<SupervisorAbsenceEntry, 'id'>) => void;
  onUpdateSupervisorAbsence: (id: string, patch: Partial<SupervisorAbsenceEntry>) => void;
  onRemoveSupervisorAbsence: (id: string) => void;
  onUpdateSupervisorsList: (names: string[]) => void;
  onAddSupervisor?: (name: string) => void;
  onRemoveSupervisor?: (supervisorId: string, supervisorName: string) => void;
  onUpdateReportFields: (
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
  ) => void;
  canManageStaffAbsences?: boolean;
  canManageRoomsAndSchedules?: boolean;
  onOpenSmartSchedule: (initialTab?: 'teachers' | 'class_grid') => void;
  onNotify: (text: string, tone?: 'info' | 'success' | 'warning') => void;
}

export const StaffView: React.FC<StaffViewProps> = ({
  state,
  activeDate,
  record,
  onAddTeacherAbsence,
  onUpdateTeacherAbsence,
  onRemoveTeacherAbsence,
  onAddSupervisorAbsence,
  onUpdateSupervisorAbsence,
  onRemoveSupervisorAbsence,
  onUpdateSupervisorsList,
  onAddSupervisor,
  onRemoveSupervisor,
  onUpdateReportFields,
  canManageStaffAbsences = true,
  canManageRoomsAndSchedules = true,
  onOpenSmartSchedule,
  onNotify,
}) => {
  const [showAllTeachers, setShowAllTeachers] = useState(false);
  const [teacherLetter, setTeacherLetter] = useState('');
  const [teacherSearch, setTeacherSearch] = useState('');
  const [defaultShiftMode, setDefaultShiftMode] = useState<
    'scheduled' | 'morning' | 'afternoon' | 'full'
  >('scheduled');
  const activeSupervisors = useMemo(() => resolveSupervisors(state), [state]);
  const [editingSupervisors, setEditingSupervisors] = useState(false);
  const [supervisorsText, setSupervisorsText] = useState(
    activeSupervisors.map((s) => s.name).join('\n')
  );
  const [newSupName, setNewSupName] = useState('');
  const [confirmDeleteSupId, setConfirmDeleteSupId] = useState<string | null>(null);

  const teachers = useMemo(() => resolveTeachers(state), [state]);

  const teacherPeriodsMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof getTeacherDayPeriods>>();
    for (const t of teachers) {
      map.set(t.id, getTeacherDayPeriods(t.id, activeDate, state));
    }
    return map;
  }, [activeDate, teachers, state]);

  const absentTeacherMap = useMemo(() => {
    const map = new Map<string, TeacherAbsenceEntry>();
    for (const ta of record.teacherAbsences) map.set(ta.teacherId, ta);
    return map;
  }, [record.teacherAbsences]);

  const scheduledTeachers = useMemo(() => {
    const active = teachers.filter((t) => (teacherPeriodsMap.get(t.id) || []).length > 0);
    return active.length > 0 ? active : teachers;
  }, [teacherPeriodsMap, teachers]);

  const presentScheduledTeachers = useMemo(
    () => scheduledTeachers.filter((t) => !absentTeacherMap.has(t.id)),
    [scheduledTeachers, absentTeacherMap]
  );

  const teacherLetterCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const t of teachers) {
      const ch = getTeacherFirstLetter(t.name);
      if (ch) counts[ch] = (counts[ch] || 0) + 1;
    }
    return counts;
  }, [teachers]);

  const filteredAllTeachers = useMemo(() => {
    const q = teacherSearch.trim();
    return teachers.filter((t) => {
      if (teacherLetter && getTeacherFirstLetter(t.name) !== teacherLetter) return false;
      if (q && !t.name.includes(q) && !t.subject.includes(q)) return false;
      return true;
    });
  }, [teacherLetter, teacherSearch, teachers]);

  const absentSupervisorMap = useMemo(() => {
    const map = new Map<string, SupervisorAbsenceEntry>();
    for (const sa of record.supervisorAbsences) map.set(sa.supervisorId, sa);
    return map;
  }, [record.supervisorAbsences]);

  const handleSetTeacherAbsent = (teacher: Teacher, absent: boolean) => {
    const existing = absentTeacherMap.get(teacher.id);
    if (!absent) {
      if (existing) {
        onRemoveTeacherAbsence(existing.id);
        onNotify(`أ. ${teacher.name}: حاضر`, 'info');
      }
      return;
    }
    if (existing) return;

    const scheduled = teacherPeriodsMap.get(teacher.id) || [];
    const periods = Array(8).fill(false);
    if (defaultShiftMode === 'scheduled') {
      if (scheduled.length > 0) {
        for (const s of scheduled) periods[s.periodIndex] = true;
      } else {
        for (let i = 0; i < 4; i++) periods[i] = true;
      }
    } else if (defaultShiftMode === 'morning') {
      for (let i = 0; i < 4; i++) periods[i] = true;
    } else if (defaultShiftMode === 'afternoon') {
      for (let i = 4; i < 8; i++) periods[i] = true;
    } else {
      for (let i = 0; i < 8; i++) periods[i] = true;
    }

    onAddTeacherAbsence({
      teacherId: teacher.id,
      teacherName: teacher.name,
      subject: teacher.subject,
      periods,
      note: '',
    });
    onNotify(`تم تسجيل غياب أ. ${teacher.name} ✓`, 'warning');
  };

  const handleToggleSupervisor = (sup: Supervisor) => {
    const existing = absentSupervisorMap.get(sup.id);
    if (existing) {
      onRemoveSupervisorAbsence(existing.id);
      onNotify(`تم إلغاء غياب ${sup.name}.`, 'info');
      return;
    }
    onAddSupervisorAbsence({
      supervisorId: sup.id,
      name: sup.name,
      morning: true,
      afternoon: true,
      reason: 'غياب',
    });
    onNotify(`تم تسجيل غياب ${sup.name} ✓`, 'success');
  };

  return (
    <div className="space-y-5">
      {!canManageStaffAbsences && (
        <div className="rounded-2xl bg-amber-950/45 border border-amber-500/50 p-3.5">
          <div className="flex items-center gap-2 text-xs sm:text-sm font-extrabold text-amber-200">
            <Lock className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              تعديل غيابات الأساتذة والمشرفين مقتصر على الحسابات المخوّلة من الإدارة فقط — صلاحيتك الحالية: تسجيل التلاميذ فقط (للقراءة فقط هنا).
            </span>
          </div>
        </div>
      )}

      <section className="bg-[#0f172a] border border-slate-800 rounded-2xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-white">
              1- حضور وغياب الأساتذة تلقائيًا (1.1 دروس لم تقدم)
            </h2>
            <p className="text-xs font-semibold text-slate-400">
              يظهر هنا تلقائيًا كل أستاذ سجّلت غيابه من القاعات لتختار سبب الغياب مباشرة دون بحث
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canManageRoomsAndSchedules && (
              <button
                type="button"
                onClick={() => onOpenSmartSchedule('teachers')}
                className="min-h-[38px] px-3 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/40 text-sky-200 text-xs font-extrabold flex items-center gap-1.5"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                <span>تبديل أستاذ / تعديل الإسناد الأسبوعي</span>
              </button>
            )}
            <div className="flex items-center gap-3 text-xs font-bold font-mono-num">
              <span className="text-rose-400">غائب: {record.teacherAbsences.length}</span>
              <span className="text-emerald-400">حاضر: {presentScheduledTeachers.length}</span>
            </div>
          </div>
        </div>

        {record.teacherAbsences.length === 0 ? (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 px-3.5 py-3 text-xs font-bold text-emerald-300">
            جميع أساتذة اليوم مسجّلون كـ «حاضر» حاليًا.
          </div>
        ) : (
          <div className="space-y-2">
            <div className="text-xs font-extrabold text-rose-300">
              الأساتذة الغائبون اليوم ({record.teacherAbsences.length}) — اختر سبب الغياب بضغطة زر:
            </div>
            <div className="divide-y divide-rose-500/20 border border-rose-500/40 rounded-xl overflow-hidden">
              {record.teacherAbsences.map((ta, idx) => {
                const subjMeta = getSubjectVisualMeta(ta.subject, ta.teacherName);
                return (
                <div key={ta.id} className="p-3.5 space-y-3 bg-rose-950/30">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-9 h-9 rounded-xl flex items-center justify-center text-base shrink-0 border"
                        style={{
                          backgroundColor: subjMeta.bgTintDark,
                          borderColor: `${subjMeta.hex}55`,
                        }}
                        title={ta.subject}
                        aria-hidden="true"
                      >
                        {subjMeta.emoji}
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-extrabold text-white truncate">
                          <span className="font-mono-num text-rose-300 ml-2">{idx + 1}.</span>
                          {ta.teacherName}
                        </div>
                        <div className="text-xs font-semibold text-slate-400">
                          {ta.subject} · الحصص:{' '}
                          <span className="font-mono-num text-rose-200">
                            {ta.periods
                              .map((v, i) => (v ? `ح${i + 1}` : null))
                              .filter(Boolean)
                              .join('، ') || 'غير محددة'}
                          </span>
                        </div>
                      </div>
                    </div>

                    {canManageStaffAbsences ? (
                      <div className="flex items-center gap-1 bg-slate-950 border border-slate-700 rounded-xl p-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            onRemoveTeacherAbsence(ta.id);
                            onNotify(`أ. ${ta.teacherName}: حاضر`, 'info');
                          }}
                          className="min-h-[38px] px-3 rounded-lg text-xs font-extrabold text-slate-300 hover:bg-emerald-500 hover:text-slate-950 transition-colors"
                        >
                          حاضر
                        </button>
                        <button
                          type="button"
                          className="min-h-[38px] px-3 rounded-lg text-xs font-extrabold bg-rose-500 text-white"
                        >
                          غائب ✓
                        </button>
                      </div>
                    ) : (
                      <span className="min-h-[34px] px-2.5 rounded-lg bg-rose-500/25 border border-rose-500/50 text-rose-200 text-xs font-extrabold flex items-center gap-1 shrink-0">
                        <Lock className="w-3.5 h-3.5" />
                        <span>غائب (للإدارة فقط)</span>
                      </span>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[11px] font-bold text-slate-300">سبب الغياب:</div>
                    {canManageStaffAbsences ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {TEACHER_REASONS.map((reason) => (
                          <button
                            key={reason}
                            type="button"
                            onClick={() =>
                              onUpdateTeacherAbsence(ta.id, {
                                note: ta.note === reason ? '' : reason,
                              })
                            }
                            className={`min-h-[36px] px-3 rounded-lg text-xs font-extrabold border transition-colors ${
                              ta.note === reason
                                ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                                : 'bg-slate-900 border-slate-700 text-slate-200 hover:border-sky-400'
                            }`}
                          >
                            {reason}
                          </button>
                        ))}
                        <input
                          type="text"
                          value={ta.note}
                          onChange={(e) => onUpdateTeacherAbsence(ta.id, { note: e.target.value })}
                          placeholder="أو سبب آخر..."
                          className="flex-1 min-w-[130px] min-h-[36px] px-2.5 bg-slate-950 border border-slate-700 rounded-lg text-xs text-white placeholder:text-slate-500"
                        />
                      </div>
                    ) : (
                      <div className="text-xs font-bold text-slate-300">
                        {ta.note || '—'}
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[11px] font-bold text-slate-400">الحصص:</div>
                    <div className="w-full grid grid-cols-8 gap-1.5">
                      {ta.periods.map((checked, idxP) => (
                        <button
                          key={idxP}
                          type="button"
                          disabled={!canManageStaffAbsences}
                          onClick={() => {
                            if (!canManageStaffAbsences) return;
                            const next = [...ta.periods];
                            next[idxP] = !next[idxP];
                            onUpdateTeacherAbsence(ta.id, { periods: next });
                          }}
                          className={`min-h-[38px] rounded-xl text-xs font-extrabold font-mono-num border flex items-center justify-center transition-colors ${
                            checked
                              ? 'bg-rose-500 border-rose-400 text-white'
                              : 'bg-slate-950 border-slate-700 text-slate-300 hover:text-white'
                          } disabled:cursor-not-allowed disabled:opacity-80`}
                        >
                          ح{idxP + 1}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="space-y-2 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-slate-300">
              أساتذة اليوم المبرمجون ({presentScheduledTeachers.length} حاضر):
            </span>
            <div className="flex items-center gap-1 flex-wrap">
              {(
                [
                  { id: 'scheduled', label: 'حصصه المبرمجة' },
                  { id: 'morning', label: 'صباحًا' },
                  { id: 'afternoon', label: 'مساءً' },
                  { id: 'full', label: 'اليوم' },
                ] as const
              ).map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => setDefaultShiftMode(mode.id)}
                  className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-bold border transition-colors ${
                    defaultShiftMode === mode.id
                      ? 'bg-sky-500 border-sky-400 text-slate-950'
                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  {mode.label}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-slate-800 border border-slate-800 rounded-xl overflow-hidden max-h-[300px] overflow-y-auto">
            {presentScheduledTeachers.map((teacher) => {
              const periods = teacherPeriodsMap.get(teacher.id) || [];
              const subjMeta = getSubjectVisualMeta(teacher.subject, teacher.name);
              return (
                <div
                  key={teacher.id}
                  className="px-3 py-2.5 bg-slate-900/60 hover:bg-slate-900 flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-8 h-8 rounded-xl flex items-center justify-center text-sm shrink-0 border"
                      style={{
                        backgroundColor: subjMeta.bgTintDark,
                        borderColor: `${subjMeta.hex}55`,
                      }}
                      title={teacher.subject}
                      aria-hidden="true"
                    >
                      {subjMeta.emoji}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-extrabold text-white truncate">
                        {teacher.name}
                      </div>
                      <div className="text-[11px] font-semibold text-slate-400 truncate">
                        {teacher.subject} ·{' '}
                        <span className="font-mono-num text-sky-300">
                          {periods.map((p) => `ح${p.periodIndex + 1}`).join(' ')}
                        </span>
                      </div>
                    </div>
                  </div>
                  {canManageStaffAbsences && (
                    <div className="flex items-center gap-1 bg-slate-950 border border-slate-800 rounded-xl p-1 shrink-0">
                      <button
                        type="button"
                        className="min-h-[36px] px-3 rounded-lg text-xs font-extrabold bg-emerald-500 text-slate-950"
                      >
                        حاضر
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSetTeacherAbsent(teacher, true)}
                        className="min-h-[36px] px-3 rounded-lg text-xs font-extrabold text-slate-300 hover:bg-rose-500 hover:text-white transition-colors"
                      >
                        غائب
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {canManageStaffAbsences && (
          <div className="pt-1">
            <button
              type="button"
              onClick={() => setShowAllTeachers((prev) => !prev)}
              className="min-h-[40px] px-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5"
            >
              <Search className="w-4 h-4" />
              <span>
                {showAllTeachers
                  ? 'إخفاء قائمة كل الأساتذة'
                  : `البحث في جميع الأساتذة (${teachers.length})`}
              </span>
            </button>
          </div>
          )}

          {canManageStaffAbsences && showAllTeachers && (
            <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-2.5">
              <div className="grid grid-cols-7 sm:grid-cols-14 gap-1">
                {ARABIC_LETTERS.map((ch) => {
                  const cnt = teacherLetterCounts[ch] || 0;
                  const active = teacherLetter === ch;
                  return (
                    <button
                      key={ch}
                      type="button"
                      disabled={cnt === 0}
                      onClick={() => setTeacherLetter(active ? '' : ch)}
                      className={`min-h-[36px] rounded-lg text-xs font-extrabold border transition-colors ${
                        active
                          ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                          : cnt > 0
                            ? 'bg-slate-900 border-slate-700 text-white hover:border-sky-400'
                            : 'bg-slate-950 border-slate-900 text-slate-600 opacity-35 cursor-not-allowed'
                      }`}
                    >
                      {ch}
                    </button>
                  );
                })}
              </div>
              <input
                type="text"
                value={teacherSearch}
                onChange={(e) => setTeacherSearch(e.target.value)}
                placeholder="اكتب اسم الأستاذ أو المادة..."
                className="w-full min-h-[40px] px-3 bg-slate-900 border border-slate-700 rounded-xl text-xs font-semibold text-white placeholder:text-slate-500"
              />
              <div className="divide-y divide-slate-800 border border-slate-800 rounded-xl overflow-hidden max-h-[240px] overflow-y-auto">
                {filteredAllTeachers.map((t) => {
                  const absent = absentTeacherMap.has(t.id);
                  const subjMeta = getSubjectVisualMeta(t.subject, t.name);
                  return (
                    <div
                      key={t.id}
                      className="px-3 py-2 flex items-center justify-between gap-2 bg-slate-900/50"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-7 h-7 rounded-lg flex items-center justify-center text-xs shrink-0 border"
                          style={{
                            backgroundColor: subjMeta.bgTintDark,
                            borderColor: `${subjMeta.hex}55`,
                          }}
                          title={t.subject}
                          aria-hidden="true"
                        >
                          {subjMeta.emoji}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-extrabold text-white truncate">{t.name}</div>
                          <div className="text-[11px] text-slate-400 truncate">{t.subject}</div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSetTeacherAbsent(t, !absent)}
                        className={`min-h-[36px] px-3 rounded-lg text-xs font-extrabold whitespace-nowrap ${
                          absent
                            ? 'bg-rose-500 text-white'
                            : 'bg-slate-800 text-slate-200 hover:bg-rose-500 hover:text-white'
                        }`}
                      >
                        {absent ? 'غائب ✓ (إلغاء)' : 'تسجيل غياب'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="bg-[#0f172a] border border-slate-800 rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-white">
              3- غيابات وتأخرات المشرفين التربويين
            </h2>
            <p className="text-xs font-semibold text-slate-400">
              {canManageStaffAbsences
                ? 'اضغط على اسم المشرف لتسجيل غيابه أو أضف/احذف مشرفًا'
                : 'عرض للقراءة فقط — التعديل والحذف للإدارة فقط'}
            </p>
          </div>
          {canManageStaffAbsences && (
            <button
              type="button"
              onClick={() => {
                setSupervisorsText(activeSupervisors.map((s) => s.name).join('\n'));
                setEditingSupervisors((prev) => !prev);
              }}
              className="min-h-[40px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-bold flex items-center gap-1.5"
            >
              <UserCog className="w-4 h-4" />
              <span>
                {editingSupervisors
                  ? 'إغلاق الإدارة'
                  : `إضافة / أرشفة مشرف (${activeSupervisors.length})`}
              </span>
            </button>
          )}
        </div>

        {canManageStaffAbsences && editingSupervisors && (
          <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const clean = newSupName.trim();
                if (clean.length < 2) return;
                if (onAddSupervisor) {
                  onAddSupervisor(clean);
                } else {
                  onUpdateSupervisorsList([...activeSupervisors.map((s) => s.name), clean]);
                }
                setNewSupName('');
              }}
              className="flex flex-wrap gap-2"
            >
              <input
                type="text"
                value={newSupName}
                onChange={(e) => setNewSupName(e.target.value)}
                placeholder="اسم المشرف الجديد..."
                className="flex-1 min-w-[180px] min-h-[38px] px-3 bg-slate-900 border border-slate-700 rounded-xl text-xs font-bold text-white"
              />
              <button
                type="submit"
                className="min-h-[38px] px-3.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-extrabold flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إضافة مشرف</span>
              </button>
            </form>

            <div className="divide-y divide-slate-800 border border-slate-800 rounded-xl overflow-hidden max-h-52 overflow-y-auto">
              {activeSupervisors.map((sup, idx) => (
                <div
                  key={sup.id}
                  className="px-3 py-2 flex items-center justify-between gap-2 bg-slate-900/50 text-xs"
                >
                  <span className="font-bold text-white truncate">
                    <span className="font-mono-num text-slate-400 ml-1.5">{idx + 1}.</span>
                    {sup.name}
                  </span>
                  {confirmDeleteSupId === sup.id ? (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteSupId(null);
                          if (onRemoveSupervisor) {
                            onRemoveSupervisor(sup.id, sup.name);
                          } else {
                            onUpdateSupervisorsList(
                              activeSupervisors.filter((s) => s.id !== sup.id).map((s) => s.name)
                            );
                          }
                        }}
                        className="px-2 py-1 rounded bg-rose-600 text-white text-[10px] font-extrabold"
                      >
                        تأكيد الأرشفة
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteSupId(null)}
                        className="px-2 py-1 rounded bg-slate-800 text-slate-300 text-[10px] font-bold"
                      >
                        إلغاء
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteSupId(sup.id)}
                      className="min-h-[30px] px-2.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/30 text-rose-200 text-[11px] font-extrabold flex items-center gap-1 shrink-0"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>أرشفة</span>
                    </button>
                  )}
                </div>
              ))}
            </div>

            <details className="pt-1">
              <summary className="cursor-pointer text-[11px] font-bold text-slate-400 hover:text-slate-200">
                تعديل جماعي للنص (متقدم)
              </summary>
              <div className="mt-2 space-y-2">
                <textarea
                  rows={4}
                  value={supervisorsText}
                  onChange={(e) => setSupervisorsText(e.target.value)}
                  className="w-full p-2.5 bg-slate-900 border border-slate-700 rounded-xl text-xs font-semibold text-white"
                />
                <button
                  type="button"
                  onClick={() => {
                    const names = supervisorsText
                      .split('\n')
                      .map((s) => s.trim())
                      .filter(Boolean);
                    if (names.length === 0) return;
                    onUpdateSupervisorsList(names);
                    setEditingSupervisors(false);
                    onNotify(`تم حفظ قائمة المشرفين (${names.length}).`, 'success');
                  }}
                  className="min-h-[38px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold"
                >
                  حفظ القائمة النصية
                </button>
              </div>
            </details>
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {activeSupervisors.map((sup) => {
            const absent = absentSupervisorMap.has(sup.id);
            return (
              <button
                key={sup.id}
                type="button"
                disabled={!canManageStaffAbsences}
                onClick={() => canManageStaffAbsences && handleToggleSupervisor(sup)}
                className={`min-h-[48px] px-3 py-2 rounded-xl border text-right flex items-center justify-between gap-2 transition-all ${
                  absent
                    ? 'bg-rose-950/60 border-rose-500 text-white'
                    : 'bg-slate-900 border-slate-700 text-slate-100 hover:border-sky-400'
                } disabled:opacity-80 disabled:cursor-not-allowed`}
              >
                <span className="text-xs font-extrabold truncate">{sup.name}</span>
                {absent ? (
                  <UserX className="w-4 h-4 text-rose-400 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-slate-500 shrink-0" />
                )}
              </button>
            );
          })}
        </div>

        {record.supervisorAbsences.length > 0 && (
          <div className="divide-y divide-slate-800 border border-slate-800 rounded-xl overflow-hidden">
            {record.supervisorAbsences.map((sa, idx) => (
              <div key={sa.id} className="p-3 bg-rose-950/25 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-extrabold text-white">
                    <span className="font-mono-num text-rose-300 ml-2">{idx + 1}.</span>
                    {sa.name}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!canManageStaffAbsences}
                      onClick={() => canManageStaffAbsences && onUpdateSupervisorAbsence(sa.id, { morning: !sa.morning })}
                      className={`min-h-[36px] px-3 rounded-lg text-xs font-bold border ${
                        sa.morning
                          ? 'bg-rose-500 border-rose-400 text-white'
                          : 'bg-slate-900 border-slate-700 text-slate-400'
                      } disabled:cursor-not-allowed`}
                    >
                      صباحًا {sa.morning ? '✓' : ''}
                    </button>
                    <button
                      type="button"
                      disabled={!canManageStaffAbsences}
                      onClick={() => canManageStaffAbsences && onUpdateSupervisorAbsence(sa.id, { afternoon: !sa.afternoon })}
                      className={`min-h-[36px] px-3 rounded-lg text-xs font-bold border ${
                        sa.afternoon
                          ? 'bg-rose-500 border-rose-400 text-white'
                          : 'bg-slate-900 border-slate-700 text-slate-400'
                      } disabled:cursor-not-allowed`}
                    >
                      مساءً {sa.afternoon ? '✓' : ''}
                    </button>
                    {canManageStaffAbsences && (
                      <button
                        type="button"
                        aria-label="حذف غياب المشرف"
                        onClick={() => onRemoveSupervisorAbsence(sa.id)}
                        className="min-h-[36px] min-w-[36px] rounded-lg bg-slate-900 border border-slate-700 text-slate-400 hover:text-rose-400 flex items-center justify-center"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
                {canManageStaffAbsences ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {SUPERVISOR_REASONS.map((reason) => (
                      <button
                        key={reason}
                        type="button"
                        onClick={() => onUpdateSupervisorAbsence(sa.id, { reason })}
                        className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-bold border ${
                          sa.reason === reason
                            ? 'bg-amber-500 border-amber-400 text-slate-950'
                            : 'bg-slate-900 border-slate-700 text-slate-300'
                        }`}
                      >
                        {reason}
                      </button>
                    ))}
                    <input
                      type="text"
                      value={sa.reason}
                      onChange={(e) => onUpdateSupervisorAbsence(sa.id, { reason: e.target.value })}
                      placeholder="السبب..."
                      className="flex-1 min-w-[120px] min-h-[34px] px-2.5 bg-slate-950 border border-slate-700 rounded-lg text-xs text-white"
                    />
                  </div>
                ) : (
                  <div className="text-xs font-bold text-slate-300">{sa.reason || '—'}</div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="bg-[#0f172a] border border-slate-800 rounded-2xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-white">
              ملاحظات وإجراءات التقرير اليومي
            </h2>
            <p className="text-xs font-semibold text-slate-400">
              اكتب مباشرة لتعبئة الملاحظات في التقرير الرسمي
            </p>
          </div>
          <label className="flex items-center gap-1.5 text-xs font-bold text-slate-300">
            <span>ساعات/تلميذ:</span>
            <input
              type="number"
              min={1}
              max={8}
              value={record.hourlyVolumePerStudent || 7}
              onChange={(e) =>
                onUpdateReportFields({
                  hourlyVolumePerStudent: Math.max(1, Math.min(8, Number(e.target.value) || 7)),
                })
              }
              className="w-14 h-9 px-2 bg-slate-950 border border-slate-700 rounded-lg text-center font-mono-num text-xs font-bold text-white"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <PresetField
            label="1-2 الإجراءات المتخذة"
            value={record.actionsTaken}
            onChange={(val) => onUpdateReportFields({ actionsTaken: val })}
          />
          <PresetField
            label="2-2 ملاحظات حول غيابات التلاميذ"
            value={record.studentAbsenceNotes}
            onChange={(val) => onUpdateReportFields({ studentAbsenceNotes: val })}
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1">
          <PresetField
            label="4- ملاحظات مستشار التربية"
            value={record.advisorNotes}
            onChange={(val) => onUpdateReportFields({ advisorNotes: val })}
          />
          <PresetField
            label="ملاحظات الناظر"
            value={record.vicePrincipalNotes}
            onChange={(val) => onUpdateReportFields({ vicePrincipalNotes: val })}
          />
          <PresetField
            label="ملاحظات المدير"
            value={record.principalNotes}
            onChange={(val) => onUpdateReportFields({ principalNotes: val })}
          />
        </div>
      </section>
    </div>
  );
};
