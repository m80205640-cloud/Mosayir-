import React, { useMemo, useState } from 'react';
import { Calendar, Check, History, Search, ShieldAlert, UserCheck, UserX } from 'lucide-react';
import type { AppState, AuditLogAction, AuditLogEntry, Student } from '../types/attendance';
import {
  compareClassIds,
  diffDaysISO,
  formatArabicDateLine,
  getAbsenceChainInfo,
  getClassScheduledHours,
  getPreviousSchoolDay,
} from '../utils/attendanceLogic';

function formatClockArabic(tsMs?: number): string {
  if (!tsMs) return '';
  try {
    return new Date(tsMs).toLocaleTimeString('ar-DZ', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return '';
  }
}

function getAuditActionMeta(action: AuditLogAction): { label: string; cls: string } {
  switch (action) {
    case 'mark_absent':
      return {
        label: 'تسجيل غياب',
        cls: 'bg-rose-500/20 border-rose-500/45 text-rose-200',
      };
    case 'undo':
      return {
        label: 'تسجيل حاضر',
        cls: 'bg-sky-500/20 border-sky-400/45 text-sky-200',
      };
    case 'justify':
      return {
        label: 'تبرير غياب',
        cls: 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200',
      };
    case 'unjustify':
      return {
        label: 'إلغاء تبرير',
        cls: 'bg-amber-500/20 border-amber-400/45 text-amber-200',
      };
    case 'carry_over':
      return {
        label: 'مواصلة حصة',
        cls: 'bg-indigo-500/20 border-indigo-400/45 text-indigo-200',
      };
    case 'restore':
      return {
        label: 'استعادة غياب',
        cls: 'bg-orange-500/20 border-orange-400/45 text-orange-200',
      };
    case 'clear_class':
      return {
        label: 'تصفير قسم',
        cls: 'bg-slate-700/60 border-slate-500/45 text-slate-200',
      };
    case 'admin_student':
      return {
        label: 'إدارة التلاميذ',
        cls: 'bg-sky-500/20 border-sky-400/45 text-sky-200',
      };
    case 'admin_teacher':
      return {
        label: 'إدارة الطاقم',
        cls: 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200',
      };
    case 'admin_room':
      return {
        label: 'القاعات والأقسام',
        cls: 'bg-amber-500/20 border-amber-400/45 text-amber-200',
      };
    case 'admin_schedule':
      return {
        label: 'تعديل الجدول',
        cls: 'bg-purple-500/20 border-purple-400/45 text-purple-200',
      };
    default:
      return {
        label: 'تعديل حصص',
        cls: 'bg-purple-500/20 border-purple-400/45 text-purple-200',
      };
  }
}

function formatAuditActorPhrase(action: AuditLogAction, actorName: string): string {
  const cleanActor = actorName || 'غير محدد';
  switch (action) {
    case 'mark_absent':
      return `سجّله: ${cleanActor}`;
    case 'justify':
      return `برّره: ${cleanActor}`;
    case 'unjustify':
      return `ألغى التبرير: ${cleanActor}`;
    case 'undo':
      return `سجّل حضوره: ${cleanActor}`;
    case 'carry_over':
      return `مدّد: ${cleanActor}`;
    case 'restore':
      return `استعاد: ${cleanActor}`;
    case 'clear_class':
      return `صفّر: ${cleanActor}`;
    default:
      return `بواسطة: ${cleanActor}`;
  }
}

interface YesterdayViewProps {
  state: AppState;
  activeDate: string;
  canViewAuditLog?: boolean;
  onSetYesterdayJustified: (
    dateISO: string,
    studentId: string,
    justified: boolean,
    note?: string
  ) => void;
  onCarryForwardToToday: (student: Student, hours: number) => void;
  onCarryAllUnjustifiedToToday: (list: Array<{ student: Student; hours: number }>) => void;
  onNotify: (text: string, tone?: 'info' | 'success' | 'warning') => void;
}

export const YesterdayView: React.FC<YesterdayViewProps> = ({
  state,
  activeDate,
  canViewAuditLog = true,
  onSetYesterdayJustified,
  onCarryForwardToToday,
  onCarryAllUnjustifiedToToday,
  onNotify,
}) => {
  const defaultPrev = useMemo(() => getPreviousSchoolDay(activeDate), [activeDate]);
  const [selectedSourceDate, setSelectedSourceDate] = useState<string>(defaultPrev);
  const [filterMode, setFilterMode] = useState<'all' | 'unjustified' | 'justified' | 'by_teacher'>('all');
  const [auditActionFilter, setAuditActionFilter] = useState<'all' | AuditLogAction>('all');
  const [auditSearch, setAuditSearch] = useState('');

  const availableDates = useMemo(() => {
    const dates = Object.keys(state.dailyRecords)
      .filter((d) => d < activeDate)
      .sort()
      .reverse();
    return dates.includes(defaultPrev) ? dates : [defaultPrev, ...dates];
  }, [state.dailyRecords, activeDate, defaultPrev]);

  const effectiveSourceDate = availableDates.includes(selectedSourceDate)
    ? selectedSourceDate
    : defaultPrev;
  const sourceRecord = state.dailyRecords[effectiveSourceDate];
  const todayRecord = state.dailyRecords[activeDate];

  const studentMap = useMemo(() => {
    const map = new Map<string, Student>();
    for (const s of state.students) map.set(s.id, s);
    return map;
  }, [state.students]);

  const rows = useMemo(() => {
    if (!sourceRecord) return [];
    return Object.values(sourceRecord.studentAbsences)
      .map((entry) => {
        const student = studentMap.get(entry.studentId);
        if (!student) return null;
        const chain = getAbsenceChainInfo(
          state.dailyRecords,
          effectiveSourceDate,
          student.id
        );
        const startDate = chain.firstAbsenceDate || effectiveSourceDate;
        const elapsedCalendarDays = Math.max(1, diffDaysISO(startDate, activeDate) + 1);
        const absentToday = !!(
          todayRecord?.studentAbsences[student.id] &&
          !todayRecord.studentAbsences[student.id].justified
        );
        return { entry, student, elapsedCalendarDays, absentToday };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .sort((a, b) => compareClassIds(a.student.classId, b.student.classId))
      .filter((item) => {
        if (filterMode === 'unjustified') return !item.entry.justified;
        if (filterMode === 'justified') return item.entry.justified;
        if (filterMode === 'by_teacher') {
          return item.entry.justified && !!item.entry.justifiedBy?.startsWith('أ.');
        }
        return true;
      });
  }, [sourceRecord, studentMap, state.dailyRecords, effectiveSourceDate, activeDate, todayRecord, filterMode]);

  const totalCount = sourceRecord ? Object.keys(sourceRecord.studentAbsences).length : 0;
  const justifiedCount = sourceRecord
    ? Object.values(sourceRecord.studentAbsences).filter((a) => a.justified).length
    : 0;
  const teacherJustifiedCount = sourceRecord
    ? Object.values(sourceRecord.studentAbsences).filter(
        (a) => a.justified && !!a.justifiedBy?.startsWith('أ.')
      ).length
    : 0;
  const pendingCarryList = rows.filter((r) => !r.entry.justified && !r.absentToday);

  const fullAuditLogs = useMemo(() => {
    const rawLogs = todayRecord?.auditLogs || [];
    const fallbackLogs: AuditLogEntry[] =
      rawLogs.length > 0
        ? rawLogs
        : Object.values(todayRecord?.justificationLogs || {}).map((j) => ({
            id: `just_${j.studentId}_${j.atMs}`,
            schoolId: '',
            dayId: activeDate,
            studentId: j.studentId,
            studentName: j.studentName,
            classId: j.classId,
            action: 'justify' as AuditLogAction,
            actorUid: '',
            actorName: j.byName,
            timestampMs: j.atMs,
            details: j.source === 'yesterday' ? 'من غائبي الأمس' : 'من حصة سابقة اليوم',
          }));

    const q = auditSearch.trim();
    return [...fallbackLogs]
      .sort((a, b) => b.timestampMs - a.timestampMs)
      .filter((log) => {
        if (auditActionFilter !== 'all' && log.action !== auditActionFilter) return false;
        if (
          q &&
          !log.studentName.includes(q) &&
          !log.classId.includes(q) &&
          !log.actorName.includes(q)
        ) {
          return false;
        }
        return true;
      });
  }, [todayRecord?.auditLogs, todayRecord?.justificationLogs, activeDate, auditActionFilter, auditSearch]);

  return (
    <div className="space-y-4">
      <div className="bg-[#0f172a] border border-slate-800 rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-white">
              متابعة غيابات الأمس والتبرير
            </h2>
            <p className="text-xs font-semibold text-slate-400">
              يتم تمديد غائبي الأمس غير المبرّرين تلقائيًا إلى اليوم، ويمكنك تبريرهم هنا أو مباشرة من القاعات
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-slate-400" />
            <select
              value={effectiveSourceDate}
              onChange={(e) => setSelectedSourceDate(e.target.value)}
              className="min-h-[42px] px-3 bg-slate-950 border border-slate-700 rounded-xl text-xs font-bold text-white"
            >
              {availableDates.map((d) => (
                <option key={d} value={d}>
                  {formatArabicDateLine(d)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-xl">
            {(
              [
                { id: 'all', label: `الكل (${totalCount})` },
                { id: 'unjustified', label: `غير مبرّر (${totalCount - justifiedCount})` },
                { id: 'justified', label: `مبرّر (${justifiedCount})` },
                { id: 'by_teacher', label: `بتبرير الأساتذة (${teacherJustifiedCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMode(tab.id)}
                className={`min-h-[38px] px-3 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
                  filterMode === tab.id
                    ? tab.id === 'by_teacher'
                      ? 'bg-amber-500 text-slate-950'
                      : 'bg-emerald-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {pendingCarryList.length > 0 && (
            <button
              type="button"
              onClick={() => {
                const list = pendingCarryList.map((r) => ({
                  student: r.student,
                  hours: getClassScheduledHours(r.student.classId, activeDate, 'full', state),
                }));
                onCarryAllUnjustifiedToToday(list);
                onNotify(`تم تمديد ${list.length} تلميذًا غير مبرّر إلى غيابات اليوم ✓`, 'success');
              }}
              className="min-h-[42px] px-3.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap"
            >
              <span>تمديد كل غير المبرّرين لليوم ({pendingCarryList.length})</span>
            </button>
          )}
        </div>
      </div>

      {!sourceRecord || totalCount === 0 ? (
        <div className="bg-[#0f172a] border border-slate-800 rounded-2xl p-10 text-center space-y-2">
          <p className="text-base font-bold text-slate-200">
            لا توجد غيابات مسجّلة ليوم {formatArabicDateLine(effectiveSourceDate)}
          </p>
          <p className="text-xs font-semibold text-slate-400">
            بمجرد تسجيل غيابات اليوم في تبويب «القاعات»، ستُحفظ وتظهر تلقائيًا في اليوم الموالي.
          </p>
        </div>
      ) : rows.length === 0 ? (
        <div className="bg-[#0f172a] border border-slate-800 rounded-2xl p-8 text-center text-sm font-semibold text-slate-400">
          لا توجد نتائج مطابقة للتصفية الحالية.
        </div>
      ) : (
        <div className="bg-[#0f172a] border border-slate-800 rounded-2xl divide-y divide-slate-800 overflow-hidden">
          {rows.map(({ entry, student, elapsedCalendarDays, absentToday }) => (
            <div
              key={student.id}
              className={`p-3 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                entry.justified ? 'bg-emerald-950/30' : 'bg-[#0f172a]'
              }`}
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="text-sm sm:text-base font-extrabold text-white leading-snug break-words">
                    {student.name}
                  </span>
                  <span className="text-xs font-bold text-sky-300 font-mono-num shrink-0">
                    · {student.classId}
                  </span>
                  {!entry.justified && (
                    <span
                      className={`text-[11px] font-extrabold font-mono-num px-2 py-0.5 rounded-md ${
                        elapsedCalendarDays >= 4
                          ? 'bg-rose-500/20 text-rose-300 border border-rose-500/35'
                          : 'bg-amber-500/20 text-amber-300 border border-amber-500/35'
                      }`}
                    >
                      غائب منذ {elapsedCalendarDays}{' '}
                      {elapsedCalendarDays === 1
                        ? 'يوم'
                        : elapsedCalendarDays <= 10
                          ? 'أيام'
                          : 'يومًا'}
                    </span>
                  )}
                </div>
                <div className="text-xs font-semibold text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-mono-num">ساعات الأمس: {entry.hours}</span>
                  {entry.recordedByName && (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md font-bold text-[11px] bg-slate-800/90 border border-slate-700 text-slate-200">
                      سجّله: {entry.recordedByName}
                    </span>
                  )}
                  {entry.justified && (
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-extrabold text-[11px] border ${
                        entry.justifiedBy?.startsWith('أ.')
                          ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                          : 'bg-emerald-500/15 border-emerald-500/35 text-emerald-200'
                      }`}
                    >
                      {entry.justifiedBy?.startsWith('أ.') && (
                        <ShieldAlert className="w-3.5 h-3.5 shrink-0 text-amber-300" />
                      )}
                      <span>
                        برّره: {entry.justifiedBy || 'تم التبرير سابقًا'}
                        {entry.justifiedAtMs ? ` · ${formatClockArabic(entry.justifiedAtMs)}` : ''}
                      </span>
                    </span>
                  )}
                  {entry.note && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-slate-200">{entry.note}</span>
                    </>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    onSetYesterdayJustified(
                      effectiveSourceDate,
                      student.id,
                      !entry.justified,
                      entry.justified ? '' : entry.note || 'مبرّر'
                    )
                  }
                  className={`min-h-[42px] px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
                    entry.justified
                      ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                      : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35 hover:bg-emerald-500/25'
                  }`}
                >
                  {entry.justified ? (
                    <>
                      <Check className="w-4 h-4 shrink-0" />
                      <span>تم التبرير (إعادة غائب)</span>
                    </>
                  ) : (
                    <>
                      <UserCheck className="w-4 h-4 shrink-0" />
                      <span>برّر غيابه</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={absentToday}
                  onClick={() => {
                    const hours = getClassScheduledHours(student.classId, activeDate, 'full', state);
                    onCarryForwardToToday(student, hours);
                    onNotify(`تم تسجيل ${student.name} غائبًا اليوم أيضًا.`, 'info');
                  }}
                  className={`min-h-[42px] px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
                    absentToday
                      ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30 cursor-default'
                      : 'bg-slate-800 hover:bg-slate-700 text-white border border-slate-700'
                  }`}
                >
                  <UserX className="w-4 h-4 shrink-0" />
                  <span>{absentToday ? 'مسجّل غائب اليوم' : 'غائب اليوم أيضًا'}</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {canViewAuditLog && (
        <div className="bg-[#0f172a] border border-slate-800 rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-white flex items-center gap-1.5">
                <History className="w-4 h-4 text-sky-400 shrink-0" />
                <span>سجل التعديلات الشامل لليوم ({fullAuditLogs.length})</span>
              </h3>
              <p className="text-xs font-semibold text-slate-400">
                يُوثّق كل من سجّل أو عدّل أو برّر أي غياب مع التوقيت الدقيق (لا يقبل الحذف أو التلاعب).
              </p>
            </div>
            <div className="relative min-w-[200px] sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder="بحث بالتلميذ أو الأستاذ أو القسم..."
                className="w-full min-h-[36px] pr-8 pl-3 bg-slate-950 border border-slate-700 rounded-xl text-xs font-semibold text-white placeholder:text-slate-500"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'الكل' },
                { id: 'mark_absent', label: 'تسجيل غياب' },
                { id: 'undo', label: 'تحويل لحاضر' },
                { id: 'justify', label: 'تبرير' },
                { id: 'unjustify', label: 'إلغاء تبرير' },
                { id: 'carry_over', label: 'مواصلة' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setAuditActionFilter(f.id)}
                className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-extrabold border transition-colors ${
                  auditActionFilter === f.id
                    ? 'bg-sky-500 border-sky-400 text-slate-950'
                    : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-600'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {fullAuditLogs.length === 0 ? (
            <div className="py-6 text-center text-xs font-semibold text-slate-400 border border-slate-800 rounded-xl bg-slate-950/50">
              لا توجد عمليات مسجّلة في سجل التعديلات لهذا اليوم حتى الآن.
            </div>
          ) : (
            <div className="divide-y divide-slate-800 border border-slate-800 rounded-xl overflow-hidden max-h-[360px] overflow-y-auto">
              {fullAuditLogs.map((log) => {
                const actionMeta = getAuditActionMeta(log.action);
                return (
                  <div
                    key={log.id}
                    className="px-3 py-2.5 flex flex-col gap-1.5 bg-slate-900/60"
                  >
                    <div className="min-w-0 w-full space-y-0.5">
                      <div className="text-xs sm:text-sm font-extrabold text-white flex flex-wrap items-center gap-1.5">
                        <span className="break-words">{log.studentName}</span>
                        <span className="font-mono-num text-sky-300 text-xs shrink-0">· {log.classId}</span>
                        {log.periodIndex !== undefined && (
                          <span className="font-mono-num text-[11px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 shrink-0">
                            ح{log.periodIndex + 1}
                          </span>
                        )}
                      </div>
                      {log.details && (
                        <div className="text-[11px] font-semibold text-slate-400 break-words">
                          {log.details}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 w-full">
                      <span
                        className={`px-2 py-0.5 rounded-lg text-[11px] font-extrabold border ${actionMeta.cls}`}
                      >
                        {actionMeta.label}
                      </span>
                      <span className="px-2 py-0.5 rounded-lg bg-slate-800/80 border border-slate-700 text-[11px] font-extrabold text-slate-100">
                        {formatAuditActorPhrase(log.action, log.actorName)}
                      </span>
                      <span className="text-[11px] font-mono-num font-bold text-slate-400 mr-auto">
                        {formatClockArabic(log.timestampMs)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
