import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  CalendarDays,
  Pencil,
  RotateCcw,
  Users,
  X,
} from 'lucide-react';
import { PERIODS, SCHOOL_DAYS } from '../data/schoolData';
import type { AppState, QuickSlotEditInput, TeacherSwapMode } from '../types/attendance';
import {
  compareClassIds,
  hasCustomScheduleChanges,
  resolveAssignments,
  resolveClassSchedules,
  resolveTeachers,
} from '../utils/attendanceLogic';
import { QuickSlotEditModal } from './QuickSlotEditModal';

export type SmartScheduleTabId = 'teachers' | 'class_grid';

interface SmartScheduleModalProps {
  isOpen: boolean;
  onClose: () => void;
  state: AppState;
  initialTab?: SmartScheduleTabId;
  initialClassId?: string;
  onSwapTeachers: (
    fromTeacherId: string,
    toTeacherId: string,
    mode: TeacherSwapMode,
    assignmentKeysToMove?: string[]
  ) => void;
  onSaveSlot: (input: QuickSlotEditInput) => void;
  onResetCustomizations: () => void;
  onNotify: (text: string, tone?: 'info' | 'success' | 'warning') => void;
}

export const SmartScheduleModal: React.FC<SmartScheduleModalProps> = ({
  isOpen,
  onClose,
  state,
  initialTab = 'teachers',
  initialClassId,
  onSwapTeachers,
  onSaveSlot,
  onResetCustomizations,
  onNotify,
}) => {
  const [tab, setTab] = useState<SmartScheduleTabId>(initialTab);
  const [fromTeacherId, setFromTeacherId] = useState<string>('');
  const [toTeacherId, setToTeacherId] = useState<string>('');
  const [swapMode, setSwapMode] = useState<TeacherSwapMode>('swap');
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [selectedClassId, setSelectedClassId] = useState<string>(
    initialClassId || state.classes[0] || '1م1'
  );
  const [editingCell, setEditingCell] = useState<{ dayIndex: number; periodIndex: number } | null>(
    null
  );
  const [confirmReset, setConfirmReset] = useState(false);

  const teachers = useMemo(() => resolveTeachers(state), [state]);
  const assignments = useMemo(() => resolveAssignments(state), [state]);
  const schedules = useMemo(() => resolveClassSchedules(state), [state]);
  const hasCustom = useMemo(() => hasCustomScheduleChanges(state), [state]);

  useEffect(() => {
    if (!isOpen) return;
    setTab(initialTab);
    if (initialClassId) setSelectedClassId(initialClassId);
    setConfirmReset(false);
    if (!fromTeacherId && teachers.length >= 2) {
      setFromTeacherId(teachers[0].id);
      setToTeacherId(teachers[1].id);
    }
  }, [isOpen, initialTab, initialClassId, fromTeacherId, teachers]);

  const assignmentsByTeacher = useMemo(() => {
    const map = new Map<string, Array<{ key: string; classId: string; subject: string }>>();
    for (const [key, tid] of Object.entries(assignments)) {
      const idx = key.indexOf('::');
      if (idx <= 0) continue;
      const classId = key.slice(0, idx);
      const subject = key.slice(idx + 2);
      const list = map.get(tid) || [];
      list.push({ key, classId, subject });
      map.set(tid, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => compareClassIds(a.classId, b.classId));
    }
    return map;
  }, [assignments]);

  const fromAssignments = useMemo(
    () => assignmentsByTeacher.get(fromTeacherId) || [],
    [assignmentsByTeacher, fromTeacherId]
  );
  const toAssignments = useMemo(
    () => assignmentsByTeacher.get(toTeacherId) || [],
    [assignmentsByTeacher, toTeacherId]
  );

  useEffect(() => {
    setSelectedKeys([]);
  }, [fromTeacherId, swapMode]);

  if (!isOpen) return null;

  const fromTeacher = teachers.find((t) => t.id === fromTeacherId);
  const toTeacher = teachers.find((t) => t.id === toTeacherId);

  const handleApplySwap = () => {
    if (!fromTeacherId || !toTeacherId || fromTeacherId === toTeacherId) {
      onNotify('اختر أستاذين مختلفين أولًا.', 'warning');
      return;
    }
    if (swapMode === 'move_classes' && selectedKeys.length === 0) {
      onNotify('اختر قسمًا واحدًا على الأقل لنقله.', 'warning');
      return;
    }
    onSwapTeachers(
      fromTeacherId,
      toTeacherId,
      swapMode,
      swapMode === 'move_classes' ? selectedKeys : undefined
    );
    setSelectedKeys([]);
  };

  const classMatrix = schedules[selectedClassId] || [];

  return (
    <>
      <div
        className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4"
        role="dialog"
        aria-modal="true"
      >
        <div className="w-full max-w-4xl bg-[#0f172a] border border-slate-700 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92dvh]">
          <div className="px-4 py-3 bg-slate-900 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-white">
                الإدارة الذكية للجداول والإسناد
              </h3>
              <p className="text-xs font-semibold text-slate-400">
                تغيير أستاذ مكان أستاذ لكامل الأسبوع أو تعديل أي حصة وقاعة بنقرة واحدة
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق"
              className="min-h-[38px] min-w-[38px] rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="px-4 pt-3 bg-slate-900/50 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 pb-3">
            <div className="flex flex-wrap items-center gap-1.5 bg-slate-950 border border-slate-800 rounded-xl p-1">
              <button
                type="button"
                onClick={() => setTab('teachers')}
                className={`min-h-[38px] px-3 rounded-lg text-xs font-extrabold flex items-center gap-1.5 transition-colors ${
                  tab === 'teachers'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Users className="w-4 h-4" />
                <span>تبديل أستاذ</span>
              </button>
              <button
                type="button"
                onClick={() => setTab('class_grid')}
                className={`min-h-[38px] px-3 rounded-lg text-xs font-extrabold flex items-center gap-1.5 transition-colors ${
                  tab === 'class_grid'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <CalendarDays className="w-4 h-4" />
                <span>جدول قسم</span>
              </button>
            </div>

            {hasCustom && (
              <div className="flex items-center gap-1.5">
                {confirmReset ? (
                  <div className="flex items-center gap-1 bg-rose-950/60 border border-rose-500/40 rounded-xl px-2 py-1">
                    <span className="text-[11px] font-bold text-rose-200">استرجاع الأصل؟</span>
                    <button
                      type="button"
                      onClick={() => {
                        onResetCustomizations();
                        setConfirmReset(false);
                      }}
                      className="min-h-[28px] px-2.5 rounded-lg bg-rose-500 text-white text-[11px] font-extrabold"
                    >
                      نعم
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmReset(false)}
                      className="min-h-[28px] px-2 rounded-lg text-[11px] font-bold text-slate-300"
                    >
                      إلغاء
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmReset(true)}
                    className="min-h-[36px] px-3 rounded-xl bg-slate-800 hover:bg-rose-950/60 border border-slate-700 text-slate-300 hover:text-rose-200 text-xs font-bold flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>استعادة الجدول الافتراضي</span>
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="p-4 overflow-y-auto flex-1 space-y-4">
            {tab === 'teachers' ? (
              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="bg-slate-950 border border-slate-800 rounded-2xl p-3.5 space-y-2.5">
                    <label className="block text-xs font-extrabold text-sky-300">
                      الأستاذ الأول:
                    </label>
                    <select
                      value={fromTeacherId}
                      onChange={(e) => setFromTeacherId(e.target.value)}
                      className="w-full min-h-[44px] px-3 bg-slate-900 border border-slate-700 rounded-xl text-xs font-bold text-white"
                    >
                      {teachers.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} ({t.subject})
                        </option>
                      ))}
                    </select>
                    <div className="space-y-1">
                      <div className="text-[11px] font-bold text-slate-400">
                        أقسامه المسندة حاليًا ({fromAssignments.length}):
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {fromAssignments.length === 0 ? (
                          <span className="text-xs text-slate-500">لا توجد أقسام مسندة</span>
                        ) : (
                          fromAssignments.map((a) => {
                            const selected = selectedKeys.includes(a.key);
                            return (
                              <button
                                key={a.key}
                                type="button"
                                disabled={swapMode !== 'move_classes'}
                                onClick={() =>
                                  setSelectedKeys((prev) =>
                                    prev.includes(a.key)
                                      ? prev.filter((k) => k !== a.key)
                                      : [...prev, a.key]
                                  )
                                }
                                className={`min-h-[32px] px-2.5 rounded-lg text-xs font-extrabold border transition-colors ${
                                  swapMode === 'move_classes'
                                    ? selected
                                      ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                                      : 'bg-slate-900 border-slate-700 text-slate-200 hover:border-sky-400'
                                    : 'bg-slate-900 border-slate-800 text-sky-200 cursor-default'
                                }`}
                              >
                                <span className="font-mono-num">{a.classId}</span> · {a.subject}
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="bg-slate-950 border border-slate-800 rounded-2xl p-3.5 space-y-2.5">
                    <label className="block text-xs font-extrabold text-emerald-300">
                      الأستاذ الثاني:
                    </label>
                    <select
                      value={toTeacherId}
                      onChange={(e) => setToTeacherId(e.target.value)}
                      className="w-full min-h-[44px] px-3 bg-slate-900 border border-slate-700 rounded-xl text-xs font-bold text-white"
                    >
                      {teachers.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} ({t.subject})
                        </option>
                      ))}
                    </select>
                    <div className="space-y-1">
                      <div className="text-[11px] font-bold text-slate-400">
                        أقسامه المسندة حاليًا ({toAssignments.length}):
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {toAssignments.length === 0 ? (
                          <span className="text-xs text-slate-500">لا توجد أقسام مسندة</span>
                        ) : (
                          toAssignments.map((a) => (
                            <span
                              key={a.key}
                              className="min-h-[32px] px-2.5 rounded-lg text-xs font-extrabold bg-slate-900 border border-slate-800 text-emerald-200 flex items-center"
                            >
                              <span className="font-mono-num ml-1">{a.classId}</span> · {a.subject}
                            </span>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="bg-slate-950 border border-slate-800 rounded-2xl p-3.5 space-y-2.5">
                  <div className="text-xs font-extrabold text-white">اختر نوع العملية (تُطبَّق على كامل الأسبوع تلقائيًا):</div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => setSwapMode('swap')}
                      className={`p-3 rounded-xl border text-right space-y-1 transition-colors ${
                        swapMode === 'swap'
                          ? 'bg-emerald-500/15 border-emerald-400 text-white'
                          : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      <div className="text-xs font-extrabold">تبادل شامل (أ ↔ ب)</div>
                      <div className="text-[11px] text-slate-400">
                        تتبادل جميع أقسام الأستاذ الأول مع الأستاذ الثاني طوال الأسبوع.
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSwapMode('replace')}
                      className={`p-3 rounded-xl border text-right space-y-1 transition-colors ${
                        swapMode === 'replace'
                          ? 'bg-emerald-500/15 border-emerald-400 text-white'
                          : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      <div className="text-xs font-extrabold">استبدال كلي (ب مكان أ)</div>
                      <div className="text-[11px] text-slate-400">
                        يأخذ الأستاذ الثاني جميع أقسام وحصص الأستاذ الأول طوال الأسبوع.
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSwapMode('move_classes')}
                      className={`p-3 rounded-xl border text-right space-y-1 transition-colors ${
                        swapMode === 'move_classes'
                          ? 'bg-emerald-500/15 border-emerald-400 text-white'
                          : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      <div className="text-xs font-extrabold">نقل أقسام محددة</div>
                      <div className="text-[11px] text-slate-400">
                        اضغط أعلاه على القسم المراد نقله من الأول إلى الثاني طوال الأسبوع.
                      </div>
                    </button>
                  </div>

                  {swapMode === 'move_classes' && (
                    <div className="text-xs font-bold text-amber-300 pt-1">
                      {selectedKeys.length > 0
                        ? `تم تحديد ${selectedKeys.length} قسمًا للنقل من ${fromTeacher?.name || ''} إلى ${toTeacher?.name || ''}.`
                        : 'اضغط على أزرار الأقسام في بطاقة «الأستاذ الأول» أعلاه لتحديد الأقسام المراد نقلها.'}
                    </div>
                  )}

                  <div className="pt-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-400">
                      ينطبق التغيير فورًا على جولة القاعات وحضور الأساتذة والتقرير اليومي.
                    </span>
                    <button
                      type="button"
                      onClick={handleApplySwap}
                      className="min-h-[44px] px-5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold flex items-center gap-1.5"
                    >
                      <ArrowLeftRight className="w-4 h-4" />
                      <span>تطبيق على كامل الأسبوع</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <label className="text-xs font-extrabold text-slate-300">اختر القسم:</label>
                    <select
                      value={selectedClassId}
                      onChange={(e) => setSelectedClassId(e.target.value)}
                      className="min-h-[40px] px-3 bg-slate-950 border border-slate-700 rounded-xl text-xs font-extrabold font-mono-num text-white"
                    >
                      {state.classes.map((c) => (
                        <option key={c} value={c}>
                          قسم {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-slate-400">
                      اضغط على أي حصة لتعديل القاعة أو المادة أو الأستاذ
                    </span>
                  </div>
                </div>

                <div className="overflow-x-auto border border-slate-800 rounded-xl">
                  <table className="w-full min-w-[680px] text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-900 text-slate-300">
                        <th className="p-2 border border-slate-800 text-right w-20">اليوم</th>
                        {PERIODS.map((p) => (
                          <th key={p.index} className="p-2 border border-slate-800 text-center">
                            <div className="font-extrabold">ح{p.index + 1}</div>
                            <div className="text-[10px] font-mono-num text-slate-400">
                              {p.start}
                            </div>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {SCHOOL_DAYS.map((day) => (
                        <tr key={day.index} className="bg-slate-950/60">
                          <td className="p-2 border border-slate-800 font-extrabold text-white bg-slate-900/50">
                            {day.name}
                          </td>
                          {PERIODS.map((p) => {
                            const slot = classMatrix[day.index]?.[p.index] ?? null;
                            return (
                              <td key={p.index} className="p-1 border border-slate-800 align-top">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditingCell({ dayIndex: day.index, periodIndex: p.index })
                                  }
                                  className={`w-full min-h-[60px] p-1.5 rounded-lg border text-right transition-colors flex flex-col justify-between ${
                                    slot
                                      ? 'bg-slate-900 border-slate-700 hover:border-sky-400 text-white'
                                      : 'bg-slate-950/40 border-slate-800/60 hover:border-slate-600 text-slate-500'
                                  }`}
                                >
                                  {slot ? (
                                    <>
                                      <div className="font-extrabold text-[11px] leading-tight line-clamp-2">
                                        {slot.subject}
                                        {slot.kind === 'مزدوج' && slot.secondarySubject
                                          ? ` / ${slot.secondarySubject}`
                                          : ''}
                                      </div>
                                      <div className="text-[10px] font-bold text-sky-300 flex items-center justify-between gap-1 mt-1">
                                        <span className="truncate">{slot.room}</span>
                                        <Pencil className="w-2.5 h-2.5 opacity-60 shrink-0" />
                                      </div>
                                    </>
                                  ) : (
                                    <span className="text-[10px] m-auto">فارغة +</span>
                                  )}
                                </button>
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {editingCell && (
        <QuickSlotEditModal
          isOpen={true}
          onClose={() => setEditingCell(null)}
          state={state}
          classId={selectedClassId}
          dayIndex={editingCell.dayIndex}
          periodIndex={editingCell.periodIndex}
          onSaveSlot={(input) => {
            onSaveSlot(input);
            setEditingCell(null);
          }}
        />
      )}
    </>
  );
};
