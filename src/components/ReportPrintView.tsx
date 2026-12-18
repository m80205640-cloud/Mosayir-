import React, { useRef, useState } from 'react';
import { Copy, FileDown } from 'lucide-react';
import type {
  AbsentStudentReportRow,
  AppState,
  DailyRecord,
  DailyReportSummary,
  LevelReport,
} from '../types/attendance';
import { formatArabicFullDateTitle } from '../utils/attendanceLogic';
import { exportSheetsToPdf } from '../utils/pdfExport';

interface ReportPrintViewProps {
  state: AppState;
  record: DailyRecord;
  report: DailyReportSummary;
  onNotify: (text: string, tone?: 'info' | 'success' | 'warning') => void;
}

const ClassSubHeaders: React.FC = () => (
  <>
    <th className="w-[19px] py-0.5 font-bold">خ</th>
    <th className="w-[19px] py-0.5 font-bold">ن د</th>
  </>
);

const LevelRowPair: React.FC<{ lvl: LevelReport }> = ({ lvl }) => (
  <>
    <tr>
      <td rowSpan={2} className="font-sans font-extrabold text-[10px] leading-tight w-[34px]">
        {lvl.levelDigit}
        <br />
        متوسط
      </td>
      <td className="font-sans font-bold text-[10px] w-[30px] py-0.5">عدد</td>
      {lvl.cells.map((cell) =>
        cell.exists ? (
          <React.Fragment key={cell.classNumber}>
            <td className="py-0.5">{cell.enrolledKh}</td>
            <td className="py-0.5">{cell.enrolledNd}</td>
          </React.Fragment>
        ) : (
          <td key={cell.classNumber} colSpan={2} rowSpan={2} className="a4-empty-class text-[10px]">
            {cell.classNumber}
          </td>
        )
      )}
      <td className="py-0.5 font-bold">{lvl.totalEnrolled}</td>
      <td className="py-0.5 font-bold">/</td>
    </tr>
    <tr>
      <td className="font-sans font-bold text-[10px] py-0.5">غياب</td>
      {lvl.cells.map((cell) =>
        cell.exists ? (
          <React.Fragment key={cell.classNumber}>
            <td className="py-0.5">{cell.absentKh}</td>
            <td className="py-0.5">{cell.absentNd}</td>
          </React.Fragment>
        ) : null
      )}
      <td className="py-0.5 font-bold">{lvl.totalAbsent}</td>
      <td className="py-0.5 font-bold">{lvl.absencePercent}</td>
    </tr>
  </>
);

const BackAbsentTable: React.FC<{
  rows: Array<AbsentStudentReportRow | null>;
  startIndex: number;
}> = ({ rows, startIndex }) => (
  <table className="a4-table text-[10px] leading-tight">
    <thead>
      <tr className="bg-slate-100 font-bold">
        <th className="w-[24px] py-1">الرقم</th>
        <th className="py-1">التلميذ</th>
        <th className="w-[38px] py-1">القسم</th>
        <th className="w-[24px] py-1">ع.س</th>
        <th className="w-[24px] py-1">م.غ</th>
        <th className="w-[20px] py-1">ص</th>
        <th className="w-[54px] py-1">الملاحظات</th>
      </tr>
    </thead>
    <tbody>
      {rows.map((row, idx) => (
        <tr key={idx} className="h-[21px]">
          <td className="font-mono-num font-bold">{startIndex + idx}</td>
          <td className="text-right px-1.5 font-bold whitespace-normal leading-[1.15]">
            {row ? row.studentName : ''}
          </td>
          <td className="font-mono-num font-semibold">{row ? row.classLabelForPrint : ''}</td>
          <td className="font-mono-num">{row ? row.hours : ''}</td>
          <td className="font-mono-num font-bold">{row ? row.consecutiveDays : ''}</td>
          <td className="font-bold">{row ? row.residence : ''}</td>
          <td className="text-right px-1 truncate max-w-[54px]">{row ? row.note : ''}</td>
        </tr>
      ))}
    </tbody>
  </table>
);

