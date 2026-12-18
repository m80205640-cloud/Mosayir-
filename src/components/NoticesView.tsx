import React, { useMemo, useState } from 'react';
import { BellRing, Check, Clock, Copy, FileWarning, Search, UserCheck, UserMinus } from 'lucide-react';
import type { AppState, NoticeStage, StudentNoticeEvaluation } from '../types/attendance';
import {
  NOTICE_STAGE_META,
  NOTICE_STAGE_ORDER,
  computeAllActiveNoticeTrackings,
  formatArabicDateLine,
  getTodayISO,
} from '../utils/attendanceLogic';

interface NoticesViewProps {
  state: AppState;
  activeDate: string;
  onSwitchToToday?: () => void;
  onToggleNoticeRegistered: (noticeKey: string, stage: NoticeStage, registered: boolean) => void;
  onRegisterDueNoticesBulk: (items: Array<{ noticeKey: string; stage: NoticeStage }>) => void;
  onJustifyStudentPresentToday: (studentId: string) => void;
  onDropStudentFromSchool: (studentId: string) => void;
  onNotify: (text: string, tone?: 'info' | 'success' | 'warning') => void;
}

export const NoticesView: React.FC<NoticesViewProps> = ({
  state,
  activeDate,
  onSwitchToToday,
  onToggleNoticeRegistered,
  onRegisterDueNoticesBulk,
  onJustifyStudentPresentToday,
  onDropStudentFromSchool,
  onNotify,
}) => {
  const [stageFilter, setStageFilter] = useState<'all' | 'monitoring' | NoticeStage>('all');
  const [statusFilter, setStatusFilter] = useState<'pending' | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const allTrackings = useMemo(
    () => computeAllActiveNoticeTrackings(state, activeDate),
    [state, activeDate]
  );

  const dueEvaluations = useMemo(
    () => allTrackings.map((t) => t.dueNotice).filter((x): x is StudentNoticeEvaluation => !!x),
    [allTrackings]
  );

  const monitoringCount = useMemo(
    () => allTrackings.filter((t) => !t.dueNotice).length,
    [allTrackings]
  );

  const countsByStage = useMemo(() => {
    const counts: Record<NoticeStage, { total: number; pending: number }> = {
      notice1: { total: 0, pending: 0 },
      notice2: { total: 0, pending: 0 },
      certified: { total: 0, pending: 0 },
      removal: { total: 0, pending: 0 },
    };
    for (const item of dueEvaluations) {
      counts[item.highestStage].total += 1;
      if (!item.isCurrentStageRegistered) {
        counts[item.highestStage].pending += 1;
      }
    }
    return counts;
  }, [dueEvaluations]);

  const filteredList = useMemo(() => {
    const q = searchQuery.trim();
    return allTrackings.filter((item) => {
      if (stageFilter === 'monitoring' && item.dueNotice) return false;
      if (
        stageFilter !== 'all' &&
        stageFilter !== 'monitoring' &&
        item.dueNotice?.highestStage !== stageFilter
      ) {
        return false;
      }
      if (statusFilter === 'pending') {
        if (!item.dueNotice || item.dueNotice.isCurrentStageRegistered) return false;
      }
      if (q && !item.student.name.includes(q) && !item.student.classId.includes(q)) return false;
      return true;
    });
  }, [allTrackings, stageFilter, statusFilter, searchQuery]);

  const pendingItemsForCurrentView = useMemo(
    () =>
      filteredList
        .filter((item) => item.dueNotice && !item.dueNotice.isCurrentStageRegistered)
        .map((item) => ({
          noticeKey: item.dueNotice!.noticeKey,
          stage: item.dueNotice!.highestStage,
        })),
    [filteredList]
  );

  const handleCopyNoticeText = async (item: StudentNoticeEvaluation) => {
    const meta = NOTICE_STAGE_META[item.highestStage];
    const lines = [
      `${state.directorateName}`,
      `${state.schoolName}`,
      `التاريخ: ${formatArabicDateLine(activeDate)}`,
      `الموضوع: ${meta.label}`,
      '',
      `إلى السيد(ة) ولي التلميذ(ة): ${item.student.name} — القسم: ${item.student.classId}`,
      `يؤسفنا إعلامكم بأن ابنكم/ابنتكم متغيب(ة) عن الدراسة دون مبرر منذ تاريخ ${item.firstAbsenceDate} (بمجموع ${item.elapsedCalendarDays} يومًا من الغياب الأول / ${item.consecutiveSchoolDays} أيام دراسة متتالية).`,
      item.highestStage === 'removal'
        ? 'وبموجب التنظيم التربوي المعمول به بعد استيفاء 32 يومًا من الغياب المتواصل، يُتخذ إجراء الشطب من قوائم المؤسسة.'
        : 'يرجى الحضور الفوري إلى مكتب مستشار التربية لتبرير الغياب وتفادي الإجراءات الإدارية المترتبة عن التمادي في الغياب.',
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      onNotify(`تم نسخ نص «${meta.shortLabel}» للتلميذ ${item.student.name} ✓`, 'success');
    } catch {
      onNotify('تعذر النسخ التلقائي من المتصفح.', 'warning');
    }
  };

  const stageColorStyles = (stage: NoticeStage, active: boolean) => {
    if (!active) return 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-600';
    switch (stage) {
      case 'notice1':
        return 'bg-sky-500/20 border-sky-400 text-white';
      case 'notice2':
        return 'bg-amber-500/20 border-amber-400 text-white';
      case 'certified':
        return 'bg-orange-500/20 border-orange-400 text-white';
      case 'removal':
        return 'bg-rose-500/25 border-rose-400 text-white';
    }
  };

  const stageTextAccent = (stage: NoticeStage) => {
    switch (stage) {
      case 'notice1':
        return 'text-sky-300';
      case 'notice2':
        return 'text-amber-300';
      case 'certified':
        return 'text-orange-300';
      case 'removal':
        return 'text-rose-400';
    }
  };

  const todayISO = getTodayISO();
  const isViewingPastDate = activeDate < todayISO;

  return (
    <div className="space-y-4">
      {isViewingPastDate && onSwitchToToday && (
        <div className="rounded-2xl border border-amber-400/60 bg-gradient-to-l from-amber-950/85 via-slate-900 to-orange-950/60 p-3.5 flex flex-wrap items-center justify-between gap-2.5 shadow-md">
          <div className="text-xs sm:text-sm font-bold text-amber-100 leading-relaxed">
            أنت تعرض حاليًا إشعارات تاريخ سابق ({formatArabicDateLine(activeDate)}). لحساب الإشعارات المستحقة حتى اليوم، انتقل لتاريخ اليوم.
          </div>
          <button
            type="button"
            onClick={onSwitchToToday}
            className="min-h-[40px] px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold whitespace-nowrap shrink-0 transition-colors shadow-sm"
          >
            عرض إشعارات اليوم ({formatArabicDateLine(todayISO)})
          </button>
        </div>
      )}

      <div className="bg-[#0f172a] border border-slate-800 rounded-2xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-white flex items-center gap-2">
              <BellRing className="w-5 h-5 text-amber-400 shrink-0" />
              <span>سجل الإشعارات ومتابعة الغياب من اليوم الأول</span>
            </h2>
            <p className="text-xs font-semibold text-slate-400 mt-0.5">
              كل تلميذ يُسجّل غائبًا يدخل تلقائيًا في عدّاد الإشعارات وتُحتسب كل الأيام بما فيها الجمعة والسبت (إشعار أول: 4 أيام · ثاني: 7 · إعذار مضمون: 14 · شطب: 32).
            </p>
          </div>

          {pendingItemsForCurrentView.length > 0 && (
            <button
              type="button"
              onClick={() => {
                onRegisterDueNoticesBulk(pendingItemsForCurrentView);
                onNotify(
                  `تم تسجيل ${pendingItemsForCurrentView.length} إشعارًا مستحقًا بتاريخ اليوم ✓`,
                  'success'
                );
              }}
              className="min-h-[44px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Check className="w-4 h-4" />
              <span>تسجيل كل المستحق ({pendingItemsForCurrentView.length})</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          {NOTICE_STAGE_ORDER.map((stage) => {
            const meta = NOTICE_STAGE_META[stage];
            const stats = countsByStage[stage];
            const isSelected = stageFilter === stage;
            return (
              <button
                key={stage}
                type="button"
                onClick={() => setStageFilter(isSelected ? 'all' : stage)}
                className={`p-3 rounded-xl border text-right transition-all space-y-1 ${stageColorStyles(
                  stage,
                  isSelected
                )}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-sm font-extrabold ${stageTextAccent(stage)}`}>
                    {meta.shortLabel}
                  </span>
                  <span className="text-base font-extrabold font-mono-num text-white">
                    {stats.total}
                  </span>
                </div>
                <div className="text-[11px] font-semibold text-slate-400 flex items-center justify-between gap-1">
                  <span>{meta.ruleLabel}</span>
                  {stats.pending > 0 && (
                    <span className="font-mono-num text-rose-300 font-bold">
                      {stats.pending} غير مسجّل
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-800">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-xl">
            <button
              type="button"
              onClick={() => {
                setStageFilter('all');
                setStatusFilter('all');
              }}
              className={`min-h-[38px] px-3 rounded-lg text-xs font-extrabold whitespace-nowrap transition-colors ${
                stageFilter === 'all' && statusFilter === 'all'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              الكل ({allTrackings.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setStageFilter('monitoring');
                setStatusFilter('all');
              }}
              className={`min-h-[38px] px-3 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
                stageFilter === 'monitoring'
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              قيد العدّاد 1–3 أيام ({monitoringCount})
            </button>
            <button
              type="button"
              onClick={() => {
                setStageFilter('all');
                setStatusFilter('pending');
              }}
              className={`min-h-[38px] px-3 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
                statusFilter === 'pending'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              مستحق لإشعار ({dueEvaluations.filter((x) => !x.isCurrentStageRegistered).length})
            </button>
          </div>

          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث باسم التلميذ أو القسم..."
              className="w-full min-h-[40px] pr-9 pl-3 bg-slate-950 border border-slate-800 rounded-xl text-xs font-semibold text-white placeholder:text-slate-500"
            />
          </div>
        </div>
      </div>

      {filteredList.length === 0 ? (
        <div className="bg-[#0f172a] border border-slate-800 rounded-2xl p-10 text-center space-y-2">
          <FileWarning className="w-8 h-8 text-slate-500 mx-auto" />
          <p className="text-base font-bold text-slate-200">
            لا توجد حالات غياب غير مبررة في عدّاد الإشعارات حاليًا
          </p>
          <p className="text-xs font-semibold text-slate-400">
            بمجرد تسجيل أي تلميذ غائبًا دون تبرير سيدخل هنا مباشرة لحساب أيام غيابه نحو الإشعار الأول والثاني والإعذار والشطب.
          </p>
        </div>
      ) : (
        <div className="bg-[#0f172a] border border-slate-800 rounded-2xl divide-y divide-slate-800 overflow-hidden">
          {filteredList.map((tracking) => {
            const item = tracking.dueNotice;
            if (!item) {
              return (
                <div
                  key={tracking.noticeKey}
                  className="p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3 bg-[#0f172a]"
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-extrabold text-white">
                        {tracking.student.name}
                      </span>
                      <span className="text-xs font-extrabold font-mono-num text-sky-300">
                        · {tracking.student.classId}
                      </span>
                      <span className="text-xs font-extrabold text-amber-300 flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          غائب منذ {tracking.elapsedCalendarDays}{' '}
                          {tracking.elapsedCalendarDays === 1
                            ? 'يوم'
                            : tracking.elapsedCalendarDays <= 10
                              ? 'أيام'
                              : 'يومًا'}
                        </span>
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-slate-400 flex flex-wrap items-center gap-2">
                      <span className="font-mono-num">
                        أول غياب: {tracking.firstAbsenceDate}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num text-slate-200">
                        متبقي {tracking.daysUntilFirstNotice}{' '}
                        {tracking.daysUntilFirstNotice === 1 ? 'يوم' : 'أيام'} للإشعار الأول
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{tracking.student.residence === 'ن' ? 'نصف داخلي' : 'خارجي'}</span>
                      {tracking.note && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-amber-200">{tracking.note}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      onJustifyStudentPresentToday(tracking.student.id);
                      onNotify(
                        `تم تبرير غياب ${tracking.student.name} وحذفه من عدّاد الإشعارات ✓`,
                        'success'
                      );
                    }}
                    className="min-h-[44px] px-3.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap transition-colors shrink-0"
                  >
                    <UserCheck className="w-4 h-4 shrink-0" />
                    <span>تبرير</span>
                  </button>
                </div>
              );
            }

            const meta = NOTICE_STAGE_META[item.highestStage];
            const isRegistered = item.isCurrentStageRegistered;
            return (
              <div
                key={item.noticeKey}
                className={`p-3.5 sm:p-4 space-y-3 ${
                  isRegistered ? 'bg-slate-900/40' : 'bg-[#0f172a]'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-extrabold text-white">
                        {item.student.name}
                      </span>
                      <span className="text-xs font-extrabold font-mono-num text-sky-300">
                        · {item.student.classId}
                      </span>
                      <span className={`text-xs font-extrabold ${stageTextAccent(item.highestStage)}`}>
                        · {meta.label}
                      </span>
                    </div>

                    <div className="text-xs font-semibold text-slate-400 flex flex-wrap items-center gap-2">
                      <span className="font-mono-num text-slate-200">
                        غائب منذ {item.elapsedCalendarDays}{' '}
                        {item.elapsedCalendarDays === 1
                          ? 'يوم'
                          : item.elapsedCalendarDays <= 10
                            ? 'أيام'
                            : 'يومًا'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num">
                        أول غياب: {item.firstAbsenceDate}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num">
                        أيام الدراسة: {item.consecutiveSchoolDays}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{item.student.residence === 'ن' ? 'نصف داخلي' : 'خارجي'}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        onToggleNoticeRegistered(
                          item.noticeKey,
                          item.highestStage,
                          !isRegistered
                        );
                        onNotify(
                          isRegistered
                            ? `تم إلغاء تسجيل ${meta.shortLabel} لـ ${item.student.name}.`
                            : `تم تسجيل ${meta.shortLabel} لـ ${item.student.name} ✓`,
                          isRegistered ? 'info' : 'success'
                        );
                      }}
                      className={`min-h-[44px] px-3.5 rounded-xl text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                        isRegistered
                          ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                          : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                      }`}
                    >
                      <Check className="w-4 h-4 shrink-0" />
                      <span>
                        {isRegistered
                          ? `مسجّل (${item.registeredStages[item.highestStage]})`
                          : `تسجيل ${meta.shortLabel}`}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleCopyNoticeText(item)}
                      className="min-h-[44px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition-colors"
                    >
                      <Copy className="w-4 h-4 shrink-0" />
                      <span>نسخ نص الإشعار</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        onJustifyStudentPresentToday(item.student.id);
                        onNotify(
                          `تم تسجيل التحاق ${item.student.name} وتبرير غيابه المتواصل ✓`,
                          'success'
                        );
                      }}
                      className="min-h-[44px] px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap transition-colors"
                    >
                      <UserCheck className="w-4 h-4 shrink-0" />
                      <span>تبرير</span>
                    </button>

                    {item.highestStage === 'removal' && (
                      <button
                        type="button"
                        onClick={() => {
                          onToggleNoticeRegistered(item.noticeKey, 'removal', true);
                          onDropStudentFromSchool(item.student.id);
                          onNotify(
                            `تم تسجيل شطب ${item.student.name} من القوائم النشطة ✓`,
                            'warning'
                          );
                        }}
                        className="min-h-[44px] px-3 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap transition-colors"
                      >
                        <UserMinus className="w-4 h-4 shrink-0" />
                        <span>تنفيذ الشطب من القوائم</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1">
                  {NOTICE_STAGE_ORDER.map((stage) => {
                    const reached = item.reachedStages.includes(stage);
                    const doneDate = item.registeredStages[stage];
                    const stMeta = NOTICE_STAGE_META[stage];
                    return (
                      <button
                        key={stage}
                        type="button"
                        disabled={!reached}
                        onClick={() =>
                          reached && onToggleNoticeRegistered(item.noticeKey, stage, !doneDate)
                        }
                        className={`min-h-[38px] px-2.5 py-1.5 rounded-xl border text-right flex items-center justify-between gap-1.5 text-[11px] font-bold transition-colors ${
                          doneDate
                            ? 'bg-emerald-950/50 border-emerald-500/45 text-emerald-200'
                            : reached
                              ? 'bg-amber-950/40 border-amber-500/50 text-amber-200 hover:bg-amber-950/60'
                              : 'bg-slate-950/50 border-slate-800/80 text-slate-500 cursor-not-allowed'
                        }`}
                      >
                        <span className="truncate">{stMeta.shortLabel}</span>
                        <span className="font-mono-num shrink-0">
                          {doneDate ? '✓' : reached ? 'مستحق' : '—'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
