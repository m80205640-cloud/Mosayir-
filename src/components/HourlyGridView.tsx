import React, { useMemo, useState } from 'react';
import type { AppState, DailyRecord, Student } from '../types/attendance';
import {
  compareClassIds,
  computeMonthlyClassAbsenceStats,
  resolveAbsencePeriods,
} from '../utils/attendanceLogic';

interface HourlyGridViewProps {
  state: AppState;
  activeDate: string;
  record: DailyRecord;
  onToggleStudentPeriod: (student: Student, periodIndex: number) => void;
}

const ARABIC_MONTH_NAMES = [
  'جانفي',
  'فيفري',
  'مارس',
  'أفريل',
  'ماي',
  'جوان',
  'جويلية',
  'أوت',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

function formatArabicMonthLabel(monthPrefix: string): string {
  const [y, m] = monthPrefix.split('-').map(Number);
  if (!y || !m || m < 1 || m > 12) return monthPrefix;
  return `${ARABIC_MONTH_NAMES[m - 1]} ${y}`;
}

export const HourlyGridView: React.FC<HourlyGridViewProps> = ({
  state,
  activeDate,
  record,
  onToggleStudentPeriod,
}) => {
  const [selectedClass, setSelectedClass] = useState<string>('all');
  const [selectedMonth, setSelectedMonth] = useState<string>(() => activeDate.slice(0, 7));

  const availableMonths = useMemo(() => {
    const set = new Set<string>([activeDate.slice(0, 7)]);
    for (const d of Object.keys(state.dailyRecords)) {
      if (d.length >= 7) set.add(d.slice(0, 7));
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [state.dailyRecords, activeDate]);

  const effectiveMonth = availableMonths.includes(selectedMonth)
    ? selectedMonth
    : activeDate.slice(0, 7);

  const studentMap = useMemo(
    () => new Map(state.students.map((s) => [s.id, s])),
    [state.students]
  );

  const absentRows = useMemo(() => {
    return Object.values(record.studentAbsences || {})
      .filter((entry) => selectedClass === 'all' || entry.classId === selectedClass)
      .map((entry) => {
        const student = studentMap.get(entry.studentId);
        const archived = state.archivedStudents?.[entry.studentId];
        const periods = resolveAbsencePeriods(entry, activeDate, state);
        return {
          entry,
          student:
            student ||
            ({
              id: entry.studentId,
              name: archived?.name || entry.studentId,
              classId: entry.classId,
              residence: archived?.residence || 'خ',
            } as Student),
          periods,
        };
      })
      .sort((a, b) => {
        const clsCmp = compareClassIds(a.entry.classId, b.entry.classId);
        if (clsCmp !== 0) return clsCmp;
        return a.student.name.localeCompare(b.student.name, 'ar');
      });
  }, [record.studentAbsences, selectedClass, studentMap, state, activeDate]);

  const periodTotals = useMemo(() => {
    const counts = Array(8).fill(0) as number[];
    let totalHours = 0;
    for (const row of absentRows) {
      if (row.entry.justified) continue;
      totalHours += row.entry.hours || 0;
      for (let i = 0; i < 8; i++) {
        if (row.periods[i]) counts[i] += 1;
      }
    }
    return { counts, totalHours };
  }, [absentRows]);

  const monthlyStats = useMemo(
    () => computeMonthlyClassAbsenceStats(state, effectiveMonth),
    [state, effectiveMonth]
  );

  const visibleMonthlyRows = useMemo(
    () =>
      selectedClass === 'all'
        ? monthlyStats.rows
        : monthlyStats.rows.filter((r) => r.classId === selectedClass),
    [monthlyStats.rows, selectedClass]
  );

  return (
    <div className="space-y-4">
      <div className="bg-[#0f172a] border border-slate-800 rounded-2xl p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm sm:text-base font-extrabold text-white">
            جدول الغيابات بالحصص والنسبة الشهرية
          </h2>
          <p className="text-xs font-semibold text-slate-400 mt-0.5">
            غائبو اليوم: <span className="font-mono-num text-white">{absentRows.length}</span>
            <span aria-hidden="true" className="mx-1.5">·</span>
            مجموع ساعات اليوم:{' '}
            <span className="font-mono-num text-rose-300">{periodTotals.totalHours} س</span>
            <span aria-hidden="true" className="mx-1.5">·</span>
            اضغط على أي خانة (ح1–ح8) لتعديل الحصة مباشرة
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="تصفية حسب القسم"
            value={selectedClass}
            onChange={(e) => setSelectedClass(e.target.value)}
            className="min-h-[40px] px-3 bg-slate-950 border border-slate-700 rounded-xl text-xs font-bold text-white"
          >
            <option value="all">جميع الأقسام</option>
            {[...state.classes].sort(compareClassIds).map((cls) => (
              <option key={cls} value={cls}>
                قسم {cls}
              </option>
            ))}
          </select>

          <select
            aria-label="اختيار الشهر"
            value={effectiveMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="min-h-[40px] px-3 bg-slate-950 border border-slate-700 rounded-xl text-xs font-bold text-white"
          >
            {availableMonths.map((m) => (
              <option key={m} value={m}>
                {formatArabicMonthLabel(m)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Table 1: Period-by-period student absences (ح1 - ح8) */}
      <div className="bg-[#0f172a] border border-slate-800 rounded-2xl overflow-hidden">
        {absentRows.length === 0 ? (
          <div className="py-10 px-4 text-center space-y-1">
            <p className="text-sm font-extrabold text-slate-200">
              لا يوجد غياب مسجّل في هذا اليوم
              {selectedClass !== 'all' ? ` لقسم ${selectedClass}` : ''}.
            </p>
            <p className="text-xs font-semibold text-slate-400">
              عند تسجيل التلاميذ من تبويب «القاعات»، سيظهر هنا كل تلميذ وساعات غيابه من ح1 إلى ح8.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse min-w-[680px]">
              <thead>
                <tr className="bg-slate-950 border-b border-slate-800 text-[11px] font-extrabold text-slate-300">
                  <th className="py-2.5 px-3 w-10 text-center">#</th>
                  <th className="py-2.5 px-3 min-w-[180px]">التلميذ والقسم</th>
                  {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                    <th key={n} className="py-2.5 px-1 text-center font-mono-num w-11">
                      ح{n}
                    </th>
                  ))}
                  <th className="py-2.5 px-2.5 text-center w-16">الساعات</th>
                  <th className="py-2.5 px-3 w-28">الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 text-xs">
                {absentRows.map(({ entry, student, periods }, idx) => (
                  <tr
                    key={entry.studentId}
                    className={
                      entry.justified
                        ? 'bg-emerald-950/15'
                        : 'hover:bg-slate-800/40 transition-colors'
                    }
                  >
                    <td className="py-2 px-3 text-center font-mono-num font-bold text-slate-400">
                      {idx + 1}
                    </td>
                    <td className="py-2 px-3">
                      <div className="font-extrabold text-white leading-snug break-words">
                        {student.name}
                      </div>
                      <div className="text-[11px] font-semibold text-slate-400 font-mono-num">
                        {entry.classId}
                        {entry.note ? ` · ${entry.note}` : ''}
                      </div>
                    </td>
                    {periods.map((absentInPeriod, pIdx) => (
                      <td key={pIdx} className="py-1 px-0.5 text-center">
                        <button
                          type="button"
                          onClick={() => onToggleStudentPeriod(student, pIdx)}
                          aria-label={`${student.name} — حصة ${pIdx + 1}`}
                          className={`w-10 h-10 rounded-lg font-mono-num text-xs font-extrabold inline-flex items-center justify-center transition-colors ${
                            absentInPeriod
                              ? entry.justified
                                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
                                : 'bg-rose-500/20 text-rose-200 border border-rose-500/45 hover:bg-rose-500/30'
                              : 'text-slate-600 hover:bg-slate-800 hover:text-slate-300'
                          }`}
                        >
                          {absentInPeriod ? '✗' : '—'}
                        </button>
                      </td>
                    ))}
                    <td className="py-2 px-2.5 text-center font-mono-num font-extrabold text-white">
                      {entry.hours} س
                    </td>
                    <td className="py-2 px-3 font-bold">
                      {entry.justified ? (
                        <span className="text-emerald-300">مبرّر</span>
                      ) : (
                        <span className="text-rose-300">غير مبرّر</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-950 border-t border-slate-700 text-xs font-extrabold text-slate-200">
                  <td colSpan={2} className="py-2.5 px-3">
                    المجموع حسب الحصة (غير المبرر)
                  </td>
                  {periodTotals.counts.map((cnt, i) => (
                    <td key={i} className="py-2.5 px-1 text-center font-mono-num text-amber-300">
                      {cnt > 0 ? cnt : '0'}
                    </td>
                  ))}
                  <td className="py-2.5 px-2.5 text-center font-mono-num text-rose-300">
                    {periodTotals.totalHours} س
                  </td>
                  <td className="py-2.5 px-3 text-slate-400">—</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      {/* Footer Table: Monthly Class Absence Rate per user's exact equation */}
      <div className="bg-[#0f172a] border border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 bg-slate-950/70 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-white">
              نسبة الغياب الشهرية — {formatArabicMonthLabel(effectiveMonth)}
            </h3>
            <p className="text-[11px] font-semibold text-slate-400 mt-0.5">
              المعادلة: (عدد ساعات غياب التلاميذ × 100) ÷ (عدد ساعات الأسبوع الواجب دراستها × عدد تلاميذ القسم)
            </p>
          </div>
          <div className="text-xs font-extrabold text-amber-300 font-mono-num">
            النسبة الإجمالية: {monthlyStats.overallRatePercent.toFixed(2)}%
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right border-collapse">
            <thead>
              <tr className="bg-slate-950 border-b border-slate-800 text-[11px] font-extrabold text-slate-300">
                <th className="py-2.5 px-3">القسم</th>
                <th className="py-2.5 px-3 text-center">تلاميذ القسم</th>
                <th className="py-2.5 px-3 text-center">ساعات الأسبوع</th>
                <th className="py-2.5 px-3 text-center">ساعات غياب الشهر</th>
                <th className="py-2.5 px-3 text-center">نسبة الغياب الشهرية %</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 text-xs">
              {visibleMonthlyRows.map((row) => (
                <tr key={row.classId} className="hover:bg-slate-800/40 transition-colors">
                  <td className="py-2 px-3 font-extrabold text-white font-mono-num">
                    {row.classId}
                  </td>
                  <td className="py-2 px-3 text-center font-mono-num text-slate-200">
                    {row.studentCount}
                  </td>
                  <td className="py-2 px-3 text-center font-mono-num text-slate-300">
                    {row.weeklyRequiredHours} س
                  </td>
                  <td className="py-2 px-3 text-center font-mono-num font-bold text-rose-300">
                    {row.absenceHours} س
                  </td>
                  <td className="py-2 px-3 text-center font-mono-num font-extrabold text-amber-300">
                    {row.monthlyRatePercent.toFixed(2)}%
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-slate-950 border-t border-slate-700 text-xs font-extrabold text-white">
                <td className="py-2.5 px-3">المجموع العام للمؤسسة</td>
                <td className="py-2.5 px-3 text-center font-mono-num">
                  {monthlyStats.totalStudents}
                </td>
                <td className="py-2.5 px-3 text-center text-slate-400">حسب كل قسم</td>
                <td className="py-2.5 px-3 text-center font-mono-num text-rose-300">
                  {monthlyStats.totalAbsenceHours} س
                </td>
                <td className="py-2.5 px-3 text-center font-mono-num text-amber-300">
                  {monthlyStats.overallRatePercent.toFixed(2)}%
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
};
