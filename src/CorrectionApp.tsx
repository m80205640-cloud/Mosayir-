import React, { useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  Download,
  FileDown,
  FileText,
  LayoutGrid,
  ListChecks,
  Printer,
  RotateCcw,
  Route,
  Scissors,
} from 'lucide-react';
import { CLASSES } from './data/schoolData';
import type { AppState } from './types/attendance';
import {
  CORRECTION_TIME_SLOTS,
  buildCorrectionSchedulePlan,
  buildTeacherTwoDaySchedules,
  evaluateCorrectionEntries,
  expandCorrectionEntriesToListLines,
  generateCorrectionWordDocxBlob,
  normalizeMergedHalfSlots,
  paginateTeacherSlipPages,
  type CorrectionDayId,
  type CorrectionDaySchedule,
  type FullCorrectionPlan,
  type TeacherDaySessionItem,
} from './utils/correctionSchedule';
import { exportCorrectionSchedulePdf } from './utils/correctionPdfCanvas';
import { triggerPrintOrAndroidPdf } from './utils/pdfExport';

type DayFilter = 'both' | CorrectionDayId;
type ViewMode = 'grid' | 'list' | 'teachers' | 'perTeacher';

const META_STORAGE_KEY = 'cem_correction_standalone_meta_v1';

interface SavedMeta {
  schoolName: string;
  directorateName: string;
  academicYear: string;
  termTitle: string;
  sundayDateLabel: string;
  mondayDateLabel: string;
}

function loadSavedMeta(): SavedMeta {
  const defaults: SavedMeta = {
    schoolName: 'متوسطة أبو بكر علي بوعمامة 2',
    directorateName: 'مديرية التربية لولاية وهران',
    academicYear: '2025 / 2026',
    termTitle: 'اختبارات الفصل الأول',
    sundayDateLabel: '',
    mondayDateLabel: '',
  };
  try {
    const raw = localStorage.getItem(META_STORAGE_KEY);
    if (!raw) return defaults;
    return { ...defaults, ...JSON.parse(raw) };
  } catch {
    return defaults;
  }
}

function createStandaloneCorrectionState(): AppState {
  return {
    version: 1,
    schoolName: 'متوسطة أبو بكر علي بوعمامة 2',
    directorateName: 'مديرية التربية لولاية وهران',
    classes: [...CLASSES],
    students: [],
    archivedStudents: {},
    supervisors: [],
    dailyRecords: {},
    nextReportNumber: 1,
  };
}

function applyManualSlotSwaps(
  basePlan: FullCorrectionPlan,
  swaps: Array<{ dayId: CorrectionDayId; classId: string; slotA: number; slotB: number }>
): FullCorrectionPlan {
  if (swaps.length === 0) return basePlan;

  const cloneDay = (day: CorrectionDaySchedule): CorrectionDaySchedule => {
    const rows = day.rows.map((r) => ({
      ...r,
      slots: r.slots.map((c) =>
        c
          ? {
              ...c,
              isPairedJoint: false,
              mergedSecondary: c.mergedSecondary ? { ...c.mergedSecondary } : undefined,
            }
          : null
      ),
    }));
    for (const sw of swaps) {
      if (sw.dayId !== day.dayId) continue;
      const row = rows.find((r) => r.classId === sw.classId);
      if (!row) continue;
      const cellA = row.slots[sw.slotA];
      const cellB = row.slots[sw.slotB];
      row.slots[sw.slotA] = cellB
        ? {
            ...cellB,
            slotIndex: sw.slotA,
            slotLabel: CORRECTION_TIME_SLOTS[sw.slotA].label,
            shift: CORRECTION_TIME_SLOTS[sw.slotA].shift,
          }
        : null;
      row.slots[sw.slotB] = cellA
        ? {
            ...cellA,
            slotIndex: sw.slotB,
            slotLabel: CORRECTION_TIME_SLOTS[sw.slotB].label,
            shift: CORRECTION_TIME_SLOTS[sw.slotB].shift,
          }
        : null;
    }

    normalizeMergedHalfSlots(rows);
    const entries = rows.flatMap((r) =>
      r.slots.filter((c): c is NonNullable<typeof c> => Boolean(c))
    );
    const metrics = evaluateCorrectionEntries(entries, day.dayId);

    return {
      ...day,
      rows,
      entries,
      ...metrics,
    };
  };

  const sunday = cloneDay(basePlan.sunday);
  const monday = cloneDay(basePlan.monday);
  return {
    ...basePlan,
    sunday,
    monday,
    totalTeacherConflicts: sunday.teacherConflicts + monday.teacherConflicts,
    totalTeacherGaps: sunday.totalTeacherGaps + monday.totalTeacherGaps,
    totalSplitShifts: sunday.splitShiftCount + monday.splitShiftCount,
  };
}

