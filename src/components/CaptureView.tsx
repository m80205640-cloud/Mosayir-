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
  resolveTeachers,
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
  registerBackHandler?: (fn: (() => boolean) | null) => void;
  onEnsureBackGuard?: (layerKey?: string) => void;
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
  registerBackHandler,
  onEnsureBackGuard,
  onTeacherClassOverrideChange,
  onSelectClass,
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

  // Register hardware/browser back handler for CaptureView overlays and mobile room view
  useEffect(() => {
    if (!registerBackHandler) return;
    registerBackHandler(() => {
      if (quickSearchOpen) {
        setQuickSearchOpen(false);
        return true;
      }
      if (quickEditOpen) {
        setQuickEditOpen(false);
        return true;
      }
      if (showMobileDetail) {
        setShowMobileDetail(false);
        return true;
      }
      return false;
    });
    return () => registerBackHandler(null);
  }, [registerBackHandler, quickSearchOpen, quickEditOpen, showMobileDetail]);

  useEffect(() => {
    if (quickSearchOpen) {
      onEnsureBackGuard?.('capture:search');
    } else if (quickEditOpen) {
      onEnsureBackGuard?.('capture:edit');
    } else if (showMobileDetail) {
      onEnsureBackGuard?.('capture:detail');
    }
  }, [quickSearchOpen, quickEditOpen, showMobileDetail, onEnsureBackGuard]);

  // Auto-open the live expected room immediately when teacher opens app (or owner enters preview)
  useEffect(() => {
    if (!teacherDuty) {
      lastTeacherInitKeyRef.current = '';
      autoAdvancedPeriodsRef.current.clear();
      onTeacherClassOverrideChange?.(null);
      return;
    }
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
    onEnsureBackGuard?.('capture:detail');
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
              <div className="teacher-room-enter rounded-2xl border bg-rose-50 dark:bg-gradient-to-l dark:from-rose-950/90 dark:via-[#251020] dark:to-amber-950/80 border-rose-300 dark:border-rose-400/60 px-3.5 py-2.5 shadow-sm flex items-center gap-2.5">
                <DoorOpen className="w-5 h-5 text-rose-600 dark:text-rose-300 shrink-0" />
                <p className="text-xs font-bold text-rose-950 dark:text-white leading-snug flex-1">
                  يُرجى إخراج التلاميذ غير المبرّرين ({totalActivePinnedCount}) لمكتب مستشار التربية ولا يُقبل إلا من يحمل «ورقة الدخول».
                </p>
              </div>
            )}

            {/* Today's Absence Summary per Period + Counter + Carry-Over Button */}
            <section className="teacher-stagger-1 rounded-2xl bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-3.5 space-y-3 shadow-sm dark:shadow-lg">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                    غياب اليوم لكل حصة
                  </h3>
                  <span
                    className={`tabular-nums text-xs font-extrabold px-2.5 py-0.5 rounded-lg border ${
                      currentPeriodAbsentCount > 0
                        ? 'bg-rose-50 border-rose-300 text-rose-700 dark:bg-rose-500/20 dark:border-rose-400/60 dark:text-rose-200'
                        : 'bg-emerald-50 border-emerald-300 text-emerald-700 dark:bg-emerald-500/15 dark:border-emerald-500/40 dark:text-emerald-300'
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
                      className={`rounded-xl border px-1 py-1.5 text-center tabular-nums ${
                        isCur
                          ? 'bg-blue-600 border-blue-700 text-white dark:bg-sky-500/20 dark:border-sky-400 dark:text-white ring-1 ring-blue-500/30 dark:ring-sky-400/50'
                          : cnt > 0
                            ? 'bg-rose-50 border-rose-300 text-rose-700 dark:bg-rose-950/45 dark:border-rose-500/45 dark:text-rose-200'
                            : 'bg-slate-50 border-slate-200 text-slate-500 dark:bg-slate-950/75 dark:border-slate-800 dark:text-slate-400'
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
              <section className="teacher-stagger-2 rounded-2xl bg-white dark:bg-gradient-to-br dark:from-indigo-950/95 dark:via-[#131c4e]/95 dark:to-slate-950 border-[1.5px] border-rose-300 dark:border-rose-400/75 p-3.5 sm:p-4 space-y-2.5 shadow-sm dark:shadow-[0_0_24px_-6px_rgba(244,63,94,0.35)]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm sm:text-base font-extrabold text-rose-700 dark:text-white flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-600 dark:bg-rose-500 shadow-[0_0_8px_#e11d48] shrink-0" />
                    <span>
                      غائبو الأمس والآن ({totalActivePinnedCount})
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
                      className="tactile-press min-h-[38px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white dark:bg-emerald-400 dark:hover:bg-emerald-300 dark:text-slate-950 text-xs font-extrabold flex items-center gap-1 whitespace-nowrap shrink-0 shadow-sm"
                    >
                      <span>تبرير الكل ({totalActivePinnedCount})</span>
                    </button>
                  )}
                </div>

                <div className="space-y-2">
                  {yesterdayPinnedList.map(
                    ({
                      student,
                      num,
                      originType,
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
                          className="rounded-xl sm:rounded-2xl bg-slate-50 dark:bg-[#0b1338]/90 border border-slate-200 dark:border-white/10 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 transition-colors duration-200"
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <span className="w-8 h-8 rounded-xl flex items-center justify-center text-xs font-extrabold font-mono-num shrink-0 bg-rose-600 dark:bg-rose-500 text-white shadow-xs">
                              {num}
                            </span>

                            <div className="min-w-0 flex-1">
                              <div className="text-sm sm:text-[15px] font-extrabold text-slate-900 dark:text-white leading-snug break-words">
                                {student.name}
                              </div>
                              <div className="text-[11px] font-bold tabular-nums text-rose-600 dark:text-rose-200/85">
                                {originType === 'yesterday'
                                  ? `ممدّد ${elapsedDays}ي${earlierPeriodLabels ? ` · ${earlierPeriodLabels}` : ''}`
                                  : earlierPeriodLabels || `ح${periodIndex + 1}`}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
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
                              className="tactile-press min-h-[38px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white dark:bg-emerald-400 dark:hover:bg-emerald-300 disabled:opacity-45 disabled:cursor-not-allowed dark:text-slate-950 text-xs font-extrabold flex items-center justify-center gap-1 whitespace-nowrap shrink-0 shadow-sm"
                            >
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
                          className={`tactile-press min-h-[38px] min-w-[78px] px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1 whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed ${
                            isAbsentThisPeriod
                              ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-sm'
                              : 'bg-slate-800 hover:bg-rose-500 text-white border border-sky-400/35'
                          }`}
                        >
                          {isAbsentThisPeriod ? (
                            <>
                              <UserCheck className="w-3.5 h-3.5 shrink-0" />
                              <span>حاضر ✓</span>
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
      <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-3 shadow-xs dark:shadow-none">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm">
            <span className="font-extrabold text-slate-900 dark:text-white">
              الأقسام المفحوصة:{' '}
              <span className="tabular-nums text-emerald-700 dark:text-emerald-400">
                {checkedClassesCount} / {state.classes.length}
              </span>
            </span>
            <span className="text-slate-300 dark:text-slate-600 hidden sm:inline">·</span>
            <span className="font-semibold text-slate-600 dark:text-slate-300">
              غائبون اليوم:{' '}
              <span className="tabular-nums font-extrabold text-rose-600 dark:text-rose-400">{totalAbsentToday}</span>
            </span>
            {totalCarriedActiveToday > 0 && (
              <>
                <span className="text-slate-300 dark:text-slate-600 hidden sm:inline">·</span>
                <span className="font-semibold text-amber-700 dark:text-amber-300">
                  ممدّدون من الأمس:{' '}
                  <span className="tabular-nums font-extrabold">{totalCarriedActiveToday}</span>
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
                  onEnsureBackGuard?.('capture:search');
                }}
                className="min-h-[38px] px-3 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-800 dark:bg-amber-500/15 dark:hover:bg-amber-500/25 dark:border-amber-400/50 dark:text-amber-200 text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap transition-colors"
                title="بحث شامل عن قاعة أو تلميذ أو أستاذ"
              >
                <Search className="w-4 h-4 shrink-0" />
                <span>بحث شامل</span>
              </button>
            )}

            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl">
              <button
                type="button"
                onClick={() => {
                  setBrowseMode('rooms');
                  setLetterFilter('');
                }}
                className={`min-h-[38px] px-3 rounded-lg text-xs font-extrabold whitespace-nowrap transition-colors ${
                  browseMode === 'rooms'
                    ? 'bg-blue-600 text-white shadow-xs dark:bg-emerald-500 dark:text-slate-950'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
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
                    ? 'bg-blue-600 text-white shadow-xs dark:bg-emerald-500 dark:text-slate-950'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                الأقسام ({isTeacherRestricted ? filteredClasses.length : state.classes.length})
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-2 pt-2.5 border-t border-slate-200 dark:border-slate-800/80">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs sm:text-sm font-bold text-slate-600 dark:text-slate-300">
                {browseMode === 'rooms'
                  ? 'الحصة الحالية لمعرفة القسم وتسجيل الغياب'
                  : 'الحصة المسجّل عليها الغياب الآن'}{' '}
                ({currentPeriodInfo?.shift} ·{' '}
                <span className="tabular-nums font-extrabold text-slate-900 dark:text-slate-100">{currentPeriodInfo?.start}</span>):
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
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-700 dark:bg-emerald-950/60 dark:border-emerald-500/40 dark:text-emerald-300'
                      : 'bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100 dark:bg-amber-950/50 dark:border-amber-500/40 dark:text-amber-300 dark:hover:bg-amber-900/60'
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
                    className={`relative min-h-[42px] px-1 rounded-xl sm:rounded-full text-xs sm:text-sm font-extrabold tabular-nums border flex items-center justify-center gap-1 transition-colors ${
                      periodIndex === p.index
                        ? 'bg-blue-600 border-blue-700 text-white shadow-xs dark:bg-sky-500 dark:border-sky-400 dark:text-slate-950'
                        : isLive
                          ? 'bg-emerald-50 border-emerald-500 text-emerald-700 hover:border-emerald-600 dark:bg-slate-900 dark:border-emerald-500/60 dark:text-emerald-300 dark:hover:border-emerald-400'
                          : 'bg-white border-slate-300 text-slate-700 hover:border-blue-400 dark:bg-slate-900 dark:border-slate-800 dark:text-slate-200 dark:hover:border-slate-600'
                    }`}
                  >
                    <span>ح{p.index + 1}</span>
                    {isLive && (
                      <span
                        className="absolute top-1 right-1 w-2 h-2 rounded-full bg-rose-500 shadow-[0_0_6px_#f43f5e]"
                        aria-label="الحصة الحالية حسب التوقيت"
                      />
                    )}
                  </button>
                );
              })}
            </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <section
          className={`lg:col-span-5 bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 rounded-2xl p-3 sm:p-4 space-y-3 shadow-xs dark:shadow-none ${
            showMobileDetail ? 'hidden lg:block' : 'block'
          }`}
        >
          {browseMode === 'rooms' ? (
            <>
              <div className="flex items-center justify-between">
                <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                  مسار القاعات والمخابر ({visibleRooms.length})
                </h2>
                <span className="text-xs font-extrabold text-blue-700 dark:text-slate-400 tabular-nums">
                  ح{periodIndex + 1}
                </span>
              </div>

              {visibleRooms.length === 0 ? (
                <div className="py-10 text-center text-xs font-bold text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-xl px-3">
                  لا توجد قاعة مبرمجة لك في الحصة ح{periodIndex + 1}.
                </div>
              ) : (
                <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-3 gap-1.5 sm:gap-2 pt-1">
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
                    const isCheckedInThisPeriod =
                      sessions.length > 0 && roomPeriodChecks.length === sessions.length;
                    const isDayChecked =
                      sessions.length > 0 &&
                      sessions.every(
                        (s) =>
                          !!record.classChecked[s.classId] ||
                          !!record.periodChecks?.[`${s.classId}::${periodIndex}`]
                      );
                    const hasAbsenceHighlight = roomAbsentInPeriod > 0;
                    const isCheckedVisual = !hasAbsenceHighlight && (isCheckedInThisPeriod || isDayChecked);
                    const badgeAbsCount = roomAbsentInPeriod > 0 ? roomAbsentInPeriod : roomAbsentOther;
                    const subjVisual = sessions[0]?.subject
                      ? getSubjectVisualMeta(sessions[0].subject)
                      : null;

                    return (
                      <button
                        key={room}
                        type="button"
                        onClick={() => openRoom(room)}
                        className={`relative min-h-[96px] sm:min-h-[104px] px-1.5 py-2 sm:p-2.5 rounded-2xl border text-right transition-all flex flex-col justify-between ${
                          hasAbsenceHighlight
                            ? isActive
                              ? 'bg-rose-100/90 border-2 border-rose-600 text-slate-900 shadow-sm dark:bg-rose-950/50 dark:border-rose-400 dark:text-white'
                              : 'bg-[#fff1f2] border-2 border-[#e11d48] text-slate-900 hover:border-rose-700 dark:bg-rose-950/35 dark:border-rose-500 dark:text-white dark:hover:border-rose-400'
                            : isCheckedVisual
                              ? isActive
                                ? 'bg-emerald-100/80 border-2 border-emerald-600 text-slate-900 shadow-sm dark:bg-emerald-950/45 dark:border-emerald-300 dark:text-white'
                                : 'bg-[#f0fdf4] border-2 border-[#16a34a] text-slate-900 hover:border-emerald-700 dark:bg-emerald-950/30 dark:border-emerald-400 dark:text-white dark:hover:border-emerald-300'
                              : isActive
                                ? 'bg-blue-50 border-2 border-blue-600 text-slate-900 shadow-sm dark:bg-sky-950/50 dark:border-sky-400 dark:text-white'
                                : isEmpty
                                  ? 'bg-slate-50 border-slate-200 text-slate-400 hover:border-slate-300 dark:bg-[#0d1016] dark:border-slate-800/80 dark:text-slate-500 dark:hover:border-slate-700'
                                  : roomAbsentOther > 0
                                    ? 'bg-amber-50/75 border-amber-400 text-slate-900 hover:border-amber-500 dark:bg-[#161920] dark:border-amber-500/50 dark:text-white dark:hover:border-amber-400'
                                    : 'bg-white border-slate-200 text-slate-900 shadow-[0_2px_8px_rgba(15,23,42,0.05)] hover:border-blue-400 dark:bg-[#161920] dark:border-slate-800 dark:text-white dark:shadow-none dark:hover:border-slate-600'
                        }`}
                      >
                        {badgeAbsCount > 0 && (hasAbsenceHighlight || !isCheckedVisual) ? (
                          <span
                            className="absolute -top-1.5 -left-1.5 z-10 w-5 h-5 sm:w-6 sm:h-6 rounded-full bg-rose-600 dark:bg-rose-500 text-white tabular-nums text-[11px] font-extrabold flex items-center justify-center shadow-md"
                            title={`غيابات الحصة: ${badgeAbsCount}`}
                          >
                            {badgeAbsCount}
                          </span>
                        ) : isCheckedVisual ? (
                          <span
                            className="absolute -top-1.5 -left-1.5 z-10 w-5 h-5 sm:w-6 sm:h-6 rounded-full bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 flex items-center justify-center shadow-md"
                            aria-label="تم فحص القاعة"
                          >
                            <Check className="w-3.5 h-3.5 stroke-[3]" />
                          </span>
                        ) : null}

                        <div className="flex items-center justify-between gap-1 w-full">
                          <span className="text-[11px] sm:text-xs font-extrabold text-slate-800 dark:text-slate-200 whitespace-nowrap truncate leading-tight">
                            {room}
                          </span>
                          <span
                            className="w-5 h-5 sm:w-6 sm:h-6 rounded-md sm:rounded-lg flex items-center justify-center text-[11px] sm:text-xs shrink-0 border"
                            style={
                              subjVisual
                                ? {
                                    backgroundColor: `${subjVisual.hex}1a`,
                                    borderColor: `${subjVisual.hex}55`,
                                  }
                                : undefined
                            }
                            title={sessions[0]?.subject || room}
                            aria-hidden="true"
                          >
                            {subjVisual ? (
                              subjVisual.emoji
                            ) : (
                              <DoorOpen className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-blue-600 dark:text-sky-400" />
                            )}
                          </span>
                        </div>

                        {isEmpty ? (
                          <span className="text-xs font-bold text-slate-400 dark:text-slate-500 text-center w-full py-2">
                            فارغة
                          </span>
                        ) : (
                          <>
                            <div className="text-[17px] sm:text-xl font-extrabold tabular-nums text-slate-950 dark:text-white text-center tracking-normal leading-none py-1 truncate w-full">
                              {sessions.map((s) => s.classId).join(' + ')}
                            </div>
                            <div className="text-[10.5px] sm:text-[11px] font-bold text-slate-500 dark:text-slate-400 truncate w-full text-center leading-tight">
                              {sessions[0]?.teacherName}
                            </div>
                          </>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {unassignedClasses.length > 0 && (
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="text-xs font-bold text-amber-700 dark:text-amber-300">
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
                        className="min-h-[38px] px-2.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-800 hover:bg-amber-100 dark:bg-amber-500/15 dark:border-amber-400/35 text-xs font-bold dark:text-amber-200 dark:hover:bg-amber-500/25"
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
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  {isTeacherRestricted
                    ? `أقسامك المبرمجة في ح${periodIndex + 1} (${filteredClasses.length})`
                    : `اختر القسم (${state.classes.length} قسمًا)`}
                </h2>
              </div>

              {!isTeacherRestricted && (
                <div className="grid grid-cols-5 gap-1 p-1 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl">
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
                          ? 'bg-blue-600 text-white shadow-xs dark:bg-emerald-500 dark:text-slate-950'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                      }`}
                    >
                      {lvl.label}
                    </button>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-3 gap-2 pt-1">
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
                  const hasAbsenceHighlight = classAbsentInPeriod > 0;
                  const isCheckedVisual = !hasAbsenceHighlight && classChecked;
                  const badgeAbsCount = classAbsentInPeriod > 0 ? classAbsentInPeriod : classAbsentOther;
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => {
                        onSelectClass(c);
                        setLetterFilter('');
                        setSearchQuery('');
                        setShowMobileDetail(true);
                        onEnsureBackGuard?.('capture:detail');
                        warnIfPeriodAlreadyRecorded(c, periodIndex);
                      }}
                      className={`relative min-h-[72px] p-2.5 rounded-2xl border text-right transition-all flex flex-col justify-between ${
                        hasAbsenceHighlight
                          ? c === effectiveClassId
                            ? 'bg-rose-100/90 border-2 border-rose-600 text-slate-900 dark:bg-rose-950/50 dark:border-rose-400 dark:text-white'
                            : 'bg-[#fff1f2] border-2 border-[#e11d48] text-slate-900 hover:border-rose-700 dark:bg-rose-950/35 dark:border-rose-500 dark:text-white dark:hover:border-rose-400'
                          : isCheckedVisual
                            ? c === effectiveClassId
                              ? 'bg-emerald-100/80 border-2 border-emerald-600 text-slate-900 dark:bg-emerald-950/45 dark:border-emerald-300 dark:text-white'
                              : 'bg-[#f0fdf4] border-2 border-[#16a34a] text-slate-900 hover:border-emerald-700 dark:bg-emerald-950/30 dark:border-emerald-400 dark:text-white dark:hover:border-emerald-300'
                            : c === effectiveClassId
                              ? 'bg-blue-50 border-2 border-blue-600 text-slate-900 dark:bg-sky-500/20 dark:border-sky-400 dark:text-white'
                              : classAbsentOther > 0
                                ? 'bg-amber-50/75 border-amber-400 text-slate-900 dark:bg-[#161920] dark:border-amber-500/50 dark:text-white'
                                : 'bg-white border-slate-200 text-slate-900 shadow-[0_2px_8px_rgba(15,23,42,0.05)] hover:border-blue-400 dark:bg-[#161920] dark:border-slate-800 dark:text-white dark:shadow-none dark:hover:border-slate-600'
                      }`}
                    >
                      {badgeAbsCount > 0 && (hasAbsenceHighlight || !isCheckedVisual) ? (
                        <span
                          className="absolute -top-2 -left-2 z-10 w-6 h-6 rounded-full bg-rose-600 dark:bg-rose-500 text-white tabular-nums text-[11px] font-extrabold flex items-center justify-center shadow-md"
                          title={`غيابات الحصة: ${badgeAbsCount}`}
                        >
                          {badgeAbsCount}
                        </span>
                      ) : isCheckedVisual ? (
                        <span
                          className="absolute -top-2 -left-2 z-10 w-6 h-6 rounded-full bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 flex items-center justify-center shadow-md"
                          aria-label="تم الفحص"
                        >
                          <Check className="w-3.5 h-3.5 stroke-[3]" />
                        </span>
                      ) : null}

                      <span className="text-base font-extrabold tabular-nums text-slate-950 dark:text-white leading-none">
                        {c}
                      </span>
                      <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                        {(studentsByClass.get(c) || []).length} تلميذ
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </section>

        <section
          className={`lg:col-span-7 bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4 shadow-sm dark:shadow-none space-y-4 ${
            showMobileDetail ? 'block' : 'hidden lg:block'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setShowMobileDetail(false)}
                className="lg:hidden min-h-[44px] px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white dark:bg-sky-500 dark:hover:bg-sky-400 dark:text-slate-950 text-xs sm:text-sm font-extrabold flex items-center gap-1.5 whitespace-nowrap shadow-sm shrink-0 transition-colors"
              >
                <DoorOpen className="w-4 h-4 shrink-0" />
                <span>{browseMode === 'rooms' ? 'القاعات' : 'الأقسام'}</span>
              </button>

              <div className="min-w-0">
                <h3 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  {browseMode === 'rooms' ? (
                    <>
                      <DoorOpen className="w-5 h-5 text-blue-600 dark:text-sky-400 shrink-0 hidden lg:inline" />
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
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {activeSession.subject} · {activeSession.teacherName} ·{' '}
                    <span className="tabular-nums text-slate-700 dark:text-slate-200">
                      {classStudents.length} تلميذ
                    </span>
                  </p>
                ) : effectiveClassId ? (
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    <span className="tabular-nums text-slate-700 dark:text-slate-200">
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
                    onEnsureBackGuard?.('capture:search');
                  }}
                  className="min-h-[40px] px-2.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/50 text-amber-200 text-xs font-extrabold flex items-center gap-1 whitespace-nowrap transition-colors"
                  title="بحث شامل عن قاعة أو تلميذ أو أستاذ"
                >
                  <Search className="w-3.5 h-3.5 shrink-0" />
                  <span>بحث شامل</span>
                </button>
              )}

              {effectiveClassId && canManageRoomsAndSchedules && (
                <button
                  type="button"
                  onClick={() => {
                    setQuickEditOpen(true);
                    onEnsureBackGuard?.('capture:edit');
                  }}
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
              <div className="flex items-center gap-2.5 min-w-0">
                <SubjectEmblem subject={activeSession.subject} size="sm" />
                <div className="min-w-0">
                  <div className="text-sm font-extrabold text-white truncate">
                    الأستاذ: {activeSession.teacherName}
                  </div>
                  <div className="text-xs font-semibold text-slate-400">
                    {activeSession.subject} · الحصة ح{periodIndex + 1}
                  </div>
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
                <div className="rounded-2xl bg-white dark:bg-gradient-to-br dark:from-indigo-950/95 dark:via-[#131c4e]/95 dark:to-slate-950 border-[1.5px] border-rose-300 dark:border-rose-400/75 p-3.5 sm:p-4 space-y-2.5 shadow-sm dark:shadow-[0_0_24px_-6px_rgba(244,63,94,0.35)]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-sm sm:text-base font-extrabold text-rose-700 dark:text-white flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-rose-600 dark:bg-rose-500 shadow-[0_0_8px_#e11d48] shrink-0" />
                      <span>
                        غائبو الأمس والآن ({totalActivePinnedCount})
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
                        className="tactile-press min-h-[38px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white dark:bg-emerald-400 dark:hover:bg-emerald-300 dark:text-slate-950 text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap shadow-sm"
                      >
                        <span>تبرير الكل ({totalActivePinnedCount})</span>
                      </button>
                    )}
                  </div>

                  <div className="space-y-2">
                    {yesterdayPinnedList.map(
                      ({
                        student,
                        num,
                        originType,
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
                            className="rounded-xl sm:rounded-2xl bg-slate-50 dark:bg-[#0b1338]/90 border border-slate-200 dark:border-white/10 px-3 py-2.5 transition-colors"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                <span className="w-8 h-8 rounded-xl flex items-center justify-center text-xs font-extrabold font-mono-num shrink-0 bg-rose-600 dark:bg-rose-500 text-white shadow-xs">
                                  {num}
                                </span>
                                <div className="min-w-0 flex-1">
                                  <div className="text-sm sm:text-[15px] font-extrabold text-slate-900 dark:text-white leading-snug break-words">
                                    {student.name}
                                  </div>
                                  <div className="text-[11px] font-bold tabular-nums text-rose-600 dark:text-rose-200/85">
                                    {originType === 'yesterday'
                                      ? `ممدّد ${elapsedDays}ي${earlierPeriodLabels ? ` · ${earlierPeriodLabels}` : ''}`
                                      : earlierPeriodLabels || `ح${periodIndex + 1}`}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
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
                                  className="tactile-press min-h-[38px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white dark:bg-emerald-400 dark:hover:bg-emerald-300 disabled:opacity-45 disabled:cursor-not-allowed dark:text-slate-950 text-xs font-extrabold flex items-center justify-center whitespace-nowrap shadow-sm"
                                >
                                  <span>مبرّر</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => toggleStudentDetails(student.id)}
                                  title="تفاصيل"
                                  className={`tactile-press min-h-[38px] px-3 rounded-xl border text-xs font-bold flex items-center gap-1 shrink-0 ${
                                    isExpanded
                                      ? 'bg-blue-50 border-blue-500 text-blue-700 dark:bg-sky-500/20 dark:border-sky-400 dark:text-sky-200'
                                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100 dark:bg-slate-800/85 dark:border-slate-600/80 dark:text-slate-200 dark:hover:bg-slate-700'
                                  }`}
                                >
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
                      onToggleStudentPeriod(student, periodIndex);
                      if (!isAbsentInCurrentPeriod) {
                        onNotify(
                          `تم تسجيل غياب ${student.name} (ح${periodIndex + 1}) ✓`,
                          'success'
                        );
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
                                isAbsentInCurrentPeriod
                                  ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                                  : isAbsent
                                    ? 'bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-400/50'
                                    : 'bg-slate-800 hover:bg-rose-500 text-white border border-slate-700'
                              }`}
                            >
                              {isAbsentInCurrentPeriod ? (
                                <>
                                  <UserCheck className="w-3.5 h-3.5" />
                                  <span>حاضر ✓</span>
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

              <div className="sticky bottom-[60px] md:bottom-3 z-30 bg-white/95 dark:bg-[#0b1324]/95 backdrop-blur-md border border-slate-200 dark:border-slate-700/90 rounded-2xl p-2.5 shadow-xl space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-slate-600 dark:text-slate-300 px-1">
                  {browseMode === 'rooms' ? (
                    nextOccupiedRoom ? (
                      <span>
                        القاعة الموالية:{' '}
                        <span className="text-blue-700 dark:text-sky-300 font-extrabold">{nextOccupiedRoom}</span>
                        {(roomMap[nextOccupiedRoom] || [])[0]?.classId && (
                          <span className="text-slate-500 dark:text-slate-400">
                            {' '}
                            (قسم {(roomMap[nextOccupiedRoom] || [])[0].classId})
                          </span>
                        )}
                      </span>
                    ) : (
                      <span className="text-emerald-700 dark:text-emerald-300">آخر قاعة مشغولة في هذه الحصة</span>
                    )
                  ) : nextUncheckedClass ? (
                    <span>
                      القسم الموالي:{' '}
                      <span className="text-blue-700 dark:text-sky-300 font-extrabold">{nextUncheckedClass}</span>
                    </span>
                  ) : (
                    <span className="text-emerald-700 dark:text-emerald-300">آخر قسم في القائمة</span>
                  )}
                  <span className="tabular-nums text-slate-500 dark:text-slate-400">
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
                      className="min-h-[46px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:border-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1 shrink-0 transition-colors"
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
                    className="flex-1 min-h-[46px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white dark:bg-emerald-500 dark:hover:bg-emerald-400 disabled:opacity-45 disabled:cursor-not-allowed active:scale-[0.99] dark:text-slate-950 text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 transition-all"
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
                    className="lg:hidden min-h-[46px] px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white dark:bg-sky-500 dark:hover:bg-sky-400 dark:text-slate-950 text-xs font-extrabold flex items-center gap-1 shrink-0 shadow-md transition-colors"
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
                  <span>بحث شامل (تلميذ · قاعة · أستاذ)</span>
                </h3>
                <p className="text-[11px] font-semibold text-slate-400">
                  تظهر القاعة والقسم والمادة والأستاذ في الحصة{' '}
                  <span className="font-mono-num text-sky-300">ح{periodIndex + 1}</span> مع تسجيل الغياب مباشرة.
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

            <div className="p-3.5 border-b border-slate-800">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  autoFocus
                  value={quickSearchQuery}
                  onChange={(e) => setQuickSearchQuery(e.target.value)}
                  placeholder="ابحث باسم تلميذ، أو أستاذ، أو رقم قاعة أو قسم..."
                  className="w-full min-h-[44px] pr-9 pl-3 bg-slate-950 border border-slate-700 rounded-xl text-sm font-semibold text-white placeholder:text-slate-500 focus:border-amber-400 outline-none"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-800">
              {(() => {
                const qRaw = quickSearchQuery.trim();
                const qNorm = normalizeArabicText(qRaw);
                if (!qNorm) {
                  return (
                    <div className="p-8 text-center text-xs font-semibold text-slate-400">
                      اكتب اسم تلميذ أو أستاذ أو رقم قاعة/قسم للبحث الفوري في الحصة ح{periodIndex + 1}.
                    </div>
                  );
                }

                const classToSession = new Map<
                  string,
                  { room: string; subject: string; teacherId?: string; teacherName: string }
                >();
                const teacherToSessions = new Map<
                  string,
                  Array<{ room: string; classId: string; subject: string }>
                >();

                for (const [rName, list] of Object.entries(roomMap)) {
                  for (const s of list) {
                    classToSession.set(s.classId, {
                      room: rName,
                      subject: s.subject,
                      teacherId: s.teacherId,
                      teacherName: s.teacherName,
                    });
                    if (s.teacherId) {
                      const arr = teacherToSessions.get(s.teacherId) || [];
                      arr.push({ room: rName, classId: s.classId, subject: s.subject });
                      teacherToSessions.set(s.teacherId, arr);
                    }
                  }
                }
                for (const s of unassignedClasses) {
                  if (!classToSession.has(s.classId)) {
                    classToSession.set(s.classId, {
                      room: 'بدون قاعة',
                      subject: s.subject,
                      teacherId: s.teacherId,
                      teacherName: s.teacherName,
                    });
                  }
                  if (s.teacherId) {
                    const arr = teacherToSessions.get(s.teacherId) || [];
                    arr.push({ room: 'بدون قاعة', classId: s.classId, subject: s.subject });
                    teacherToSessions.set(s.teacherId, arr);
                  }
                }

                const matchedRooms = rooms
                  .filter((r) => {
                    const sessions = roomMap[r] || [];
                    return (
                      normalizeArabicText(r).includes(qNorm) ||
                      sessions.some(
                        (s) =>
                          normalizeArabicText(s.classId).includes(qNorm) ||
                          normalizeArabicText(s.teacherName).includes(qNorm)
                      )
                    );
                  })
                  .slice(0, 8);

                const allTeachers = resolveTeachers(state);
                const matchedTeachers = allTeachers
                  .filter(
                    (t) =>
                      normalizeArabicText(t.name).includes(qNorm) ||
                      normalizeArabicText(t.subject).includes(qNorm)
                  )
                  .slice(0, 12);

                const matchedStudents =
                  qRaw.length >= 2
                    ? state.students
                        .filter(
                          (st) =>
                            normalizeArabicText(st.name).includes(qNorm) ||
                            normalizeArabicText(st.classId).includes(qNorm)
                        )
                        .slice(0, 25)
                    : [];

                if (
                  matchedRooms.length === 0 &&
                  matchedTeachers.length === 0 &&
                  matchedStudents.length === 0
                ) {
                  return (
                    <div className="p-8 text-center text-xs font-semibold text-slate-400">
                      لم يُعثر على نتائج مطابقة في القاعات أو الأساتذة أو التلاميذ.
                    </div>
                  );
                }

                return (
                  <div className="divide-y divide-slate-800">
                    {matchedRooms.length > 0 && (
                      <div className="bg-slate-950/50">
                        <div className="px-4 py-2 text-[11px] font-extrabold text-sky-300 bg-slate-950/90 border-b border-slate-800">
                          القاعات ({matchedRooms.length})
                        </div>
                        <div className="divide-y divide-slate-800/80">
                          {matchedRooms.map((roomName) => {
                            const sessions = roomMap[roomName] || [];
                            const first = sessions[0];
                            const visual = first ? getSubjectVisualMeta(first.subject) : null;
                            return (
                              <div
                                key={roomName}
                                className="px-4 py-2.5 flex items-center justify-between gap-2.5 hover:bg-slate-900"
                              >
                                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                  <span
                                    className="w-8 h-8 rounded-lg flex items-center justify-center text-base shrink-0 border"
                                    style={
                                      visual
                                        ? {
                                            backgroundColor: visual.bgTintDark,
                                            borderColor: `${visual.hex}55`,
                                          }
                                        : {
                                            backgroundColor: '#0f172a',
                                            borderColor: '#1e293b',
                                          }
                                    }
                                    aria-hidden="true"
                                  >
                                    {visual ? (
                                      visual.emoji
                                    ) : (
                                      <DoorOpen className="w-4 h-4 text-sky-400" />
                                    )}
                                  </span>
                                  <div className="min-w-0 flex-1 space-y-0.5">
                                    <div className="text-sm font-extrabold text-white flex flex-wrap items-center gap-1.5">
                                      <span>{roomName}</span>
                                      {first ? (
                                        <span className="font-mono-num text-sky-300 text-xs">
                                          · {sessions.map((s) => s.classId).join(' + ')}
                                        </span>
                                      ) : (
                                        <span className="text-xs text-slate-500">· فارغة</span>
                                      )}
                                    </div>
                                    {first && (
                                      <div className="text-[11px] font-semibold text-slate-400 truncate">
                                        {first.subject} · {first.teacherName}
                                      </div>
                                    )}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setQuickSearchOpen(false);
                                    setBrowseMode('rooms');
                                    openRoom(roomName);
                                  }}
                                  className="min-h-[36px] px-3 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-extrabold whitespace-nowrap shrink-0"
                                >
                                  فتح القاعة
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {matchedTeachers.length > 0 && (
                      <div className="bg-slate-950/30">
                        <div className="px-4 py-2 text-[11px] font-extrabold text-emerald-300 bg-slate-950/90 border-b border-slate-800">
                          الأساتذة ({matchedTeachers.length})
                        </div>
                        <div className="divide-y divide-slate-800/80">
                          {matchedTeachers.map((t) => {
                            const activeSlots = teacherToSessions.get(t.id) || [];
                            const firstSlot = activeSlots[0];
                            const visual = getSubjectVisualMeta(firstSlot?.subject || t.subject);
                            const isAbsentNow = record.teacherAbsences.some(
                              (ta) => ta.teacherId === t.id && !!ta.periods[periodIndex]
                            );
                            return (
                              <div
                                key={t.id}
                                className={`px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 ${
                                  isAbsentNow ? 'bg-rose-950/35' : 'hover:bg-slate-900'
                                }`}
                              >
                                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                  <span
                                    className="w-8 h-8 rounded-lg flex items-center justify-center text-base shrink-0 border"
                                    style={{
                                      backgroundColor: visual.bgTintDark,
                                      borderColor: `${visual.hex}55`,
                                    }}
                                    aria-hidden="true"
                                  >
                                    {visual.emoji}
                                  </span>
                                  <div className="min-w-0 flex-1 space-y-0.5">
                                    <div className="text-sm font-extrabold text-white leading-snug break-words">
                                      أ. {t.name}
                                    </div>
                                    <div className="text-[11px] font-semibold text-slate-400 flex flex-wrap items-center gap-1.5">
                                      <span>{t.subject}</span>
                                      <span>·</span>
                                      {firstSlot ? (
                                        <span className="text-sky-300 font-bold">
                                          {firstSlot.room} ({firstSlot.classId})
                                        </span>
                                      ) : (
                                        <span className="text-slate-500">
                                          بدون حصة في ح{periodIndex + 1}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  {firstSlot && firstSlot.room !== 'بدون قاعة' && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setQuickSearchOpen(false);
                                        setBrowseMode('rooms');
                                        openRoom(firstSlot.room);
                                      }}
                                      className="min-h-[36px] px-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sky-200 text-[11px] font-extrabold whitespace-nowrap"
                                    >
                                      فتح القاعة
                                    </button>
                                  )}
                                  {canManageStaffAbsences && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onToggleTeacherInRoom(
                                          t.id,
                                          t.name,
                                          t.subject,
                                          periodIndex,
                                          !isAbsentNow
                                        );
                                        onNotify(
                                          isAbsentNow
                                            ? `أ. ${t.name}: حاضر (ح${periodIndex + 1})`
                                            : `تم تسجيل غياب أ. ${t.name} (ح${periodIndex + 1}) ✓`,
                                          isAbsentNow ? 'info' : 'warning'
                                        );
                                      }}
                                      className={`min-h-[36px] px-3 rounded-xl text-xs font-extrabold whitespace-nowrap transition-colors ${
                                        isAbsentNow
                                          ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                                          : 'bg-rose-500 hover:bg-rose-600 text-white'
                                      }`}
                                    >
                                      {isAbsentNow ? 'حاضر ✓' : 'تسجيل كغائب'}
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {matchedStudents.length > 0 && (
                      <div>
                        <div className="px-4 py-2 text-[11px] font-extrabold text-amber-300 bg-slate-950/90 border-b border-slate-800">
                          التلاميذ ({matchedStudents.length})
                        </div>
                        <div className="divide-y divide-slate-800/80">
                          {matchedStudents.map((st) => {
                            const stEntry = record.studentAbsences[st.id];
                            const isStAbsent = !!(stEntry && !stEntry.justified);
                            const stPeriods =
                              isStAbsent && stEntry
                                ? resolveAbsencePeriods(stEntry, activeDate, state)
                                : null;
                            const isAbsentThisPeriod = !!(stPeriods && stPeriods[periodIndex]);
                            const curSession = classToSession.get(st.classId);
                            const visual = curSession
                              ? getSubjectVisualMeta(curSession.subject)
                              : null;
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
                                    <span className="font-mono-num text-sky-300 font-bold">
                                      {st.classId}
                                    </span>
                                    {curSession ? (
                                      <>
                                        <span>·</span>
                                        <span className="text-emerald-300 font-bold">
                                          {curSession.room}
                                        </span>
                                        <span>·</span>
                                        <span>
                                          {visual?.emoji} {curSession.subject}
                                        </span>
                                        <span>·</span>
                                        <span className="text-slate-300">
                                          أ. {curSession.teacherName}
                                        </span>
                                      </>
                                    ) : (
                                      <>
                                        <span>·</span>
                                        <span className="text-slate-500">
                                          لا توجد حصة في ح{periodIndex + 1}
                                        </span>
                                      </>
                                    )}
                                  </div>
                                </div>

                                <button
                                  type="button"
                                  disabled={recordingLocked}
                                  onClick={() => {
                                    if (recordingLocked) return;
                                    onToggleStudentPeriod(st, periodIndex);
                                    if (!isAbsentThisPeriod) {
                                      onNotify(
                                        `تم تسجيل غياب ${st.name} (${st.classId} · ح${periodIndex + 1}) ✓`,
                                        'success'
                                      );
                                    } else {
                                      onNotify(
                                        `تم تسجيل حضور ${st.name} (ح${periodIndex + 1}) ✓`,
                                        'info'
                                      );
                                    }
                                  }}
                                  className={`min-h-[38px] px-3 rounded-xl text-xs font-extrabold flex items-center gap-1 shrink-0 transition-colors disabled:opacity-45 ${
                                    isAbsentThisPeriod
                                      ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                                      : 'bg-rose-500 hover:bg-rose-600 text-white'
                                  }`}
                                >
                                  {isAbsentThisPeriod ? (
                                    <>
                                      <UserCheck className="w-3.5 h-3.5" />
                                      <span>حاضر ✓</span>
                                    </>
                                  ) : (
                                    <>
                                      <UserX className="w-3.5 h-3.5" />
                                      <span>غائب</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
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
