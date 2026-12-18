import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  DoorOpen,
  Lock,
  MapPin,
  Pencil,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import { ARABIC_LETTERS, PERIODS, getSubjectVisualMeta } from '../data/schoolData';
import type {
  AppState,
  DailyRecord,
  QuickSlotEditInput,
  ShiftType,
  Student,
  StudentAbsenceEntry,
} from '../types/attendance';
import {
  computeTeacherShiftSummary,
  diffDaysISO,
  findCarryOverSourceDate,
  formatArabicDateLine,
  formatPeriodsArabicShort,
  getAbsenceChainInfo,
  getClassScheduledHours,
  getDefaultPeriodIndex,
  getFirstArabicLetter,
  getRoomClassesAtPeriod,
  getSchoolDayIndex,
  getTeacherNextSlotInfo,
  getTodayISO,
  getUnassignedRoomClassesAtPeriod,
  normalizeArabicText,
  resolveAbsencePeriods,
  resolveRooms,
  type TeacherDutyStatus,
} from '../utils/attendanceLogic';
import { QuickSlotEditModal } from './QuickSlotEditModal';

function triggerHaptic(ms = 12): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(ms);
    }
  } catch {
    // ignore unsupported vibration APIs
  }
}

const SubjectEmblem: React.FC<{ subject?: string; size?: 'sm' | 'lg' }> = ({
  subject,
  size = 'lg',
}) => {
  const visual = getSubjectVisualMeta(subject || '');
  const dims = size === 'lg' ? 'w-14 h-14 sm:w-16 sm:h-16 rounded-2xl text-2xl sm:text-3xl' : 'w-10 h-10 rounded-xl text-lg sm:text-xl';
  return (
    <div
      className={`group relative ${dims} shadow-lg border flex items-center justify-center shrink-0 overflow-hidden transition-transform duration-200 hover:scale-105`}
      style={{
        backgroundColor: visual.bgTintDark,
        borderColor: visual.hex,
        boxShadow: `0 8px 22px -6px ${visual.hex}66`,
      }}
      aria-hidden="true"
    >
      <div
        className="absolute inset-0 opacity-20 pointer-events-none"
        style={{ background: `linear-gradient(135deg, ${visual.hex}, transparent)` }}
      />
      <span className="relative z-10 leading-none drop-shadow-sm">{visual.emoji}</span>
    </div>
  );
};

interface CaptureViewProps {
  state: AppState;
  activeDate: string;
  record: DailyRecord;
  selectedClassId: string;
  currentUserUid?: string;
  assignedCloudClasses?: string[];
  canRecordStudentAbsences?: boolean;
  canManageStaffAbsences?: boolean;
  canManageRoomsAndSchedules?: boolean;
  teacherDuty?: TeacherDutyStatus | null;
  teacherRoomsToggleSignal?: number;
  onTeacherClassOverrideChange?: (classId: string | null) => void;
  onSelectClass: (classId: string) => void;
  onToggleStudentAbsence: (
    student: Student,
    shift: ShiftType,
    hours: number,
    periodIndex?: number
  ) => void;
  onToggleStudentPeriod: (student: Student, periodIndex: number) => void;
  onToggleTeacherInRoom: (
    teacherId: string,
    teacherName: string,
    subject: string,
    periodIndex: number,
    absent?: boolean
  ) => void;
  onUpdateAbsenceDetails: (
    studentId: string,
    patch: Partial<{ shift: ShiftType; hours: number; note: string; periods: boolean[] }>
  ) => void;
  onJustifyCarryOverAndMarkPresent: (studentId: string) => void;
  onJustifyAllCarryOverInClass: (studentIds: string[]) => void;
  onRestoreCarryOverAbsent: (student: Student, hours: number) => void;
  onClearTodayStudentAbsence: (student: Student, currentPeriodIndex: number) => void;
  onRestoreTodayStudentAbsence: (student: Student, entry: StudentAbsenceEntry) => void;
  onConfirmClassChecked: (classId: string, periodIndex?: number, room?: string) => void;
  onClearClassAbsences: (classId: string) => void;
  onCarryOverPreviousPeriod?: (classId: string, targetPeriodIndex: number) => void;
  onSaveQuickSlot: (input: QuickSlotEditInput) => void;
  onOpenSmartSchedule: (
    initialTab?: 'teachers' | 'class_grid',
    classId?: string
  ) => void;
  onNotify: (text: string, tone?: 'info' | 'success' | 'warning') => void;
}