export const CorrectionApp: React.FC = () => {
  const [meta, setMeta] = useState<SavedMeta>(loadSavedMeta);
  const [dayFilter, setDayFilter] = useState<DayFilter>('both');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [swaps, setSwaps] = useState<
    Array<{ dayId: CorrectionDayId; classId: string; slotA: number; slotB: number }>
  >([]);
  const [selectedCell, setSelectedCell] = useState<{
    dayId: CorrectionDayId;
    classId: string;
    slotIndex: number;
  } | null>(null);
  const [toast, setToast] = useState<{ text: string; tone: 'success' | 'warning' | 'info' } | null>(null);
  const [savingPdf, setSavingPdf] = useState(false);
  const [savingWord, setSavingWord] = useState(false);
  const [selectedTeacherFilter, setSelectedTeacherFilter] = useState<string>('all');

  const sundaySheetRef = useRef<HTMLDivElement>(null);
  const mondaySheetRef = useRef<HTMLDivElement>(null);
  const perTeacherSheetRefs = useRef<Array<HTMLDivElement | null>>([]);

  const notify = (text: string, tone: 'success' | 'warning' | 'info' = 'info') => {
    setToast({ text, tone });
    setTimeout(() => setToast(null), 3200);
  };

  const updateMeta = (patch: Partial<SavedMeta>) => {
    setMeta((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(META_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const baseState = useMemo(() => createStandaloneCorrectionState(), []);
  const basePlan = useMemo(() => buildCorrectionSchedulePlan(baseState), [baseState]);
  const plan = useMemo(() => applyManualSlotSwaps(basePlan, swaps), [basePlan, swaps]);

  const isLocalFile =
    typeof window !== 'undefined' && window.location.protocol === 'file:';

  const visibleDays = useMemo(() => {
    const list: Array<{
      day: CorrectionDaySchedule;
      dateLabel: string;
      refObj: React.RefObject<HTMLDivElement | null>;
    }> = [];
    if (dayFilter === 'both' || dayFilter === 'sunday') {
      list.push({ day: plan.sunday, dateLabel: meta.sundayDateLabel, refObj: sundaySheetRef });
    }
    if (dayFilter === 'both' || dayFilter === 'monday') {
      list.push({ day: plan.monday, dateLabel: meta.mondayDateLabel, refObj: mondaySheetRef });
    }
    return list;
  }, [dayFilter, plan.sunday, plan.monday, meta.sundayDateLabel, meta.mondayDateLabel]);

  const teacherTwoDayList = useMemo(
    () => buildTeacherTwoDaySchedules(plan),
    [plan]
  );

  const filteredTeacherTwoDayList = useMemo(
    () =>
      selectedTeacherFilter === 'all'
        ? teacherTwoDayList
        : teacherTwoDayList.filter((t) => t.teacherId === selectedTeacherFilter),
    [teacherTwoDayList, selectedTeacherFilter]
  );

  const slipPages = useMemo(
    () => paginateTeacherSlipPages(filteredTeacherTwoDayList, 44),
    [filteredTeacherTwoDayList]
  );

  const handleCellClick = (dayId: CorrectionDayId, classId: string, slotIndex: number) => {
    if (!selectedCell) {
      setSelectedCell({ dayId, classId, slotIndex });
      return;
    }
    if (
      selectedCell.dayId === dayId &&
      selectedCell.classId === classId &&
      selectedCell.slotIndex === slotIndex
    ) {
      setSelectedCell(null);
      return;
    }
    if (selectedCell.dayId !== dayId || selectedCell.classId !== classId) {
      setSelectedCell({ dayId, classId, slotIndex });
      return;
    }
    setSwaps((prev) => [
      ...prev,
      { dayId, classId, slotA: selectedCell.slotIndex, slotB: slotIndex },
    ]);
    setSelectedCell(null);
    notify(`تم تبديل التوقيت داخل القسم ${classId} ✓`, 'success');
  };

  const downloadBlob = (blob: Blob, fileName: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const handleExportOverallPdf = async () => {
    setSavingPdf(true);
    try {
      const exportView: 'grid' | 'list' | 'teachers' =
        viewMode === 'list' || viewMode === 'teachers' ? viewMode : 'grid';
      const daySuffix =
        dayFilter === 'sunday' ? '-الأحد' : dayFilter === 'monday' ? '-الإثنين' : '-الأحد-والإثنين';
      const fileName = `الجدول-الإجمالي-للتصحيح${daySuffix}-${meta.termTitle.replace(/\s+/g, '-')}.pdf`;
      const mode = await exportCorrectionSchedulePdf(plan, teacherTwoDayList, fileName, {
        ...meta,
        viewMode: exportView,
        dayFilter,
      });
      notify(
        mode === 'saved-android'
          ? 'تم حفظ PDF الجدول الإجمالي في التنزيلات ✓'
          : 'تم تحميل PDF الجدول الإجمالي بخلفية بيضاء صافية ✓',
        'success'
      );
    } catch {
      notify('تعذر إنشاء PDF؛ استعمل زر الطباعة.', 'warning');
    } finally {
      setSavingPdf(false);
    }
  };

  const handleExportSlipsPdf = async () => {
    setSavingPdf(true);
    try {
      if (viewMode !== 'perTeacher') {
        setViewMode('perTeacher');
      }
      const fileName = `قصاصات-الأساتذة-الصغيرة-${meta.termTitle.replace(/\s+/g, '-')}.pdf`;
      const mode = await exportCorrectionSchedulePdf(plan, teacherTwoDayList, fileName, {
        ...meta,
        viewMode: 'perTeacher',
        teacherFilterId: selectedTeacherFilter,
      });
      notify(
        mode === 'saved-android'
          ? 'تم حفظ PDF قصاصات الأساتذة في التنزيلات ✓'
          : `تم تحميل PDF قصاصات الأساتذة (${slipPages.length} صفحات فقط لتوفير الورق) ✓`,
        'success'
      );
    } catch {
      notify('تعذر إنشاء PDF القصاصات؛ استعمل زر الطباعة.', 'warning');
    } finally {
      setSavingPdf(false);
    }
  };

  const handleExportOverallWord = async () => {
    setSavingWord(true);
    try {
      const exportView: 'grid' | 'list' | 'teachers' =
        viewMode === 'list' || viewMode === 'teachers' ? viewMode : 'grid';
      const blob = await generateCorrectionWordDocxBlob(plan, {
        ...meta,
        viewMode: exportView,
        dayFilter,
      });
      const daySuffix =
        dayFilter === 'sunday' ? '-الأحد' : dayFilter === 'monday' ? '-الإثنين' : '-الأحد-والإثنين';
      downloadBlob(
        blob,
        `الجدول-الإجمالي-للتصحيح${daySuffix}-${meta.termTitle.replace(/\s+/g, '-')}.docx`
      );
      notify('تم تنزيل Word (.docx) للجدول الإجمالي بنجاح ✓', 'success');
    } catch {
      notify('تعذر إنشاء ملف Word.', 'warning');
    } finally {
      setSavingWord(false);
    }
  };

  const handleExportSlipsWord = async () => {
    setSavingWord(true);
    try {
      if (viewMode !== 'perTeacher') {
        setViewMode('perTeacher');
      }
      const blob = await generateCorrectionWordDocxBlob(plan, {
        ...meta,
        viewMode: 'perTeacher',
        teacherFilterId: selectedTeacherFilter,
      });
      downloadBlob(
        blob,
        `قصاصات-الأساتذة-الصغيرة-${meta.termTitle.replace(/\s+/g, '-')}.docx`
      );
      notify('تم تنزيل Word (.docx) قصاصات الأساتذة الصغيرة للقص بنجاح ✓', 'success');
    } catch {
      notify('تعذر إنشاء ملف Word للقصاصات.', 'warning');
    } finally {
      setSavingWord(false);
    }
  };

  const handleDownloadSelfHtml = () => {
    try {
      const html = '<!doctype html>\n' + document.documentElement.outerHTML;
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'jadwal-tashih.html';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      notify('تم تنزيل التطبيق المستقل لجدول التصحيح ✓', 'success');
    } catch {
      window.open('/correction-app', '_blank');
    }
  };

  return (
    <div dir="rtl" className="min-h-dvh bg-[#080c14] text-slate-100 print:bg-white print:text-black">
      {/* Standalone Mini-App Header */}
      <header className="no-print sticky top-0 z-40 bg-[#0b1120]/95 backdrop-blur-md border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/40 flex items-center justify-center shrink-0">
              <CalendarDays className="w-5 h-5 text-emerald-400" />
            </div>
            <div>
              <h1 className="text-sm sm:text-base font-extrabold text-white leading-tight">
                تطبيق جدول التصحيح الجماعي
              </h1>
              <p className="text-[11px] font-semibold text-slate-400">
                08:00–17:00 (1 سا/مادة) • قاعات مرتبة 1–15 و 1–18 • بدون فراغات للأساتذة
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {!isLocalFile && (
              <a
                href="/correction-app"
                download="jadwal-tashih.html"
                onClick={(e) => {
                  if (window.location.protocol === 'file:') {
                    e.preventDefault();
                    handleDownloadSelfHtml();
                  }
                }}
                className="min-h-[36px] px-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تطبيق HTML</span>
              </a>
            )}
            <button
              type="button"
              disabled={savingWord}
              onClick={handleExportOverallWord}
              className="min-h-[36px] px-3 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 text-xs font-extrabold flex items-center gap-1.5"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>{savingWord ? 'جاري التجهيز...' : 'Word الجدول الإجمالي'}</span>
            </button>
            <button
              type="button"
              disabled={savingPdf}
              onClick={handleExportOverallPdf}
              className="min-h-[36px] px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 text-xs font-extrabold flex items-center gap-1.5"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>{savingPdf ? 'جاري التجهيز...' : 'PDF الجدول الإجمالي'}</span>
            </button>
            <button
              type="button"
              disabled={savingWord}
              onClick={handleExportSlipsWord}
              className="min-h-[36px] px-3 rounded-xl bg-indigo-400 hover:bg-indigo-300 disabled:opacity-60 text-slate-950 text-xs font-extrabold flex items-center gap-1.5"
            >
              <Scissors className="w-3.5 h-3.5" />
              <span>{savingWord ? 'جاري التجهيز...' : 'Word قصاصات الأساتذة'}</span>
            </button>
            <button
              type="button"
              disabled={savingPdf}
              onClick={handleExportSlipsPdf}
              className="min-h-[36px] px-3 rounded-xl bg-violet-400 hover:bg-violet-300 disabled:opacity-60 text-slate-950 text-xs font-extrabold flex items-center gap-1.5"
            >
              <Scissors className="w-3.5 h-3.5" />
              <span>{savingPdf ? 'جاري التجهيز...' : 'PDF قصاصات الأساتذة'}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                triggerPrintOrAndroidPdf(
                  `جدول التصحيح - ${meta.termTitle}`,
                  viewMode === 'grid' ? 'landscape' : 'portrait'
                )
              }
              className="min-h-[36px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white text-xs font-extrabold flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>طباعة</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-3 sm:px-6 py-4 space-y-4">
        {/* Summary & Controls */}
        <section className="no-print bg-[#0f172a] border border-slate-800 rounded-2xl p-4 space-y-3.5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="rounded-xl bg-slate-950 border border-slate-800 px-3 py-2">
              <div className="text-[11px] font-bold text-slate-400">إجمالي الحصص (33 قسماً)</div>
              <div className="font-mono-num font-extrabold text-white text-sm mt-0.5">
                {(() => {
                  const mergedCount =
                    plan.sunday.entries.filter((c) => c.mergedSecondary).length +
                    plan.monday.entries.filter((c) => c.mergedSecondary).length;
                  return mergedCount > 0
                    ? `${plan.totalSessions} سا (+${mergedCount} مدمجة 30د)`
                    : `${plan.totalSessions} سا (دون دمج)`;
                })()}
              </div>
            </div>
            <div className="rounded-xl bg-emerald-950/35 border border-emerald-500/40 px-3 py-2">
              <div className="text-[11px] font-bold text-emerald-300">تعارضات الأساتذة</div>
              <div className="font-mono-num font-extrabold text-emerald-200 text-sm mt-0.5 flex items-center gap-1">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                <span>{plan.totalTeacherConflicts} تعارض</span>
              </div>
            </div>
            <div className="rounded-xl bg-slate-950 border border-slate-800 px-3 py-2">
              <div className="text-[11px] font-bold text-slate-400">ساعات الفراغ للأساتذة</div>
              <div className="font-mono-num font-extrabold text-emerald-300 text-sm mt-0.5">
                {plan.sunday.totalTeacherGaps} أحد / {plan.monday.totalTeacherGaps} إثنين
              </div>
            </div>
            <div className="rounded-xl bg-slate-950 border border-slate-800 px-3 py-2">
              <div className="text-[11px] font-bold text-slate-400">متوسط تنقّل القاعات</div>
              <div className="font-mono-num font-extrabold text-sky-300 text-sm mt-0.5">
                {plan.sunday.avgRoomJump} قاعة أحد • {plan.monday.avgRoomJump} إثنين
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
            <label className="space-y-1">
              <span className="font-bold text-slate-400 block">مديرية التربية (الترويسة)</span>
              <input
                type="text"
                value={meta.directorateName}
                onChange={(e) => updateMeta({ directorateName: e.target.value })}
                className="w-full min-h-[38px] px-3 rounded-xl bg-slate-950 border border-slate-700 text-white font-bold"
              />
            </label>
            <label className="space-y-1">
              <span className="font-bold text-slate-400 block">اسم المؤسسة (الترويسة والدمغة)</span>
              <input
                type="text"
                value={meta.schoolName}
                onChange={(e) => updateMeta({ schoolName: e.target.value })}
                className="w-full min-h-[38px] px-3 rounded-xl bg-slate-950 border border-slate-700 text-white font-bold"
              />
            </label>
            <label className="space-y-1">
              <span className="font-bold text-slate-400 block">السنة الدراسية</span>
              <input
                type="text"
                value={meta.academicYear}
                onChange={(e) => updateMeta({ academicYear: e.target.value })}
                className="w-full min-h-[38px] px-3 rounded-xl bg-slate-950 border border-slate-700 text-white font-bold"
              />
            </label>
            <label className="space-y-1">
              <span className="font-bold text-slate-400 block">عنوان الدورة / الاختبار</span>
              <input
                type="text"
                value={meta.termTitle}
                onChange={(e) => updateMeta({ termTitle: e.target.value })}
                className="w-full min-h-[38px] px-3 rounded-xl bg-slate-950 border border-slate-700 text-white font-bold"
              />
            </label>
            <label className="space-y-1">
              <span className="font-bold text-slate-400 block">تاريخ يوم الأحد (4م + 2م)</span>
              <input
                type="text"
                placeholder="اختياري — مثال: 07 ديسمبر 2025"
                value={meta.sundayDateLabel}
                onChange={(e) => updateMeta({ sundayDateLabel: e.target.value })}
                className="w-full min-h-[38px] px-3 rounded-xl bg-slate-950 border border-slate-700 text-white font-bold placeholder:text-slate-600"
              />
            </label>
            <label className="space-y-1">
              <span className="font-bold text-slate-400 block">تاريخ يوم الإثنين (3م + 1م)</span>
              <input
                type="text"
                placeholder="اختياري — مثال: 08 ديسمبر 2025"
                value={meta.mondayDateLabel}
                onChange={(e) => updateMeta({ mondayDateLabel: e.target.value })}
                className="w-full min-h-[38px] px-3 rounded-xl bg-slate-950 border border-slate-700 text-white font-bold placeholder:text-slate-600"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`min-h-[36px] px-3 rounded-xl text-xs font-extrabold flex items-center gap-1.5 border ${
                  viewMode === 'grid'
                    ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                    : 'bg-slate-950 border-slate-700 text-slate-300'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>الجدول الإجمالي (الأحد + الإثنين)</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`min-h-[36px] px-3 rounded-xl text-xs font-extrabold flex items-center gap-1.5 border ${
                  viewMode === 'list'
                    ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                    : 'bg-slate-950 border-slate-700 text-slate-300'
                }`}
              >
                <ListChecks className="w-3.5 h-3.5" />
                <span>القائمة المرتبة (قاعة | قسم | مادة)</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('perTeacher')}
                className={`min-h-[36px] px-3 rounded-xl text-xs font-extrabold flex items-center gap-1.5 border ${
                  viewMode === 'perTeacher'
                    ? 'bg-violet-500 border-violet-400 text-slate-950'
                    : 'bg-slate-950 border-slate-700 text-slate-300'
                }`}
              >
                <Scissors className="w-3.5 h-3.5" />
                <span>قصاصات الأساتذة الصغيرة ({slipPages.length} أوراق)</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('teachers')}
                className={`min-h-[36px] px-3 rounded-xl text-xs font-extrabold flex items-center gap-1.5 border ${
                  viewMode === 'teachers'
                    ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                    : 'bg-slate-950 border-slate-700 text-slate-300'
                }`}
              >
                <Route className="w-3.5 h-3.5" />
                <span>ملخص مسار الأساتذة</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {viewMode === 'perTeacher' ? (
                <select
                  value={selectedTeacherFilter}
                  onChange={(e) => setSelectedTeacherFilter(e.target.value)}
                  className="min-h-[34px] px-3 rounded-xl text-xs font-extrabold bg-slate-950 border border-slate-700 text-white"
                >
                  <option value="all">كل الأساتذة ({teacherTwoDayList.length})</option>
                  {teacherTwoDayList.map((t) => (
                    <option key={t.teacherId} value={t.teacherId}>
                      {t.teacherName} — {t.subjectLabel}
                    </option>
                  ))}
                </select>
              ) : (
                (['both', 'sunday', 'monday'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setDayFilter(f)}
                    className={`min-h-[34px] px-3 rounded-xl text-xs font-extrabold border ${
                      dayFilter === f
                        ? 'bg-sky-500 border-sky-400 text-slate-950'
                        : 'bg-slate-950 border-slate-700 text-slate-300'
                    }`}
                  >
                    {f === 'both'
                      ? 'اليومان معاً'
                      : f === 'sunday'
                        ? 'الأحد (4م + 2م)'
                        : 'الإثنين (3م + 1م)'}
                  </button>
                ))
              )}

              {swaps.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSwaps([]);
                    setSelectedCell(null);
                    notify('تمت استعادة التوزيع التلقائي المتوازن ✓', 'info');
                  }}
                  className="min-h-[34px] px-3 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-200 text-xs font-extrabold flex items-center gap-1"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>إلغاء التعديلات ({swaps.length})</span>
                </button>
              )}
            </div>
          </div>

          <div className="text-[11px] font-semibold text-slate-400 flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>• ترتيب القاعات: الأحد (ق 1–7 لـ 4م، ق 8–15 لـ 2م) • الإثنين (ق 1–8 لـ 3م، ق 9–18 لـ 1م).</span>
            <span>• الأحد: 8 أقسام 2م ساعة كاملة (0 دمج) • الإثنين: 6 أقسام 1م ساعة كاملة + قسمان مدمجان 30د+30د في التربية الإسلامية • أساتذة الساعة الواحدة في 11:00–12:00 والخروج المبكر فقط في 16:00–17:00 دون انتظار للأساتذة (≤4 سا).</span>
            {viewMode === 'grid' && (
              <span className="text-amber-300">• لتعديل أي حصة: اضغط على خليتين في نفس الصف لتبديل توقيتهما.</span>
            )}
          </div>
        </section>

        {/* Printable Official A4 Sheets */}
        <div className="overflow-x-auto pb-8 print-only-container space-y-6">
          {viewMode === 'perTeacher'
            ? slipPages.map((pagePairs, pageIdx) => (
                <div
                  key={`pt-page-${pageIdx}`}
                  className={`block w-fit mx-auto ${pageIdx > 0 ? 'a4-page-break' : ''}`}
                >
                  <div
                    ref={(el) => {
                      perTeacherSheetRefs.current[pageIdx] = el;
                    }}
                    style={{ backgroundColor: '#ffffff', color: '#000000', colorScheme: 'light' }}
                    className="a4-sheet bg-white text-black shadow-md border border-slate-300"
                  >
                    <div className="text-center pb-1.5 mb-2 border-b border-slate-400 text-black">
                      <div className="text-[11px] font-extrabold">
                        {meta.schoolName} • قصاصات التصحيح للأساتذة (الأحد + الإثنين) —{' '}
                        {meta.termTitle} • صفحة {pageIdx + 1} من {slipPages.length}
                      </div>
                    </div>

                    <div className="space-y-2">
                      {pagePairs.map((pair, rIdx) => {
                        const renderSlip = (
                          t: (typeof pair)['left'],
                          sideKey: string
                        ) => {
                          const distinctSubjs = new Set(
                            [...t.sundaySessions, ...t.mondaySessions].map((s) =>
                              s.subjectLabel.replace(/\s*\(.*?\)/g, '').trim()
                            )
                          );
                          const showSubj = distinctSubjs.size > 1;
                          const renderSessions = (
                            sessions: TeacherDaySessionItem[],
                            emptyMsg: string
                          ) =>
                            sessions.length === 0 ? (
                              <div className="py-1.5 text-center text-[7.5px] text-slate-500 font-semibold">
                                {emptyMsg}
                              </div>
                            ) : (
                              <div className="divide-y divide-slate-200">
                                {sessions.map((s, idx) => {
                                  const isMerged = s.durationLabel === '30 د';
                                  const shortSub = s.subjectLabel
                                    .replace(/\s*\(30 د.*?\)/, '')
                                    .trim();
                                  return (
                                    <div
                                      key={`${sideKey}-${idx}`}
                                      className={`px-1 py-0.5 flex items-center justify-between gap-1 text-[7.6px] leading-tight ${
                                        isMerged ? 'bg-amber-50' : 'bg-white'
                                      }`}
                                    >
                                      <span
                                        dir="ltr"
                                        className="font-mono-num font-bold text-slate-900 shrink-0"
                                      >
                                        {s.timeLabel}
                                      </span>
                                      <span className="font-mono-num font-extrabold text-black shrink-0">
                                        ق{s.roomNumber}
                                      </span>
                                      <span className="font-mono-num font-extrabold text-slate-900 shrink-0">
                                        {s.classId}
                                      </span>
                                      {(isMerged || showSubj) && (
                                        <span
                                          className={`font-bold truncate max-w-[54px] ${
                                            isMerged ? 'text-amber-800' : 'text-teal-800'
                                          }`}
                                        >
                                          {isMerged ? `${shortSub}30د` : shortSub}
                                        </span>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            );

                          return (
                            <div
                              key={t.teacherId}
                              style={{ backgroundColor: '#ffffff' }}
                              className="border-2 border-dashed border-slate-600 rounded-sm overflow-hidden bg-white"
                            >
                              <div className="bg-slate-200 px-1.5 py-0.5 border-b border-slate-500 flex items-center justify-between text-[8.5px] font-extrabold text-black">
                                <span className="truncate">
                                  ✂ {t.teacherName} — {t.subjectLabel}
                                </span>
                                <span className="font-mono-num shrink-0">{t.totalSessions}ح</span>
                              </div>
                              <div className="grid grid-cols-2 divide-x divide-x-reverse divide-slate-400">
                                <div>
                                  <div className="bg-emerald-50 px-1 py-0.5 border-b border-slate-400 text-[7.8px] font-extrabold text-emerald-950 text-center">
                                    الأحد ({t.sundaySessions.length}ح)
                                  </div>
                                  {renderSessions(t.sundaySessions, '— راحة —')}
                                </div>
                                <div>
                                  <div className="bg-sky-50 px-1 py-0.5 border-b border-slate-400 text-[7.8px] font-extrabold text-sky-950 text-center">
                                    الإثنين ({t.mondaySessions.length}ح)
                                  </div>
                                  {renderSessions(t.mondaySessions, '— راحة —')}
                                </div>
                              </div>
                            </div>
                          );
                        };

                        return (
                          <div
                            key={`pair-${pageIdx}-${rIdx}`}
                            className="grid grid-cols-2 gap-2.5 items-stretch"
                          >
                            {renderSlip(pair.left, `L-${rIdx}`)}
                            {pair.right ? renderSlip(pair.right, `R-${rIdx}`) : <div />}
                          </div>
                        );
                      })}
                    </div>

                    <div className="mt-2 pt-1 border-t border-slate-300 text-center text-[8px] font-semibold text-slate-600">
                      ملاحظة: قص القصاصات على الخط المتقطع — 2م ساعة كاملة في التربية الإسلامية، وفي 1م قسمان مدمجان فقط 30 د مع الفرنسية/الإنجليزية.
                    </div>
                  </div>
                </div>
              ))
            : visibleDays.map(({ day, dateLabel, refObj }, pageIdx) => (
            <div
              key={day.dayId}
              className={`block w-fit mx-auto ${pageIdx > 0 ? 'a4-page-break' : ''}`}
            >
              <div
                ref={refObj}
                style={{ backgroundColor: '#ffffff', color: '#000000', colorScheme: 'light' }}
                className={`${
                  viewMode === 'grid' ? 'a4-sheet-landscape' : 'a4-sheet'
                } bg-white text-black shadow-md border border-slate-300`}
              >
                {/* الترويسة الرسمية */}
                <div className="text-center text-[12px] font-extrabold mb-1 text-black">
                  الجمهورية الجزائرية الديمقراطية الشعبية
                </div>
                <div className="flex items-start justify-between text-[11px] font-bold pb-1 border-b border-black text-black">
                  <div className="text-right leading-snug">
                    <div>{meta.directorateName}</div>
                    <div>وزارة التربية الوطنية</div>
                  </div>
                  <div className="text-left leading-snug">
                    <div>{meta.schoolName}</div>
                    <div className="font-mono-num">السنة الدراسية: {meta.academicYear}</div>
                  </div>
                </div>
                <div className="text-center my-1.5 text-black">
                  <div className="text-[15px] font-extrabold tracking-tight">
                    جدول التصحيح الجماعي — {meta.termTitle}
                  </div>
                  <div className="text-[11.5px] font-extrabold mt-0.5 text-slate-900">
                    {day.dayTitle}
                    {dateLabel.trim() ? ` (${dateLabel.trim()})` : ''} — {day.levelsSubtitle}
                  </div>
                </div>

                {viewMode === 'grid' ? (
                  <table className="a4-table text-[9.5px] leading-[1.18]">
                    <thead>
                      <tr>
                        <th
                          rowSpan={2}
                          className="w-[54px] py-1 bg-slate-200 font-extrabold text-[10px]"
                        >
                          القاعة
                        </th>
                        <th
                          rowSpan={2}
                          className="w-[48px] py-1 bg-slate-200 font-extrabold text-[10px]"
                        >
                          القسم
                        </th>
                        <th
                          colSpan={4}
                          className="py-1 bg-emerald-100 text-emerald-950 font-extrabold text-[10px]"
                        >
                          الفترة الصباحية (08:00 – 12:00) — 4 ساعات
                        </th>
                        <th
                          colSpan={4}
                          className="py-1 bg-sky-100 text-sky-950 font-extrabold text-[10px] border-r-2 border-black"
                        >
                          الفترة المسائية (13:00 – 17:00 بعد الإفطار) — 4 ساعات
                        </th>
                      </tr>
                      <tr>
                        {CORRECTION_TIME_SLOTS.map((slot) => (
                          <th
                            key={slot.id}
                            className={`py-0.5 font-mono-num font-extrabold text-[9px] whitespace-pre-line ${
                              slot.shift === 'morning' ? 'bg-emerald-50' : 'bg-sky-50'
                            } ${slot.index === 4 ? 'border-r-2 border-black' : ''}`}
                          >
                            {slot.shortLabel}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {day.rows.map((row, rowIdx) => {
                        const prevRow = rowIdx > 0 ? day.rows[rowIdx - 1] : null;
                        const levelBreak = prevRow && prevRow.levelPrefix !== row.levelPrefix;
                        return (
                          <tr
                            key={row.classId}
                            className={levelBreak ? 'border-t-2 border-black' : ''}
                          >
                            <td className="py-1 font-mono-num font-extrabold bg-slate-200 text-[9.5px]">
                              {row.roomLabel}
                            </td>
                            <td className="py-1 font-mono-num font-extrabold bg-slate-100 text-[10px]">
                              {row.classId}
                            </td>
                            {row.slots.map((cell, slotIdx) => {
                              const isSelected =
                                selectedCell?.dayId === day.dayId &&
                                selectedCell?.classId === row.classId &&
                                selectedCell?.slotIndex === slotIdx;
                              return (
                                <td
                                  key={slotIdx}
                                  onClick={() => handleCellClick(day.dayId, row.classId, slotIdx)}
                                  className={`py-0.5 px-1 cursor-pointer transition-colors ${
                                    slotIdx === 4 ? 'border-r-2 border-black' : ''
                                  } ${
                                    isSelected
                                      ? 'bg-amber-200 outline outline-2 outline-amber-600'
                                      : cell?.mergedSecondary
                                        ? 'bg-amber-50 hover:bg-amber-100'
                                        : cell?.isCore
                                          ? 'bg-emerald-50 hover:bg-emerald-100'
                                          : 'bg-white hover:bg-slate-100'
                                  }`}
                                >
                                  {cell ? (
                                    cell.mergedSecondary ? (
                                      (() => {
                                        const m = cell.mergedSecondary;
                                        const pStart = (cell.primaryHalfTimeLabel || '').split('–')[0].trim();
                                        const mStart = m.halfTimeLabel.split('–')[0].trim();
                                        const firstItem =
                                          m.half === 1
                                            ? {
                                                time: mStart,
                                                sub: `${m.shortSubjectLabel} 30د`,
                                                teacher: m.teacherName,
                                                isIsl: true,
                                              }
                                            : {
                                                time: pStart,
                                                sub: `${cell.shortSubjectLabel} 30د`,
                                                teacher: cell.teacherName,
                                                isIsl: false,
                                              };
                                        const secondItem =
                                          m.half === 1
                                            ? {
                                                time: pStart,
                                                sub: `${cell.shortSubjectLabel} 30د`,
                                                teacher: cell.teacherName,
                                                isIsl: false,
                                              }
                                            : {
                                                time: mStart,
                                                sub: `${m.shortSubjectLabel} 30د`,
                                                teacher: m.teacherName,
                                                isIsl: true,
                                              };
                                        return (
                                          <div className="leading-[1.1] space-y-0.5">
                                            <div className="text-[7.8px] font-extrabold text-black truncate max-w-[100px] mx-auto">
                                              <span className="font-mono-num text-[7.3px]">{firstItem.time}</span>{' '}
                                              {firstItem.sub}
                                              <span className="font-semibold text-slate-700"> ({firstItem.teacher})</span>
                                            </div>
                                            <div className="border-t border-amber-300/80 pt-0.5 text-[7.8px] font-extrabold text-teal-950 truncate max-w-[100px] mx-auto">
                                              <span className="font-mono-num text-[7.3px]">{secondItem.time}</span>{' '}
                                              {secondItem.sub}
                                              <span className="font-semibold text-slate-700"> ({secondItem.teacher})</span>
                                            </div>
                                          </div>
                                        );
                                      })()
                                    ) : (
                                      <div className="leading-[1.15]">
                                        <div className="font-extrabold text-[9.5px] text-black">
                                          {cell.shortSubjectLabel}
                                        </div>
                                        <div className="text-[8px] font-semibold text-slate-700 truncate max-w-[96px] mx-auto">
                                          {cell.teacherName}
                                        </div>
                                      </div>
                                    )
                                  ) : (
                                    <span className="text-slate-500 text-[8.5px] font-bold">
                                      خروج مبكر
                                    </span>
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                ) : viewMode === 'list' ? (
                  <div className="grid grid-cols-2 gap-2.5 items-start">
                    {[0, 1].map((colIdx) => {
                      const mid = Math.ceil(day.rows.length / 2);
                      const sliceRows =
                        colIdx === 0 ? day.rows.slice(0, mid) : day.rows.slice(mid);
                      const sliceRawEntries = sliceRows.flatMap((r) =>
                        r.slots.filter((c): c is NonNullable<typeof c> => Boolean(c))
                      );
                      const sliceLines = expandCorrectionEntriesToListLines(sliceRawEntries);
                      return (
                        <table key={colIdx} className="a4-table text-[8.2px] leading-tight">
                          <thead>
                            <tr className="bg-slate-200 font-extrabold">
                              <th className="py-1 w-[42px]">القاعة</th>
                              <th className="py-1 w-[34px]">القسم</th>
                              <th className="py-1">المادة</th>
                              <th className="py-1 w-[68px]">الساعة</th>
                              <th className="py-1 w-[74px]">الأستاذ(ة)</th>
                            </tr>
                          </thead>
                          <tbody>
                            {sliceLines.map((line, idx) => {
                              const prev = idx > 0 ? sliceLines[idx - 1] : null;
                              const isNewClass = prev && prev.classId !== line.classId;
                              return (
                                <tr
                                  key={line.key}
                                  className={isNewClass ? 'border-t-2 border-black' : ''}
                                >
                                  <td className="py-0.5 font-mono-num font-extrabold bg-slate-200">
                                    {line.roomLabel}
                                  </td>
                                  <td className="py-0.5 font-mono-num font-extrabold bg-slate-100">
                                    {line.classId}
                                  </td>
                                  <td
                                    className={`py-0.5 font-bold px-1 text-right ${
                                      line.isMergedHalf ? 'bg-amber-50' : 'bg-white'
                                    }`}
                                  >
                                    {line.subjectLabel}
                                  </td>
                                  <td
                                    className={`py-0.5 font-mono-num font-bold ${
                                      line.isMergedHalf ? 'bg-amber-50' : 'bg-white'
                                    }`}
                                  >
                                    {line.timeLabel}
                                  </td>
                                  <td
                                    className={`py-0.5 px-1 truncate max-w-[74px] ${
                                      line.isMergedHalf ? 'bg-amber-50' : 'bg-white'
                                    }`}
                                  >
                                    {line.teacherName}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      );
                    })}
                  </div>
                ) : (
                  <table className="a4-table text-[9px] leading-tight">
                    <thead>
                      <tr className="bg-slate-200 font-extrabold">
                        <th className="py-1.5 w-[115px]">الأستاذ(ة)</th>
                        <th className="py-1.5 w-[105px]">المادة</th>
                        <th className="py-1.5 w-[44px]">الحصص</th>
                        <th className="py-1.5 w-[92px]">من – إلى</th>
                        <th className="py-1.5 w-[42px]">فراغ</th>
                        <th className="py-1.5">مسار الانتقال بين القاعات بالتسلسل</th>
                      </tr>
                    </thead>
                    <tbody>
                      {day.teacherSummaries.map((ts) => (
                        <tr key={ts.teacherId}>
                          <td className="py-1 px-1.5 font-extrabold bg-slate-100 text-right">
                            {ts.teacherName}
                          </td>
                          <td className="py-1 px-1.5 font-bold bg-white">{ts.subjectLabel}</td>
                          <td className="py-1 font-mono-num font-extrabold bg-white">{ts.sessionCount}</td>
                          <td className="py-1 font-mono-num font-bold bg-white">{ts.timeRangeLabel}</td>
                          <td
                            className={`py-1 font-mono-num font-extrabold ${
                              ts.gapCount === 0 ? 'bg-emerald-50' : 'bg-amber-100'
                            }`}
                          >
                            {ts.gapCount}
                          </td>
                          <td className="py-1 px-2 text-right font-mono-num font-semibold bg-white">
                            {ts.roomSequenceLabel}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                {/* الدمغة والختم */}
                <div className="mt-2 pt-1.5 border-t border-slate-400 grid grid-cols-12 gap-2 items-start text-black bg-white">
                  <div className="col-span-4 text-center text-[10.5px] font-bold">
                    <div>مستشار(ة) التربية</div>
                    <div className="text-[9.5px] text-slate-600 mt-0.5">الإمضاء:</div>
                    <div className="h-8" />
                  </div>
                  <div className="col-span-4 text-center text-[9px] font-semibold text-slate-700 leading-snug px-2">
                    <div>التوقيت: 08:00–12:00 و 13:00–17:00 (إفطار 12:00–13:00).</div>
                    <div>الأحد: 2م ساعة كاملة (0 دمج) • الإثنين: 6 أقسام 1م ساعة كاملة + قسمان مدمجان 30د في التربية الإسلامية • الساعة الواحدة 11:00–12:00.</div>
                    <div>القاعات مرتبة تصاعدياً من 1 إلى باقي الأقسام الحاضرة.</div>
                  </div>
                  <div className="col-span-4 text-center text-[10.5px] font-bold">
                    <div>المدير(ة) — {meta.schoolName}</div>
                    <div className="mx-auto mt-1 w-40 h-9 border border-dashed border-slate-500 rounded-md flex items-center justify-center text-[9.5px] font-bold text-slate-600">
                      الدمغة والختم الرسمي
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </main>

      {toast && (
        <div
          className={`no-print fixed bottom-5 left-4 right-4 sm:left-auto sm:w-96 z-50 px-4 py-2.5 rounded-xl shadow-lg text-xs font-extrabold border ${
            toast.tone === 'success'
              ? 'bg-emerald-950 border-emerald-500/50 text-emerald-200'
              : toast.tone === 'warning'
                ? 'bg-amber-950 border-amber-500/50 text-amber-200'
                : 'bg-slate-900 border-slate-700 text-white'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
};

export default CorrectionApp;
