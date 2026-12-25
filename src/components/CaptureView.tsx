import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  DoorOpen,
  FlaskConical,
  Lock,
  MapPin,
  Pencil,
  RefreshCw,
  Search,
  SlidersHorizontal,
  UserCheck,
  UserX,
  Wrench,
  X,
} from 'lucide-react';
import { ARABIC_LETTERS, PERIODS, getSubjectVisualMeta } from '../data/schoolData';
import type {
  AppState,
  DailyRecord,
  QuickSlotEditInput,
  RoomClassSession,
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
  getSlotSecondaryTeacherId,
  getSlotTeacherId,
  getTeacherNextSlotInfo,
  getTodayISO,
  getUnassignedRoomClassesAtPeriod,
  normalizeArabicText,
  resolveAbsencePeriods,
  resolveAssignments,
  resolveClassSchedules,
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

const SubjectEmblem: React.FC<{
  subject?: string;
  teacherName?: string;
  size?: 'sm' | 'lg';
}> = ({ subject, teacherName, size = 'lg' }) => {
  const visual = getSubjectVisualMeta(subject || '', teacherName);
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
  isOwnerUser?: boolean;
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
  isOwnerUser = false,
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
  const [quickEditClassId, setQuickEditClassId] = useState<string | null>(null);
  const [ownerSheetRoom, setOwnerSheetRoom] = useState<{
    room: string;
    sessions: RoomClassSession[];
  } | null>(null);
  const [ownerMoveToRoom, setOwnerMoveToRoom] = useState<string>('');
  const [ownerAssignClassId, setOwnerAssignClassId] = useState<string>('');
  const [expandedStudentIds, setExpandedStudentIds] = useState<Record<string, boolean>>({});
  const [quickSearchOpen, setQuickSearchOpen] = useState<boolean>(false);
  const [quickSearchQuery, setQuickSearchQuery] = useState<string>('');
  const [teacherRoomAnimKey, setTeacherRoomAnimKey] = useState<number>(0);
  const [teacherScheduleDrawerOpen, setTeacherScheduleDrawerOpen] = useState<boolean>(false);
  const lastTeacherInitKeyRef = useRef<string>('');
  const lastToggleSignalRef = useRef<number>(teacherRoomsToggleSignal);
  const autoAdvancedPeriodsRef = useRef<Set<string>>(new Set());
  const longPressTimerRef = useRef<number | null>(null);
  const longPressStartRef = useRef<{ x: number; y: number } | null>(null);
  const longPressFiredRef = useRef<boolean>(false);

  const clearRoomLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressStartRef.current = null;
  };

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
      }
    };
  }, []);

  const openOwnerRoomSheet = (room: string, sessions: RoomClassSession[]) => {
    if (!isOwnerUser) return;
    triggerHaptic(30);
    setOwnerMoveToRoom(room);
    setOwnerAssignClassId(sessions[0]?.classId || state.classes[0] || '');
    setOwnerSheetRoom({ room, sessions });
    onEnsureBackGuard?.('capture:owner-sheet');
  };

  const handleRoomPointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    room: string,
    sessions: RoomClassSession[]
  ) => {
    if (!isOwnerUser || isTeacherRestricted) return;
    longPressFiredRef.current = false;
    longPressStartRef.current = { x: e.clientX, y: e.clientY };
    clearRoomLongPress();
    longPressStartRef.current = { x: e.clientX, y: e.clientY };
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      longPressFiredRef.current = true;
      openOwnerRoomSheet(room, sessions);
    }, 450);
  };

  const handleRoomPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const start = longPressStartRef.current;
    if (!start) return;
    if (Math.abs(e.clientX - start.x) + Math.abs(e.clientY - start.y) > 10) {
      clearRoomLongPress();
    }
  };

  const handleOwnerApplyRoomChange = (targetClassId: string, nextRoom: string) => {
    if (!isOwnerUser || !targetClassId || !nextRoom) return;
    const schedules = resolveClassSchedules(state);
    const assignments = resolveAssignments(state);
    const slot = schedules[targetClassId]?.[activeDayIndex]?.[periodIndex];
    if (!slot) {
      setOwnerSheetRoom(null);
      setQuickEditClassId(targetClassId);
      setQuickEditOpen(true);
      onEnsureBackGuard?.('capture:edit');
      onNotify(`اختر مادة وأستاذ قسم ${targetClassId} لحفظه في ${nextRoom} (ح${periodIndex + 1})`, 'info');
      return;
    }
    onSaveQuickSlot({
      classId: targetClassId,
      dayIndex: activeDayIndex,
      periodIndex,
      subject: slot.subject,
      room: nextRoom,
      kind: slot.kind === 'مزدوج' ? 'مزدوج' : 'عادي',
      teacherId: getSlotTeacherId(targetClassId, slot, assignments) || undefined,
      secondarySubject: slot.secondarySubject,
      secondaryRoom: slot.secondaryRoom,
      secondaryTeacherId: getSlotSecondaryTeacherId(targetClassId, slot, assignments) || undefined,
      applyTeacherWholeWeek: false,
    });
    setOwnerSheetRoom(null);
    onNotify(`تم نقل قسم ${targetClassId} إلى ${nextRoom} للحصة ح${periodIndex + 1} فقط ✓`, 'success');
  };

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
    if (teacherDuty) {
      setTeacherScheduleDrawerOpen((prev) => {
        const next = !prev;
        if (next) onEnsureBackGuard?.('capture:teacher-rooms');
        return next;
      });
    } else {
      setShowMobileDetail(false);
    }
  }, [teacherRoomsToggleSignal, teacherDuty, onEnsureBackGuard]);

  // Register hardware/browser back handler for CaptureView overlays and mobile room view
  useEffect(() => {
    if (!registerBackHandler) return;
    registerBackHandler(() => {
      if (teacherScheduleDrawerOpen) {
        setTeacherScheduleDrawerOpen(false);
        return true;
      }
      if (ownerSheetRoom) {
        setOwnerSheetRoom(null);
        return true;
      }
      if (quickSearchOpen) {
        setQuickSearchOpen(false);
        return true;
      }
      if (quickEditOpen) {
        setQuickEditOpen(false);
        setQuickEditClassId(null);
        return true;
      }
      if (showMobileDetail) {
        setShowMobileDetail(false);
        return true;
      }
      return false;
    });
    return () => registerBackHandler(null);
  }, [registerBackHandler, teacherScheduleDrawerOpen, ownerSheetRoom, quickSearchOpen, quickEditOpen, showMobileDetail]);

  useEffect(() => {
    if (teacherScheduleDrawerOpen) {
      onEnsureBackGuard?.('capture:teacher-rooms');
    } else if (ownerSheetRoom) {
      onEnsureBackGuard?.('capture:owner-sheet');
    } else if (quickSearchOpen) {
      onEnsureBackGuard?.('capture:search');
    } else if (quickEditOpen) {
      onEnsureBackGuard?.('capture:edit');
    } else if (showMobileDetail) {
      onEnsureBackGuard?.('capture:detail');
    }
  }, [teacherScheduleDrawerOpen, ownerSheetRoom, quickSearchOpen, quickEditOpen, showMobileDetail, onEnsureBackGuard]);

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
    const isMorningPeriod = periodIndex < 4;
    const subjectName =
      scheduledSession?.subject || activeSession?.subject || teacherDuty.teacher.subject;
    const subjectVisual = getSubjectVisualMeta(subjectName, teacherDuty.teacher.name);
    const isSplitGroupSession =
      !!activeSession && 'kind' in activeSession && activeSession.kind === 'مزدوج';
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

    const renderTeacherScheduleDrawer = () => {
      if (!teacherScheduleDrawerOpen) return null;
      const now = new Date();
      const nowMinutes = now.getHours() * 60 + now.getMinutes();
      const orderedPeriods = [...teacherDuty.dayPeriods].sort(
        (a, b) => a.periodIndex - b.periodIndex
      );

      return (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="قاعاتي اليوم"
          onClick={() => setTeacherScheduleDrawerOpen(false)}
        >
          <div
            className="w-full sm:max-w-md max-h-[82dvh] flex flex-col aurora-sheet rounded-t-[26px] sm:rounded-[26px] p-4 space-y-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-white/20 mx-auto sm:hidden shrink-0" />
            <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-white/10 shrink-0">
              <div>
                <h3 className="text-base font-extrabold text-white flex items-center gap-2">
                  <DoorOpen className="w-4 h-4 text-sky-400 shrink-0" />
                  <span>قاعاتي اليوم ({orderedPeriods.length})</span>
                </h3>
                <p className="text-[11px] font-semibold text-slate-300 mt-0.5">
                  معاينة فقط — الحصص القادمة مقفلة ولا يُسمح بالتعديل حتى وقتها
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTeacherScheduleDrawerOpen(false)}
                aria-label="إغلاق"
                className="min-h-[38px] min-w-[38px] rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-slate-200 flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-y-auto space-y-2.5 pb-2">
              {orderedPeriods.length === 0 ? (
                <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-5 text-center text-xs font-bold text-slate-300">
                  لا توجد حصص مبرمجة لك في جدول اليوم.
                </div>
              ) : (
                orderedPeriods.map((dp, idx) => {
                  const pInfo = PERIODS[dp.periodIndex];
                  const startMin = pInfo?.startMinutes ?? 0;
                  const endMin = pInfo?.endMinutes ?? 9999;
                  const isLive =
                    isViewingToday && nowMinutes >= startMin && nowMinutes <= endMin + 10;
                  const isUpcoming = isViewingToday && nowMinutes < startMin;
                  const isEnded = !isLive && !isUpcoming;
                  const minsUntil = Math.max(1, startMin - nowMinutes);
                  const isCurrentViewing =
                    dp.periodIndex === periodIndex &&
                    dp.classId === effectiveClassId &&
                    teacherDuty.isWithinDuty;
                  const vis = getSubjectVisualMeta(dp.subject, teacherDuty.teacher.name);

                  const cardBody = (
                    <>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 space-y-1 text-right">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-extrabold text-white flex items-center gap-1.5">
                              <MapPin
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  isLive
                                    ? 'text-emerald-300'
                                    : isUpcoming
                                      ? 'text-amber-300'
                                      : 'text-slate-400'
                                }`}
                              />
                              <span>{dp.room || 'غير محددة'}</span>
                            </span>
                            <span className="text-xs font-extrabold font-mono-num text-sky-300">
                              قسم {dp.classId}
                            </span>
                          </div>
                          <div className="text-[11px] font-bold text-slate-300 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="font-mono-num text-slate-200">
                              ح{dp.periodIndex + 1} · {pInfo?.start}–{pInfo?.end}
                            </span>
                            <span className="opacity-45">·</span>
                            <span>
                              {vis.emoji} {dp.subject || vis.label}
                            </span>
                          </div>
                        </div>

                        <div className="shrink-0 flex flex-col items-end gap-1">
                          {isLive ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-500/20 border border-emerald-400/50 text-[10px] font-extrabold text-emerald-200">
                              <span>{isCurrentViewing ? 'مفتوحة الآن' : 'الآن (مباشر)'}</span>
                            </span>
                          ) : isUpcoming ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-500/15 border border-amber-400/40 text-[10px] font-extrabold text-amber-200">
                              <Lock className="w-3 h-3 shrink-0" />
                              <span>قادمة</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white/[0.06] border border-white/10 text-[10px] font-bold text-slate-400">
                              <span>منتهية</span>
                            </span>
                          )}
                        </div>
                      </div>

                      {isUpcoming && (
                        <div className="mt-2 pt-2 border-t border-white/10 flex items-center justify-between gap-2 text-[11px] font-bold text-amber-200/90">
                          <span className="flex items-center gap-1">
                            <Lock className="w-3 h-3 shrink-0" />
                            <span>للعرض فقط — تُفتح عند وقت الحصة</span>
                          </span>
                          <span className="font-mono-num text-amber-300">
                            {formatMinutesRemaining(minsUntil)}
                          </span>
                        </div>
                      )}
                      {isEnded && (
                        <div className="mt-1.5 text-[10px] font-semibold text-slate-400">
                          انتهى وقت هذه الحصة (عرض فقط).
                        </div>
                      )}
                    </>
                  );

                  if (isLive) {
                    return (
                      <button
                        key={`${dp.periodIndex}-${dp.classId}-${dp.room}-${idx}`}
                        type="button"
                        onClick={() => {
                          handleSwitchTeacherSession(dp);
                          setTeacherScheduleDrawerOpen(false);
                        }}
                        className={`w-full text-right rounded-2xl border p-3.5 transition-colors ${
                          isCurrentViewing
                            ? 'bg-emerald-500/15 border-emerald-400/60'
                            : 'bg-white/[0.07] hover:bg-white/[0.12] border-emerald-400/35'
                        }`}
                      >
                        {cardBody}
                      </button>
                    );
                  }

                  return (
                    <div
                      key={`${dp.periodIndex}-${dp.classId}-${dp.room}-${idx}`}
                      aria-disabled="true"
                      className={`w-full rounded-2xl border p-3.5 select-none ${
                        isUpcoming
                          ? 'bg-white/[0.045] border-amber-400/25'
                          : 'bg-white/[0.025] border-white/10 opacity-75'
                      }`}
                    >
                      {cardBody}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      );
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
            <SubjectEmblem
              subject={subjectName}
              teacherName={teacherDuty.teacher.name}
              size="lg"
            />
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
                  <span>
                    {teacherDuty.teacher.subject || subjectVisual.label}
                  </span>
                </span>
                <span className="px-2.5 py-0.5 rounded-lg bg-slate-900/90 border border-slate-700 text-slate-200">
                  الدوام: {shiftLabel}
                </span>
                <span className="text-[11px] font-bold text-slate-300">{gregorianDate}</span>
              </div>
            </div>
          </div>

          {teacherDuty.dayPeriods.length > 0 && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic(10);
                setTeacherScheduleDrawerOpen(true);
                onEnsureBackGuard?.('capture:teacher-rooms');
              }}
              className="min-h-[38px] px-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-xs font-extrabold text-white flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <DoorOpen className="w-4 h-4 text-sky-300 shrink-0" />
              <span>قاعاتي ({teacherDuty.dayPeriods.length})</span>
            </button>
          )}
        </div>
      </section>
    );

    if (!teacherDuty.isWithinDuty) {
      return (
        <div className="max-w-3xl mx-auto space-y-3.5 pb-6">
          {teacherWelcomeBanner}
          {renderTeacherScheduleDrawer()}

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
            {/* Compact Teacher Live Classroom Card (essential info only) */}
            <section
              key={teacherRoomAnimKey}
              className={`teacher-stagger-1 relative overflow-hidden rounded-2xl border p-3 sm:p-3.5 space-y-2 shadow-lg ${
                isMorningPeriod
                  ? 'bg-gradient-to-br from-sky-700/85 via-blue-900/95 to-emerald-950/90 border-sky-400/60 shadow-sky-950/40'
                  : 'bg-gradient-to-br from-orange-600/80 via-amber-900/95 to-rose-950/90 border-amber-400/60 shadow-orange-950/40'
              }`}
            >
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-white/[0.08] via-transparent to-black/25" />

              <div className="relative flex items-center justify-between gap-2 text-[11px] font-bold">
                <span className="text-amber-200 font-extrabold truncate">
                  أ. {teacherDuty.teacher.name}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span
                    className={`font-extrabold whitespace-nowrap ${
                      !canRecordStudentAbsences
                        ? 'text-slate-200'
                        : teacherDuty.isWithinDuty
                          ? 'text-emerald-300'
                          : 'text-rose-200'
                    }`}
                  >
                    {!canRecordStudentAbsences
                      ? 'مشاهدة فقط 🔒'
                      : teacherDuty.isWithinDuty
                        ? 'مفتوح ✓'
                        : 'خارج الدوام 🔒'}
                  </span>
                  {teacherDuty.dayPeriods.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic(10);
                        setTeacherScheduleDrawerOpen(true);
                        onEnsureBackGuard?.('capture:teacher-rooms');
                      }}
                      className="min-h-[26px] px-2 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-[11px] font-extrabold text-white flex items-center gap-1 whitespace-nowrap"
                    >
                      <DoorOpen className="w-3 h-3 shrink-0" />
                      <span>قاعاتي ({teacherDuty.dayPeriods.length})</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="relative flex items-center gap-2.5">
                <SubjectEmblem
                  subject={subjectName}
                  teacherName={teacherDuty.teacher.name}
                  size="sm"
                />

                <div className="min-w-0 flex-1 space-y-0.5">
                  <h2 className="text-base sm:text-lg font-extrabold text-white leading-tight flex flex-wrap items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                    <span>{displayedRoom}</span>
                    <span className="opacity-55">—</span>
                    <span className="font-mono-num">قسم {effectiveClassId}</span>
                  </h2>
                  <div className="text-[11px] font-bold font-mono-num text-slate-100/90 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                    <span className="font-sans">
                      {subjectVisual.emoji} {subjectName || subjectVisual.label}
                    </span>
                    {isSplitGroupSession && (
                      <>
                        <span className="opacity-45 font-sans">·</span>
                        <span className="font-sans text-amber-200">فوج مزدوج</span>
                      </>
                    )}
                    <span className="opacity-45 font-sans">·</span>
                    <span>
                      ح{periodIndex + 1} ({currentPeriodInfo?.start}–{currentPeriodInfo?.end})
                    </span>
                    <span className="opacity-45 font-sans">·</span>
                    <span>{classStudents.length} تلميذ</span>
                  </div>
                </div>
              </div>

              {/* Slim School Progress Bar */}
              <div className="relative flex items-center gap-2 pt-0.5">
                <div className="flex-1 h-2 rounded-full bg-slate-950/75 overflow-hidden border border-white/15">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      isMorningPeriod
                        ? 'bg-gradient-to-l from-emerald-300 via-cyan-300 to-sky-400'
                        : 'bg-gradient-to-l from-yellow-300 via-amber-400 to-orange-400'
                    }`}
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
                <span className="text-[11px] font-extrabold font-mono-num text-white/95 whitespace-nowrap shrink-0">
                  {checkedClassesCount}/{state.classes.length} · {progressPercent}%
                </span>
              </div>
            </section>

            {/* Bold Red Megaphone Directive Banner (corrected Arabic spelling) */}
            <div
              role="note"
              className="teacher-room-enter relative overflow-hidden rounded-[22px] border-[2px] border-[#ff5959] bg-[radial-gradient(circle_at_16%_42%,#f21d1d_0%,#bd0b0b_52%,#6d0303_100%)] px-3 py-3 sm:px-5 sm:py-3.5 shadow-[0_0_22px_-4px_rgba(239,68,68,0.65),inset_0_1px_0_rgba(255,255,255,0.28)]"
            >
              {/* Glossy top sheen */}
              <div className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/15 to-transparent" />
              {/* Subtle red starburst lines */}
              <div className="pointer-events-none absolute -bottom-6 -left-6 w-28 h-28 rounded-full bg-[#ff4d4d]/25 blur-xl" />
              <div className="pointer-events-none absolute -top-6 -right-6 w-24 h-24 rounded-full bg-[#ffcb2e]/15 blur-xl" />

              {/* Decorative yellow exclamation mark on right edge */}
              <svg
                aria-hidden="true"
                viewBox="0 0 24 44"
                className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 w-3 sm:w-4 h-7 sm:h-9 opacity-90 drop-shadow-[0_2px_3px_rgba(0,0,0,0.6)]"
              >
                <path
                  d="M15.5 3 L12.5 27 L8.5 26.5 L9.5 2.5 Z"
                  fill="#ffe824"
                  transform="rotate(14 12 15)"
                />
                <circle cx="9.2" cy="36.5" r="3.6" fill="#ffe824" />
              </svg>

              {/* Row with megaphone on the left pointing toward the Arabic text */}
              <div className="relative flex flex-row-reverse items-center gap-2 sm:gap-3.5 pl-1 pr-3 sm:pr-5">
                {/* Megaphone SVG illustration (left side) */}
                <div className="shrink-0 w-[62px] sm:w-[84px] flex items-center justify-center">
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 110 92"
                    className="w-full h-auto drop-shadow-[0_4px_10px_rgba(0,0,0,0.55)]"
                  >
                    {/* Yellow sound rays */}
                    <path d="M84 22 L101 11 L104 17 L87 27 Z" fill="#ffe824" />
                    <path d="M88 38 L107 37 L107 44 L88 45 Z" fill="#ffe824" />
                    <path d="M83 54 L100 66 L96 72 L79 60 Z" fill="#ffe824" />
                    {/* Back red cap */}
                    <path
                      d="M12 43 C9 46 9 54 14 58 L22 61 L26 42 Z"
                      fill="#d91616"
                      stroke="#1a0909"
                      strokeWidth="3.5"
                      strokeLinejoin="round"
                    />
                    {/* Red handle */}
                    <path
                      d="M36 58 L46 61 L51 82 C51 85 48 87 44 87 L36 86 C33 85 32 82 32 79 Z"
                      fill="#e51d1d"
                      stroke="#1a0909"
                      strokeWidth="3.5"
                      strokeLinejoin="round"
                    />
                    <path d="M38 62 L44 63 L47 81 L42 81 Z" fill="#ff6652" opacity="0.55" />
                    {/* Main white/slate megaphone cone */}
                    <path
                      d="M22 44 L73 14 L82 65 L24 58 Z"
                      fill="url(#megaHornGrad)"
                      stroke="#1a0909"
                      strokeWidth="3.5"
                      strokeLinejoin="round"
                    />
                    {/* Front ellipse rim */}
                    <ellipse
                      cx="77.5"
                      cy="39.5"
                      rx="10"
                      ry="26"
                      transform="rotate(-9 77.5 39.5)"
                      fill="#c9d6f2"
                      stroke="#1a0909"
                      strokeWidth="3.5"
                    />
                    {/* Inner red cavity */}
                    <ellipse
                      cx="77.5"
                      cy="39.5"
                      rx="6.2"
                      ry="19.5"
                      transform="rotate(-9 77.5 39.5)"
                      fill="#b80909"
                    />
                    {/* Center red cone tip */}
                    <ellipse
                      cx="76"
                      cy="40"
                      rx="4.5"
                      ry="7.5"
                      transform="rotate(-9 76 40)"
                      fill="#ff3b3b"
                      stroke="#1a0909"
                      strokeWidth="2.5"
                    />
                    {/* Red front ring highlight */}
                    <path
                      d="M22 44 L34 37 L37 59.5 L24 58 Z"
                      fill="#e51d1d"
                      stroke="#1a0909"
                      strokeWidth="3"
                      strokeLinejoin="round"
                    />
                    {/* Gloss highlight */}
                    <path
                      d="M39 39 L67 22 L69 27 L41 44 Z"
                      fill="#ffffff"
                      opacity="0.85"
                    />
                    <defs>
                      <linearGradient id="megaHornGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#ffffff" />
                        <stop offset="55%" stopColor="#dbe7ff" />
                        <stop offset="100%" stopColor="#8da5d6" />
                      </linearGradient>
                    </defs>
                  </svg>
                </div>

                {/* Arabic announcement text */}
                <div className="flex-1 min-w-0 text-center space-y-1">
                  <p className="text-[14px] sm:text-[18px] font-black leading-snug text-[#ffe824] [text-shadow:0_2px_0_#380202,0_3px_8px_rgba(0,0,0,0.75)]">
                    يُرجى إخراج التلاميذ الغائبين
                    {totalActivePinnedCount > 0 ? ` (${totalActivePinnedCount})` : ''} من القاعة
                  </p>

                  {/* Curved yellow accent line */}
                  <div className="mx-auto w-[88%] h-[3px] rounded-full bg-gradient-to-r from-transparent via-[#ffe824] to-transparent shadow-[0_0_8px_rgba(255,232,36,0.75)]" />

                  <p className="text-[12.5px] sm:text-[15.5px] font-extrabold leading-relaxed text-white [text-shadow:0_2px_0_#380202,0_3px_6px_rgba(0,0,0,0.7)]">
                    إلى مكتب المستشار، ولا يُسمح بالدخول إلا لمن يملك{' '}
                    <span className="text-[#ffe824] font-black">«ورقة الدخول»</span>
                  </p>
                </div>
              </div>
            </div>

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
          </>
        ) : (
          <div className="teacher-room-enter rounded-2xl bg-[#0f172a] border border-slate-800 p-6 text-center space-y-3">
            <div className="flex justify-center">
              <SubjectEmblem
                subject={teacherDuty.teacher.subject}
                teacherName={teacherDuty.teacher.name}
                size="lg"
              />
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
        {renderTeacherScheduleDrawer()}
      </div>
    );
  }

  const totalClassesCount = Math.max(1, state.classes.length);
  const checkedProgressPct = Math.max(
    checkedClassesCount > 0 ? 4 : 2,
    Math.min(100, Math.round((checkedClassesCount / totalClassesCount) * 100))
  );

  const groupedRooms = (() => {
    const regular: string[] = [];
    const labs: string[] = [];
    const workshops: string[] = [];
    for (const r of visibleRooms) {
      if (r.includes('مخبر')) {
        labs.push(r);
      } else if (
        r.includes('ورشة') ||
        r.includes('ورش') ||
        r.includes('إعلام') ||
        r.includes('اعلام') ||
        r.includes('رسم') ||
        r.includes('تشكيل') ||
        r.includes('تشكيلي') ||
        r.includes('معلومات')
      ) {
        workshops.push(r);
      } else {
        regular.push(r);
      }
    }
    return [
      { key: 'r' as const, title: 'القاعات', color: '#22d3ee', items: regular },
      { key: 'l' as const, title: 'المخابر', color: '#a3e635', items: labs },
      { key: 'w' as const, title: 'الورشات', color: '#fb923c', items: workshops },
    ].filter((sec) => sec.items.length > 0);
  })();

  const isRoomCheckedVisualFn = (room: string) => {
    const sessions = roomMap[room] || [];
    if (sessions.length === 0) return false;
    return sessions.every(
      (s) =>
        !!record.classChecked[s.classId] ||
        !!record.periodChecks?.[`${s.classId}::${periodIndex}`]
    );
  };

  return (
    <div className="space-y-3.5">
      <div className="aurora-glass rounded-[20px] p-3 sm:p-4 space-y-3">
        {/* Progress & mode switcher row */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <span className="text-xs sm:text-[13px] font-extrabold text-white whitespace-nowrap shrink-0">
              الأقسام المفحوصة
            </span>
            <div className="flex-1 h-2 rounded-full bg-white/10 overflow-hidden min-w-[68px]">
              <div
                className="h-full rounded-full aurora-prog-fill"
                style={{ width: `${checkedProgressPct}%` }}
              />
            </div>
            <span className="text-xs font-extrabold tabular-nums text-slate-200 whitespace-nowrap shrink-0" dir="ltr">
              {checkedClassesCount} / {state.classes.length}
            </span>
            {totalAbsentToday > 0 && (
              <span className="text-xs font-extrabold tabular-nums text-[#ff8fa3] whitespace-nowrap shrink-0">
                غائبون {totalAbsentToday}
              </span>
            )}
            {totalCarriedActiveToday > 0 && (
              <span className="hidden xl:inline text-xs font-bold text-amber-300 tabular-nums whitespace-nowrap shrink-0">
                ممدّد {totalCarriedActiveToday}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!isTeacherRestricted && (
              <button
                type="button"
                onClick={() => {
                  setQuickSearchQuery('');
                  setQuickSearchOpen(true);
                  onEnsureBackGuard?.('capture:search');
                }}
                className="tactile-press min-h-[38px] px-3 rounded-[13px] bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/45 text-amber-200 text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap transition-colors"
                title="بحث شامل عن قاعة أو تلميذ أو أستاذ"
              >
                <Search className="w-4 h-4 shrink-0" />
                <span>بحث شامل</span>
              </button>
            )}

            <div className="flex items-center gap-1 p-1 rounded-[14px] bg-black/30 border border-white/10">
              <button
                type="button"
                onClick={() => {
                  setBrowseMode('rooms');
                  setLetterFilter('');
                }}
                className={`min-h-[34px] px-3 rounded-[10px] text-xs font-extrabold whitespace-nowrap transition-all ${
                  browseMode === 'rooms'
                    ? 'bg-gradient-to-br from-[#2dd4a0] to-[#10b981] text-[#022c22] shadow-[0_4px_14px_rgba(16,185,129,0.35)]'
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
                className={`min-h-[34px] px-3 rounded-[10px] text-xs font-extrabold whitespace-nowrap transition-all ${
                  browseMode === 'classes'
                    ? 'bg-gradient-to-br from-[#2dd4a0] to-[#10b981] text-[#022c22] shadow-[0_4px_14px_rgba(16,185,129,0.35)]'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                الأقسام ({isTeacherRestricted ? filteredClasses.length : state.classes.length})
              </button>
            </div>
          </div>
        </div>

        {/* Sliding 8-period selector */}
        <div className="flex flex-col gap-2 pt-2.5 border-t border-white/10">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-bold text-slate-300">
              {browseMode === 'rooms'
                ? 'الحصة الحالية'
                : 'الحصة المسجّل عليها الغياب'}{' '}
              ({currentPeriodInfo?.shift} ·{' '}
              <span className="tabular-nums font-extrabold text-white">{currentPeriodInfo?.start}</span>)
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
                className={`min-h-[30px] px-2.5 rounded-lg border text-[11px] font-extrabold flex items-center gap-1.5 transition-colors ${
                  autoPeriodSync
                    ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                    : 'bg-amber-500/15 border-amber-400/45 text-amber-200 hover:bg-amber-500/25'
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

          <div
            className="relative grid grid-cols-8 p-[5px] rounded-[18px] bg-white/[0.045] border border-white/10"
            style={{ '--p': periodIndex } as React.CSSProperties}
          >
            <div className="aurora-period-pill" aria-hidden="true" />
            {PERIODS.map((p) => {
              const isLive = isViewingToday && livePeriodIndex === p.index;
              const isSelected = periodIndex === p.index;
              return (
                <button
                  key={p.index}
                  type="button"
                  onClick={() => {
                    triggerHaptic(12);
                    setPeriodIndex(p.index);
                    setLetterFilter('');
                    setAutoPeriodSync(isViewingToday && p.index === getDefaultPeriodIndex());
                  }}
                  className={`relative z-10 h-[40px] rounded-[12px] text-[13px] font-extrabold tabular-nums flex items-center justify-center transition-colors ${
                    isSelected ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span>ح{p.index + 1}</span>
                  {isLive && (
                    <span
                      className="absolute top-[5px] left-[7px] w-[6px] h-[6px] rounded-full bg-[#ff4d6d] shadow-[0_0_8px_#ff4d6d]"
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
          className={`lg:col-span-5 space-y-4 ${
            showMobileDetail ? 'hidden lg:block' : 'block'
          }`}
        >
          {browseMode === 'rooms' ? (
            <>
              {isOwnerUser && visibleRooms.length > 0 && (
                <p className="text-[11px] font-semibold text-slate-400 px-1.5 -mb-2">
                  اضغط مطوّلًا على أي قاعة لتغيير القسم أو القاعة لهذه الحصة.
                </p>
              )}

              {visibleRooms.length === 0 ? (
                <div className="aurora-glass py-10 text-center text-xs font-bold text-slate-300 rounded-[20px] px-3">
                  لا توجد قاعة مبرمجة لك في الحصة ح{periodIndex + 1}.
                </div>
              ) : (
                <div className="space-y-4">
                  {groupedRooms.map((sec) => {
                    const checkedInSec = sec.items.filter((r) => isRoomCheckedVisualFn(r)).length;
                    const SecIcon =
                      sec.key === 'l' ? FlaskConical : sec.key === 'w' ? Wrench : DoorOpen;
                    return (
                      <div key={sec.key} className="space-y-2.5">
                        <div className="flex items-center gap-2 px-1">
                          <span
                            className="aurora-sec-ico w-[28px] h-[28px] rounded-[10px] flex items-center justify-center shrink-0"
                            style={{ '--sec-c': sec.color } as React.CSSProperties}
                          >
                            <SecIcon className="w-[15px] h-[15px]" />
                          </span>
                          <h2 className="text-[15px] font-extrabold text-white">
                            {sec.title} ({sec.items.length})
                          </h2>
                          <span
                            className="mr-auto text-xs font-bold text-slate-400 tabular-nums"
                            dir="ltr"
                          >
                            <b style={{ color: sec.color }}>{checkedInSec}</b> / {sec.items.length}
                          </span>
                        </div>

                        <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-3 gap-2">
                          {sec.items.map((room, idx) => {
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
                            const roomAbsentOther = Math.max(
                              0,
                              roomAbsences.length - roomAbsentInPeriod
                            );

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
                            const isCheckedVisual =
                              !hasAbsenceHighlight && (isCheckedInThisPeriod || isDayChecked);
                            const badgeAbsCount =
                              roomAbsentInPeriod > 0 ? roomAbsentInPeriod : roomAbsentOther;

                            const roomLabelColor = hasAbsenceHighlight
                              ? 'text-[#ffb3c1]'
                              : isCheckedVisual
                                ? 'text-[#5eead4]'
                                : isActive
                                  ? 'text-[#b8d4ff]'
                                  : isEmpty
                                    ? 'text-slate-300'
                                    : 'text-slate-200';

                            const classLabelColor = hasAbsenceHighlight
                              ? 'text-[#ff8fa3] drop-shadow-[0_0_12px_rgba(255,77,109,0.45)]'
                              : isCheckedVisual
                                ? 'text-[#2dd4a0] drop-shadow-[0_0_12px_rgba(45,212,160,0.4)]'
                                : isActive
                                  ? 'text-[#9ac4ff] drop-shadow-[0_0_14px_rgba(76,141,255,0.5)]'
                                  : 'text-[#f1f5ff]';

                            return (
                              <button
                                key={room}
                                type="button"
                                style={{ animationDelay: `${Math.min(idx * 18, 220)}ms` }}
                                onPointerDown={(e) => handleRoomPointerDown(e, room, sessions)}
                                onPointerMove={handleRoomPointerMove}
                                onPointerUp={clearRoomLongPress}
                                onPointerCancel={clearRoomLongPress}
                                onContextMenu={(e) => {
                                  if (isOwnerUser && !isTeacherRestricted) {
                                    e.preventDefault();
                                  }
                                }}
                                onClick={() => {
                                  if (longPressFiredRef.current) {
                                    longPressFiredRef.current = false;
                                    return;
                                  }
                                  triggerHaptic(12);
                                  openRoom(room);
                                }}
                                className={`aurora-hall min-h-[96px] sm:min-h-[102px] px-2 py-2.5 flex flex-col items-center justify-center gap-1 text-center ${
                                  hasAbsenceHighlight
                                    ? 'aurora-hall-hot'
                                    : isCheckedVisual
                                      ? 'aurora-hall-done'
                                      : isEmpty
                                        ? 'aurora-hall-empty'
                                        : roomAbsentOther > 0
                                          ? 'aurora-hall-other-abs'
                                          : ''
                                } ${isActive ? 'aurora-hall-sel' : ''}`}
                              >
                                {badgeAbsCount > 0 && (hasAbsenceHighlight || !isCheckedVisual) ? (
                                  <span
                                    className="aurora-badge-no absolute top-[7px] right-[7px] z-10 min-w-[21px] h-[21px] px-1.5 rounded-full text-[11px] font-extrabold tabular-nums flex items-center justify-center"
                                    title={`غيابات الحصة: ${badgeAbsCount}`}
                                  >
                                    {badgeAbsCount}
                                  </span>
                                ) : isCheckedVisual ? (
                                  <span
                                    className="aurora-badge-ok absolute top-[7px] right-[7px] z-10 w-[21px] h-[21px] rounded-full flex items-center justify-center"
                                    aria-label="تم فحص القاعة"
                                  >
                                    <Check className="w-3 h-3 stroke-[3.2]" />
                                  </span>
                                ) : null}

                                {(room.includes('رسم') ||
                                  room.includes('تشكيل') ||
                                  room.includes('إعلام') ||
                                  room.includes('اعلام') ||
                                  room.includes('معلومات')) && (
                                  <span
                                    className="absolute top-[7px] left-[7px] z-10 text-[13px] leading-none"
                                    title={sessions[0]?.subject || room}
                                    aria-hidden="true"
                                  >
                                    {
                                      getSubjectVisualMeta(
                                        sessions[0]?.subject || room,
                                        sessions[0]?.teacherName
                                      ).emoji
                                    }
                                  </span>
                                )}

                                <span
                                  className={`text-[12px] sm:text-[13px] font-extrabold leading-tight truncate max-w-full ${roomLabelColor}`}
                                >
                                  {room}
                                </span>

                                {isEmpty ? (
                                  <span className="text-xs font-bold text-slate-400 py-1.5">
                                    فارغة
                                  </span>
                                ) : (
                                  <>
                                    <span
                                      className={`text-[20px] sm:text-[22px] font-extrabold tabular-nums leading-[1.2] tracking-tight truncate max-w-full ${classLabelColor}`}
                                    >
                                      {Array.from(new Set(sessions.map((s) => s.classId))).join(' + ')}
                                    </span>
                                    <span className="text-[11px] font-semibold text-slate-300 truncate max-w-full leading-tight">
                                      {sessions.length > 1
                                        ? sessions.map((s) => `أ. ${s.teacherName}`).join(' · ')
                                        : `أ. ${sessions[0]?.teacherName}`}
                                    </span>
                                  </>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {unassignedClasses.length > 0 && (
                <div className="aurora-glass rounded-[18px] p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="text-xs font-bold text-amber-300">
                      أقسام تدرس حاليًا بدون قاعة محددة ({unassignedClasses.length}):
                    </span>
                    {(isOwnerUser || canManageRoomsAndSchedules) && !isTeacherRestricted && (
                      <span className="text-[11px] font-semibold text-slate-300">
                        اضغط مطوّلًا لتحديد القاعة والأستاذ والمادة
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {unassignedClasses.map((s) => (
                      <button
                        key={s.classId}
                        type="button"
                        onPointerDown={(e) => {
                          if ((!isOwnerUser && !canManageRoomsAndSchedules) || isTeacherRestricted) {
                            return;
                          }
                          longPressFiredRef.current = false;
                          clearRoomLongPress();
                          longPressStartRef.current = { x: e.clientX, y: e.clientY };
                          longPressTimerRef.current = window.setTimeout(() => {
                            longPressTimerRef.current = null;
                            longPressFiredRef.current = true;
                            triggerHaptic(30);
                            setQuickEditClassId(s.classId);
                            setQuickEditOpen(true);
                            onEnsureBackGuard?.('capture:edit');
                          }, 450);
                        }}
                        onPointerMove={handleRoomPointerMove}
                        onPointerUp={clearRoomLongPress}
                        onPointerCancel={clearRoomLongPress}
                        onContextMenu={(e) => {
                          if ((isOwnerUser || canManageRoomsAndSchedules) && !isTeacherRestricted) {
                            e.preventDefault();
                          }
                        }}
                        onClick={() => {
                          if (longPressFiredRef.current) {
                            longPressFiredRef.current = false;
                            return;
                          }
                          setBrowseMode('classes');
                          onSelectClass(s.classId);
                          setLetterFilter('');
                          setShowMobileDetail(true);
                        }}
                        className="min-h-[38px] px-2.5 rounded-xl bg-amber-500/15 border border-amber-400/40 text-xs font-bold text-amber-200 hover:bg-amber-500/25 select-none touch-manipulation"
                        style={{ WebkitTouchCallout: 'none' }}
                      >
                        {s.classId} ({s.subject})
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="aurora-glass rounded-[20px] p-3 sm:p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-extrabold text-white">
                  {isTeacherRestricted
                    ? `أقسامك المبرمجة في ح${periodIndex + 1} (${filteredClasses.length})`
                    : `اختر القسم (${state.classes.length} قسمًا)`}
                </h2>
              </div>

              {!isTeacherRestricted && (
                <div className="grid grid-cols-5 gap-1 p-1 bg-black/30 border border-white/10 rounded-[14px]">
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
                      className={`min-h-[36px] rounded-[10px] text-xs font-extrabold transition-all ${
                        levelFilter === lvl.id
                          ? 'bg-gradient-to-br from-[#2dd4a0] to-[#10b981] text-[#022c22]'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {lvl.label}
                    </button>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-3 gap-2 pt-1">
                {filteredClasses.map((c, idx) => {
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
                  const badgeAbsCount =
                    classAbsentInPeriod > 0 ? classAbsentInPeriod : classAbsentOther;
                  const isSelectedClass = c === effectiveClassId;

                  return (
                    <button
                      key={c}
                      type="button"
                      style={{ animationDelay: `${Math.min(idx * 16, 200)}ms` }}
                      onClick={() => {
                        triggerHaptic(12);
                        onSelectClass(c);
                        setLetterFilter('');
                        setSearchQuery('');
                        setShowMobileDetail(true);
                        onEnsureBackGuard?.('capture:detail');
                        warnIfPeriodAlreadyRecorded(c, periodIndex);
                      }}
                      className={`aurora-hall min-h-[76px] p-2.5 flex flex-col items-center justify-center gap-1 text-center ${
                        hasAbsenceHighlight
                          ? 'aurora-hall-hot'
                          : isCheckedVisual
                            ? 'aurora-hall-done'
                            : classAbsentOther > 0
                              ? 'aurora-hall-other-abs'
                              : ''
                      } ${isSelectedClass ? 'aurora-hall-sel' : ''}`}
                    >
                      {badgeAbsCount > 0 && (hasAbsenceHighlight || !isCheckedVisual) ? (
                        <span
                          className="aurora-badge-no absolute top-[6px] right-[6px] z-10 min-w-[20px] h-[20px] px-1 rounded-full text-[11px] font-extrabold tabular-nums flex items-center justify-center"
                          title={`غيابات الحصة: ${badgeAbsCount}`}
                        >
                          {badgeAbsCount}
                        </span>
                      ) : isCheckedVisual ? (
                        <span
                          className="aurora-badge-ok absolute top-[6px] right-[6px] z-10 w-[20px] h-[20px] rounded-full flex items-center justify-center"
                          aria-label="تم الفحص"
                        >
                          <Check className="w-3 h-3 stroke-[3.2]" />
                        </span>
                      ) : null}

                      <span
                        className={`text-lg font-extrabold tabular-nums leading-none ${
                          hasAbsenceHighlight
                            ? 'text-[#ff8fa3]'
                            : isCheckedVisual
                              ? 'text-[#2dd4a0]'
                              : isSelectedClass
                                ? 'text-[#9ac4ff]'
                                : 'text-white'
                        }`}
                      >
                        {c}
                      </span>
                      <span className="text-[11px] font-semibold text-slate-300 tabular-nums">
                        {(studentsByClass.get(c) || []).length} تلميذ
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        <section
          className={`lg:col-span-7 aurora-glass rounded-[22px] p-3.5 sm:p-4 space-y-4 ${
            showMobileDetail ? 'block' : 'hidden lg:block'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/10">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setShowMobileDetail(false)}
                className="lg:hidden tactile-press min-h-[44px] px-3.5 rounded-[14px] bg-gradient-to-br from-[#5b9bff] to-[#2563eb] text-white text-xs sm:text-sm font-extrabold flex items-center gap-1.5 whitespace-nowrap shadow-[0_6px_18px_rgba(37,99,235,0.4)] shrink-0"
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
                <SubjectEmblem
                  subject={activeSession.subject}
                  teacherName={activeSession.teacherName}
                  size="sm"
                />
                <div className="min-w-0">
                  <div className="text-sm font-extrabold text-white truncate">
                    الأستاذ: {activeSession.teacherName}
                  </div>
                  <div className="text-xs font-semibold text-slate-400">
                    {activeSession.subject}
                    {'kind' in activeSession && activeSession.kind === 'مزدوج'
                      ? ' · فوج مزدوج'
                      : ''}{' '}
                    · الحصة ح{periodIndex + 1}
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

      {/* Owner-only long-press bottom sheet: change class or room for this period */}
      {isOwnerUser && ownerSheetRoom && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end justify-center"
          role="dialog"
          aria-modal="true"
          onClick={() => setOwnerSheetRoom(null)}
        >
          <div
            className="aurora-sheet w-full max-w-lg rounded-t-[28px] px-4 pt-3 pb-7 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-white/30 mx-auto" aria-hidden="true" />

            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base font-extrabold text-white">
                  تغيير القسم أو القاعة — {ownerSheetRoom.room}
                </h3>
                <p className="text-xs font-semibold text-slate-300 mt-0.5">
                  {ownerSheetRoom.sessions.length > 0
                    ? `القسم الحالي: ${ownerSheetRoom.sessions.map((s) => s.classId).join(' + ')} · أ. ${ownerSheetRoom.sessions[0].teacherName} · الحصة ح${periodIndex + 1}`
                    : `قاعة فارغة خلال الحصة ح${periodIndex + 1}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOwnerSheetRoom(null)}
                aria-label="إغلاق"
                className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/15 text-slate-200 flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {ownerSheetRoom.sessions.length > 0 && (
              <div className="rounded-2xl bg-white/[0.05] border border-white/10 p-3 space-y-2.5">
                <label className="block text-xs font-extrabold text-cyan-300">
                  نقل قسم {ownerSheetRoom.sessions[0].classId} إلى قاعة أخرى (ح{periodIndex + 1} فقط):
                </label>
                <div className="flex items-center gap-2">
                  <select
                    value={ownerMoveToRoom}
                    onChange={(e) => setOwnerMoveToRoom(e.target.value)}
                    className="flex-1 min-h-[42px] px-3 rounded-xl bg-[#090f1d] border border-white/15 text-xs font-bold text-white"
                  >
                    <option value="غير محددة">غير محددة</option>
                    {rooms.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!ownerMoveToRoom || ownerMoveToRoom === ownerSheetRoom.room}
                    onClick={() =>
                      handleOwnerApplyRoomChange(ownerSheetRoom.sessions[0].classId, ownerMoveToRoom)
                    }
                    className="min-h-[42px] px-4 rounded-xl bg-gradient-to-br from-[#2dd4a0] to-[#10b981] text-[#022c22] text-xs font-extrabold disabled:opacity-40 whitespace-nowrap"
                  >
                    تغيير
                  </button>
                </div>
              </div>
            )}

            <div className="rounded-2xl bg-white/[0.05] border border-white/10 p-3 space-y-2.5">
              <label className="block text-xs font-extrabold text-[#9ac4ff]">
                تعيين قسم آخر داخل {ownerSheetRoom.room} (ح{periodIndex + 1} فقط):
              </label>
              <div className="flex items-center gap-2">
                <select
                  value={ownerAssignClassId}
                  onChange={(e) => setOwnerAssignClassId(e.target.value)}
                  className="flex-1 min-h-[42px] px-3 rounded-xl bg-[#090f1d] border border-white/15 text-xs font-bold text-white"
                >
                  {state.classes.map((cid) => (
                    <option key={cid} value={cid}>
                      {cid}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!ownerAssignClassId}
                  onClick={() =>
                    handleOwnerApplyRoomChange(ownerAssignClassId, ownerSheetRoom.room)
                  }
                  className="min-h-[42px] px-4 rounded-xl bg-gradient-to-br from-[#5b9bff] to-[#2563eb] text-white text-xs font-extrabold disabled:opacity-40 whitespace-nowrap"
                >
                  تطبيق
                </button>
              </div>
            </div>

            <div className="grid gap-2">
              {ownerSheetRoom.sessions[0]?.classId && (
                <button
                  type="button"
                  onClick={() => {
                    const cid = ownerSheetRoom.sessions[0].classId;
                    setOwnerSheetRoom(null);
                    setQuickEditClassId(cid);
                    setQuickEditOpen(true);
                    onEnsureBackGuard?.('capture:edit');
                  }}
                  className="w-full min-h-[48px] px-3.5 rounded-2xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 text-sm font-bold text-white flex items-center gap-3 text-right transition-colors"
                >
                  <span className="w-9 h-9 rounded-xl bg-sky-500/15 text-sky-300 flex items-center justify-center shrink-0">
                    <Pencil className="w-4 h-4" />
                  </span>
                  <span>تعديل كامل للحصة (القسم / القاعة / الأستاذ)</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  const targetRoom = ownerSheetRoom.room;
                  setOwnerSheetRoom(null);
                  openRoom(targetRoom);
                }}
                className="w-full min-h-[48px] px-3.5 rounded-2xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 text-sm font-bold text-white flex items-center gap-3 text-right transition-colors"
              >
                <span className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-300 flex items-center justify-center shrink-0">
                  <DoorOpen className="w-4 h-4" />
                </span>
                <span>فتح القاعة لتسجيل الغياب</span>
              </button>

              {ownerSheetRoom.sessions[0]?.classId && (
                <button
                  type="button"
                  onClick={() => {
                    const cid = ownerSheetRoom.sessions[0].classId;
                    setOwnerSheetRoom(null);
                    onOpenSmartSchedule('teachers', cid);
                  }}
                  className="w-full min-h-[48px] px-3.5 rounded-2xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 text-sm font-bold text-white flex items-center gap-3 text-right transition-colors"
                >
                  <span className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-300 flex items-center justify-center shrink-0">
                    <ArrowLeftRight className="w-4 h-4" />
                  </span>
                  <span>تبديل الأساتذة في جدول الأسبوع</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {quickEditOpen && (quickEditClassId || effectiveClassId) && (
        <QuickSlotEditModal
          isOpen={true}
          onClose={() => {
            setQuickEditOpen(false);
            setQuickEditClassId(null);
          }}
          state={state}
          classId={quickEditClassId || effectiveClassId}
          dayIndex={activeDayIndex}
          periodIndex={periodIndex}
          onSaveSlot={(input) => {
            onSaveQuickSlot(input);
            setQuickEditOpen(false);
            setQuickEditClassId(null);
          }}
          onOpenTeacherSwap={() =>
            onOpenSmartSchedule('teachers', quickEditClassId || effectiveClassId)
          }
        />
      )}
    </div>
  );
};
