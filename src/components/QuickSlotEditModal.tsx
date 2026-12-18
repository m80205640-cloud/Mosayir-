import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, Eraser, Save, X } from 'lucide-react';
import { PERIODS, SCHOOL_DAYS } from '../data/schoolData';
import type { AppState, QuickSlotEditInput, ScheduleSlot } from '../types/attendance';
import {
  getSlotSecondaryTeacherId,
  getSlotTeacherId,
  resolveAssignments,
  resolveClassSchedules,
  resolveRooms,
  resolveSubjects,
  resolveTeachers,
} from '../utils/attendanceLogic';

interface QuickSlotEditModalProps {
  isOpen: boolean;
  onClose: () => void;
  state: AppState;
  classId: string;
  dayIndex: number;
  periodIndex: number;
  onSaveSlot: (input: QuickSlotEditInput) => void;
  onOpenTeacherSwap?: () => void;
}

export const QuickSlotEditModal: React.FC<QuickSlotEditModalProps> = ({
  isOpen,
  onClose,
  state,
  classId,
  dayIndex,
  periodIndex,
  onSaveSlot,
  onOpenTeacherSwap,
}) => {
  const teachers = useMemo(() => resolveTeachers(state), [state]);
  const rooms = useMemo(() => resolveRooms(state), [state]);
  const subjects = useMemo(() => resolveSubjects(state), [state]);
  const assignments = useMemo(() => resolveAssignments(state), [state]);
  const schedules = useMemo(() => resolveClassSchedules(state), [state]);

  const currentSlot: ScheduleSlot | null =
    schedules[classId]?.[dayIndex]?.[periodIndex] ?? null;

  const [subject, setSubject] = useState('');
  const [customSubject, setCustomSubject] = useState('');
  const [room, setRoom] = useState('غير محددة');
  const [customRoom, setCustomRoom] = useState('');
  const [teacherId, setTeacherId] = useState('');
  const [kind, setKind] = useState<'عادي' | 'مزدوج'>('عادي');
  const [secondarySubject, setSecondarySubject] = useState('');
  const [secondaryRoom, setSecondaryRoom] = useState('غير محددة');
  const [secondaryTeacherId, setSecondaryTeacherId] = useState('');
  const [applyWholeWeek, setApplyWholeWeek] = useState(true);

  useEffect(() => {
    if (!isOpen) return;
    const slot = schedules[classId]?.[dayIndex]?.[periodIndex] ?? null;
    const initSubj = slot?.subject || subjects[0] || '';
    const initRoom = slot?.room || 'غير محددة';
    const initTid = getSlotTeacherId(classId, slot, assignments) || '';
    const initKind = slot?.kind === 'مزدوج' ? 'مزدوج' : 'عادي';
    const initSecSubj = slot?.secondarySubject || '';
    const initSecRoom = slot?.secondaryRoom || initRoom;
    const initSecTid = getSlotSecondaryTeacherId(classId, slot, assignments) || '';

    setSubject(subjects.includes(initSubj) ? initSubj : '__custom__');
    setCustomSubject(subjects.includes(initSubj) ? '' : initSubj);
    setRoom(initRoom === 'غير محددة' || rooms.includes(initRoom) ? initRoom : '__custom__');
    setCustomRoom(initRoom === 'غير محددة' || rooms.includes(initRoom) ? '' : initRoom);
    setTeacherId(initTid);
    setKind(initKind);
    setSecondarySubject(initSecSubj);
    setSecondaryRoom(initSecRoom);
    setSecondaryTeacherId(initSecTid);
    setApplyWholeWeek(true);
  }, [isOpen, classId, dayIndex, periodIndex, schedules, assignments, rooms, subjects]);

  if (!isOpen) return null;

  const dayName = SCHOOL_DAYS[dayIndex]?.name || `اليوم ${dayIndex + 1}`;
  const periodInfo = PERIODS[periodIndex];
  const effectiveSubject = subject === '__custom__' ? customSubject.trim() : subject;
  const effectiveRoom = room === '__custom__' ? customRoom.trim() || 'غير محددة' : room;

  const handleSubjectChange = (nextSubj: string) => {
    setSubject(nextSubj);
    if (nextSubj !== '__custom__') {
      const assignedTid = assignments[`${classId}::${nextSubj}`];
      if (assignedTid) setTeacherId(assignedTid);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveSubject) return;
    onSaveSlot({
      classId,
      dayIndex,
      periodIndex,
      subject: effectiveSubject,
      room: effectiveRoom,
      kind,
      teacherId: teacherId || undefined,
      secondarySubject: kind === 'مزدوج' ? secondarySubject.trim() : undefined,
      secondaryRoom: kind === 'مزدوج' ? secondaryRoom : undefined,
      secondaryTeacherId: kind === 'مزدوج' ? secondaryTeacherId || undefined : undefined,
      applyTeacherWholeWeek: applyWholeWeek,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-lg bg-[#0f172a] border border-slate-700 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92dvh]"
      >
        <div className="px-4 py-3 bg-slate-900 border-b border-slate-800 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-extrabold text-white">
              تعديل الحصة — قسم <span className="font-mono-num text-sky-400">{classId}</span>
            </h3>
            <p className="text-xs font-semibold text-slate-400">
              {dayName} · {periodInfo?.label || `ح${periodIndex + 1}`} (
              <span className="font-mono-num">
                {periodInfo?.start} - {periodInfo?.end}
              </span>
              )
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

        <div className="p-4 space-y-3.5 overflow-y-auto">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="block text-xs font-extrabold text-slate-200">القاعة:</label>
              <select
                value={room}
                onChange={(e) => setRoom(e.target.value)}
                className="w-full min-h-[44px] px-3 bg-slate-950 border border-slate-700 rounded-xl text-xs font-bold text-white"
              >
                <option value="غير محددة">غير محددة</option>
                {rooms.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
                <option value="__custom__">+ كتابة قاعة أخرى...</option>
              </select>
              {room === '__custom__' && (
                <input
                  type="text"
                  value={customRoom}
                  onChange={(e) => setCustomRoom(e.target.value)}
                  placeholder="مثال: مخبر 3 أو قاعة 22"
                  className="w-full min-h-[40px] px-3 bg-slate-950 border border-sky-500/60 rounded-xl text-xs font-semibold text-white"
                />
              )}
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-extrabold text-slate-200">المادة:</label>
              <select
                value={subject}
                onChange={(e) => handleSubjectChange(e.target.value)}
                className="w-full min-h-[44px] px-3 bg-slate-950 border border-slate-700 rounded-xl text-xs font-bold text-white"
              >
                {subjects.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
                <option value="__custom__">+ مادة أخرى...</option>
              </select>
              {subject === '__custom__' && (
                <input
                  type="text"
                  value={customSubject}
                  onChange={(e) => setCustomSubject(e.target.value)}
                  placeholder="اكتب اسم المادة..."
                  className="w-full min-h-[40px] px-3 bg-slate-950 border border-sky-500/60 rounded-xl text-xs font-semibold text-white"
                />
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-extrabold text-slate-200">الأستاذ:</label>
            <select
              value={teacherId}
              onChange={(e) => setTeacherId(e.target.value)}
              className="w-full min-h-[44px] px-3 bg-slate-950 border border-slate-700 rounded-xl text-xs font-bold text-white"
            >
              <option value="">— دون تحديد —</option>
              {teachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.subject})
                </option>
              ))}
            </select>

            <div className="grid grid-cols-2 gap-1.5 pt-1">
              <button
                type="button"
                onClick={() => setApplyWholeWeek(true)}
                className={`min-h-[40px] px-2.5 rounded-xl border text-[11px] font-extrabold transition-colors ${
                  applyWholeWeek
                    ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                تطبيق على كامل الأسبوع ✓
              </button>
              <button
                type="button"
                onClick={() => setApplyWholeWeek(false)}
                className={`min-h-[40px] px-2.5 rounded-xl border text-[11px] font-extrabold transition-colors ${
                  !applyWholeWeek
                    ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                لهذه الحصة فقط
              </button>
            </div>
            <p className="text-[11px] font-semibold text-slate-400">
              {applyWholeWeek
                ? 'سيتم تحديث أستاذ هذه المادة لقسم ' + classId + ' في جميع أيام الأسبوع تلقائيًا.'
                : 'سيتغيّر الأستاذ في هذه الحصة فقط دون تغيير بقية الأسبوع.'}
            </p>
          </div>

          <div className="pt-1 border-t border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-300">نوع الحصة:</span>
              <div className="flex items-center gap-1 bg-slate-950 border border-slate-800 rounded-xl p-1">
                <button
                  type="button"
                  onClick={() => setKind('عادي')}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-extrabold ${
                    kind === 'عادي' ? 'bg-sky-500 text-slate-950' : 'text-slate-400'
                  }`}
                >
                  عادية
                </button>
                <button
                  type="button"
                  onClick={() => setKind('مزدوج')}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-extrabold ${
                    kind === 'مزدوج' ? 'bg-amber-500 text-slate-950' : 'text-slate-400'
                  }`}
                >
                  مزدوجة (فوجان)
                </button>
              </div>
            </div>

            {kind === 'مزدوج' && (
              <div className="p-3 rounded-xl bg-slate-950 border border-amber-500/30 space-y-2.5">
                <div className="text-[11px] font-extrabold text-amber-300">الفوج الثاني:</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select
                    value={secondarySubject}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSecondarySubject(val);
                      const tid = assignments[`${classId}::${val}`];
                      if (tid) setSecondaryTeacherId(tid);
                    }}
                    className="min-h-[40px] px-2.5 bg-slate-900 border border-slate-700 rounded-xl text-xs font-bold text-white"
                  >
                    <option value="">اختر مادة الفوج 2...</option>
                    {subjects.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                  <select
                    value={secondaryRoom}
                    onChange={(e) => setSecondaryRoom(e.target.value)}
                    className="min-h-[40px] px-2.5 bg-slate-900 border border-slate-700 rounded-xl text-xs font-bold text-white"
                  >
                    <option value="غير محددة">قاعة الفوج 2...</option>
                    {rooms.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
                <select
                  value={secondaryTeacherId}
                  onChange={(e) => setSecondaryTeacherId(e.target.value)}
                  className="w-full min-h-[40px] px-2.5 bg-slate-900 border border-slate-700 rounded-xl text-xs font-bold text-white"
                >
                  <option value="">أستاذ الفوج 2 (تلقائي حسب الإسناد)</option>
                  {teachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.subject})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {onOpenTeacherSwap && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenTeacherSwap();
              }}
              className="w-full min-h-[40px] px-3 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-700 text-sky-300 text-xs font-extrabold flex items-center justify-center gap-1.5"
            >
              <ArrowLeftRight className="w-4 h-4" />
              <span>تبديل أستاذ مكان أستاذ في كامل الأسبوع...</span>
            </button>
          )}
        </div>

        <div className="px-4 py-3 bg-slate-900 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2">
          {currentSlot ? (
            <button
              type="button"
              onClick={() => {
                onSaveSlot({
                  classId,
                  dayIndex,
                  periodIndex,
                  subject: currentSlot.subject,
                  room: currentSlot.room,
                  kind: currentSlot.kind,
                  clearSlot: true,
                });
                onClose();
              }}
              className="min-h-[42px] px-3 rounded-xl bg-rose-950/60 hover:bg-rose-900/70 border border-rose-500/40 text-rose-200 text-xs font-extrabold flex items-center gap-1.5"
            >
              <Eraser className="w-4 h-4" />
              <span>إفراغ الحصة</span>
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={!effectiveSubject}
              className="min-h-[42px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 text-xs font-extrabold flex items-center gap-1.5"
            >
              <Save className="w-4 h-4" />
              <span>حفظ التعديل</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