export const ReportPrintView: React.FC<ReportPrintViewProps> = ({
  state,
  record,
  report,
  onNotify,
}) => {
  const [savingPdf, setSavingPdf] = useState(false);
  const frontSheetRef = useRef<HTMLDivElement>(null);
  const backSheetRef = useRef<HTMLDivElement>(null);
  const rowsPerColumn = Math.max(32, Math.ceil(report.absentStudentRows.length / 2));
  const rightRows = Array.from(
    { length: rowsPerColumn },
    (_, i) => report.absentStudentRows[i] || null
  );
  const leftRows = Array.from(
    { length: rowsPerColumn },
    (_, i) => report.absentStudentRows[rowsPerColumn + i] || null
  );

  const handleCopySummary = async () => {
    const lines = [
      `التقرير اليومي رقم: ${report.reportNumber}`,
      `الموافق ليوم: ${report.arabicDateLine}`,
      `${state.schoolName}`,
      `— التلاميذ: الحاضرون ${report.presentStudents} | الغائبون ${report.absentStudents} / ${report.totalStudents} (${report.studentAbsencePercent}%)`,
      `— الأساتذة الغائبون: ${report.absentTeachersCount} / ${report.totalTeachersToday}`,
      `— المشرفون الغائبون: ${report.absentSupervisorsCount} / ${report.totalSupervisors}`,
      `— ساعات الغياب: ${report.totalAbsenceHours} / ${report.totalHourlyVolume}`,
    ];
    if (report.absentStudentRows.length > 0) {
      lines.push('', 'قائمة التلاميذ الغائبين:');
      report.absentStudentRows.forEach((r) => {
        lines.push(`${r.rowNumber}. ${r.studentName} (${r.classId}) - ${r.hours} سا`);
      });
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      onNotify('تم نسخ ملخص التقرير اليومي للمشاركة.', 'success');
    } catch {
      onNotify('تعذر النسخ التلقائي؛ استخدم زر حفظ PDF أو الطباعة.', 'warning');
    }
  };

  const handleSavePdf = async () => {
    const sheets: HTMLElement[] = [];
    if (frontSheetRef.current) sheets.push(frontSheetRef.current);
    if (backSheetRef.current) sheets.push(backSheetRef.current);

    if (sheets.length === 0) {
      onNotify('لا توجد صفحة صالحة لحفظها كـ PDF.', 'warning');
      return;
    }

    setSavingPdf(true);
    try {
      const pdfTitle = formatArabicFullDateTitle(record.date);
      const mode = await exportSheetsToPdf(sheets, `${pdfTitle}.pdf`);
      onNotify(
        mode === 'saved-android'
          ? 'تم حفظ ملف PDF في مجلد التنزيلات بالهاتف ✓'
          : 'تم حفظ وتحميل ملف PDF بنجاح ✓',
        'success'
      );
    } catch {
      onNotify('تعذر إنشاء PDF مباشرة؛ جرّب زر الطباعة.', 'warning');
    } finally {
      setSavingPdf(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="no-print bg-[#0f172a] border border-slate-800 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs sm:text-sm font-extrabold text-slate-200">
          التقرير اليومي الكامل (A4)
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCopySummary}
            className="min-h-[42px] px-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold flex items-center gap-1.5 border border-slate-700"
          >
            <Copy className="w-4 h-4" />
            <span>نسخ الملخص</span>
          </button>
          <button
            type="button"
            disabled={savingPdf}
            onClick={handleSavePdf}
            className="min-h-[42px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 disabled:opacity-60"
          >
            <FileDown className="w-4 h-4" />
            <span>{savingPdf ? 'جاري تجهيز PDF...' : 'حفظ PDF'}</span>
          </button>
        </div>
      </div>

      <div className="overflow-x-auto pb-4 print-only-container space-y-6">
        <div className="block w-fit mx-auto">
          <div
            ref={frontSheetRef}
            className="a4-sheet shadow-md border border-slate-300"
          >
          <div className="text-center text-[12px] font-extrabold mb-1">
            الجمهورية الجزائرية الديمقراطية الشعبية
          </div>
          <div className="flex items-start justify-between text-[11px] font-bold pb-1 border-b border-black">
            <div>
              <div>{state.directorateName}</div>
              <div>وزارة التربية الوطنية</div>
            </div>
            <div className="text-left">
              <div>{state.schoolName}</div>
            </div>
          </div>

          <div className="text-center my-1.5">
            <div className="text-[16px] font-extrabold tracking-tight">
              التقرير اليومي لمستشار التربية
            </div>
            <div className="flex items-center justify-center gap-8 text-[12px] font-bold mt-0.5">
              <span>الموافق ليوم : {report.arabicDateLine}</span>
              <span className="font-mono-num">الرقم: {report.reportNumber}</span>
            </div>
          </div>

          <div className="text-[12px] font-extrabold mb-1">1- الدراسة: 1.1 دروس لم تقدم</div>
          <table className="a4-table text-[11px] mb-2">
            <thead>
              <tr className="bg-slate-100">
                <th rowSpan={2} className="w-[34px] py-0.5">
                  رقم
                </th>
                <th rowSpan={2} className="w-[140px] py-0.5">
                  الأستاذ
                </th>
                <th rowSpan={2} className="w-[115px] py-0.5">
                  المادة
                </th>
                <th colSpan={4} className="py-0.5">
                  الفترة الصباحية
                </th>
                <th colSpan={4} className="py-0.5">
                  الفترة المسائية
                </th>
                <th rowSpan={2} className="py-0.5">
                  ملاحظات
                </th>
              </tr>
              <tr className="bg-slate-100 font-mono-num">
                <th className="w-[26px] py-0.5">ح1</th>
                <th className="w-[26px] py-0.5">ح2</th>
                <th className="w-[26px] py-0.5">ح3</th>
                <th className="w-[26px] py-0.5">ح4</th>
                <th className="w-[26px] py-0.5">ح5</th>
                <th className="w-[26px] py-0.5">ح6</th>
                <th className="w-[26px] py-0.5">ح7</th>
                <th className="w-[26px] py-0.5">ح8</th>
              </tr>
            </thead>
            <tbody>
              {record.teacherAbsences.length === 0 ? (
                <tr>
                  <td colSpan={12} className="py-1 font-extrabold tracking-[0.25em]">
                    لا يوجد
                  </td>
                </tr>
              ) : (
                record.teacherAbsences.map((ta, idx) => (
                  <tr key={ta.id}>
                    <td className="py-0.5 font-mono-num">{idx + 1}</td>
                    <td className="py-0.5 font-bold">{ta.teacherName}</td>
                    <td className="py-0.5">{ta.subject}</td>
                    {ta.periods.map((v, i) => (
                      <td key={i} className="py-0.5 font-bold">
                        {v ? '✓' : ''}
                      </td>
                    ))}
                    <td className="py-0.5 text-right px-1">{ta.note}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>

          <div className="mb-2">
            <div className="text-[12px] font-extrabold">1- 2 الإجراءات المتخذة:</div>
            <div className="min-h-[16px] text-[11px] font-semibold pr-2 whitespace-pre-wrap break-words [overflow-wrap:anywhere] leading-[1.45]">
              {record.actionsTaken}
            </div>
          </div>

          <div className="text-[12px] font-extrabold mb-1">2- 1 غيابات التلاميذ:</div>
          <table className="a4-table text-[10px] mb-1.5 font-mono-num">
            <thead>
              <tr className="bg-slate-100 font-sans">
                <th rowSpan={2} colSpan={2} className="w-[64px] font-extrabold text-[11px]">
                  الأفواج
                </th>
                {['01', '02', '03', '04', '05', '06', '07', '08', '09', '10'].map((n) => (
                  <th key={n} colSpan={2} className="py-0.5 font-extrabold text-[11px]">
                    {n}
                  </th>
                ))}
                <th rowSpan={2} className="w-[44px] font-extrabold text-[11px]">
                  مجموع
                </th>
                <th rowSpan={2} className="w-[46px] font-extrabold text-[11px]">
                  ن غ %
                </th>
              </tr>
              <tr className="bg-slate-100 font-sans">
                {Array.from({ length: 10 }, (_, idx) => (
                  <ClassSubHeaders key={idx} />
                ))}
              </tr>
            </thead>
            <tbody>
              {report.levels.map((lvl) => (
                <LevelRowPair key={lvl.levelDigit} lvl={lvl} />
              ))}
            </tbody>
          </table>

          <div className="mb-2">
            <div className="text-[12px] font-extrabold">2- 2 ملاحظات:</div>
            {record.studentAbsenceNotes && (
              <div className="text-[11px] font-semibold pr-2 whitespace-pre-wrap break-words [overflow-wrap:anywhere] leading-[1.45]">
                {record.studentAbsenceNotes}
              </div>
            )}
          </div>

          <div className="grid grid-cols-12 gap-3 items-start mb-3">
            <div className="col-span-7">
              <div className="text-[12px] font-extrabold mb-1">
                3- غيابات و تأخرات المشرفين التربويين:
              </div>
              <table className="a4-table text-[11px]">
                <thead>
                  <tr className="bg-slate-100">
                    <th className="w-[38px] py-0.5">الرقم</th>
                    <th className="py-0.5">المشرف</th>
                    <th className="w-[48px] py-0.5">صباحا</th>
                    <th className="w-[48px] py-0.5">مساء</th>
                    <th className="w-[105px] py-0.5">السبب</th>
                  </tr>
                </thead>
                <tbody>
                  {record.supervisorAbsences.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-1 font-bold">
                        لا يوجد
                      </td>
                    </tr>
                  ) : (
                    record.supervisorAbsences.map((sa, idx) => (
                      <tr key={sa.id}>
                        <td className="py-0.5 font-mono-num">{idx + 1}</td>
                        <td className="py-0.5 font-bold">{sa.name}</td>
                        <td className="py-0.5 font-bold">{sa.morning ? '✓' : ''}</td>
                        <td className="py-0.5 font-bold">{sa.afternoon ? '✓' : ''}</td>
                        <td className="py-0.5">{sa.reason}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="col-span-5">
              <div className="text-[12px] font-extrabold mb-1">الخلاصة:</div>
              <table className="a4-table text-[11px]">
                <thead>
                  <tr className="bg-slate-100">
                    <th className="py-0.5" />
                    <th className="py-0.5">التلاميذ</th>
                    <th className="py-0.5">الأساتذة</th>
                    <th className="py-0.5">المشرفون</th>
                  </tr>
                </thead>
                <tbody className="font-mono-num">
                  <tr>
                    <td className="py-0.5 font-sans font-bold text-right px-1.5">الحاضرون</td>
                    <td className="py-0.5 font-bold">{report.presentStudents}</td>
                    <td className="py-0.5 font-bold">{report.presentTeachersCount}</td>
                    <td className="py-0.5 font-bold">{report.presentSupervisorsCount}</td>
                  </tr>
                  <tr>
                    <td className="py-0.5 font-sans font-bold text-right px-1.5">الغائبون</td>
                    <td className="py-0.5 font-bold">{report.absentStudents}</td>
                    <td className="py-0.5 font-bold">{report.absentTeachersCount}</td>
                    <td className="py-0.5 font-bold">{report.absentSupervisorsCount}</td>
                  </tr>
                  <tr>
                    <td className="py-0.5 font-sans font-bold text-right px-1.5">المجموع</td>
                    <td className="py-0.5 font-bold">{report.totalStudents}</td>
                    <td className="py-0.5 font-bold">{report.totalTeachersToday}</td>
                    <td className="py-0.5 font-bold">{report.totalSupervisors}</td>
                  </tr>
                  <tr>
                    <td className="py-0.5 font-sans font-bold text-right px-1.5">نسبة الغياب</td>
                    <td className="py-0.5 font-bold">{report.studentAbsencePercent}</td>
                    <td className="py-0.5 font-bold">{report.teacherAbsencePercent}</td>
                    <td className="py-0.5 font-bold">{report.supervisorAbsencePercent}</td>
                  </tr>
                </tbody>
              </table>

              <div className="flex items-center justify-between gap-2 mt-1.5 text-[11px] font-bold">
                <div className="flex items-center gap-1">
                  <span>الحجم الساعي:</span>
                  <span className="border border-black px-2 py-0.5 font-mono-num min-w-[44px] text-center">
                    {report.totalHourlyVolume}
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <span>ساعات الغياب:</span>
                  <span className="border border-black px-2 py-0.5 font-mono-num min-w-[36px] text-center">
                    {report.totalAbsenceHours}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 text-[11px] items-stretch">
            <div className="flex flex-col min-w-0">
              <div className="font-extrabold mb-0.5">4- ملاحظات مستشار التربية</div>
              <div className="flex-1 min-h-[88px] border border-black p-1.5 text-[11px] font-semibold whitespace-pre-wrap break-words [overflow-wrap:anywhere] leading-[1.5]">
                {record.advisorNotes}
              </div>
            </div>
            <div className="flex flex-col min-w-0">
              <div className="font-extrabold mb-0.5 text-center">ملاحظات الناظر:</div>
              <div className="flex-1 min-h-[88px] border border-black p-1.5 text-[11px] font-semibold whitespace-pre-wrap break-words [overflow-wrap:anywhere] leading-[1.5]">
                {record.vicePrincipalNotes}
              </div>
            </div>
            <div className="flex flex-col min-w-0">
              <div className="font-extrabold mb-0.5 text-center">ملاحظات المدير:</div>
              <div className="flex-1 min-h-[88px] border border-black p-1.5 text-[11px] font-semibold whitespace-pre-wrap break-words [overflow-wrap:anywhere] leading-[1.5]">
                {record.principalNotes}
              </div>
            </div>
          </div>
        </div>
        </div>

        <div className="block w-fit mx-auto">
          <div
            ref={backSheetRef}
            className="a4-sheet a4-page-break shadow-md border border-slate-300"
          >
            <div className="text-[12px] font-extrabold text-center mb-1.5">
              5- قائمة التلاميذ الغائبون: (ع س: عدد ساعات الغياب في اليوم) (م.غ: عدد أيام الغياب المتتالي) (ص: الصفة)
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <BackAbsentTable rows={rightRows} startIndex={1} />
              <BackAbsentTable rows={leftRows} startIndex={rowsPerColumn + 1} />
            </div>
            <div className="grid grid-cols-3 gap-4 mt-4 pt-2 text-[12px] font-extrabold text-center">
              <div className="text-right pr-2">
                <div className="underline underline-offset-4">إمضاء مستشار التربية:</div>
              </div>
              <div>
                <div className="underline underline-offset-4">إمضاء الناظر:</div>
              </div>
              <div className="text-left pl-4">
                <div className="underline underline-offset-4">إمضاء المديرة:</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