export const CaptureView: React.FC<CaptureViewProps> = ({
  state,
  activeDate,
  record,
  selectedClassId,
  currentUserUid,
  canRecordStudentAbsences = true,
  canManageStaffAbsences = true,
  canManageRoomsAndSchedules = true,
  teacherDuty = null,
  teacherRoomsToggleSignal = 0,
  onTeacherClassOverrideChange,
  onSelectClass,
  onToggleStudentAbsence,
  onToggleStudentPeriod,
  onToggleTeacherInRoom,
  onUpdateAbsenceDetails,
  onJustifyCarryOverAndMarkPresent,
  onJustifyAllCarryOverInClass,
  onClearTodayStudentAbsence,
  onConfirmClassChecked,
  onClearClassAbsences,
  onCarryOverPreviousPeriod,
  onSaveQuickSlot,
  onOpenSmartSchedule,
  onNotify,
}) => {
  const rooms = useMemo(() => resolveRooms(state), [state]);
  const isTeacherRestricted = !!teacherDuty;
  const recordingLocked = !canRecordStudentAbsences || (!!teacherDuty && !teacherDuty.isWithinDuty);
  const [browseMode, setBrowseMode] = useState<'rooms' | 'classes'>('rooms');
  const [captureMode, setCaptureMode] = useState<'period' | 'full'>('period');
  const [periodIndex, setPeriodIndex] = useState<number>(getDefaultPeriodIndex);
  const [livePeriodIndex, setLivePeriodIndex] = useState<number>(getDefaultPeriodIndex);
  const [autoPeriodSync, setAutoPeriodSync] = useState<boolean>(true);
  const [selectedRoom, setSelectedRoom] = useState<string>(() => {
    const initPeriod = getDefaultPeriodIndex();
    const initRooms = resolveRooms(state);
    const initMap = getRoomClassesAtPeriod(activeDate, initPeriod, state);
    return initRooms.find((r) => (initMap[r] || []).length > 0) || initRooms[0] || 'قاعة 1';
  });
  const [letterFilter, setLetterFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [levelFilter, setLevelFilter] = useState<string>('all');
  const [showMobileDetail, setShowMobileDetail] = useState<boolean>(false);
  const [quickEditOpen, setQuickEditOpen] = useState<boolean>(false);
  const [expandedStudentIds, setExpandedStudentIds] = useState<Record<string, boolean>>({});
  const [quickSearchOpen, setQuickSearchOpen] = useState<boolean>(false);
  const [quickSearchQuery, setQuickSearchQuery] = useState<string>('');
  const [quickSearchShift, setQuickSearchShift] = useState<'current_period' | ShiftType>('current_period');
  const [teacherRoomAnimKey, setTeacherRoomAnimKey] = useState<number>(0);
  const lastTeacherInitKeyRef = useRef<string>('');
  const lastToggleSignalRef = useRef<number>(teacherRoomsToggleSignal);
  const autoAdvancedPeriodsRef = useRef<Set<string>>(new Set());

  const toggleStudentDetails = (studentId: string) => {
    setExpandedStudentIds((prev) => ({ ...prev, [studentId]: !prev[studentId] }));
  };

  const isViewingToday = activeDate === getTodayISO();
  const activeDayIndex = useMemo(() => getSchoolDayIndex(activeDate) ?? 0, [activeDate]);

  const prevSourceDate = useMemo(
    () => findCarryOverSourceDate(state.dailyRecords, activeDate),
    [state.dailyRecords, activeDate]
  );
  const prevRecord = prevSourceDate ? state.dailyRecords[prevSourceDate] : undefined;

  const allowedPeriodSet = useMemo(
    () =>
      new Set(
        teacherDuty ? teacherDuty.allowedPeriodIndices : [0, 1, 2, 3, 4, 5, 6, 7]
      ),
    [teacherDuty]
  );

  // Respond immediately when user clicks "قاعاتي" / "القاعات" nav button while already in capture view
  useEffect(() => {
    if (teacherRoomsToggleSignal <= lastToggleSignalRef.current) return;
    lastToggleSignalRef.current = teacherRoomsToggleSignal;
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    if (!teacherDuty) {
      setShowMobileDetail(false);
    }
  }, [teacherRoomsToggleSignal, teacherDuty]);

  // Auto-open the live expected room immediately when teacher opens app (or owner enters preview)
  useEffect(() => {
    if (!teacherDuty) {
      lastTeacherInitKeyRef.current = '';
      autoAdvancedPeriodsRef.current.clear();
      onTeacherClassOverrideChange?.(null);
      return;
    }
    if (captureMode !== 'period') setCaptureMode('period');
    if (browseMode !== 'rooms') setBrowseMode('rooms');

    const initKey = `${teacherDuty.teacher.id}::${activeDate}`;
    if (lastTeacherInitKeyRef.current !== initKey) {
      lastTeacherInitKeyRef.current = initKey;
      autoAdvancedPeriodsRef.current.clear();
      const now = new Date();
      const nowMinutes = now.getHours() * 60 + now.getMinutes();
      const live = getDefaultPeriodIndex();
      const best =
        teacherDuty.dayPeriods.find(
          (dp) => dp.periodIndex === live && (PERIODS[dp.periodIndex]?.endMinutes ?? 9999) > nowMinutes
        ) ||
        teacherDuty.dayPeriods.find(
          (dp) => dp.periodIndex >= live && (PERIODS[dp.periodIndex]?.endMinutes ?? 9999) > nowMinutes
        ) ||
        teacherDuty.dayPeriods.find((dp) => dp.periodIndex === live) ||
        teacherDuty.dayPeriods.find((dp) => dp.periodIndex > live) ||
        teacherDuty.dayPeriods[teacherDuty.dayPeriods.length - 1] ||
        null;

      onTeacherClassOverrideChange?.(null);
      setLetterFilter('');
      setSearchQuery('');

      if (best) {
        setPeriodIndex(best.periodIndex);
        setSelectedRoom(best.room);
        onSelectClass(best.classId);
        setAutoPeriodSync(true);
        setShowMobileDetail(true);
        setTeacherRoomAnimKey((k) => k + 1);
      }
      return;
    }

    if (
      teacherDuty.allowedPeriodIndices.length > 0 &&
      !teacherDuty.allowedPeriodIndices.includes(periodIndex)
    ) {
      const live = getDefaultPeriodIndex();
      const target = teacherDuty.allowedPeriodIndices.includes(live)
        ? live
        : teacherDuty.allowedPeriodIndices[0];
      setPeriodIndex(target);
      onTeacherClassOverrideChange?.(null);
    }
  }, [
    teacherDuty,
    activeDate,
    captureMode,
    browseMode,
    periodIndex,
    onSelectClass,
    onTeacherClassOverrideChange,
  ]);

  useEffect(() => {
    const syncClock = () => {
      const live = getDefaultPeriodIndex();
      setLivePeriodIndex(live);
      if (autoPeriodSync && isViewingToday && !teacherDuty && live !== periodIndex) {
        setPeriodIndex(live);
        setLetterFilter('');
        if (browseMode === 'rooms') {
          const nextMap = getRoomClassesAtPeriod(activeDate, live, state);
          if ((nextMap[selectedRoom] || []).length === 0) {
            const firstOccupied = rooms.find((r) => (nextMap[r] || []).length > 0);
            if (firstOccupied) {
              setSelectedRoom(firstOccupied);
              onSelectClass(nextMap[firstOccupied][0].classId);
            }
          } else {
            onSelectClass(nextMap[selectedRoom][0].classId);
          }
        }
      }
    };

    syncClock();
    const timer = window.setInterval(syncClock, 15000);
    const onFocusOrVisibility = () => {
      if (!document.hidden) syncClock();
    };
    window.addEventListener('focus', onFocusOrVisibility);
    document.addEventListener('visibilitychange', onFocusOrVisibility);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocusOrVisibility);
      document.removeEventListener('visibilitychange', onFocusOrVisibility);
    };
  }, [
    autoPeriodSync,
    isViewingToday,
    periodIndex,
    browseMode,
    activeDate,
    state,
    selectedRoom,
    rooms,
    onSelectClass,
    teacherDuty,
  ]);

  // Dedicated high-precision monitor: when a teacher's current period ends, auto-advance to the next period
  useEffect(() => {
    if (!isViewingToday || !teacherDuty || teacherDuty.dayPeriods.length === 0) return;

    const checkPeriodEndAdvance = () => {
      const now = new Date();
      const nowMinutes = now.getHours() * 60 + now.getMinutes();
      setLivePeriodIndex(getDefaultPeriodIndex());

      const currentSlotInfo = PERIODS[periodIndex];
      if (!currentSlotInfo || nowMinutes < currentSlotInfo.endMinutes) return;

      const advKey = `${teacherDuty.teacher.id}::${activeDate}::${periodIndex}`;
      if (autoAdvancedPeriodsRef.current.has(advKey)) return;

      const nextSlot =
        teacherDuty.dayPeriods.find(
          (dp) =>
            dp.periodIndex > periodIndex &&
            (PERIODS[dp.periodIndex]?.endMinutes ?? 9999) > nowMinutes
        ) || teacherDuty.dayPeriods.find((dp) => dp.periodIndex > periodIndex);

      if (!nextSlot) return;

      autoAdvancedPeriodsRef.current.add(advKey);
      onTeacherClassOverrideChange?.(null);
      setPeriodIndex(nextSlot.periodIndex);
      setSelectedRoom(nextSlot.room);
      onSelectClass(nextSlot.classId);
      setLetterFilter('');
      setSearchQuery('');
      setTeacherRoomAnimKey((k) => k + 1);
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      onNotify(
        `انتهت ح${periodIndex + 1} — تم الانتقال تلقائيًا إلى الحصة الموالية: ${nextSlot.room} (${nextSlot.classId}) ⏰`,
        'info'
      );
    };

    checkPeriodEndAdvance();
    const timer = window.setInterval(checkPeriodEndAdvance, 5000);
    const onFocusOrVisibility = () => {
      if (!document.hidden) checkPeriodEndAdvance();
    };
    window.addEventListener('focus', onFocusOrVisibility);
    document.addEventListener('visibilitychange', onFocusOrVisibility);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocusOrVisibility);
      document.removeEventListener('visibilitychange', onFocusOrVisibility);
    };
  }, [
    isViewingToday,
    teacherDuty,
    activeDate,
    periodIndex,
    onSelectClass,
    onTeacherClassOverrideChange,
    onNotify,
  ]);

  const shift: ShiftType = periodIndex < 4 ? 'morning' : 'afternoon';
  const roomMap = useMemo(
    () => getRoomClassesAtPeriod(activeDate, periodIndex, state),
    [activeDate, periodIndex, state]
  );
  const unassignedClasses = useMemo(() => {
    const raw = getUnassignedRoomClassesAtPeriod(activeDate, periodIndex, state);
    return teacherDuty ? raw.filter((s) => s.teacherId === teacherDuty.teacher.id) : raw;
  }, [activeDate, periodIndex, state, teacherDuty]);

  const visibleRooms = useMemo(() => {
    if (!teacherDuty) return rooms;
    return rooms.filter((r) =>
      (roomMap[r] || []).some((s) => s.teacherId === teacherDuty.teacher.id)
    );
  }, [rooms, roomMap, teacherDuty]);

  const studentsByClass = useMemo(() => {
    const map = new Map<string, Student[]>();
    for (const c of state.classes) map.set(c, []);
    for (const st of state.students) {
      const list = map.get(st.classId);
      if (list) list.push(st);
      else map.set(st.classId, [st]);
    }
    return map;
  }, [state.classes, state.students]);

  const activeRoomSessions = useMemo(() => {
    const raw = roomMap[selectedRoom] || [];
    if (!teacherDuty) return raw;
    return raw.filter((s) => s.teacherId === teacherDuty.teacher.id);
  }, [roomMap, selectedRoom, teacherDuty]);

  // Keep selectedRoom & class synced to teacher's scheduled slot
  useEffect(() => {
    if (!teacherDuty) return;
    const matchInPeriod = teacherDuty.dayPeriods.find((dp) => dp.periodIndex === periodIndex);
    if (matchInPeriod) {
      if (selectedRoom !== matchInPeriod.room) {
        setSelectedRoom(matchInPeriod.room);
      }
      if (selectedClassId !== matchInPeriod.classId) {
        onSelectClass(matchInPeriod.classId);
      }
    }
  }, [
    teacherDuty,
    periodIndex,
    selectedRoom,
    selectedClassId,
    onSelectClass,
  ]);

  const effectiveClassId = useMemo(() => {
    if (teacherDuty) {
      const scheduled = teacherDuty.dayPeriods.find((p) => p.periodIndex === periodIndex);
      if (scheduled) return scheduled.classId;
      return selectedClassId || '';
    }
    if (browseMode === 'rooms') {
      if (activeRoomSessions.some((s) => s.classId === selectedClassId)) return selectedClassId;
      return activeRoomSessions[0]?.classId || '';
    }
    return selectedClassId;
  }, [browseMode, activeRoomSessions, selectedClassId, teacherDuty, periodIndex]);

  const activeSession = useMemo(() => {
    if (browseMode === 'rooms') {
      const found = activeRoomSessions.find((s) => s.classId === effectiveClassId);
      if (found) return found;
      if (teacherDuty) {
        const dp = teacherDuty.dayPeriods.find((p) => p.periodIndex === periodIndex);
        if (dp) {
          return {
            room: dp.room,
            classId: dp.classId,
            subject: dp.subject,
            teacherId: teacherDuty.teacher.id,
            teacherName: teacherDuty.teacher.name,
            periodIndex: dp.periodIndex,
          };
        }
      }
      return undefined;
    }
    if (!effectiveClassId) return undefined;
    for (const list of Object.values(roomMap)) {
      const match = list.find((s) => s.classId === effectiveClassId);
      if (match) return match;
    }
    return unassignedClasses.find((s) => s.classId === effectiveClassId);
  }, [browseMode, activeRoomSessions, effectiveClassId, roomMap, unassignedClasses, teacherDuty, periodIndex]);

  const isTeacherAbsent = useMemo(() => {
    if (!activeSession?.teacherId) return false;
    return record.teacherAbsences.some(
      (ta) => ta.teacherId === activeSession.teacherId && !!ta.periods[periodIndex]
    );
  }, [activeSession, record.teacherAbsences, periodIndex]);

  const classStudents = useMemo(
    () => (effectiveClassId ? studentsByClass.get(effectiveClassId) || [] : []),
    [studentsByClass, effectiveClassId]
  );

  // Split class students into:
  // 1) ALL currently absent students (current period, earlier periods today, AND yesterday's carry-overs) + recently justified snapshots -> pinned FIRST at top of classroom!
  // 2) Remaining present/unmarked students -> shown below for recording any new absences
  const { yesterdayPinnedList, remainingStudents } = useMemo(() => {
    const pinned: Array<{
      student: Student;
      num: number;
      originType: 'yesterday' | 'current_period' | 'earlier_today';
      isCurrentlyAbsent: boolean;
      isAbsentInCurrentPeriod: boolean;
      isJustifiedToday: boolean;
      streakDays: number;
      firstAbsenceDate: string | null;
      earlierPeriodLabels: string | null;
      recordedByName?: string;
    }> = [];
    const rest: Array<{ student: Student; num: number }> = [];

    const dismissed = record.dismissedCarryOverIds || {};

    classStudents.forEach((student, idx) => {
      const num = idx + 1;
      const todayEntry = record.studentAbsences[student.id];
      const wasUnjustifiedYesterday = !!(
        prevRecord?.studentAbsences[student.id] && !prevRecord.studentAbsences[student.id].justified
      );
      const isCarriedEntry = !!(todayEntry && todayEntry.carriedFromDate);
      const isDismissedFromYesterday = !!dismissed[student.id];
      const activeEntry = todayEntry && !todayEntry.justified ? todayEntry : null;
      const entryPeriods = activeEntry
        ? resolveAbsencePeriods(activeEntry, activeDate, state)
        : null;
      const isAbsentInCurrentPeriod = !!(entryPeriods ? entryPeriods[periodIndex] : activeEntry);

      // Once justified (dismissed from yesterday or justified today), disappear immediately from the classroom's pinned absentees list
      const isActiveUnjustifiedCarryOver =
        (wasUnjustifiedYesterday || isCarriedEntry) &&
        !isDismissedFromYesterday &&
        !todayEntry?.justified &&
        (!!activeEntry || !todayEntry);

      if (activeEntry || isActiveUnjustifiedCarryOver) {
        const isYesterdayOrigin = wasUnjustifiedYesterday || isCarriedEntry;
        const chain = isYesterdayOrigin
          ? getAbsenceChainInfo(state.dailyRecords, activeDate, student.id)
          : { consecutiveSchoolDays: 1, firstAbsenceDate: null };

        pinned.push({
          student,
          num,
          originType: isYesterdayOrigin
            ? 'yesterday'
            : isAbsentInCurrentPeriod
              ? 'current_period'
              : 'earlier_today',
          isCurrentlyAbsent: true,
          isAbsentInCurrentPeriod,
          isJustifiedToday: false,
          streakDays: chain.consecutiveSchoolDays || 1,
          firstAbsenceDate: chain.firstAbsenceDate,
          earlierPeriodLabels: entryPeriods ? formatPeriodsArabicShort(entryPeriods) : null,
          recordedByName: activeEntry?.recordedByName || todayEntry?.recordedByName,
        });
      } else {
        rest.push({ student, num });
      }
    });

    const originRank = (o: 'yesterday' | 'current_period' | 'earlier_today') =>
      o === 'current_period' ? 0 : o === 'yesterday' ? 1 : 2;

    pinned.sort((a, b) => {
      if (originRank(a.originType) !== originRank(b.originType)) {
        return originRank(a.originType) - originRank(b.originType);
      }
      return a.num - b.num;
    });

    return { yesterdayPinnedList: pinned, remainingStudents: rest };
  }, [
    classStudents,
    record.studentAbsences,
    record.dismissedCarryOverIds,
    prevRecord,
    state,
    activeDate,
    periodIndex,
  ]);

  const activeCarryOverIds = useMemo(
    () =>
      yesterdayPinnedList
        .filter((x) => x.isCurrentlyAbsent && x.originType === 'yesterday')
        .map((x) => x.student.id),
    [yesterdayPinnedList]
  );

  const activeEarlierTodayItems = useMemo(
    () =>
      yesterdayPinnedList.filter(
        (x) => x.isCurrentlyAbsent && x.originType !== 'yesterday'
      ),
    [yesterdayPinnedList]
  );

  const totalActivePinnedCount = activeCarryOverIds.length + activeEarlierTodayItems.length;

  const letterCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const { student } of remainingStudents) {
      const first = getFirstArabicLetter(student.name);
      if (first) counts[first] = (counts[first] || 0) + 1;
    }
    return counts;
  }, [remainingStudents]);

  const filteredRemaining = useMemo(() => {
    const q = searchQuery.trim();
    return remainingStudents.filter(({ student, num }) => {
      if (letterFilter && getFirstArabicLetter(student.name) !== letterFilter) return false;
      if (q && !student.name.includes(q) && String(num) !== q) return false;
      return true;
    });
  }, [remainingStudents, letterFilter, searchQuery]);

  const defaultNewHours = useMemo(
    () => (effectiveClassId ? getClassScheduledHours(effectiveClassId, activeDate, shift, state) : 4),
    [effectiveClassId, activeDate, shift, state]
  );

  const fullDayHours = useMemo(
    () => (effectiveClassId ? getClassScheduledHours(effectiveClassId, activeDate, 'full', state) : 7),
    [effectiveClassId, activeDate, state]
  );

  const filteredClasses = useMemo(() => {
    const base =
      levelFilter === 'all'
        ? state.classes
        : state.classes.filter((c) => c.startsWith(levelFilter));
    if (!teacherDuty) return base;
    const allowedInPeriod = new Set(
      teacherDuty.dayPeriods
        .filter((p) => p.periodIndex === periodIndex)
        .map((p) => p.classId)
    );
    return base.filter((c) => allowedInPeriod.has(c));
  }, [state.classes, levelFilter, teacherDuty, periodIndex]);

  const checkedClassesCount = state.classes.filter(
    (c) =>
      record.classChecked[c] ||
      Object.values(record.studentAbsences).some((a) => a.classId === c && !a.justified)
  ).length;

  const totalAbsentToday = Object.values(record.studentAbsences).filter((a) => !a.justified).length;
  const totalCarriedActiveToday = Object.values(record.studentAbsences).filter(
    (a) => !a.justified && !!a.carriedFromDate
  ).length;

  const findNextOccupiedRoom = (fromRoom: string): string | null => {
    const idx = visibleRooms.indexOf(fromRoom);
    for (let i = idx + 1; i < visibleRooms.length; i++) {
      const r = visibleRooms[i];
      if ((roomMap[r] || []).length > 0) return r;
    }
    return null;
  };

  const findPrevOccupiedRoom = (fromRoom: string): string | null => {
    const idx = visibleRooms.indexOf(fromRoom);
    for (let i = idx - 1; i >= 0; i--) {
      const r = visibleRooms[i];
      if ((roomMap[r] || []).length > 0) return r;
    }
    return null;
  };

  const findNextUncheckedClass = (fromClass: string): string | null => {
    const list = teacherDuty ? filteredClasses : state.classes;
    const idx = list.indexOf(fromClass);
    for (let i = idx + 1; i < list.length; i++) {
      const c = list[i];
      const hasAbs = Object.values(record.studentAbsences).some(
        (a) => a.classId === c && !a.justified
      );
      if (!record.classChecked[c] && !hasAbs) return c;
    }
    return idx >= 0 && idx + 1 < list.length ? list[idx + 1] : null;
  };

  const nextOccupiedRoom = findNextOccupiedRoom(selectedRoom);
  const prevOccupiedRoom = findPrevOccupiedRoom(selectedRoom);
  const nextUncheckedClass = effectiveClassId ? findNextUncheckedClass(effectiveClassId) : null;

  const scrollDetailToTop = () => {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const warnIfPeriodAlreadyRecorded = (
    classId: string | undefined,
    pIdx: number,
    roomLabel?: string
  ) => {
    if (!classId) return;
    const existingCheck = record.periodChecks?.[`${classId}::${pIdx}`];
    if (!existingCheck) return;
    if (!currentUserUid || existingCheck.checkedByUid !== currentUserUid) {
      onNotify(
        `انتباه: تم تسجيل غياب ${roomLabel ? `${roomLabel} (${classId})` : `قسم ${classId}`} في ح${pIdx + 1} مسبقًا بواسطة «${existingCheck.checkedByName}»`,
        'warning'
      );
    }
  };

  const openRoom = (roomName: string) => {
    setSelectedRoom(roomName);
    setLetterFilter('');
    setSearchQuery('');
    const list = (roomMap[roomName] || []).filter(
      (s) => !teacherDuty || s.teacherId === teacherDuty.teacher.id
    );
    if (list.length > 0) {
      onSelectClass(list[0].classId);
      warnIfPeriodAlreadyRecorded(list[0].classId, periodIndex, roomName);
    }
    setShowMobileDetail(true);
    scrollDetailToTop();
  };

  const handleConfirmAndNext = () => {
    if (recordingLocked) {
      onNotify(
        `تسجيل الغيابات مقفل خارج أوقات دوامك اليوم (${teacherDuty?.dutyWindowLabel || ''}) 🔒`,
        'warning'
      );
      return;
    }
    triggerHaptic(15);
    if (browseMode === 'rooms') {
      for (const s of activeRoomSessions) {
        onConfirmClassChecked(s.classId, periodIndex, selectedRoom);
      }
      const next = findNextOccupiedRoom(selectedRoom);
      if (next) {
        openRoom(next);
        onNotify(`تم تأكيد ${selectedRoom} ✓ ← الانتقال إلى ${next}`, 'info');
      } else {
        setShowMobileDetail(false);
        onNotify(`وصلت إلى نهاية جولة القاعات (${selectedRoom}) ✓`, 'success');
      }
      return;
    }

    if (effectiveClassId) {
      onConfirmClassChecked(effectiveClassId, periodIndex);
      const next = findNextUncheckedClass(effectiveClassId);
      if (next) {
        onSelectClass(next);
        setLetterFilter('');
        setSearchQuery('');
        scrollDetailToTop();
        onNotify(`تم تأكيد قسم ${effectiveClassId} ✓`, 'info');
      } else {
        setShowMobileDetail(false);
        onNotify(
          teacherDuty ? 'تم تأكيد حصتك بنجاح ✓' : 'تم تأكيد جميع الأقسام الـ 33 ✓',
          'success'
        );
      }
    }
  };

  const teacherShiftSummary = useMemo(
    () => (teacherDuty ? computeTeacherShiftSummary(teacherDuty.teacher.id, state) : null),
    [teacherDuty, state]
  );

  const periodAbsenceSummary = useMemo(() => {
    const counts = [0, 0, 0, 0, 0, 0, 0, 0];
    let carryFromPrevPeriodCount = 0;
    if (!effectiveClassId) {
      return { counts, carryFromPrevPeriodCount };
    }
    for (const entry of Object.values(record.studentAbsences)) {
      if (entry.classId !== effectiveClassId || entry.justified) continue;
      const ps = resolveAbsencePeriods(entry, activeDate, state);
      for (let p = 0; p < 8; p++) {
        if (ps[p]) counts[p]++;
      }
      if (periodIndex > 0 && ps[periodIndex - 1] && !ps[periodIndex]) {
        carryFromPrevPeriodCount++;
      }
    }
    return { counts, carryFromPrevPeriodCount };
  }, [effectiveClassId, record.studentAbsences, activeDate, state, periodIndex]);

  const currentClassAbsentCount = Object.values(record.studentAbsences).filter(
    (a) => a.classId === effectiveClassId && !a.justified
  ).length;

  const activePeriodCheck = effectiveClassId
    ? record.periodChecks?.[`${effectiveClassId}::${periodIndex}`]
    : undefined;

  const currentPeriodInfo = PERIODS[periodIndex];

  if (teacherDuty) {
    const displayedRoom = selectedRoom;
    const scheduledSession = teacherDuty.dayPeriods.find(
      (dp) => dp.periodIndex === periodIndex && dp.classId === effectiveClassId
    );
    const currentTeacherIdx = teacherDuty.dayPeriods.findIndex(
      (dp) => dp.periodIndex === periodIndex && dp.classId === effectiveClassId
    );
    const nextTeacherSession =
      currentTeacherIdx >= 0 && currentTeacherIdx + 1 < teacherDuty.dayPeriods.length
        ? teacherDuty.dayPeriods[currentTeacherIdx + 1]
        : null;
    const prevTeacherSession =
      currentTeacherIdx > 0 ? teacherDuty.dayPeriods[currentTeacherIdx - 1] : null;
    const isMorningPeriod = periodIndex < 4;
    const subjectName =
      scheduledSession?.subject || activeSession?.subject || teacherDuty.teacher.subject;
    const subjectVisual = getSubjectVisualMeta(subjectName);
    const gregorianDate = formatArabicDateLine(activeDate);
    const nowDate = new Date();
    const greetingText = nowDate.getHours() < 12 ? 'صباح الخير' : 'مساء الخير';
    const shiftLabel = teacherShiftSummary?.shiftLabel || 'بدون توقيت';
    const nextSlotInfo = getTeacherNextSlotInfo(teacherDuty, nowDate);
    const formatMinutesRemaining = (mins: number) => {
      if (mins < 60) return `بعد ${mins} دقيقة`;
      const h = Math.floor(mins / 60);
      const m = mins % 60;
      return m > 0 ? `بعد ${h} ساعة و ${m} د` : `بعد ${h} ساعة`;
    };
    const progressPercent =
      state.classes.length > 0
        ? Math.min(100, Math.round((checkedClassesCount / state.classes.length) * 100))
        : 0;

    const handleSwitchTeacherSession = (dp: TeacherDutyStatus['dayPeriods'][number]) => {
      triggerHaptic(12);
      const now = new Date();
      const nowMinutes = now.getHours() * 60 + now.getMinutes();
      if ((PERIODS[dp.periodIndex]?.endMinutes ?? 9999) <= nowMinutes) {
        autoAdvancedPeriodsRef.current.add(
          `${teacherDuty.teacher.id}::${activeDate}::${dp.periodIndex}`
        );
      }
      onTeacherClassOverrideChange?.(null);
      setPeriodIndex(dp.periodIndex);
      setSelectedRoom(dp.room);
      onSelectClass(dp.classId);
      setLetterFilter('');
      setSearchQuery('');
      setAutoPeriodSync(true);
      setTeacherRoomAnimKey((k) => k + 1);
      warnIfPeriodAlreadyRecorded(dp.classId, dp.periodIndex, dp.room);
      scrollDetailToTop();
    };

    const handleTeacherConfirmAndNext = () => {
      if (recordingLocked) {
        onNotify(
          !canRecordStudentAbsences
            ? 'صلاحية تسجيل الغيابات مقيدة للمشاهدة فقط 🔒'
            : `تسجيل الغيابات مقفل خارج أوقات دوامك اليوم (${teacherDuty.dutyWindowLabel}) 🔒`,
          'warning'
        );
        return;
      }
      triggerHaptic(18);
      if (effectiveClassId) {
        onConfirmClassChecked(effectiveClassId, periodIndex, displayedRoom);
      }
      if (nextTeacherSession) {
        handleSwitchTeacherSession(nextTeacherSession);
        onNotify(
          `تم تأكيد ${displayedRoom} (${effectiveClassId}) ✓ ← الانتقال إلى ${nextTeacherSession.room}`,
          'success'
        );
      } else {
        onNotify(
          `تم تأكيد الحصة الأخيرة في ${displayedRoom} (${effectiveClassId}) بنجاح ✓`,
          'success'
        );
      }
    };

    const teacherWelcomeBanner = (
      <section
        className="teacher-room-enter relative overflow-hidden rounded-2xl border p-4 shadow-lg"
        style={{
          background: `linear-gradient(135deg, ${subjectVisual.bgTintDark}, rgba(15, 23, 42, 0.96))`,
          borderColor: subjectVisual.borderTint,
        }}
      >
        <div className="relative flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <SubjectEmblem subject={subjectName} size="lg" />
            <div className="min-w-0 space-y-1">
              <div className="text-base sm:text-lg font-extrabold text-white flex flex-wrap items-center gap-2">
                <span>
                  {greetingText}، أ. {teacherDuty.teacher.name}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs font-extrabold">
                <span
                  className="px-2.5 py-0.5 rounded-lg border text-white flex items-center gap-1.5"
                  style={{
                    backgroundColor: `${subjectVisual.hex}2e`,
                    borderColor: subjectVisual.hex,
                  }}
                >
                  <span>{subjectVisual.emoji}</span>
                  <span>{teacherDuty.teacher.subject || subjectVisual.label}</span>
                </span>
                <span className="px-2.5 py-0.5 rounded-lg bg-slate-900/90 border border-slate-700 text-slate-200">
                  الدوام: {shiftLabel}
                </span>
                <span className="text-[11px] font-bold text-slate-300">{gregorianDate}</span>
              </div>
            </div>
          </div>
        </div>
      </section>
    );

    if (!teacherDuty.isWithinDuty) {
      return (
        <div className="max-w-3xl mx-auto space-y-3.5 pb-6">
          {teacherWelcomeBanner}

          <section className="teacher-stagger-1 rounded-2xl bg-[#0f172a] border border-slate-800 p-5 sm:p-6 text-center space-y-4 shadow-xl">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-slate-900 border border-slate-700 flex items-center justify-center">
              <Clock className="w-7 h-7" style={{ color: subjectVisual.hex }} />
            </div>

            {nextSlotInfo.kind === 'upcoming' && nextSlotInfo.nextPeriod ? (
              <>
                <div className="space-y-1">
                  <h2 className="text-base sm:text-lg font-extrabold text-white">
                    لستَ داخل وقت حصة الآن
                  </h2>
                  <p className="text-xs sm:text-sm font-semibold text-slate-300">
                    ستُفتح قاعة وتفقد التلاميذ تلقائيًا عند دخول وقت حصتك القادمة.
                  </p>
                </div>

                <div
                  className="max-w-md mx-auto rounded-2xl border p-4 space-y-2"
                  style={{
                    backgroundColor: subjectVisual.bgTintDark,
                    borderColor: subjectVisual.borderTint,
                  }}
                >
                  <div className="text-xs font-bold text-slate-300">موعد حصتك القادمة اليوم</div>
                  <div className="text-lg sm:text-xl font-extrabold font-mono-num text-white">
                    ح{nextSlotInfo.nextPeriod.periodIndex + 1} · {nextSlotInfo.nextPeriod.start}–{nextSlotInfo.nextPeriod.end}
                  </div>
                  <div className="text-sm font-extrabold text-slate-100">
                    {nextSlotInfo.nextPeriod.room} — قسم{' '}
                    <span className="font-mono-num">{nextSlotInfo.nextPeriod.classId}</span>
                  </div>
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-slate-950/75 border border-slate-700 text-xs font-extrabold text-emerald-300 font-mono-num">
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    <span>{formatMinutesRemaining(nextSlotInfo.nextPeriod.minutesUntil)}</span>
                  </div>
                </div>
              </>
            ) : nextSlotInfo.kind === 'finished' ? (
              <div className="space-y-2 max-w-md mx-auto">
                <h2 className="text-lg sm:text-xl font-extrabold text-emerald-300">
                  انتهى دوامك لهذا اليوم — بارك الله فيك ✓
                </h2>
                <p className="text-xs sm:text-sm font-semibold text-slate-300 leading-relaxed">
                  أتممت جميع حصصك المبرمجة لليوم ({teacherDuty.dutyWindowLabel}). نلقاك غدًا في صحة وعافية.
                </p>
              </div>
            ) : (
              <div className="space-y-2 max-w-md mx-auto">
                <h2 className="text-base sm:text-lg font-extrabold text-white">
                  لا توجد حصص مبرمجة لك اليوم
                </h2>
                <p className="text-xs sm:text-sm font-semibold text-slate-400 leading-relaxed">
                  تظهر لك قاعاتك وتفقد التلاميذ هنا تلقائيًا في أيام وحصص التوقيت المبرمجة لك.
                </p>
              </div>
            )}
          </section>
        </div>
      );
    }

    const currentPeriodAbsentCount = periodAbsenceSummary.counts[periodIndex] || 0;

    return (
      <div className="max-w-3xl mx-auto space-y-3.5 pb-6">
        {teacherDuty.hasClassesToday && effectiveClassId ? (
          <>
            {/* Single Unified Teacher Welcome & Live Classroom Card */}
            <section
              key={teacherRoomAnimKey}
              className={`teacher-stagger-1 relative overflow-hidden rounded-2xl border p-4 sm:p-5 space-y-3.5 shadow-xl ${
                isMorningPeriod
                  ? 'bg-gradient-to-br from-sky-700/85 via-blue-900/95 to-emerald-950/90 border-sky-400/60 shadow-sky-950/50'
                  : 'bg-gradient-to-br from-orange-600/80 via-amber-900/95 to-rose-950/90 border-amber-400/60 shadow-orange-950/50'
              }`}
            >
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-white/[0.08] via-transparent to-black/25" />

              <div className="relative flex flex-wrap items-center justify-between gap-2 text-[11px] sm:text-xs font-bold">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-slate-100/95">
                  <Calendar className="w-3.5 h-3.5 shrink-0 opacity-90" />
                  <span>{gregorianDate}</span>
                </div>
                <span
                  className={`font-extrabold ${
                    !canRecordStudentAbsences
                      ? 'text-slate-200'
                      : teacherDuty.isWithinDuty
                        ? 'text-emerald-300'
                        : 'text-rose-200'
                  }`}
                >
                  {!canRecordStudentAbsences
                    ? 'للمشاهدة فقط 🔒'
                    : teacherDuty.isWithinDuty
                      ? 'التسجيل مفتوح ✓'
                      : `خارج الدوام (${teacherDuty.dutyWindowLabel}) 🔒`}
                </span>
              </div>

              <div className="relative flex items-start gap-3.5">
                <SubjectEmblem subject={subjectName} size="lg" />

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="text-sm sm:text-base font-extrabold text-amber-200">
                    {greetingText}، أ. {teacherDuty.teacher.name}
                  </div>
                  <h2 className="text-lg sm:text-xl font-extrabold text-white leading-tight flex flex-wrap items-center gap-1.5">
                    <MapPin className="w-4 h-4 text-emerald-300 shrink-0" />
                    <span>{displayedRoom}</span>
                    <span className="opacity-60">—</span>
                    <span className="font-mono-num">قسم {effectiveClassId}</span>
                  </h2>
                  <div className="text-xs font-bold font-mono-num text-slate-100/90 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-sans">{subjectName || subjectVisual.label}</span>
                    <span className="opacity-50 font-sans">·</span>
                    <span>
                      ح{periodIndex + 1} ({currentPeriodInfo?.start}–{currentPeriodInfo?.end})
                    </span>
                    <span className="opacity-50 font-sans">·</span>
                    <span className="font-sans">
                      {isMorningPeriod ? 'صباحي' : 'مسائي'}
                    </span>
                    <span className="opacity-50 font-sans">·</span>
                    <span>{classStudents.length} تلميذ</span>
                  </div>
                </div>
              </div>

              {/* School Progress Bar */}
              <div className="relative space-y-1.5 pt-1">
                <div className="flex items-center justify-between gap-2 text-xs font-extrabold text-white">
                  <span>
                    تم تسجيل <span className="font-mono-num">{checkedClassesCount}</span> من{' '}
                    <span className="font-mono-num">{state.classes.length}</span> قسمًا
                  </span>
                  <span className="font-mono-num text-slate-100">{progressPercent}%</span>
                </div>
                <div className="w-full h-3 rounded-full bg-slate-950/75 overflow-hidden border border-white/15">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      isMorningPeriod
                        ? 'bg-gradient-to-l from-emerald-300 via-cyan-300 to-sky-400'
                        : 'bg-gradient-to-l from-yellow-300 via-amber-400 to-orange-400'
                    }`}
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
              </div>
            </section>

            {/* Concise Classroom Directive Alert (shown only when unjustified absentees exist) */}
            {totalActivePinnedCount > 0 && (
              <div className="teacher-room-enter rounded-2xl border bg-gradient-to-l from-rose-950/90 via-[#251020] to-amber-950/80 border-rose-400/60 px-3.5 py-2.5 shadow-md flex items-center gap-2.5">
                <DoorOpen className="w-5 h-5 text-rose-300 shrink-0" />
                <p className="text-xs font-bold text-white leading-snug flex-1">
                  يُرجى إخراج التلاميذ غير المبرّرين ({totalActivePinnedCount}) لمكتب مستشار التربية ولا يُقبل إلا من يحمل «ورقة الدخول».
                </p>
              </div>
            )}

            {/* Today's Absence Summary per Period + Counter + Carry-Over Button */}
            <section className="teacher-stagger-1 rounded-2xl bg-[#0f172a] border border-slate-800 p-3.5 space-y-3 shadow-lg">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-xs sm:text-sm font-extrabold text-white">
                    غياب اليوم لكل حصة
                  </h3>
                  <span
                    className={`font-mono-num text-xs font-extrabold px-2.5 py-0.5 rounded-lg border ${
                      currentPeriodAbsentCount > 0
                        ? 'bg-rose-500/20 border-rose-400/60 text-rose-200'
                        : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    }`}
                  >
                    غائب {currentPeriodAbsentCount} / {classStudents.length}
                  </span>
                </div>

                {periodIndex > 0 && onCarryOverPreviousPeriod && !recordingLocked && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic(18);
                      onCarryOverPreviousPeriod(effectiveClassId, periodIndex);
                    }}
                    className="tactile-press min-h-[38px] px-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap shadow-sm"
                  >
                    <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      مواصلة (ح{periodIndex} ← ح{periodIndex + 1})
                    </span>
                    {periodAbsenceSummary.carryFromPrevPeriodCount > 0 && (
                      <span className="font-mono-num px-1.5 py-0.5 rounded-md bg-slate-950/85 text-amber-300 text-[11px]">
                        +{periodAbsenceSummary.carryFromPrevPeriodCount}
                      </span>
                    )}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-8 gap-1">
                {PERIODS.map((p) => {
                  const cnt = periodAbsenceSummary.counts[p.index] || 0;
                  const isCur = p.index === periodIndex;
                  return (
                    <div
                      key={p.index}
                      className={`rounded-xl border px-1 py-1.5 text-center font-mono-num ${
                        isCur
                          ? 'bg-sky-500/20 border-sky-400 text-white ring-1 ring-sky-400/50'
                          : cnt > 0
                            ? 'bg-rose-950/45 border-rose-500/45 text-rose-200'
                            : 'bg-slate-950/75 border-slate-800 text-slate-400'
                      }`}
                    >
                      <div className="text-[10px] font-bold">ح{p.index + 1}</div>
                      <div className="text-xs font-extrabold">{cnt}</div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Section 1: ALL Recorded Absentees in this Class (Current Period, Earlier Today & Yesterday) - Always FIRST at Top */}
            {yesterdayPinnedList.length > 0 && (
              <section className="teacher-stagger-2 rounded-2xl bg-[#0f172a] border border-rose-500/55 p-3 sm:p-3.5 space-y-2.5 shadow-lg">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-extrabold text-rose-200 flex items-center gap-1.5">
                    <span aria-hidden="true">🚨</span>
                    <span>
                      التلاميذ الغائبون المسجّلون ({totalActivePinnedCount})
                    </span>
                  </h3>

                  {totalActivePinnedCount > 1 && !recordingLocked && (
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic(16);
                        if (activeCarryOverIds.length > 0) {
                          onJustifyAllCarryOverInClass(activeCarryOverIds);
                        }
                        if (activeEarlierTodayItems.length > 0) {
                          for (const item of activeEarlierTodayItems) {
                            onClearTodayStudentAbsence(item.student, periodIndex);
                          }
                        }
                        onNotify(
                          `تم تبرير غياب ${totalActivePinnedCount} تلميذًا ✓`,
                          'success'
                        );
                      }}
                      className="tactile-press min-h-[38px] px-3 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 text-xs font-extrabold flex items-center gap-1 whitespace-nowrap shrink-0"
                    >
                      <UserCheck className="w-3.5 h-3.5 shrink-0" />
                      <span>تبرير الكل ({totalActivePinnedCount})</span>
                    </button>
                  )}
                </div>

                <div className="divide-y divide-white/10 border border-rose-500/35 rounded-xl overflow-hidden">
                  {yesterdayPinnedList.map(
                    ({
                      student,
                      num,
                      originType,
                      isAbsentInCurrentPeriod,
                      streakDays,
                      firstAbsenceDate,
                      earlierPeriodLabels,
                    }) => {
                      const todayEntry = record.studentAbsences[student.id];
                      const elapsedDays = firstAbsenceDate
                        ? Math.max(streakDays, diffDaysISO(firstAbsenceDate, activeDate) + 1)
                        : streakDays;

                      return (
                        <div
                          key={student.id}
                          className="px-3 py-2.5 flex flex-col gap-2 transition-colors duration-200 bg-rose-600/35"
                        >
                          <div className="flex items-start gap-2.5 min-w-0 w-full">
                            <span className="w-7 h-7 rounded-lg flex items-center justify-center text-xs font-extrabold font-mono-num shrink-0 mt-0.5 bg-rose-500 text-white">
                              {num}
                            </span>

                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-sm sm:text-[15px] font-extrabold text-white leading-snug break-words">
                                  {student.name}
                                </span>
                                <span className="text-[11px] font-bold font-mono-num px-1.5 py-0.5 rounded-md shrink-0 bg-rose-950/75 text-rose-200 border border-rose-400/40">
                                  {originType === 'yesterday'
                                    ? `ممدّد ${elapsedDays}ي${earlierPeriodLabels ? ` · ${earlierPeriodLabels}` : ''}`
                                    : earlierPeriodLabels || `ح${periodIndex + 1}`}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-end gap-1.5 w-full pt-0.5">
                            {isAbsentInCurrentPeriod && originType !== 'yesterday' && (
                              <button
                                type="button"
                                disabled={recordingLocked}
                                onClick={() => {
                                  if (recordingLocked) return;
                                  triggerHaptic(12);
                                  onToggleStudentPeriod(student, periodIndex);
                                }}
                                className="tactile-press min-h-[34px] px-2.5 rounded-lg bg-slate-900/90 hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed text-rose-100 border border-rose-400/45 text-[11px] font-extrabold flex items-center gap-1 whitespace-nowrap"
                              >
                                <RotateCcw className="w-3 h-3 shrink-0" />
                                <span>تراجع ح{periodIndex + 1}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={recordingLocked}
                              onClick={() => {
                                if (recordingLocked) return;
                                triggerHaptic(14);
                                if (originType === 'yesterday') {
                                  onJustifyCarryOverAndMarkPresent(student.id);
                                  onNotify(`تم تبرير غياب ${student.name} ✓`, 'success');
                                } else if (todayEntry) {
                                  onClearTodayStudentAbsence(student, periodIndex);
                                  onNotify(`تم تبرير غياب ${student.name} ✓`, 'success');
                                }
                              }}
                              className="tactile-press min-h-[34px] px-3 rounded-lg bg-emerald-400 hover:bg-emerald-300 disabled:opacity-45 disabled:cursor-not-allowed text-slate-950 text-xs font-extrabold flex items-center justify-center gap-1 whitespace-nowrap shrink-0 shadow-sm"
                            >
                              <UserCheck className="w-3.5 h-3.5 shrink-0" />
                              <span>مبرّر</span>
                            </button>
                          </div>
                        </div>
                      );
                    }
                  )}
                </div>
              </section>
            )}

            {/* Existing Period Check Alert (if recorded earlier or by another member) */}
            {activePeriodCheck && (
              <div
                className={`rounded-2xl border px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-bold ${
                  !currentUserUid || activePeriodCheck.checkedByUid !== currentUserUid
                    ? 'bg-amber-950/55 border-amber-400/60 text-amber-100'
                    : 'bg-emerald-950/45 border-emerald-400/50 text-emerald-100'
                }`}
              >
                <span>
                  {!currentUserUid || activePeriodCheck.checkedByUid !== currentUserUid
                    ? `سُجّلت ح${periodIndex + 1} مسبقًا بواسطة ${activePeriodCheck.checkedByName}`
                    : `تم تأكيد ح${periodIndex + 1} لهذا القسم ✓`}
                </span>
                <span className="font-mono-num text-slate-100">
                  {currentClassAbsentCount === 0
                    ? 'الكل حاضر'
                    : `${currentClassAbsentCount} غائب`}
                </span>
              </div>
            )}

            {/* Section 2: Remaining Present Class Students */}
            <section className="teacher-stagger-3 rounded-2xl bg-gradient-to-b from-[#111c33] to-[#0f172a] border border-sky-500/35 p-3.5 sm:p-4 space-y-3 shadow-lg">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm sm:text-base font-extrabold text-white flex items-center gap-1.5">
                  <span aria-hidden="true">📋</span>
                  <span>
                    باقي التلاميذ الحاضرون (<span className="font-mono-num text-sky-300">{remainingStudents.length}</span>
                    )
                  </span>
                </h3>
                {letterFilter && (
                  <button
                    type="button"
                    onClick={() => setLetterFilter('')}
                    className="tactile-press min-h-[36px] px-3 rounded-lg bg-gradient-to-l from-emerald-400 to-teal-400 text-slate-950 text-xs font-extrabold whitespace-nowrap shadow-sm"
                  >
                    عرض الكل ({remainingStudents.length})
                  </button>
                )}
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-sky-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="بحث بالاسم أو الرقم..."
                  className="w-full min-h-[44px] pr-10 pl-3 bg-slate-950/90 border border-sky-500/35 rounded-xl text-sm text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-400"
                />
              </div>

              <div className="grid grid-cols-7 sm:grid-cols-10 gap-1.5">
                {ARABIC_LETTERS.map((letter) => {
                  const count = letterCounts[letter] || 0;
                  const isSelected = letterFilter === letter;
                  return (
                    <button
                      key={letter}
                      type="button"
                      disabled={count === 0}
                      onClick={() => {
                        triggerHaptic(8);
                        setLetterFilter(isSelected ? '' : letter);
                      }}
                      className={`tactile-press min-h-[44px] rounded-xl text-base font-extrabold flex flex-col items-center justify-center leading-none border ${
                        isSelected
                          ? 'bg-gradient-to-br from-emerald-400 to-teal-400 border-emerald-200 text-slate-950 shadow-md shadow-emerald-500/25'
                          : count > 0
                            ? 'bg-gradient-to-b from-slate-800/90 to-slate-900 border-sky-500/35 text-white hover:border-sky-400 hover:from-sky-950/60'
                            : 'bg-slate-950/40 border-slate-800/50 text-slate-600 opacity-30 cursor-not-allowed'
                      }`}
                    >
                      <span>{letter}</span>
                      {count > 0 && (
                        <span
                          className={`text-[10px] font-mono-num mt-0.5 ${
                            isSelected ? 'text-slate-950 font-extrabold' : 'text-sky-300'
                          }`}
                        >
                          {count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {filteredRemaining.length === 0 ? (
                <div className="py-8 text-center text-xs sm:text-sm text-slate-300 font-semibold">
                  {remainingStudents.length === 0
                    ? 'جميع تلاميذ هذا القسم ضمن قائمة غائبي الأمس أعلاه.'
                    : 'لا يوجد تلميذ مطابق للبحث أو الحرف المحدد.'}
                </div>
              ) : (
                <div className="divide-y divide-slate-800/90 border border-slate-700/75 rounded-xl overflow-hidden">
                  {filteredRemaining.map(({ student, num }) => {
                    const entry = record.studentAbsences[student.id];
                    const isAbsent = !!(entry && !entry.justified);
                    const entryPeriods =
                      isAbsent && entry ? resolveAbsencePeriods(entry, activeDate, state) : null;
                    const isAbsentThisPeriod = !!(entryPeriods && entryPeriods[periodIndex]);

                    const toggleRow = () => {
                      if (recordingLocked) {
                        onNotify(
                          `تسجيل الغيابات مقفل خارج أوقات دوامك (${teacherDuty.dutyWindowLabel}) 🔒`,
                          'warning'
                        );
                        return;
                      }
                      triggerHaptic(14);
                      onToggleStudentPeriod(student, periodIndex);
                      if (!isAbsentThisPeriod) {
                        onNotify(`تم تسجيل غياب ${student.name} (ح${periodIndex + 1}) ✓`, 'success');
                      }
                    };

                    return (
                      <div
                        key={student.id}
                        className={`px-3 py-1.5 flex items-center justify-between gap-2 transition-colors duration-200 ${
                          isAbsentThisPeriod
                            ? 'bg-rose-600/35'
                            : 'bg-slate-900/75 hover:bg-sky-950/35'
                        }`}
                      >
                        <button
                          type="button"
                          disabled={recordingLocked}
                          onClick={toggleRow}
                          className="tactile-press flex-1 min-w-0 min-h-[42px] flex items-center gap-2 text-right disabled:cursor-not-allowed"
                        >
                          <span
                            className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-extrabold font-mono-num shrink-0 transition-all duration-200 ${
                              isAbsentThisPeriod
                                ? 'bg-rose-500 text-white'
                                : 'bg-slate-800 text-sky-200 border border-slate-600/60'
                            }`}
                          >
                            {num}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-extrabold text-white leading-snug break-words">
                              {student.name}
                            </div>
                          </div>
                        </button>

                        <button
                          type="button"
                          disabled={recordingLocked}
                          onClick={toggleRow}
                          className={`tactile-press min-h-[38px] min-w-[74px] px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1 whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed ${
                            isAbsentThisPeriod
                              ? 'bg-rose-500 hover:bg-rose-400 text-white shadow-sm'
                              : 'bg-slate-800 hover:bg-rose-500 text-white border border-sky-400/35'
                          }`}
                        >
                          {isAbsentThisPeriod ? (
                            <>
                              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                              <span>تراجع</span>
                            </>
                          ) : (
                            <>
                              <UserX className="w-3.5 h-3.5 shrink-0" />
                              <span>غائب</span>
                            </>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Bottom Action Bar: Done + Next Room */}
            <div className="sticky bottom-[60px] md:bottom-3 z-30 rounded-2xl bg-[#0b1324]/95 backdrop-blur-md border border-sky-500/35 p-2.5 shadow-2xl flex items-center gap-2">
              {prevTeacherSession && (
                <button
                  type="button"
                  onClick={() => handleSwitchTeacherSession(prevTeacherSession)}
                  className="tactile-press min-h-[46px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 text-xs font-bold flex items-center gap-1 shrink-0"
                  title={`العودة إلى ${prevTeacherSession.room}`}
                >
                  <ChevronRight className="w-4 h-4" />
                  <span className="hidden sm:inline">{prevTeacherSession.room}</span>
                </button>
              )}

              <button
                type="button"
                disabled={recordingLocked}
                onClick={handleTeacherConfirmAndNext}
                className="tactile-press flex-1 min-h-[48px] px-4 rounded-xl bg-gradient-to-l from-emerald-400 via-teal-400 to-cyan-400 hover:from-emerald-300 hover:via-teal-300 hover:to-cyan-300 disabled:opacity-45 disabled:cursor-not-allowed text-slate-950 text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 shadow-xl shadow-emerald-500/25"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  {recordingLocked
                    ? !canRecordStudentAbsences
                      ? 'للمشاهدة فقط 🔒'
                      : 'مقفل خارج الدوام 🔒'
                    : nextTeacherSession
                      ? `تم — القاعة التالية: ${nextTeacherSession.room} (${nextTeacherSession.classId})`
                      : `تم — تأكيد الحصة الأخيرة (${displayedRoom})`}
                </span>
                {!recordingLocked && nextTeacherSession && (
                  <ChevronLeft className="w-4 h-4 shrink-0" />
                )}
              </button>
            </div>
          </>
        ) : (
          <div className="teacher-room-enter rounded-2xl bg-[#0f172a] border border-slate-800 p-6 text-center space-y-3">
            <div className="flex justify-center">
              <SubjectEmblem subject={teacherDuty.teacher.subject} size="lg" />
            </div>
            <h2 className="text-base sm:text-lg font-extrabold text-white">
              لا توجد حصص مبرمجة لك اليوم
            </h2>
            <p className="text-xs sm:text-sm font-semibold text-slate-300">
              {gregorianDate}
            </p>
            <p className="text-xs font-bold text-slate-400 max-w-md mx-auto">
              ليست لديك حصص مبرمجة في جدول التوقيت لهذا اليوم. ستفتح لك قاعتك تلقائيًا فور دخول وقت أول حصة لك.
            </p>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="bg-[#0f172a] border border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm">
            <span className="font-extrabold text-white">
              الأقسام المفحوصة:{' '}
              <span className="font-mono-num text-emerald-400">
                {checkedClassesCount} / {state.classes.length}
              </span>
            </span>
            <span className="text-slate-600 hidden sm:inline">·</span>
            <span className="font-semibold text-slate-300">
              غائبون اليوم:{' '}
              <span className="font-mono-num font-extrabold text-rose-400">{totalAbsentToday}</span>
            </span>
            {totalCarriedActiveToday > 0 && (
              <>
                <span className="text-slate-600 hidden sm:inline">·</span>
                <span className="font-semibold text-amber-300">
                  ممدّدون من الأمس:{' '}
                  <span className="font-mono-num font-extrabold">{totalCarriedActiveToday}</span>
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isTeacherRestricted && (
              <button
                type="button"
                onClick={() => {
                  setQuickSearchQuery('');
                  setQuickSearchOpen(true);
                }}
                className="min-h-[38px] px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/50 text-amber-200 text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <Search className="w-4 h-4 shrink-0" />
                <span>بحث سريع عن تلميذ</span>
              </button>
            )}

            <div className="flex items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-xl">
              <button
                type="button"
                onClick={() => setCaptureMode('period')}
                className={`min-h-[38px] px-2.5 rounded-lg text-xs font-extrabold whitespace-nowrap transition-colors font-mono-num ${
                  captureMode === 'period'
                    ? 'bg-sky-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                حصة بحصة (ح{periodIndex + 1})
              </button>
              {!isTeacherRestricted && (
                <button
                  type="button"
                  onClick={() => setCaptureMode('full')}
                  className={`min-h-[38px] px-2.5 rounded-lg text-xs font-extrabold whitespace-nowrap transition-colors ${
                    captureMode === 'full'
                      ? 'bg-sky-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  كامل اليوم
                </button>
              )}
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-xl">
              <button
                type="button"
                onClick={() => {
                  setBrowseMode('rooms');
                  setLetterFilter('');
                }}
                className={`min-h-[38px] px-3 rounded-lg text-xs font-extrabold whitespace-nowrap transition-colors ${
                  browseMode === 'rooms'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                القاعات ({visibleRooms.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setBrowseMode('classes');
                  setLetterFilter('');
                }}
                className={`min-h-[38px] px-3 rounded-lg text-xs font-extrabold whitespace-nowrap transition-colors ${
                  browseMode === 'classes'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                الأقسام ({isTeacherRestricted ? filteredClasses.length : state.classes.length})
              </button>
            </div>
          </div>
        </div>

        {(browseMode === 'rooms' || captureMode === 'period') && (
          <div className="flex flex-col gap-2 pt-2.5 border-t border-slate-800/80">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs sm:text-sm font-bold text-slate-300">
                {browseMode === 'rooms'
                  ? 'الحصة الحالية لمعرفة القسم وتسجيل الغياب'
                  : 'الحصة المسجّل عليها الغياب الآن'}{' '}
                ({currentPeriodInfo?.shift} ·{' '}
                <span className="font-mono-num">{currentPeriodInfo?.start}</span>):
              </div>
              {isViewingToday && (
                <button
                  type="button"
                  onClick={() => {
                    if (autoPeriodSync) {
                      setAutoPeriodSync(false);
                    } else {
                      const live = getDefaultPeriodIndex();
                      setLivePeriodIndex(live);
                      setAutoPeriodSync(true);
                      setPeriodIndex(live);
                      setLetterFilter('');
                      if (browseMode === 'rooms') {
                        const liveMap = getRoomClassesAtPeriod(activeDate, live, state);
                        if ((liveMap[selectedRoom] || []).length === 0) {
                          const firstOccupied = rooms.find(
                            (r) => (liveMap[r] || []).length > 0
                          );
                          if (firstOccupied) {
                            setSelectedRoom(firstOccupied);
                            onSelectClass(liveMap[firstOccupied][0].classId);
                          }
                        } else {
                          onSelectClass(liveMap[selectedRoom][0].classId);
                        }
                      }
                    }
                  }}
                  className={`min-h-[32px] px-2.5 rounded-lg border text-[11px] font-extrabold flex items-center gap-1.5 transition-colors ${
                    autoPeriodSync
                      ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                      : 'bg-amber-950/50 border-amber-500/40 text-amber-300 hover:bg-amber-900/60'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {autoPeriodSync
                      ? `تلقائي (ح${livePeriodIndex + 1})`
                      : `يدوي · للعودة (ح${livePeriodIndex + 1})`}
                  </span>
                </button>
              )}
            </div>
            <div className="w-full grid grid-cols-8 gap-1.5">
              {PERIODS.map((p) => {
                const isLive = isViewingToday && livePeriodIndex === p.index;
                return (
                  <button
                    key={p.index}
                    type="button"
                    onClick={() => {
                      setPeriodIndex(p.index);
                      setLetterFilter('');
                      setAutoPeriodSync(isViewingToday && p.index === getDefaultPeriodIndex());
                    }}
                    className={`min-h-[42px] px-1 rounded-xl text-xs sm:text-sm font-extrabold font-mono-num border flex items-center justify-center gap-1 transition-colors ${
                      periodIndex === p.index
                        ? 'bg-sky-500 border-sky-400 text-slate-950'
                        : isLive
                          ? 'bg-slate-900 border-emerald-500/60 text-emerald-300 hover:border-emerald-400'
                          : 'bg-slate-900 border-slate-800 text-slate-200 hover:border-slate-600'
                    }`}
                  >
                    <span>ح{p.index + 1}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <section
          className={`lg:col-span-5 bg-[#0f172a] border border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-3 ${
            showMobileDetail ? 'hidden lg:block' : 'block'
          }`}
        >
          {browseMode === 'rooms' ? (
            <>
              <div className="flex items-center justify-between">
                <h2 className="text-sm sm:text-base font-extrabold text-white">
                  مسار القاعات والمخابر ({visibleRooms.length})
                </h2>
                <span className="text-xs font-bold text-slate-400 font-mono-num">
                  ح{periodIndex + 1}
                </span>
              </div>

              {visibleRooms.length === 0 ? (
                <div className="py-10 text-center text-xs font-bold text-slate-400 bg-slate-950/60 border border-slate-800 rounded-xl px-3">
                  لا توجد قاعة مبرمجة لك في الحصة ح{periodIndex + 1}.
                </div>
              ) : (
                <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-3 gap-2">
                  {visibleRooms.map((room) => {
                    const sessions = roomMap[room] || [];
                    const isActive = room === selectedRoom;
                    const isEmpty = sessions.length === 0;
                    const sessionClassIds = new Set(sessions.map((s) => s.classId));

                    const roomAbsences = Object.values(record.studentAbsences).filter(
                      (a) => !a.justified && sessionClassIds.has(a.classId)
                    );
                    const roomAbsentInPeriod = roomAbsences.filter(
                      (a) => !!resolveAbsencePeriods(a, activeDate, state)[periodIndex]
                    ).length;
                    const roomAbsentOther = Math.max(0, roomAbsences.length - roomAbsentInPeriod);

                    const roomPeriodChecks = sessions
                      .map((s) => record.periodChecks?.[`${s.classId}::${periodIndex}`])
                      .filter((x): x is NonNullable<typeof x> => !!x);
                    const roomPeriodCheck = roomPeriodChecks[0];
                    const isCheckedInThisPeriod =
                      sessions.length > 0 && roomPeriodChecks.length === sessions.length;
                    const isDayChecked =
                      sessions.length > 0 &&
                      sessions.every(
                        (s) =>
                          !!record.classChecked[s.classId] ||
                          !!record.periodChecks?.[`${s.classId}::${periodIndex}`]
                      );
                    const recordedByOther =
                      !!roomPeriodCheck &&
                      (!currentUserUid || roomPeriodCheck.checkedByUid !== currentUserUid);

                    return (
                      <button
                        key={room}
                        type="button"
                        onClick={() => openRoom(room)}
                        className={`min-h-[82px] p-2.5 rounded-xl border text-right transition-colors flex flex-col justify-between ${
                          isActive
                            ? 'bg-sky-950/60 border-2 border-sky-400 text-white shadow-sm'
                            : isEmpty
                              ? 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700'
                              : isCheckedInThisPeriod
                                ? 'bg-emerald-950/50 border-2 border-emerald-400/80 text-white hover:border-emerald-300'
                                : isDayChecked
                                  ? 'bg-emerald-950/25 border-emerald-500/60 text-white hover:border-emerald-400'
                                  : roomAbsentInPeriod > 0
                                    ? 'bg-slate-900 border-rose-500/75 text-white hover:border-rose-400'
                                    : roomAbsentOther > 0
                                      ? 'bg-slate-900 border-amber-500/45 text-white hover:border-amber-400'
                                      : 'bg-slate-900 border-slate-700 text-white hover:border-slate-500'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 w-full">
                          <span className="text-sm font-extrabold truncate text-white">
                            {room}
                          </span>
                          {(isCheckedInThisPeriod || isDayChecked) && (
                            <Check
                              className="w-4 h-4 text-emerald-400 shrink-0"
                              aria-label="تم الفحص في هذه الحصة"
                            />
                          )}
                        </div>

                        {isEmpty ? (
                          <span className="text-[11px] font-semibold text-slate-400">
                            فارغة حاليًا
                          </span>
                        ) : (
                          <div className="space-y-0.5">
                            <div className="flex items-center justify-between gap-1 text-sm font-extrabold font-mono-num text-sky-200">
                              <span className="truncate">{sessions.map((s) => s.classId).join(' + ')}</span>
                              {roomAbsentInPeriod > 0 ? (
                                <span
                                  className="text-[10px] font-extrabold text-rose-200 bg-rose-500/20 border border-rose-500/45 px-1.5 py-0.5 rounded-md shrink-0"
                                  title={`غيابات الحصة ح${periodIndex + 1}`}
                                >
                                  {roomAbsentInPeriod} غياب
                                </span>
                              ) : roomAbsentOther > 0 ? (
                                <span
                                  className="text-[10px] font-bold text-amber-300/90 shrink-0"
                                  title="غياب ممتد أو مسجل في حصة أخرى اليوم"
                                >
                                  سابق: {roomAbsentOther}
                                </span>
                              ) : null}
                            </div>
                            {roomPeriodCheck ? (
                              <div
                                className={`text-[10px] font-extrabold truncate ${
                                  recordedByOther ? 'text-cyan-300' : 'text-emerald-300'
                                }`}
                              >
                                تم الفحص ح{periodIndex + 1} · {roomPeriodCheck.checkedByName}
                              </div>
                            ) : (
                              <div className="text-[11px] font-semibold text-slate-300 truncate">
                                {sessions[0]?.teacherName}
                              </div>
                            )}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {unassignedClasses.length > 0 && (
                <div className="pt-2 border-t border-slate-800 space-y-2">
                  <div className="text-xs font-bold text-amber-300">
                    أقسام تدرس حاليًا بدون قاعة محددة ({unassignedClasses.length}):
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {unassignedClasses.map((s) => (
                      <button
                        key={s.classId}
                        type="button"
                        onClick={() => {
                          setBrowseMode('classes');
                          onSelectClass(s.classId);
                          setLetterFilter('');
                          setShowMobileDetail(true);
                        }}
                        className="min-h-[38px] px-2.5 rounded-lg bg-amber-500/15 border border-amber-400/35 text-xs font-bold text-amber-200 hover:bg-amber-500/25"
                      >
                        {s.classId} ({s.subject})
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <h2 className="text-base font-extrabold text-white">
                  {isTeacherRestricted
                    ? `أقسامك المبرمجة في ح${periodIndex + 1} (${filteredClasses.length})`
                    : `اختر القسم (${state.classes.length} قسمًا)`}
                </h2>
              </div>

              {!isTeacherRestricted && (
                <div className="grid grid-cols-5 gap-1 p-1 bg-slate-950 border border-slate-800 rounded-xl">
                  {[
                    { id: 'all', label: 'الكل' },
                    { id: '1', label: '1م' },
                    { id: '2', label: '2م' },
                    { id: '3', label: '3م' },
                    { id: '4', label: '4م' },
                  ].map((lvl) => (
                    <button
                      key={lvl.id}
                      type="button"
                      onClick={() => setLevelFilter(lvl.id)}
                      className={`min-h-[38px] rounded-lg text-xs font-extrabold transition-colors ${
                        levelFilter === lvl.id
                          ? 'bg-emerald-500 text-slate-950'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {lvl.label}
                    </button>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-3 gap-2">
                {filteredClasses.map((c) => {
                  const classAbsences = Object.values(record.studentAbsences).filter(
                    (a) => a.classId === c && !a.justified
                  );
                  const classAbsentInPeriod = classAbsences.filter(
                    (a) => !!resolveAbsencePeriods(a, activeDate, state)[periodIndex]
                  ).length;
                  const classAbsentOther = Math.max(0, classAbsences.length - classAbsentInPeriod);
                  const classPeriodCheck = record.periodChecks?.[`${c}::${periodIndex}`];
                  const classChecked = !!record.classChecked[c] || !!classPeriodCheck;
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => {
                        onSelectClass(c);
                        setLetterFilter('');
                        setSearchQuery('');
                        setShowMobileDetail(true);
                        warnIfPeriodAlreadyRecorded(c, periodIndex);
                      }}
                      className={`min-h-[64px] p-2.5 rounded-xl border text-right transition-all flex flex-col justify-between ${
                        c === effectiveClassId
                          ? 'bg-sky-500/20 border-sky-400 text-white'
                          : classPeriodCheck
                            ? 'bg-emerald-950/50 border-2 border-emerald-400/80 text-white'
                            : classChecked
                              ? 'bg-emerald-950/30 border-emerald-500/55 text-white'
                              : classAbsentInPeriod > 0
                                ? 'bg-rose-950/35 border-rose-500/65 text-white'
                                : classAbsentOther > 0
                                  ? 'bg-slate-900 border-amber-500/45 text-white'
                                  : 'bg-slate-900 border-slate-700 text-white hover:border-slate-500'
                      }`}
                    >
                      <div className="flex items-center justify-between w-full gap-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-sm font-extrabold font-mono-num">{c}</span>
                          {classAbsentInPeriod > 0 ? (
                            <span
                              className="text-[10px] font-extrabold text-rose-200 bg-rose-500/20 border border-rose-500/45 px-1.5 py-0.5 rounded-md font-mono-num shrink-0"
                              title={`غيابات الحصة ح${periodIndex + 1}`}
                            >
                              {classAbsentInPeriod} غياب
                            </span>
                          ) : classAbsentOther > 0 ? (
                            <span
                              className="text-[10px] font-bold text-amber-300/90 font-mono-num shrink-0"
                              title="غياب ممتد أو مسجل في حصة أخرى اليوم"
                            >
                              سابق: {classAbsentOther}
                            </span>
                          ) : null}
                        </div>
                        {classChecked && <Check className="w-4 h-4 text-emerald-400 shrink-0" />}
                      </div>
                      {classPeriodCheck ? (
                        <span className="text-[10px] font-bold text-emerald-300 truncate">
                          تم الفحص ح{periodIndex + 1} · {classPeriodCheck.checkedByName}
                        </span>
                      ) : (
                        <span className="text-[11px] font-semibold text-slate-400 font-mono-num">
                          {(studentsByClass.get(c) || []).length} تلميذ
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </section>

        <section
          className={`lg:col-span-7 bg-[#0f172a] border border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-4 ${
            showMobileDetail ? 'block' : 'hidden lg:block'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-800">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setShowMobileDetail(false)}
                className="lg:hidden min-h-[44px] px-3.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs sm:text-sm font-extrabold flex items-center gap-1.5 whitespace-nowrap shadow-md shrink-0 transition-colors"
              >
                <DoorOpen className="w-4 h-4 shrink-0" />
                <span>{browseMode === 'rooms' ? 'القاعات' : 'الأقسام'}</span>
              </button>

              <div className="min-w-0">
                <h3 className="text-base sm:text-lg font-extrabold text-white flex items-center gap-2">
                  {browseMode === 'rooms' ? (
                    <>
                      <DoorOpen className="w-5 h-5 text-sky-400 shrink-0 hidden lg:inline" />
                      <span>
                        {selectedRoom}
                        {effectiveClassId ? ` — ${effectiveClassId}` : ''}
                      </span>
                    </>
                  ) : (
                    <span>قسم {effectiveClassId}</span>
                  )}
                </h3>
                {activeSession ? (
                  <p className="text-xs font-semibold text-slate-400">
                    {activeSession.subject} · {activeSession.teacherName} ·{' '}
                    <span className="font-mono-num text-slate-200">
                      {classStudents.length} تلميذ
                    </span>
                  </p>
                ) : effectiveClassId ? (
                  <p className="text-xs font-semibold text-slate-400">
                    <span className="font-mono-num text-slate-200">
                      {classStudents.length} تلميذ
                    </span>
                  </p>
                ) : (
                  <p className="text-xs font-semibold text-slate-400">
                    لا توجد حصة مبرمجة في {selectedRoom} خلال ح{periodIndex + 1}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {!isTeacherRestricted && (
                <button
                  type="button"
                  onClick={() => {
                    setQuickSearchQuery('');
                    setQuickSearchOpen(true);
                  }}
                  className="min-h-[40px] px-2.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/50 text-amber-200 text-xs font-extrabold flex items-center gap-1 whitespace-nowrap transition-colors"
                  title="بحث سريع عن أي تلميذ من جميع الأقسام"
                >
                  <Search className="w-3.5 h-3.5 shrink-0" />
                  <span>بحث تلميذ</span>
                </button>
              )}

              {effectiveClassId && canManageRoomsAndSchedules && (
                <button
                  type="button"
                  onClick={() => setQuickEditOpen(true)}
                  className="min-h-[40px] px-2.5 rounded-xl bg-slate-800 hover:bg-sky-900/60 border border-slate-700 hover:border-sky-400/60 text-sky-200 text-xs font-bold flex items-center gap-1 whitespace-nowrap transition-colors"
                  title="تعديل قاعة أو مادة أو أستاذ هذه الحصة"
                >
                  <Pencil className="w-3.5 h-3.5 shrink-0" />
                  <span>تعديل الحصة</span>
                </button>
              )}

              {effectiveClassId && currentClassAbsentCount > 0 && !recordingLocked && (
                <button
                  type="button"
                  onClick={() => {
                    onClearClassAbsences(effectiveClassId);
                    onNotify(`تم تصفير غيابات قسم ${effectiveClassId} لهذا اليوم.`, 'info');
                  }}
                  className="min-h-[40px] px-2.5 rounded-xl bg-slate-800 hover:bg-rose-950/70 hover:text-rose-200 border border-slate-700 text-slate-300 text-xs font-bold whitespace-nowrap transition-colors"
                >
                  تصفير
                </button>
              )}
            </div>
          </div>

          {activeSession?.teacherId && (
            <div
              className={`rounded-2xl border p-3 flex flex-wrap items-center justify-between gap-3 transition-colors ${
                isTeacherAbsent
                  ? 'bg-rose-950/40 border-rose-500/60'
                  : 'bg-slate-950/80 border-slate-800'
              }`}
            >
              <div className="min-w-0">
                <div className="text-sm font-extrabold text-white truncate">
                  الأستاذ: {activeSession.teacherName}
                </div>
                <div className="text-xs font-semibold text-slate-400">
                  {activeSession.subject} · الحصة ح{periodIndex + 1}
                </div>
              </div>
              {canManageStaffAbsences ? (
                <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-700 rounded-xl p-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      if (isTeacherAbsent && activeSession.teacherId) {
                        onToggleTeacherInRoom(
                          activeSession.teacherId,
                          activeSession.teacherName,
                          activeSession.subject,
                          periodIndex,
                          false
                        );
                        onNotify(`أ. ${activeSession.teacherName}: حاضر (ح${periodIndex + 1})`, 'info');
                      }
                    }}
                    className={`min-h-[40px] px-4 rounded-lg text-xs font-extrabold transition-colors whitespace-nowrap ${
                      isTeacherAbsent
                        ? 'text-slate-300 hover:text-white hover:bg-slate-800'
                        : 'bg-emerald-500 text-slate-950 shadow-sm'
                    }`}
                  >
                    حاضر
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!isTeacherAbsent && activeSession.teacherId) {
                        onToggleTeacherInRoom(
                          activeSession.teacherId,
                          activeSession.teacherName,
                          activeSession.subject,
                          periodIndex,
                          true
                        );
                        onNotify(
                          `تم تسجيل غياب أ. ${activeSession.teacherName} (ح${periodIndex + 1}) ✓`,
                          'warning'
                        );
                      }
                    }}
                    className={`min-h-[40px] px-4 rounded-lg text-xs font-extrabold transition-colors whitespace-nowrap ${
                      isTeacherAbsent
                        ? 'bg-rose-500 text-white shadow-sm'
                        : 'text-slate-300 hover:text-rose-300 hover:bg-slate-800'
                    }`}
                  >
                    غائب
                  </button>
                </div>
              ) : (
                <div
                  className={`min-h-[38px] px-3 rounded-xl border text-xs font-extrabold flex items-center gap-1.5 shrink-0 ${
                    isTeacherAbsent
                      ? 'bg-rose-500/20 border-rose-500/50 text-rose-200'
                      : 'bg-slate-900 border-slate-700 text-slate-300'
                  }`}
                >
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span>{isTeacherAbsent ? 'غائب (للإدارة فقط)' : 'تسجيل التلاميذ فقط'}</span>
                </div>
              )}
            </div>
          )}

          {browseMode === 'rooms' && activeRoomSessions.length > 1 && (
            <div className="flex flex-wrap items-center gap-2 bg-slate-950 border border-slate-800 rounded-xl p-2">
              <span className="text-xs font-bold text-slate-400 px-1">الأقسام في القاعة:</span>
              {activeRoomSessions.map((s) => (
                <button
                  key={s.classId}
                  type="button"
                  onClick={() => {
                    onSelectClass(s.classId);
                    setLetterFilter('');
                  }}
                  className={`min-h-[38px] px-3 rounded-lg text-xs font-extrabold transition-colors ${
                    s.classId === effectiveClassId
                      ? 'bg-sky-500 text-slate-950'
                      : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                  }`}
                >
                  {s.classId} ({s.subject})
                </button>
              ))}
            </div>
          )}

          {activePeriodCheck && (
            <div
              className={`rounded-2xl border p-3 flex items-start gap-2.5 ${
                !currentUserUid || activePeriodCheck.checkedByUid !== currentUserUid
                  ? 'bg-amber-950/45 border-amber-400/70 text-amber-100'
                  : 'bg-emerald-950/35 border-emerald-500/50 text-emerald-100'
              }`}
            >
              <AlertTriangle
                className={`w-5 h-5 shrink-0 mt-0.5 ${
                  !currentUserUid || activePeriodCheck.checkedByUid !== currentUserUid
                    ? 'text-amber-300'
                    : 'text-emerald-300'
                }`}
              />
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="text-xs sm:text-sm font-extrabold">
                  {!currentUserUid || activePeriodCheck.checkedByUid !== currentUserUid
                    ? `انتباه: تم تسجيل غياب هذا القسم في الحصة ح${periodIndex + 1} مسبقًا!`
                    : `تم تأكيد تسجيل الحصة ح${periodIndex + 1} لهذا القسم ✓`}
                </div>
                <div className="text-[11px] font-semibold text-slate-200 flex flex-wrap items-center gap-1.5">
                  <span>
                    بواسطة: <strong>{activePeriodCheck.checkedByName}</strong>
                  </span>
                  {activePeriodCheck.room && (
                    <>
                      <span>·</span>
                      <span>{activePeriodCheck.room}</span>
                    </>
                  )}
                  <span>·</span>
                  <span className="font-mono-num">
                    {currentClassAbsentCount === 0
                      ? 'لا يوجد غائبون حاليًا'
                      : `${currentClassAbsentCount} غائب مسجّل`}
                  </span>
                </div>
              </div>
            </div>
          )}

          {effectiveClassId ? (
            <>
              {/* Staff View Section 1: ALL Recorded Absentees (Current Period, Earlier Today & Yesterday) ALWAYS at the very top */}
              {yesterdayPinnedList.length > 0 && (
                <div className="bg-rose-950/45 border border-rose-500/70 rounded-2xl p-3 space-y-2.5 shadow-lg">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-sm font-extrabold text-rose-200 flex items-center gap-1.5">
                      <span aria-hidden="true">🚨</span>
                      <span>
                        أولاً: التلاميذ الغائبون المسجّلون الآن والأمس ({totalActivePinnedCount})
                      </span>
                    </h4>
                    {totalActivePinnedCount > 1 && !recordingLocked && (
                      <button
                        type="button"
                        onClick={() => {
                          if (activeCarryOverIds.length > 0) {
                            onJustifyAllCarryOverInClass(activeCarryOverIds);
                          }
                          if (activeEarlierTodayItems.length > 0) {
                            for (const item of activeEarlierTodayItems) {
                              onClearTodayStudentAbsence(item.student, periodIndex);
                            }
                          }
                          onNotify(
                            `تم تبرير غياب ${totalActivePinnedCount} تلميذًا في ${effectiveClassId} ✓`,
                            'success'
                          );
                        }}
                        className="tactile-press min-h-[38px] px-3 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <UserCheck className="w-4 h-4" />
                        <span>تبرير الكل ({totalActivePinnedCount})</span>
                      </button>
                    )}
                  </div>

                  <div className="divide-y divide-white/10 border border-rose-500/40 rounded-xl overflow-hidden">
                    {yesterdayPinnedList.map(
                      ({
                        student,
                        num,
                        originType,
                        isAbsentInCurrentPeriod,
                        streakDays,
                        firstAbsenceDate,
                        earlierPeriodLabels,
                      }) => {
                        const todayEntry = record.studentAbsences[student.id];
                        const isExpanded = !!expandedStudentIds[student.id];
                        const entryPeriods = todayEntry
                          ? resolveAbsencePeriods(todayEntry, activeDate, state)
                          : null;
                        const elapsedDays = firstAbsenceDate
                          ? Math.max(streakDays, diffDaysISO(firstAbsenceDate, activeDate) + 1)
                          : streakDays;
                        return (
                          <div
                            key={student.id}
                            className="px-3 py-2.5 transition-colors bg-rose-600/35"
                          >
                            <div className="flex flex-col gap-2">
                              <div className="flex items-start gap-2.5 min-w-0 w-full">
                                <span className="w-7 h-7 rounded-lg flex items-center justify-center text-xs font-extrabold font-mono-num shrink-0 mt-0.5 bg-rose-500 text-white">
                                  {num}
                                </span>
                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-sm sm:text-[15px] font-extrabold text-white leading-snug break-words">
                                      {student.name}
                                    </span>
                                    <span className="text-[11px] font-bold font-mono-num px-1.5 py-0.5 rounded-md shrink-0 bg-rose-950/75 text-rose-200 border border-rose-400/40">
                                      {originType === 'yesterday'
                                        ? `ممدّد ${elapsedDays}ي${earlierPeriodLabels ? ` · ${earlierPeriodLabels}` : ''}`
                                        : earlierPeriodLabels || `ح${periodIndex + 1}`}
                                    </span>
                                  </div>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center justify-end gap-1.5 w-full pt-0.5">
                                {isAbsentInCurrentPeriod && originType !== 'yesterday' && (
                                  <button
                                    type="button"
                                    disabled={recordingLocked}
                                    onClick={() => {
                                      if (recordingLocked) return;
                                      triggerHaptic(12);
                                      onToggleStudentPeriod(student, periodIndex);
                                    }}
                                    className="tactile-press min-h-[34px] px-2.5 rounded-lg bg-slate-900/90 hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed text-rose-100 border border-rose-400/45 text-[11px] font-extrabold flex items-center gap-1 whitespace-nowrap"
                                  >
                                    <RotateCcw className="w-3 h-3 shrink-0" />
                                    <span>تراجع ح{periodIndex + 1}</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={recordingLocked}
                                  onClick={() => {
                                    if (recordingLocked) return;
                                    if (originType === 'yesterday') {
                                      onJustifyCarryOverAndMarkPresent(student.id);
                                      onNotify(
                                        `حاضر اليوم: تم تبرير غياب ${student.name} ✓`,
                                        'success'
                                      );
                                    } else if (todayEntry) {
                                      onClearTodayStudentAbsence(student, periodIndex);
                                      onNotify(
                                        `حاضر الآن: تم تبرير غياب ${student.name} ✓`,
                                        'success'
                                      );
                                    }
                                  }}
                                  className="tactile-press min-h-[34px] px-3 rounded-lg bg-emerald-400 hover:bg-emerald-300 disabled:opacity-45 disabled:cursor-not-allowed text-slate-950 text-xs font-extrabold flex items-center justify-center gap-1 whitespace-nowrap"
                                >
                                  <UserCheck className="w-3.5 h-3.5 shrink-0" />
                                  <span>مبرّر</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => toggleStudentDetails(student.id)}
                                  title="تفاصيل"
                                  className={`tactile-press min-h-[34px] px-2.5 rounded-lg border text-[11px] font-bold flex items-center gap-1 shrink-0 ${
                                    isExpanded
                                      ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                                      : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
                                  }`}
                                >
                                  <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                                  <span>تفاصيل</span>
                                </button>
                              </div>
                            </div>

                            {todayEntry && isExpanded && entryPeriods && (
                              <div className="mt-2.5 pt-2.5 border-t border-rose-500/20 space-y-2 sm:pr-11">
                                <div className="grid grid-cols-8 gap-1">
                                  {[0, 1, 2, 3, 4, 5, 6, 7].map((pIdx) => {
                                    const pAllowed = !isTeacherRestricted || allowedPeriodSet.has(pIdx);
                                    return (
                                    <button
                                      key={pIdx}
                                      type="button"
                                      disabled={recordingLocked || !pAllowed}
                                      onClick={() => !recordingLocked && pAllowed && onToggleStudentPeriod(student, pIdx)}
                                      className={`h-8 rounded-lg text-[11px] font-extrabold font-mono-num border transition-colors ${
                                        entryPeriods[pIdx]
                                          ? 'bg-rose-500 border-rose-400 text-white'
                                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-600'
                                      } disabled:opacity-40 disabled:cursor-not-allowed`}
                                    >
                                      ح{pIdx + 1}
                                    </button>
                                    );
                                  })}
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <div className="flex items-center gap-1 bg-slate-950 border border-slate-800 rounded-lg p-0.5">
                                    {(
                                      [
                                        { id: 'morning', label: 'صباح' },
                                        { id: 'afternoon', label: 'مساء' },
                                        { id: 'full', label: 'يوم' },
                                      ] as const
                                    ).map((sh) => (
                                      <button
                                        key={sh.id}
                                        type="button"
                                        disabled={recordingLocked || isTeacherRestricted}
                                        onClick={() =>
                                          !recordingLocked &&
                                          !isTeacherRestricted &&
                                          onUpdateAbsenceDetails(student.id, {
                                            shift: sh.id,
                                            hours: getClassScheduledHours(
                                              student.classId,
                                              activeDate,
                                              sh.id,
                                              state
                                            ),
                                          })
                                        }
                                        className={`px-2 py-1 rounded text-[11px] font-bold ${
                                          todayEntry.shift === sh.id
                                            ? 'bg-rose-500 text-white'
                                            : 'text-slate-300 hover:text-white'
                                        } disabled:opacity-40 disabled:cursor-not-allowed`}
                                      >
                                        {sh.label}
                                      </button>
                                    ))}
                                  </div>
                                  <input
                                    type="text"
                                    disabled={recordingLocked}
                                    value={todayEntry.note}
                                    onChange={(e) =>
                                      !recordingLocked &&
                                      onUpdateAbsenceDetails(student.id, { note: e.target.value })
                                    }
                                    placeholder="ملاحظة أو سبب..."
                                    className="flex-1 min-w-[140px] h-8 px-2.5 bg-slate-950 border border-slate-700 disabled:opacity-50 rounded-lg text-xs text-white placeholder:text-slate-500"
                                  />
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      }
                    )}
                  </div>
                </div>
              )}

              <div className="rounded-2xl bg-slate-950/75 border border-slate-800 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-extrabold text-slate-200">
                      غياب اليوم لكل حصة:
                    </span>
                    <span className="font-mono-num text-xs font-extrabold px-2 py-0.5 rounded-lg bg-rose-500/15 border border-rose-400/50 text-rose-200">
                      غائب {periodAbsenceSummary.counts[periodIndex] || 0} / {classStudents.length}
                    </span>
                  </div>
                  {periodIndex > 0 && onCarryOverPreviousPeriod && !recordingLocked && (
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic(16);
                        onCarryOverPreviousPeriod(effectiveClassId, periodIndex);
                      }}
                      className="tactile-press min-h-[34px] px-2.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-[11px] font-extrabold flex items-center gap-1 whitespace-nowrap"
                    >
                      <RefreshCw className="w-3 h-3 shrink-0" />
                      <span>
                        مواصلة (ح{periodIndex} ← ح{periodIndex + 1})
                      </span>
                      {periodAbsenceSummary.carryFromPrevPeriodCount > 0 && (
                        <span className="font-mono-num px-1 rounded bg-slate-950/85 text-amber-300">
                          +{periodAbsenceSummary.carryFromPrevPeriodCount}
                        </span>
                      )}
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-8 gap-1">
                  {PERIODS.map((p) => {
                    const cnt = periodAbsenceSummary.counts[p.index] || 0;
                    const isCur = p.index === periodIndex;
                    return (
                      <div
                        key={p.index}
                        className={`rounded-lg border px-1 py-1 text-center font-mono-num ${
                          isCur
                            ? 'bg-sky-500/20 border-sky-400 text-white'
                            : cnt > 0
                              ? 'bg-rose-950/45 border-rose-500/45 text-rose-200'
                              : 'bg-slate-900 border-slate-800 text-slate-400'
                        }`}
                      >
                        <div className="text-[10px] font-bold">ح{p.index + 1}</div>
                        <div className="text-[11px] font-extrabold">{cnt}</div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-slate-200">
                    ثانيًا: باقي التلاميذ الحاضرون — تسجيل غياب جديد (الحرف الأول أو البحث):
                  </span>
                  <button
                    type="button"
                    onClick={() => setLetterFilter('')}
                    className={`min-h-[36px] px-3 rounded-lg text-xs font-extrabold whitespace-nowrap transition-colors ${
                      letterFilter === ''
                        ? 'bg-emerald-500 text-slate-950'
                        : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                    }`}
                  >
                    عرض البقية ({remainingStudents.length})
                  </button>
                </div>

                <div className="grid grid-cols-7 sm:grid-cols-10 gap-1.5">
                  {ARABIC_LETTERS.map((letter) => {
                    const count = letterCounts[letter] || 0;
                    const isSelected = letterFilter === letter;
                    return (
                      <button
                        key={letter}
                        type="button"
                        disabled={count === 0}
                        onClick={() => setLetterFilter(isSelected ? '' : letter)}
                        className={`min-h-[46px] rounded-xl text-lg font-extrabold flex flex-col items-center justify-center leading-none border transition-all ${
                          isSelected
                            ? 'bg-emerald-500 border-emerald-300 text-slate-950 scale-[1.03] shadow-md'
                            : count > 0
                              ? 'bg-slate-800 border-slate-700 text-white hover:bg-slate-700 hover:border-sky-400 active:scale-95'
                              : 'bg-slate-900/40 border-slate-800/60 text-slate-600 opacity-30 cursor-not-allowed'
                        }`}
                      >
                        <span>{letter}</span>
                        {count > 0 && (
                          <span
                            className={`text-[10px] font-mono-num mt-0.5 ${
                              isSelected ? 'text-slate-900 font-extrabold' : 'text-sky-300'
                            }`}
                          >
                            {count}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="أو اكتب جزءًا من الاسم أو رقم التلميذ..."
                  className="w-full min-h-[44px] pr-10 pl-3 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              {filteredRemaining.length === 0 ? (
                <div className="py-8 text-center text-sm text-slate-400 font-semibold">
                  {remainingStudents.length === 0
                    ? 'جميع تلاميذ هذا القسم مشمولون ضمن قائمة الأمس أعلاه.'
                    : 'لا يوجد تلميذ مطابق للحرف أو البحث المحدد.'}
                </div>
              ) : (
                <div className="divide-y divide-slate-800 border border-slate-800 rounded-2xl overflow-hidden">
                  {filteredRemaining.map(({ student, num }) => {
                    const entry = record.studentAbsences[student.id];
                    const isAbsent = !!(entry && !entry.justified);
                    const isJustified = !!(entry && entry.justified);
                    const entryPeriods =
                      isAbsent && entry ? resolveAbsencePeriods(entry, activeDate, state) : null;
                    const isAbsentInCurrentPeriod = !!(entryPeriods && entryPeriods[periodIndex]);
                    const isActiveForMode =
                      captureMode === 'period' ? isAbsentInCurrentPeriod : isAbsent;
                    const streak = isAbsent
                      ? getAbsenceChainInfo(state.dailyRecords, activeDate, student.id)
                          .consecutiveSchoolDays
                      : 0;

                    const handlePrimaryToggle = () => {
                      if (recordingLocked) {
                        onNotify('صلاحية تسجيل وتعديل الغيابات مقيدة للمشاهدة فقط 🔒', 'warning');
                        return;
                      }
                      triggerHaptic(14);
                      if (captureMode === 'period') {
                        onToggleStudentPeriod(student, periodIndex);
                        if (!isAbsentInCurrentPeriod) {
                          onNotify(
                            `تم تسجيل غياب ${student.name} (ح${periodIndex + 1}) ✓`,
                            'success'
                          );
                        }
                      } else {
                        onToggleStudentAbsence(student, 'full', fullDayHours);
                        if (!isAbsent) {
                          onNotify(`تم تسجيل ${student.name} غائبًا (يوم كامل) ✓`, 'success');
                        }
                      }
                    };

                    return (
                      <div
                        key={student.id}
                        className={`p-2.5 sm:px-3.5 transition-colors ${
                          isAbsent ? 'bg-rose-950/45' : 'bg-slate-900/70 hover:bg-slate-800/80'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            disabled={recordingLocked}
                            onClick={handlePrimaryToggle}
                            className="flex-1 min-h-[48px] flex items-center gap-3 text-right disabled:cursor-not-allowed"
                          >
                            <span
                              className={`w-10 h-10 rounded-xl flex items-center justify-center text-xs font-extrabold font-mono-num shrink-0 ${
                                isAbsent ? 'bg-rose-500 text-white' : 'bg-slate-800 text-slate-300'
                              }`}
                            >
                              {num}
                            </span>
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="text-sm sm:text-base font-extrabold text-white leading-snug break-words">
                                {student.name}
                              </div>
                              <div className="text-xs font-semibold text-slate-400 flex flex-wrap items-center gap-1.5">
                                <span>{student.residence === 'ن' ? 'نصف داخلي' : 'خارجي'}</span>
                                {isJustified && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="text-emerald-400 font-bold">مبرّر</span>
                                  </>
                                )}
                                {isAbsent && entry && entryPeriods ? (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="text-rose-300 font-bold font-mono-num">
                                      {formatPeriodsArabicShort(entryPeriods)} · {entry.hours} س
                                      {streak > 1 ? ` · اليوم ${streak}` : ''}
                                    </span>
                                    {entry.note && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span className="text-amber-200">{entry.note}</span>
                                      </>
                                    )}
                                  </>
                                ) : null}
                              </div>
                            </div>
                          </button>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {isAbsent && entry && (
                              <button
                                type="button"
                                onClick={() => toggleStudentDetails(student.id)}
                                className={`min-h-[44px] px-2.5 rounded-xl border text-xs font-bold flex items-center gap-1 shrink-0 transition-colors ${
                                  expandedStudentIds[student.id]
                                    ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                                    : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
                                }`}
                                title="تعديل الحصص أو سبب الغياب"
                              >
                                <SlidersHorizontal className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">تفاصيل</span>
                              </button>
                            )}

                            <button
                              type="button"
                              disabled={recordingLocked}
                              onClick={handlePrimaryToggle}
                              className={`min-h-[44px] min-w-[78px] sm:min-w-[88px] px-2.5 sm:px-3 rounded-xl text-xs font-extrabold font-mono-num flex items-center justify-center gap-1.5 shrink-0 transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                                isActiveForMode
                                  ? 'bg-rose-500 hover:bg-rose-600 text-white'
                                  : isAbsent
                                    ? 'bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-400/50'
                                    : 'bg-slate-800 hover:bg-emerald-500 hover:text-slate-950 text-white border border-slate-700'
                              }`}
                            >
                              {isActiveForMode ? (
                                <>
                                  <RotateCcw className="w-3.5 h-3.5" />
                                  <span>تراجع</span>
                                </>
                              ) : captureMode === 'period' ? (
                                <>
                                  <UserX className="w-3.5 h-3.5" />
                                  <span>غائب ح{periodIndex + 1}</span>
                                </>
                              ) : (
                                <>
                                  <UserX className="w-3.5 h-3.5" />
                                  <span>غائب</span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>

                        {isAbsent && entry && entryPeriods && expandedStudentIds[student.id] && (
                          <div className="mt-2 pt-2 border-t border-rose-500/25 space-y-2 sm:pr-12">
                            <div className="grid grid-cols-8 gap-1">
                              {[0, 1, 2, 3, 4, 5, 6, 7].map((pIdx) => {
                                const pAllowed = !isTeacherRestricted || allowedPeriodSet.has(pIdx);
                                return (
                                <button
                                  key={pIdx}
                                  type="button"
                                  disabled={recordingLocked || !pAllowed}
                                  onClick={() => !recordingLocked && pAllowed && onToggleStudentPeriod(student, pIdx)}
                                  className={`h-8 rounded-lg text-[11px] font-extrabold font-mono-num border transition-colors ${
                                    entryPeriods[pIdx]
                                      ? 'bg-rose-500 border-rose-400 text-white'
                                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-600'
                                  } disabled:opacity-40 disabled:cursor-not-allowed`}
                                >
                                  ح{pIdx + 1}
                                </button>
                                );
                              })}
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              <div className="flex items-center gap-1 bg-slate-950 border border-slate-800 rounded-lg p-0.5">
                                {(
                                  [
                                    { id: 'morning', label: 'صباح' },
                                    { id: 'afternoon', label: 'مساء' },
                                    { id: 'full', label: 'يوم' },
                                  ] as const
                                ).map((sh) => (
                                  <button
                                    key={sh.id}
                                    type="button"
                                    disabled={recordingLocked || isTeacherRestricted}
                                    onClick={() =>
                                      !recordingLocked &&
                                      !isTeacherRestricted &&
                                      onUpdateAbsenceDetails(student.id, {
                                        shift: sh.id,
                                        hours: getClassScheduledHours(
                                          student.classId,
                                          activeDate,
                                          sh.id,
                                          state
                                        ),
                                      })
                                    }
                                    className={`px-2 py-1 rounded text-[11px] font-bold ${
                                      entry.shift === sh.id
                                        ? 'bg-rose-500 text-white'
                                        : 'text-slate-300 hover:text-white'
                                    } disabled:opacity-40 disabled:cursor-not-allowed`}
                                  >
                                    {sh.label}
                                  </button>
                                ))}
                              </div>

                              <div className="flex flex-wrap items-center gap-1">
                                {['مرض', 'تأخر', 'استدعاء', 'مبرّر'].map((preset) => (
                                  <button
                                    key={preset}
                                    type="button"
                                    disabled={recordingLocked}
                                    onClick={() =>
                                      !recordingLocked &&
                                      onUpdateAbsenceDetails(student.id, {
                                        note: entry.note === preset ? '' : preset,
                                      })
                                    }
                                    className={`px-2 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                                      entry.note === preset
                                        ? 'bg-amber-500 border-amber-400 text-slate-950'
                                        : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
                                    } disabled:opacity-45 disabled:cursor-not-allowed`}
                                  >
                                    {preset}
                                  </button>
                                ))}
                              </div>

                              <input
                                type="text"
                                disabled={recordingLocked}
                                value={entry.note}
                                onChange={(e) =>
                                  !recordingLocked &&
                                  onUpdateAbsenceDetails(student.id, { note: e.target.value })
                                }
                                placeholder="أو ملاحظة..."
                                className="flex-1 min-w-[120px] h-8 px-2.5 bg-slate-950 border border-slate-700 disabled:opacity-50 rounded-lg text-xs text-white placeholder:text-slate-500"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="sticky bottom-[60px] md:bottom-3 z-30 bg-[#0b1324]/95 backdrop-blur-md border border-slate-700/90 rounded-2xl p-2.5 shadow-2xl space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-slate-300 px-1">
                  {browseMode === 'rooms' ? (
                    nextOccupiedRoom ? (
                      <span>
                        القاعة الموالية:{' '}
                        <span className="text-sky-300 font-extrabold">{nextOccupiedRoom}</span>
                        {(roomMap[nextOccupiedRoom] || [])[0]?.classId && (
                          <span className="text-slate-400">
                            {' '}
                            (قسم {(roomMap[nextOccupiedRoom] || [])[0].classId})
                          </span>
                        )}
                      </span>
                    ) : (
                      <span className="text-emerald-300">آخر قاعة مشغولة في هذه الحصة</span>
                    )
                  ) : nextUncheckedClass ? (
                    <span>
                      القسم الموالي:{' '}
                      <span className="text-sky-300 font-extrabold">{nextUncheckedClass}</span>
                    </span>
                  ) : (
                    <span className="text-emerald-300">آخر قسم في القائمة</span>
                  )}
                  <span className="font-mono-num text-slate-400">
                    {currentClassAbsentCount > 0
                      ? `${currentClassAbsentCount} غائب`
                      : 'الكل حاضر'}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {browseMode === 'rooms' && prevOccupiedRoom && (
                    <button
                      type="button"
                      onClick={() => openRoom(prevOccupiedRoom)}
                      className="min-h-[46px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1 shrink-0 transition-colors"
                      title={`الرجوع إلى ${prevOccupiedRoom}`}
                    >
                      <ChevronRight className="w-4 h-4" />
                      <span className="hidden sm:inline">{prevOccupiedRoom}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={recordingLocked}
                    onClick={handleConfirmAndNext}
                    className="flex-1 min-h-[46px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-45 disabled:cursor-not-allowed active:scale-[0.99] text-slate-950 text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 transition-all"
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>
                      {recordingLocked
                        ? !canRecordStudentAbsences
                          ? 'مقيد للمشاهدة فقط 🔒'
                          : 'مقفل خارج الدوام 🔒'
                        : isTeacherRestricted
                          ? `تم · تأكيد تفقد الحصة (ح${periodIndex + 1}) ✓`
                          : browseMode === 'rooms'
                            ? nextOccupiedRoom
                              ? `تم · الانتقال إلى ${nextOccupiedRoom}`
                              : 'تم · إنهاء جولة القاعات ✓'
                            : nextUncheckedClass
                              ? `تم · الانتقال إلى ${nextUncheckedClass}`
                              : 'تم · إنهاء جميع الأقسام ✓'}
                    </span>
                    {!recordingLocked &&
                      !isTeacherRestricted &&
                      ((browseMode === 'rooms' && nextOccupiedRoom) ||
                        (browseMode === 'classes' && nextUncheckedClass)) && (
                        <ChevronLeft className="w-4 h-4 shrink-0" />
                      )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowMobileDetail(false)}
                    className="lg:hidden min-h-[46px] px-3.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-extrabold flex items-center gap-1 shrink-0 shadow-md transition-colors"
                  >
                    <DoorOpen className="w-4 h-4 shrink-0" />
                    <span>{isTeacherRestricted ? 'قاعاتي' : browseMode === 'rooms' ? 'القاعات' : 'الأقسام'}</span>
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="py-12 text-center space-y-3 bg-slate-950/60 border border-slate-800 rounded-2xl">
              <p className="text-base font-extrabold text-slate-200">
                {selectedRoom
                  ? `${selectedRoom} فارغة خلال الحصة ${periodIndex + 1}`
                  : `لا توجد حصة مبرمجة في الحصة ${periodIndex + 1}`}
              </p>
              <p className="text-xs font-semibold text-slate-400">
                {isTeacherRestricted
                  ? 'يمكنك التنقل بين الحصص المبرمجة لك في الجدول أعلاه.'
                  : 'انتقل مباشرة إلى القاعة التالية المشغولة في مسارك، أو عدّل جدول أي قسم إذا كان هناك خطأ.'}
              </p>
              {!isTeacherRestricted && (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={handleConfirmAndNext}
                    className="min-h-[44px] px-5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1.5"
                  >
                    <span>
                      {nextOccupiedRoom
                        ? `الانتقال إلى ${nextOccupiedRoom}`
                        : 'الانتقال للقاعة التالية'}
                    </span>
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  {canManageRoomsAndSchedules && (
                    <button
                      type="button"
                      onClick={() => onOpenSmartSchedule('class_grid')}
                      className="min-h-[44px] px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>تعديل جدول قسم</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {quickSearchOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
          onClick={() => setQuickSearchOpen(false)}
        >
          <div
            className="w-full sm:max-w-lg max-h-[88dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#0f172a] border border-slate-700 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3.5 border-b border-slate-800 bg-[#0b1120] flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm sm:text-base font-extrabold text-white flex items-center gap-2">
                  <Search className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>بحث سريع لتسجيل تلميذ غائب</span>
                </h3>
                <p className="text-[11px] font-semibold text-slate-400">
                  ابحث بالاسم أو اللقب من أي قسم وسجّل غيابه بضغطة واحدة.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQuickSearchOpen(false)}
                className="min-h-[40px] min-w-[40px] rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3.5 space-y-2.5 border-b border-slate-800">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  autoFocus
                  value={quickSearchQuery}
                  onChange={(e) => setQuickSearchQuery(e.target.value)}
                  placeholder="اكتب اسم أو لقب التلميذ..."
                  className="w-full min-h-[44px] pr-9 pl-3 bg-slate-950 border border-slate-700 rounded-xl text-sm font-semibold text-white placeholder:text-slate-500 focus:border-amber-400 outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-slate-400">عند الضغط يُسجّل على:</span>
                <div className="flex items-center gap-1 bg-slate-950 border border-slate-800 rounded-lg p-0.5">
                  {(
                    [
                      { id: 'current_period', label: `الحصة ح${periodIndex + 1}` },
                      { id: 'full', label: 'يوم كامل' },
                      { id: 'morning', label: 'صباح' },
                      { id: 'afternoon', label: 'مساء' },
                    ] as const
                  ).map((sh) => (
                    <button
                      key={sh.id}
                      type="button"
                      onClick={() => setQuickSearchShift(sh.id)}
                      className={`px-2.5 py-1 rounded text-[11px] font-extrabold font-mono-num transition-colors ${
                        quickSearchShift === sh.id
                          ? 'bg-amber-500 text-slate-950'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {sh.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-800">
              {(() => {
                const qNorm = normalizeArabicText(quickSearchQuery);
                if (qNorm.length < 2) {
                  return (
                    <div className="p-8 text-center text-xs font-semibold text-slate-400">
                      اكتب حرفين على الأقل للبحث في جميع الأقسام ({state.students.length} تلميذ).
                    </div>
                  );
                }
                const matches = state.students
                  .filter((st) => normalizeArabicText(st.name).includes(qNorm))
                  .slice(0, 30);

                if (matches.length === 0) {
                  return (
                    <div className="p-8 text-center text-xs font-semibold text-slate-400">
                      لم يُعثر على تلميذ مطابق للاسم المدخل.
                    </div>
                  );
                }

                return matches.map((st) => {
                  const stEntry = record.studentAbsences[st.id];
                  const isStAbsent = !!(stEntry && !stEntry.justified);
                  const stPeriods =
                    isStAbsent && stEntry
                      ? resolveAbsencePeriods(stEntry, activeDate, state)
                      : null;
                  const isAbsentThisPeriod = !!(stPeriods && stPeriods[periodIndex]);
                  const isQuickActive =
                    quickSearchShift === 'current_period' ? isAbsentThisPeriod : isStAbsent;
                  const computedHours =
                    quickSearchShift === 'current_period'
                      ? 1
                      : getClassScheduledHours(st.classId, activeDate, quickSearchShift, state);
                  return (
                    <div
                      key={st.id}
                      className={`px-4 py-2.5 flex items-center justify-between gap-2.5 ${
                        isStAbsent ? 'bg-rose-950/35' : 'hover:bg-slate-900'
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="text-sm font-extrabold text-white leading-snug break-words">
                          {st.name}
                        </div>
                        <div className="text-[11px] font-semibold text-slate-400 flex flex-wrap items-center gap-1.5">
                          <span className="font-mono-num text-sky-300 font-bold">{st.classId}</span>
                          <span>·</span>
                          <span>{st.residence === 'ن' ? 'نصف داخلي' : 'خارجي'}</span>
                          {isStAbsent && stEntry && stPeriods && (
                            <>
                              <span>·</span>
                              <span className="text-rose-300 font-bold font-mono-num">
                                {formatPeriodsArabicShort(stPeriods)} ({stEntry.hours} س)
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          if (quickSearchShift === 'current_period') {
                            onToggleStudentPeriod(st, periodIndex);
                            if (!isAbsentThisPeriod) {
                              onNotify(
                                `تم تسجيل غياب ${st.name} (${st.classId} · ح${periodIndex + 1}) ✓`,
                                'success'
                              );
                            } else {
                              onNotify(
                                `تم إلغاء ح${periodIndex + 1} عن ${st.name}.`,
                                'info'
                              );
                            }
                          } else {
                            onToggleStudentAbsence(st, quickSearchShift, computedHours);
                            if (!isStAbsent) {
                              onNotify(`تم تسجيل غياب ${st.name} (${st.classId}) ✓`, 'success');
                            } else {
                              onNotify(`تم إلغاء غياب ${st.name} (${st.classId}).`, 'info');
                            }
                          }
                        }}
                        className={`min-h-[40px] px-3 rounded-xl text-xs font-extrabold font-mono-num flex items-center gap-1.5 shrink-0 transition-colors ${
                          isQuickActive
                            ? 'bg-rose-500 hover:bg-rose-600 text-white'
                            : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                        }`}
                      >
                        {isQuickActive ? (
                          <>
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>
                              {quickSearchShift === 'current_period'
                                ? `تراجع ح${periodIndex + 1}`
                                : 'تراجع'}
                            </span>
                          </>
                        ) : (
                          <>
                            <UserX className="w-3.5 h-3.5" />
                            <span>
                              {quickSearchShift === 'current_period'
                                ? `غائب ح${periodIndex + 1}`
                                : 'تسجيل غائب'}
                            </span>
                          </>
                        )}
                      </button>
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        </div>
      )}

      {quickEditOpen && effectiveClassId && (
        <QuickSlotEditModal
          isOpen={true}
          onClose={() => setQuickEditOpen(false)}
          state={state}
          classId={effectiveClassId}
          dayIndex={activeDayIndex}
          periodIndex={periodIndex}
          onSaveSlot={(input) => {
            onSaveQuickSlot(input);
            setQuickEditOpen(false);
          }}
          onOpenTeacherSwap={() => onOpenSmartSchedule('teachers', effectiveClassId)}
        />
      )}
    </div>
  );
};
