import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowLeftRight,
  BookOpen,
  Building2,
  Calendar,
  CalendarDays,
  Check,
  History,
  Lock,
  PauseCircle,
  Pencil,
  PlayCircle,
  Plus,
  RotateCcw,
  Search,
  Upload,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { PERIODS, SCHOOL_DAYS } from '../data/schoolData';
import type {
  AppState,
  AuditLogAction,
  QuickSlotEditInput,
  ResidenceType,
  TeacherSwapMode,
} from '../types/attendance';
import {
  compareClassIds,
  getSlotSecondaryTeacherId,
  getSlotTeacherId,
  getTeacherDayPeriods,
  hasCustomScheduleChanges,
  normalizeArabicText,
  resolveAssignments,
  resolveClassSchedules,
  resolveRooms,
  resolveSubjects,
  resolveSupervisors,
  resolveTeachers,
} from '../utils/attendanceLogic';
import { readTextFileSmart } from '../utils/backupCodec';
import { parseTeachersCsvOrText } from '../utils/csvImporter';
import type { ImportedDocxStudent } from '../utils/docxImporter';
import { QuickSlotEditModal } from './QuickSlotEditModal';
import { StudentsView } from './StudentsView';

export type ManagementSectionId = 'students' | 'staff_rooms' | 'schedule';

interface ManagementViewProps {
  state: AppState;
  activeDate: string;
  canManageStudentsAndRoster: boolean;
  canManageRoomsAndSchedules: boolean;
  // Section 1: Students (passed through to StudentsView)
  onToggleResidence: (studentId: string) => void;
  onAddStudent: (name: string, classId: string, residence: ResidenceType) => void;
  onEditStudentName: (studentId: string, newName: string) => void;
  onTransferStudentClass: (studentId: string, newClassId: string) => void;
  onArchiveStudent: (studentId: string, reason: 'removal' | 'transfer_out') => void;
  onRestoreArchivedStudent: (studentId: string) => void;
  onReplaceStudentsFromDocx: (list: ImportedDocxStudent[]) => void;
  onImportStudentsBulk: (
    rows: Array<{ name: string; classId: string; residence: ResidenceType }>,
    mode: 'merge' | 'replace'
  ) => void;
  onExportBackupJson: () => void;
  onShareOrCopyBackupJson: () => void;
  onImportBackupJson: (file: File) => void;
  onImportBackupText: (rawText: string) => { ok: boolean; error?: string };
  onOpenSmartSchedule: (initialTab?: 'teachers' | 'class_grid', classId?: string) => void;
  onUpdateSupervisorsList: (names: string[]) => void;
  // Section 2: Teachers, Supervisors, Classes, Rooms & Substitutions
  onAddOfficialTeacher: (name: string, subject: string, assignedClassIds?: string[]) => void;
  onEditTeacher: (
    teacherId: string,
    name: string,
    subject: string,
    assignedClassIds: string[]
  ) => void;
  onSetTeacherStatus: (
    teacherId: string,
    patch: { suspended?: boolean; archived?: boolean }
  ) => void;
  onImportTeachersBulk: (
    rows: Array<{ name: string; subject: string }>,
    mode: 'merge' | 'replace'
  ) => void;
  onAddSupervisor: (name: string) => void;
  onEditSupervisor: (supervisorId: string, name: string) => void;
  onSetSupervisorStatus: (
    supervisorId: string,
    patch: { suspended?: boolean; archived?: boolean }
  ) => void;
  onAddClass: (classId: string) => void;
  onRenameClass: (oldClassId: string, newClassId: string) => void;
  onArchiveClass: (classId: string, reason?: string) => void;
  onRestoreClass: (classId: string) => void;
  onAddRoom: (roomName: string) => void;
  onRenameRoom: (oldRoom: string, newRoom: string) => void;
  onArchiveRoom: (roomName: string, reason?: string) => void;
  onRestoreRoom: (roomName: string) => void;
  onSaveSubstitution: (input: {
    dateISO: string;
    absentTeacherId: string;
    substituteTeacherId: string;
    periodIndices?: number[];
    note?: string;
  }) => void;
  onRevokeSubstitution: (subId: string) => void;
  // Section 3: Schedule
  onSaveSlot: (input: QuickSlotEditInput) => void;
  onSwapScheduleSlots: (
    classId: string,
    slotA: { dayIndex: number; periodIndex: number },
    slotB: { dayIndex: number; periodIndex: number }
  ) => void;
  onSwapTeachers: (
    fromTeacherId: string,
    toTeacherId: string,
    mode: TeacherSwapMode,
    assignmentKeysToMove?: string[]
  ) => void;
  onResetScheduleCustomizations: () => void;
  onNotify: (text: string, tone?: 'info' | 'success' | 'warning') => void;
}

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

function getAuditBadge(action: AuditLogAction): { label: string; cls: string } {
  switch (action) {
    case 'admin_student':
      return { label: 'التلاميذ', cls: 'bg-sky-500/20 border-sky-400/45 text-sky-200' };
    case 'admin_teacher':
      return { label: 'الطاقم', cls: 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200' };
    case 'admin_room':
      return { label: 'القاعات والأقسام', cls: 'bg-amber-500/20 border-amber-400/45 text-amber-200' };
    case 'admin_schedule':
      return { label: 'الجدول', cls: 'bg-purple-500/20 border-purple-400/45 text-purple-200' };
    case 'mark_absent':
      return { label: 'تسجيل غياب', cls: 'bg-rose-500/20 border-rose-500/45 text-rose-200' };
    case 'justify':
      return { label: 'تبرير غياب', cls: 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200' };
    case 'unjustify':
      return { label: 'إلغاء تبرير', cls: 'bg-amber-500/20 border-amber-400/45 text-amber-200' };
    case 'undo':
      return { label: 'تسجيل حاضر', cls: 'bg-sky-500/20 border-sky-400/45 text-sky-200' };
    default:
      return { label: 'تعديل حصص', cls: 'bg-indigo-500/20 border-indigo-400/45 text-indigo-200' };
  }
}

export const ManagementView: React.FC<ManagementViewProps> = ({
  state,
  activeDate,
  canManageStudentsAndRoster,
  canManageRoomsAndSchedules,
  onToggleResidence,
  onAddStudent,
  onEditStudentName,
  onTransferStudentClass,
  onArchiveStudent,
  onRestoreArchivedStudent,
  onReplaceStudentsFromDocx,
  onImportStudentsBulk,
  onExportBackupJson,
  onShareOrCopyBackupJson,
  onImportBackupJson,
  onImportBackupText,
  onOpenSmartSchedule,
  onUpdateSupervisorsList,
  onAddOfficialTeacher,
  onEditTeacher,
  onSetTeacherStatus,
  onImportTeachersBulk,
  onAddSupervisor,
  onEditSupervisor,
  onSetSupervisorStatus,
  onAddClass,
  onRenameClass,
  onArchiveClass,
  onRestoreClass,
  onAddRoom,
  onRenameRoom,
  onArchiveRoom,
  onRestoreRoom,
  onSaveSubstitution,
  onRevokeSubstitution,
  onSaveSlot,
  onSwapScheduleSlots,
  onSwapTeachers,
  onResetScheduleCustomizations,
  onNotify,
}) => {
  const defaultSection: ManagementSectionId = canManageStudentsAndRoster
    ? 'students'
    : 'staff_rooms';
  const [activeSection, setActiveSection] = useState<ManagementSectionId>(defaultSection);

  useEffect(() => {
    if (activeSection === 'students' && !canManageStudentsAndRoster) {
      setActiveSection('staff_rooms');
    } else if (activeSection !== 'students' && !canManageRoomsAndSchedules) {
      setActiveSection('students');
    }
  }, [activeSection, canManageStudentsAndRoster, canManageRoomsAndSchedules]);

  // Teachers state
  const allTeachers = useMemo(() => resolveTeachers(state, true), [state]);
  const activeTeachers = useMemo(() => resolveTeachers(state, false), [state]);
  const assignments = useMemo(() => resolveAssignments(state), [state]);
  const subjectsList = useMemo(() => resolveSubjects(state), [state]);
  const allSupervisors = useMemo(() => resolveSupervisors(state, true), [state]);
  const activeRooms = useMemo(() => resolveRooms(state, false), [state]);
  const archivedClassesList = useMemo(
    () => Object.values(state.archivedClasses || {}).sort((a, b) => compareClassIds(a.id, b.id)),
    [state.archivedClasses]
  );
  const archivedRoomsList = useMemo(
    () => Object.values(state.archivedRooms || {}),
    [state.archivedRooms]
  );
  const schedules = useMemo(() => resolveClassSchedules(state), [state]);
  const hasCustomSchedule = useMemo(() => hasCustomScheduleChanges(state), [state]);

  // Add teacher form
  const [newTeacherName, setNewTeacherName] = useState('');
  const [newTeacherSubject, setNewTeacherSubject] = useState(subjectsList[0] || 'لغة عربية');
  const [newTeacherCustomSubject, setNewTeacherCustomSubject] = useState('');
  const [newTeacherClasses, setNewTeacherClasses] = useState<string[]>([]);
  const [teacherStatusFilter, setTeacherStatusFilter] = useState<
    'all' | 'active' | 'suspended' | 'archived'
  >('active');
  const [teacherSearch, setTeacherSearch] = useState('');
  const [editingTeacherId, setEditingTeacherId] = useState<string | null>(null);
  const [editTeacherName, setEditTeacherName] = useState('');
  const [editTeacherSubject, setEditTeacherSubject] = useState('');
  const [editTeacherClasses, setEditTeacherClasses] = useState<string[]>([]);
  const [confirmArchiveTeacherId, setConfirmArchiveTeacherId] = useState<string | null>(null);
  const [teacherCsvOpen, setTeacherCsvOpen] = useState(false);
  const [teacherCsvText, setTeacherCsvText] = useState('');

  // Supervisors form
  const [newSupervisorName, setNewSupervisorName] = useState('');
  const [editingSupervisorId, setEditingSupervisorId] = useState<string | null>(null);
  const [editSupervisorName, setEditSupervisorName] = useState('');
  const [confirmArchiveSupId, setConfirmArchiveSupId] = useState<string | null>(null);

  // Classes & Rooms forms
  const [newClassIdInput, setNewClassIdInput] = useState('');
  const [editingClassId, setEditingClassId] = useState<string | null>(null);
  const [editClassNameInput, setEditClassNameInput] = useState('');
  const [confirmArchiveClassId, setConfirmArchiveClassId] = useState<string | null>(null);
  const [newRoomInput, setNewRoomInput] = useState('');
  const [editingRoomName, setEditingRoomName] = useState<string | null>(null);
  const [editRoomInput, setEditRoomInput] = useState('');
  const [confirmArchiveRoomName, setConfirmArchiveRoomName] = useState<string | null>(null);

  // Temporary Substitution form
  const [subDate, setSubDate] = useState(activeDate);
  const [subAbsentId, setSubAbsentId] = useState('');
  const [subSubstituteId, setSubSubstituteId] = useState('');
  const [subPeriodIndices, setSubPeriodIndices] = useState<number[]>([]);
  const [subNote, setSubNote] = useState('');

  useEffect(() => {
    setSubDate(activeDate);
  }, [activeDate]);

  useEffect(() => {
    if (!subAbsentId && activeTeachers.length >= 2) {
      setSubAbsentId(activeTeachers[0].id);
      setSubSubstituteId(activeTeachers[1].id);
    }
  }, [activeTeachers, subAbsentId]);

  const absentTeacherDayPeriods = useMemo(() => {
    if (!subAbsentId || !subDate) return [];
    return getTeacherDayPeriods(subAbsentId, subDate, state);
  }, [subAbsentId, subDate, state]);

  // Schedule section state
  const [schedClassId, setSchedClassId] = useState<string>(state.classes[0] || '1م1');
  const [schedMode, setSchedMode] = useState<'edit' | 'swap_slots'>('edit');
  const [editingCell, setEditingCell] = useState<{ dayIndex: number; periodIndex: number } | null>(
    null
  );
  const [swapFirstCell, setSwapFirstCell] = useState<{
    dayIndex: number;
    periodIndex: number;
  } | null>(null);
  const [quickRoomCell, setQuickRoomCell] = useState<{
    dayIndex: number;
    periodIndex: number;
  } | null>(null);
  const [quickRoomValue, setQuickRoomValue] = useState<string>('غير محددة');
  const [swapFromTid, setSwapFromTid] = useState('');
  const [swapToTid, setSwapToTid] = useState('');
  const [swapTeacherMode, setSwapTeacherMode] = useState<TeacherSwapMode>('swap');
  const [swapAssignmentKeys, setSwapAssignmentKeys] = useState<string[]>([]);
  const [confirmResetSched, setConfirmResetSched] = useState(false);

  useEffect(() => {
    if (state.classes.length > 0 && !state.classes.includes(schedClassId)) {
      setSchedClassId(state.classes[0]);
    }
  }, [state.classes, schedClassId]);

  useEffect(() => {
    if (!swapFromTid && activeTeachers.length >= 2) {
      setSwapFromTid(activeTeachers[0].id);
      setSwapToTid(activeTeachers[1].id);
    }
  }, [activeTeachers, swapFromTid]);

  // Audit Log Viewer state
  const [auditDate, setAuditDate] = useState(activeDate);
  const [auditFilter, setAuditFilter] = useState<
    'all' | 'admin_student' | 'admin_teacher' | 'admin_room' | 'admin_schedule' | 'absences'
  >('all');
  const [auditSearch, setAuditSearch] = useState('');

  useEffect(() => {
    setAuditDate(activeDate);
  }, [activeDate]);

  const teacherClassesMap = useMemo(() => {
    const map = new Map<string, Array<{ key: string; classId: string; subject: string }>>();
    for (const [key, tid] of Object.entries(assignments)) {
      if (!tid) continue;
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

  const filteredTeachers = useMemo(() => {
    const q = normalizeArabicText(teacherSearch);
    return allTeachers.filter((t) => {
      if (teacherStatusFilter === 'active' && (t.suspended || t.archived)) return false;
      if (teacherStatusFilter === 'suspended' && !t.suspended) return false;
      if (teacherStatusFilter === 'archived' && !t.archived) return false;
      if (!q) return true;
      return (
        normalizeArabicText(t.name).includes(q) || normalizeArabicText(t.subject || '').includes(q)
      );
    });
  }, [allTeachers, teacherStatusFilter, teacherSearch]);

  const activeStudentsByClass = useMemo(() => {
    const map = new Map<string, number>();
    for (const st of state.students) {
      map.set(st.classId, (map.get(st.classId) || 0) + 1);
    }
    return map;
  }, [state.students]);

  const sortedSubstitutions = useMemo(
    () =>
      [...(state.teacherSubstitutions || [])].sort(
        (a, b) => Number(b.active) - Number(a.active) || b.createdAtMs - a.createdAtMs
      ),
    [state.teacherSubstitutions]
  );

  const teacherNameById = useMemo(
    () => new Map(allTeachers.map((t) => [t.id, t])),
    [allTeachers]
  );

  const auditLogs = useMemo(() => {
    const list = state.dailyRecords[auditDate]?.auditLogs || [];
    const q = normalizeArabicText(auditSearch);
    return [...list]
      .sort((a, b) => b.timestampMs - a.timestampMs)
      .filter((log) => {
        if (auditFilter === 'absences') {
          if (log.action.startsWith('admin_')) return false;
        } else if (auditFilter !== 'all' && log.action !== auditFilter) {
          return false;
        }
        if (!q) return true;
        return (
          normalizeArabicText(log.studentName).includes(q) ||
          normalizeArabicText(log.actorName).includes(q) ||
          normalizeArabicText(log.classId).includes(q) ||
          normalizeArabicText(log.details || '').includes(q)
        );
      });
  }, [state.dailyRecords, auditDate, auditFilter, auditSearch]);

  const parsedTeacherCsvPreview = useMemo(
    () => (teacherCsvText.trim() ? parseTeachersCsvOrText(teacherCsvText) : []),
    [teacherCsvText]
  );

  if (!canManageStudentsAndRoster && !canManageRoomsAndSchedules) {
    return (
      <div className="bg-[#0f172a] border border-slate-800 rounded-2xl p-6 text-center space-y-2">
        <Lock className="w-7 h-7 text-amber-400 mx-auto" />
        <p className="text-sm font-extrabold text-white">
          قسم الإدارة مخصص فقط لحاملي صلاحية إدارة التلاميذ أو الجداول والقاعات.
        </p>
      </div>
    );
  }

  const startEditTeacher = (teacherId: string) => {
    const t = allTeachers.find((x) => x.id === teacherId);
    if (!t) return;
    const assigned = (teacherClassesMap.get(teacherId) || []).map((x) => x.classId);
    setEditingTeacherId(teacherId);
    setEditTeacherName(t.name);
    setEditTeacherSubject(t.subject);
    setEditTeacherClasses(Array.from(new Set(assigned)));
  };

  const handleCreateTeacher = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newTeacherName.trim();
    const effectiveSubj =
      newTeacherSubject === '__custom__' ? newTeacherCustomSubject.trim() : newTeacherSubject;
    if (cleanName.length < 2) {
      onNotify('أدخل اسم الأستاذ الكامل (حرفين على الأقل).', 'warning');
      return;
    }
    onAddOfficialTeacher(cleanName, effectiveSubj || 'مادة عامة', newTeacherClasses);
    setNewTeacherName('');
    setNewTeacherCustomSubject('');
    setNewTeacherClasses([]);
  };

  const handleScheduleCellClick = (dayIndex: number, periodIndex: number) => {
    if (schedMode === 'swap_slots') {
      if (!swapFirstCell) {
        setSwapFirstCell({ dayIndex, periodIndex });
        return;
      }
      if (swapFirstCell.dayIndex === dayIndex && swapFirstCell.periodIndex === periodIndex) {
        setSwapFirstCell(null);
        return;
      }
      onSwapScheduleSlots(schedClassId, swapFirstCell, { dayIndex, periodIndex });
      setSwapFirstCell(null);
      return;
    }
    setEditingCell({ dayIndex, periodIndex });
  };

  const handleQuickRoomChange = () => {
    if (!quickRoomCell) return;
    const slot = schedules[schedClassId]?.[quickRoomCell.dayIndex]?.[quickRoomCell.periodIndex];
    if (!slot) {
      onNotify('هذه الحصة فارغة — اضغط عليها في الشبكة لإضافة مادة وأستاذ أولًا.', 'warning');
      return;
    }
    onSaveSlot({
      classId: schedClassId,
      dayIndex: quickRoomCell.dayIndex,
      periodIndex: quickRoomCell.periodIndex,
      subject: slot.subject,
      room: quickRoomValue,
      teacherId: getSlotTeacherId(schedClassId, slot, assignments) || '',
      kind: slot.kind === 'مزدوج' ? 'مزدوج' : 'عادي',
      secondarySubject: slot.secondarySubject,
      secondaryRoom: slot.secondaryRoom,
      secondaryTeacherId: getSlotSecondaryTeacherId(schedClassId, slot, assignments) || '',
      applyTeacherWholeWeek: false,
    });
    setQuickRoomCell(null);
  };

  const fromTeacherAssignments = teacherClassesMap.get(swapFromTid) || [];
  const toTeacherAssignments = teacherClassesMap.get(swapToTid) || [];
  const schedMatrix = schedules[schedClassId] || [];

  return (
    <div className="space-y-4">
      {/* Unified Management Header & 3 Sections Switcher */}
      <div className="bg-[#0f172a] border border-slate-800 rounded-2xl p-3 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-white flex items-center gap-2">
              <Users className="w-5 h-5 text-emerald-400 shrink-0" />
              <span>إدارة المؤسسة والموسم الدراسي</span>
            </h2>
            <p className="text-xs font-semibold text-slate-400">
              كل التعديلات تُحفظ دون حذف أي سجل تاريخي وتُوثَّق تلقائيًا في سجل التعديلات.
            </p>
          </div>
          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-xl">
            {canManageStudentsAndRoster && (
              <button
                type="button"
                onClick={() => setActiveSection('students')}
                className={`min-h-[38px] px-3.5 rounded-lg text-xs font-extrabold whitespace-nowrap flex items-center gap-1.5 transition-colors ${
                  activeSection === 'students'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Users className="w-4 h-4 shrink-0" />
                <span>1) التلاميذ</span>
              </button>
            )}
            {canManageRoomsAndSchedules && (
              <>
                <button
                  type="button"
                  onClick={() => setActiveSection('staff_rooms')}
                  className={`min-h-[38px] px-3.5 rounded-lg text-xs font-extrabold whitespace-nowrap flex items-center gap-1.5 transition-colors ${
                    activeSection === 'staff_rooms'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Building2 className="w-4 h-4 shrink-0" />
                  <span>2) الأساتذة والقاعات</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSection('schedule')}
                  className={`min-h-[38px] px-3.5 rounded-lg text-xs font-extrabold whitespace-nowrap flex items-center gap-1.5 transition-colors ${
                    activeSection === 'schedule'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <CalendarDays className="w-4 h-4 shrink-0" />
                  <span>3) الجدول</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* SECTION 1: STUDENTS */}
      {activeSection === 'students' && canManageStudentsAndRoster && (
        <StudentsView
          state={state}
          canManageAdminEdits={canManageStudentsAndRoster}
          canManageRoomsAndSchedules={canManageRoomsAndSchedules}
          hideSupervisorsSection
          hideScheduleButton
          onToggleResidence={onToggleResidence}
          onAddStudent={onAddStudent}
          onEditStudentName={onEditStudentName}
          onTransferStudentClass={onTransferStudentClass}
          onArchiveStudent={onArchiveStudent}
          onRestoreArchivedStudent={onRestoreArchivedStudent}
          onReplaceStudentsFromDocx={onReplaceStudentsFromDocx}
          onImportStudentsBulk={onImportStudentsBulk}
          onExportBackupJson={onExportBackupJson}
          onShareOrCopyBackupJson={onShareOrCopyBackupJson}
          onImportBackupJson={onImportBackupJson}
          onImportBackupText={onImportBackupText}
          onOpenSmartSchedule={onOpenSmartSchedule}
          onUpdateSupervisorsList={onUpdateSupervisorsList}
          onNotify={onNotify}
        />
      )}

      {/* SECTION 2: TEACHERS, SUPERVISORS, CLASSES, ROOMS & SUBSTITUTIONS */}
      {activeSection === 'staff_rooms' && canManageRoomsAndSchedules && (
        <div className="space-y-4">
          {/* 2.A Teachers Management */}
          <div className="bg-[#0f172a] border border-slate-800 rounded-2xl p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm sm:text-base font-extrabold text-white flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>الأساتذة وإسناد الأقسام ({activeTeachers.length} نشط)</span>
                </h3>
                <p className="text-xs font-semibold text-slate-400">
                  إضافة أستاذ، تعديل مادته وأقسامه المسندة، إيقافه مؤقتًا أو أرشفته دون مسح سجلاته السابقة.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTeacherCsvOpen((v) => !v)}
                className="min-h-[38px] px-3 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/40 text-sky-200 text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap"
              >
                <Upload className="w-4 h-4 shrink-0" />
                <span>استيراد جماعي (CSV)</span>
              </button>
            </div>

            {teacherCsvOpen && (
              <div className="bg-slate-950 border border-sky-500/35 rounded-xl p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-sky-200">
                    الصق قائمة الأساتذة (سطر لكل أستاذ: الاسم، المادة) أو اختر ملف CSV/TXT:
                  </span>
                  <label className="min-h-[34px] px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
                    <Upload className="w-3.5 h-3.5" />
                    <span>اختر ملف</span>
                    <input
                      type="file"
                      accept=".csv,.txt"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (!f) return;
                        try {
                          const txt = await readTextFileSmart(f);
                          setTeacherCsvText(txt);
                        } catch {
                          onNotify('تعذر قراءة الملف.', 'warning');
                        }
                      }}
                    />
                  </label>
                </div>
                <textarea
                  rows={4}
                  value={teacherCsvText}
                  onChange={(e) => setTeacherCsvText(e.target.value)}
                  placeholder="مثال:&#10;بن علي كريم، رياضيات&#10;صادقي سعاد، لغة عربية"
                  className="w-full p-2.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-semibold text-white"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-400">
                    تم التعرف على <span className="font-mono-num text-emerald-300">{parsedTeacherCsvPreview.length}</span> أستاذًا
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={parsedTeacherCsvPreview.length === 0}
                      onClick={() => {
                        onImportTeachersBulk(parsedTeacherCsvPreview, 'merge');
                        setTeacherCsvText('');
                        setTeacherCsvOpen(false);
                      }}
                      className="min-h-[36px] px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 text-xs font-extrabold whitespace-nowrap"
                    >
                      دمج وإضافة
                    </button>
                    <button
                      type="button"
                      onClick={() => setTeacherCsvOpen(false)}
                      className="min-h-[36px] px-3 rounded-lg bg-slate-800 text-slate-300 text-xs font-bold whitespace-nowrap"
                    >
                      إغلاق
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Add Teacher Form */}
            <form
              onSubmit={handleCreateTeacher}
              className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 space-y-2.5"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={newTeacherName}
                  onChange={(e) => setNewTeacherName(e.target.value)}
                  placeholder="اسم ولقب الأستاذ الجديد..."
                  className="min-h-[42px] px-3 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold text-white placeholder:text-slate-500"
                />
                <select
                  value={newTeacherSubject}
                  onChange={(e) => setNewTeacherSubject(e.target.value)}
                  className="min-h-[42px] px-3 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold text-white"
                >
                  {subjectsList.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                  <option value="__custom__">+ مادة أخرى...</option>
                </select>
                {newTeacherSubject === '__custom__' ? (
                  <input
                    type="text"
                    value={newTeacherCustomSubject}
                    onChange={(e) => setNewTeacherCustomSubject(e.target.value)}
                    placeholder="اكتب اسم المادة..."
                    className="min-h-[42px] px-3 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold text-white"
                  />
                ) : (
                  <button
                    type="submit"
                    className="min-h-[42px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <UserPlus className="w-4 h-4 shrink-0" />
                    <span>إضافة أستاذ</span>
                  </button>
                )}
              </div>
              {newTeacherSubject === '__custom__' && (
                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="min-h-[40px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <UserPlus className="w-4 h-4 shrink-0" />
                    <span>إضافة أستاذ</span>
                  </button>
                </div>
              )}
              <div className="space-y-1">
                <div className="text-[11px] font-bold text-slate-400">
                  الأقسام المسندة مبدئيًا (اختياري):
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {state.classes.map((cls) => {
                    const checked = newTeacherClasses.includes(cls);
                    return (
                      <button
                        key={cls}
                        type="button"
                        onClick={() =>
                          setNewTeacherClasses((prev) =>
                            prev.includes(cls) ? prev.filter((c) => c !== cls) : [...prev, cls]
                          )
                        }
                        className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-mono-num font-extrabold border transition-colors ${
                          checked
                            ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                            : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
                        }`}
                      >
                        {cls}
                      </button>
                    );
                  })}
                </div>
              </div>
            </form>

            {/* Filter & Search Teachers */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'active', label: 'النشطون' },
                    { id: 'all', label: 'الكل' },
                    { id: 'suspended', label: 'الموقوفون' },
                    { id: 'archived', label: 'المؤرشفون' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setTeacherStatusFilter(f.id)}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-extrabold border whitespace-nowrap ${
                      teacherStatusFilter === f.id
                        ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                        : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <div className="relative min-w-[200px] sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={teacherSearch}
                  onChange={(e) => setTeacherSearch(e.target.value)}
                  placeholder="بحث بالاسم أو المادة..."
                  className="w-full min-h-[38px] pr-8 pl-3 rounded-xl bg-slate-950 border border-slate-700 text-xs font-semibold text-white placeholder:text-slate-500"
                />
              </div>
            </div>

            {/* Teachers List */}
            <div className="divide-y divide-slate-800 border border-slate-800 rounded-xl overflow-hidden max-h-[460px] overflow-y-auto">
              {filteredTeachers.length === 0 ? (
                <div className="p-6 text-center text-xs font-semibold text-slate-400 bg-slate-950/50">
                  لا يوجد أساتذة مطابقون لهذا الفلتر.
                </div>
              ) : (
                filteredTeachers.map((t) => {
                  const assigned = teacherClassesMap.get(t.id) || [];
                  const isEditing = editingTeacherId === t.id;
                  return (
                    <div key={t.id} className="p-3 bg-slate-900/50 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-extrabold text-white">{t.name}</span>
                            <span className="px-2 py-0.5 rounded-lg bg-sky-500/15 border border-sky-400/35 text-sky-200 text-[11px] font-bold">
                              {t.subject}
                            </span>
                            {t.suspended && !t.archived && (
                              <span className="px-2 py-0.5 rounded-lg bg-amber-500/20 border border-amber-400/45 text-amber-200 text-[11px] font-extrabold">
                                موقوف مؤقتًا
                              </span>
                            )}
                            {t.archived && (
                              <span className="px-2 py-0.5 rounded-lg bg-rose-500/20 border border-rose-400/45 text-rose-200 text-[11px] font-extrabold">
                                مؤرشف {t.archivedAt ? `(${t.archivedAt})` : ''}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-semibold text-slate-400 flex flex-wrap items-center gap-1">
                            <span>الأقسام المسندة:</span>
                            {assigned.length === 0 ? (
                              <span className="text-slate-500">لا توجد أقسام مسندة حاليًا</span>
                            ) : (
                              assigned.map((a) => (
                                <span
                                  key={a.key}
                                  className="font-mono-num px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 text-[10px]"
                                >
                                  {a.classId}
                                </span>
                              ))
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              isEditing ? setEditingTeacherId(null) : startEditTeacher(t.id)
                            }
                            className="min-h-[34px] px-2.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/40 text-sky-200 text-xs font-extrabold flex items-center gap-1 whitespace-nowrap"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>{isEditing ? 'إغلاق' : 'تعديل'}</span>
                          </button>

                          {!t.archived && (
                            <button
                              type="button"
                              onClick={() =>
                                onSetTeacherStatus(t.id, { suspended: !t.suspended })
                              }
                              className={`min-h-[34px] px-2.5 rounded-lg border text-xs font-extrabold flex items-center gap-1 whitespace-nowrap ${
                                t.suspended
                                  ? 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-400/40 text-emerald-200'
                                  : 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-400/40 text-amber-200'
                              }`}
                            >
                              {t.suspended ? (
                                <>
                                  <PlayCircle className="w-3.5 h-3.5" />
                                  <span>تفعيل</span>
                                </>
                              ) : (
                                <>
                                  <PauseCircle className="w-3.5 h-3.5" />
                                  <span>إيقاف</span>
                                </>
                              )}
                            </button>
                          )}

                          {t.archived ? (
                            <button
                              type="button"
                              onClick={() =>
                                onSetTeacherStatus(t.id, { archived: false, suspended: false })
                              }
                              className="min-h-[34px] px-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold flex items-center gap-1 whitespace-nowrap"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>استرجاع</span>
                            </button>
                          ) : confirmArchiveTeacherId === t.id ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  onSetTeacherStatus(t.id, { archived: true });
                                  setConfirmArchiveTeacherId(null);
                                }}
                                className="min-h-[34px] px-2.5 rounded-lg bg-rose-500 text-white text-xs font-extrabold whitespace-nowrap"
                              >
                                تأكيد الأرشفة
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmArchiveTeacherId(null)}
                                className="min-h-[34px] px-2 rounded-lg bg-slate-800 text-slate-300 text-xs font-bold"
                              >
                                إلغاء
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmArchiveTeacherId(t.id)}
                              className="min-h-[34px] px-2.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-200 text-xs font-extrabold flex items-center gap-1 whitespace-nowrap"
                            >
                              <Archive className="w-3.5 h-3.5" />
                              <span>أرشفة</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {isEditing && (
                        <div className="bg-slate-950 border border-slate-700 rounded-xl p-3 space-y-2.5">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              type="text"
                              value={editTeacherName}
                              onChange={(e) => setEditTeacherName(e.target.value)}
                              placeholder="الاسم واللقب"
                              className="min-h-[40px] px-3 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold text-white"
                            />
                            <input
                              type="text"
                              value={editTeacherSubject}
                              onChange={(e) => setEditTeacherSubject(e.target.value)}
                              placeholder="المادة"
                              className="min-h-[40px] px-3 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold text-white"
                            />
                          </div>
                          <div className="space-y-1.5">
                            <div className="text-[11px] font-bold text-slate-300">
                              الأقسام المسندة لهذا الأستاذ:
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {state.classes.map((cls) => {
                                const selected = editTeacherClasses.includes(cls);
                                return (
                                  <button
                                    key={cls}
                                    type="button"
                                    onClick={() =>
                                      setEditTeacherClasses((prev) =>
                                        prev.includes(cls)
                                          ? prev.filter((c) => c !== cls)
                                          : [...prev, cls]
                                      )
                                    }
                                    className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-mono-num font-extrabold border ${
                                      selected
                                        ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                                        : 'bg-slate-900 border-slate-700 text-slate-300'
                                    }`}
                                  >
                                    {cls}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingTeacherId(null)}
                              className="min-h-[36px] px-3 rounded-lg bg-slate-800 text-slate-300 text-xs font-bold whitespace-nowrap"
                            >
                              إلغاء
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onEditTeacher(
                                  t.id,
                                  editTeacherName,
                                  editTeacherSubject,
                                  editTeacherClasses
                                );
                                setEditingTeacherId(null);
                              }}
                              className="min-h-[36px] px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>حفظ التعديلات</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* 2.B Supervisors Management */}
          <div className="bg-[#0f172a] border border-slate-800 rounded-2xl p-4 space-y-3">
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-white flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-sky-400 shrink-0" />
                <span>المشرفون التربويون</span>
              </h3>
              <p className="text-xs font-semibold text-slate-400">
                إضافة، تعديل الاسم، إيقاف مؤقت أو أرشفة مشرف مع إمكانية الاسترجاع.
              </p>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (newSupervisorName.trim().length < 2) {
                  onNotify('أدخل اسم المشرف التربوي (حرفين على الأقل).', 'warning');
                  return;
                }
                onAddSupervisor(newSupervisorName.trim());
                setNewSupervisorName('');
              }}
              className="flex flex-wrap gap-2"
            >
              <input
                type="text"
                value={newSupervisorName}
                onChange={(e) => setNewSupervisorName(e.target.value)}
                placeholder="اسم المشرف التربوي الجديد..."
                className="flex-1 min-w-[200px] min-h-[40px] px-3 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-white"
              />
              <button
                type="submit"
                className="min-h-[40px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>إضافة مشرف</span>
              </button>
            </form>

            <div className="divide-y divide-slate-800 border border-slate-800 rounded-xl overflow-hidden">
              {allSupervisors.map((sup) => (
                <div
                  key={sup.id}
                  className="px-3 py-2.5 bg-slate-900/50 flex flex-wrap items-center justify-between gap-2"
                >
                  {editingSupervisorId === sup.id ? (
                    <div className="flex flex-wrap items-center gap-2 flex-1">
                      <input
                        type="text"
                        value={editSupervisorName}
                        onChange={(e) => setEditSupervisorName(e.target.value)}
                        className="flex-1 min-w-[160px] min-h-[36px] px-2.5 rounded-lg bg-slate-950 border border-slate-700 text-xs font-bold text-white"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          onEditSupervisor(sup.id, editSupervisorName);
                          setEditingSupervisorId(null);
                        }}
                        className="min-h-[34px] px-3 rounded-lg bg-emerald-500 text-slate-950 text-xs font-extrabold whitespace-nowrap"
                      >
                        حفظ
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingSupervisorId(null)}
                        className="min-h-[34px] px-2.5 rounded-lg bg-slate-800 text-slate-300 text-xs font-bold"
                      >
                        إلغاء
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs sm:text-sm font-extrabold text-white">
                          {sup.name}
                        </span>
                        {sup.suspended && !sup.archived && (
                          <span className="px-2 py-0.5 rounded-lg bg-amber-500/20 border border-amber-400/40 text-amber-200 text-[10px] font-extrabold">
                            موقوف
                          </span>
                        )}
                        {sup.archived && (
                          <span className="px-2 py-0.5 rounded-lg bg-rose-500/20 border border-rose-400/40 text-rose-200 text-[10px] font-extrabold">
                            مؤرشف
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingSupervisorId(sup.id);
                            setEditSupervisorName(sup.name);
                          }}
                          className="min-h-[32px] px-2.5 rounded-lg bg-sky-500/15 border border-sky-400/35 text-sky-200 text-[11px] font-extrabold whitespace-nowrap"
                        >
                          تعديل
                        </button>
                        {!sup.archived && (
                          <button
                            type="button"
                            onClick={() =>
                              onSetSupervisorStatus(sup.id, { suspended: !sup.suspended })
                            }
                            className="min-h-[32px] px-2.5 rounded-lg bg-amber-500/15 border border-amber-400/35 text-amber-200 text-[11px] font-extrabold whitespace-nowrap"
                          >
                            {sup.suspended ? 'تفعيل' : 'إيقاف'}
                          </button>
                        )}
                        {sup.archived ? (
                          <button
                            type="button"
                            onClick={() =>
                              onSetSupervisorStatus(sup.id, { archived: false, suspended: false })
                            }
                            className="min-h-[32px] px-2.5 rounded-lg bg-emerald-500 text-slate-950 text-[11px] font-extrabold whitespace-nowrap"
                          >
                            استرجاع
                          </button>
                        ) : confirmArchiveSupId === sup.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                onSetSupervisorStatus(sup.id, { archived: true });
                                setConfirmArchiveSupId(null);
                              }}
                              className="min-h-[32px] px-2.5 rounded-lg bg-rose-500 text-white text-[11px] font-extrabold whitespace-nowrap"
                            >
                              تأكيد
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmArchiveSupId(null)}
                              className="min-h-[32px] px-2 rounded-lg bg-slate-800 text-slate-300 text-[11px] font-bold"
                            >
                              إلغاء
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmArchiveSupId(sup.id)}
                            className="min-h-[32px] px-2.5 rounded-lg bg-rose-500/15 border border-rose-500/35 text-rose-200 text-[11px] font-extrabold whitespace-nowrap"
                          >
                            أرشفة
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* 2.C Classes & Rooms Management */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Classes Card */}
            <div className="bg-[#0f172a] border border-slate-800 rounded-2xl p-4 space-y-3">
              <div>
                <h3 className="text-sm sm:text-base font-extrabold text-white">
                  الأقسام التربوية ({state.classes.length})
                </h3>
                <p className="text-xs font-semibold text-slate-400">
                  إضافة قسم، إعادة تسميته، أو أرشفته دون مسح تقارير الغياب السابقة.
                </p>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = newClassIdInput.trim();
                  if (!clean) return;
                  onAddClass(clean);
                  setNewClassIdInput('');
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={newClassIdInput}
                  onChange={(e) => setNewClassIdInput(e.target.value)}
                  placeholder="مثال: 1م6 أو 2م7"
                  className="flex-1 min-h-[40px] px-3 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-white"
                />
                <button
                  type="submit"
                  className="min-h-[40px] px-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold whitespace-nowrap flex items-center gap-1"
                >
                  <Plus className="w-4 h-4" />
                  <span>إضافة قسم</span>
                </button>
              </form>

              <div className="divide-y divide-slate-800 border border-slate-800 rounded-xl overflow-hidden max-h-72 overflow-y-auto">
                {state.classes.map((cls) => {
                  const stuCount = activeStudentsByClass.get(cls) || 0;
                  return (
                    <div
                      key={cls}
                      className="px-3 py-2 bg-slate-900/50 flex flex-wrap items-center justify-between gap-2"
                    >
                      {editingClassId === cls ? (
                        <div className="flex items-center gap-1.5 flex-1">
                          <input
                            type="text"
                            value={editClassNameInput}
                            onChange={(e) => setEditClassNameInput(e.target.value)}
                            className="flex-1 min-h-[34px] px-2.5 rounded-lg bg-slate-950 border border-slate-700 text-xs font-bold text-white"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              onRenameClass(cls, editClassNameInput);
                              setEditingClassId(null);
                            }}
                            className="min-h-[32px] px-2.5 rounded-lg bg-emerald-500 text-slate-950 text-xs font-extrabold whitespace-nowrap"
                          >
                            حفظ
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingClassId(null)}
                            className="min-h-[32px] px-2 rounded-lg bg-slate-800 text-slate-300 text-xs font-bold"
                          >
                            إلغاء
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center gap-2">
                            <span className="font-mono-num text-xs font-extrabold text-white">
                              {cls}
                            </span>
                            <span className="font-mono-num text-[11px] text-slate-400">
                              ({stuCount} تلميذ)
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingClassId(cls);
                                setEditClassNameInput(cls);
                              }}
                              className="min-h-[30px] px-2 rounded-lg bg-sky-500/15 border border-sky-400/35 text-sky-200 text-[11px] font-extrabold whitespace-nowrap"
                            >
                              تعديل الاسم
                            </button>
                            {confirmArchiveClassId === cls ? (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    onArchiveClass(
                                      cls,
                                      stuCount > 0 ? `به ${stuCount} تلميذ` : undefined
                                    );
                                    setConfirmArchiveClassId(null);
                                  }}
                                  className="min-h-[30px] px-2 rounded-lg bg-rose-500 text-white text-[11px] font-extrabold whitespace-nowrap"
                                >
                                  {stuCount > 0 ? `أرشفة (${stuCount} تلميذ)` : 'تأكيد'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmArchiveClassId(null)}
                                  className="min-h-[30px] px-2 rounded-lg bg-slate-800 text-slate-300 text-[11px] font-bold"
                                >
                                  إلغاء
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmArchiveClassId(cls)}
                                className="min-h-[30px] px-2 rounded-lg bg-rose-500/15 border border-rose-500/35 text-rose-200 text-[11px] font-extrabold whitespace-nowrap"
                              >
                                أرشفة
                              </button>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>

              {archivedClassesList.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <div className="text-[11px] font-bold text-slate-400">
                    أقسام مؤرشفة ({archivedClassesList.length}):
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {archivedClassesList.map((ac) => (
                      <button
                        key={ac.id}
                        type="button"
                        onClick={() => onRestoreClass(ac.id)}
                        className="min-h-[30px] px-2.5 rounded-lg bg-slate-950 border border-slate-700 hover:border-emerald-400 text-xs font-bold text-slate-200 flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <RotateCcw className="w-3 h-3 text-emerald-400" />
                        <span className="font-mono-num">{ac.id}</span>
                        <span className="text-[10px] text-emerald-300">استرجاع</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Rooms Card */}
            <div className="bg-[#0f172a] border border-slate-800 rounded-2xl p-4 space-y-3">
              <div>
                <h3 className="text-sm sm:text-base font-extrabold text-white">
                  القاعات والمخابر ({activeRooms.length})
                </h3>
                <p className="text-xs font-semibold text-slate-400">
                  إضافة قاعة جديدة، تعديل اسم قاعة، أو أرشفتها مع الاحتفاظ ببيانات الحصص السابقة.
                </p>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = newRoomInput.trim();
                  if (!clean) return;
                  onAddRoom(clean);
                  setNewRoomInput('');
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={newRoomInput}
                  onChange={(e) => setNewRoomInput(e.target.value)}
                  placeholder="مثال: ق18 أو مخبر 3 أو ورشة الإعلام..."
                  className="flex-1 min-h-[40px] px-3 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-white"
                />
                <button
                  type="submit"
                  className="min-h-[40px] px-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold whitespace-nowrap flex items-center gap-1"
                >
                  <Plus className="w-4 h-4" />
                  <span>إضافة قاعة</span>
                </button>
              </form>

              <div className="divide-y divide-slate-800 border border-slate-800 rounded-xl overflow-hidden max-h-72 overflow-y-auto">
                {activeRooms.map((room) => (
                  <div
                    key={room}
                    className="px-3 py-2 bg-slate-900/50 flex flex-wrap items-center justify-between gap-2"
                  >
                    {editingRoomName === room ? (
                      <div className="flex items-center gap-1.5 flex-1">
                        <input
                          type="text"
                          value={editRoomInput}
                          onChange={(e) => setEditRoomInput(e.target.value)}
                          className="flex-1 min-h-[34px] px-2.5 rounded-lg bg-slate-950 border border-slate-700 text-xs font-bold text-white"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            onRenameRoom(room, editRoomInput);
                            setEditingRoomName(null);
                          }}
                          className="min-h-[32px] px-2.5 rounded-lg bg-emerald-500 text-slate-950 text-xs font-extrabold whitespace-nowrap"
                        >
                          حفظ
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingRoomName(null)}
                          className="min-h-[32px] px-2 rounded-lg bg-slate-800 text-slate-300 text-xs font-bold"
                        >
                          إلغاء
                        </button>
                      </div>
                    ) : (
                      <>
                        <span className="text-xs font-extrabold text-white">{room}</span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingRoomName(room);
                              setEditRoomInput(room);
                            }}
                            className="min-h-[30px] px-2 rounded-lg bg-sky-500/15 border border-sky-400/35 text-sky-200 text-[11px] font-extrabold whitespace-nowrap"
                          >
                            تعديل
                          </button>
                          {confirmArchiveRoomName === room ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  onArchiveRoom(room);
                                  setConfirmArchiveRoomName(null);
                                }}
                                className="min-h-[30px] px-2 rounded-lg bg-rose-500 text-white text-[11px] font-extrabold whitespace-nowrap"
                              >
                                تأكيد
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmArchiveRoomName(null)}
                                className="min-h-[30px] px-2 rounded-lg bg-slate-800 text-slate-300 text-[11px] font-bold"
                              >
                                إلغاء
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmArchiveRoomName(room)}
                              className="min-h-[30px] px-2 rounded-lg bg-rose-500/15 border border-rose-500/35 text-rose-200 text-[11px] font-extrabold whitespace-nowrap"
                            >
                              أرشفة
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                ))}
              </div>

              {archivedRoomsList.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <div className="text-[11px] font-bold text-slate-400">
                    قاعات مؤرشفة ({archivedRoomsList.length}):
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {archivedRoomsList.map((ar) => (
                      <button
                        key={ar.id}
                        type="button"
                        onClick={() => onRestoreRoom(ar.id)}
                        className="min-h-[30px] px-2.5 rounded-lg bg-slate-950 border border-slate-700 hover:border-emerald-400 text-xs font-bold text-slate-200 flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <RotateCcw className="w-3 h-3 text-emerald-400" />
                        <span>{ar.id}</span>
                        <span className="text-[10px] text-emerald-300">استرجاع</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* 2.D Temporary Teacher Substitution for a Specific Date */}
          <div className="bg-[#0f172a] border border-slate-800 rounded-2xl p-4 space-y-3">
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-white flex items-center gap-2">
                <Calendar className="w-4 h-4 text-amber-400 shrink-0" />
                <span>الاستخلاف المؤقت لأستاذ غائب ليوم محدد</span>
              </h3>
              <p className="text-xs font-semibold text-slate-400">
                يمنح الأستاذ المستخلِف قاعات وحصص الأستاذ الغائب لذلك اليوم فقط (مع تحديث تلقائي لواجهة الأستاذ المستخلِف وصلاحية قاعاته).
              </p>
            </div>

            <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 mb-1">
                    تاريخ اليوم المحدد:
                  </label>
                  <input
                    type="date"
                    value={subDate}
                    onChange={(e) => {
                      if (e.target.value) {
                        setSubDate(e.target.value);
                        setSubPeriodIndices([]);
                      }
                    }}
                    className="w-full min-h-[40px] px-3 rounded-xl bg-slate-900 border border-slate-700 font-mono-num text-xs font-bold text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 mb-1">
                    الأستاذ الغائب:
                  </label>
                  <select
                    value={subAbsentId}
                    onChange={(e) => {
                      setSubAbsentId(e.target.value);
                      setSubPeriodIndices([]);
                    }}
                    className="w-full min-h-[40px] px-3 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold text-white"
                  >
                    {activeTeachers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.subject})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 mb-1">
                    الأستاذ المستخلِف:
                  </label>
                  <select
                    value={subSubstituteId}
                    onChange={(e) => setSubSubstituteId(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold text-white"
                  >
                    {activeTeachers
                      .filter((t) => t.id !== subAbsentId)
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} ({t.subject})
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] font-bold text-slate-400">
                  تحديد الحصص المشمولة بالاستخلاف (اتركها غير محددة لتشمل كامل حصص الغائب ذلك اليوم):
                </div>
                {absentTeacherDayPeriods.length === 0 ? (
                  <div className="text-[11px] font-semibold text-amber-300">
                    لا توجد حصص مجدولة للأستاذ المختار في هذا التاريخ (أو يوم عطلة).
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {absentTeacherDayPeriods.map((dp) => {
                      const active = subPeriodIndices.includes(dp.periodIndex);
                      return (
                        <button
                          key={`${dp.periodIndex}-${dp.classId}`}
                          type="button"
                          onClick={() =>
                            setSubPeriodIndices((prev) =>
                              prev.includes(dp.periodIndex)
                                ? prev.filter((p) => p !== dp.periodIndex)
                                : [...prev, dp.periodIndex]
                            )
                          }
                          className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-bold border ${
                            active
                              ? 'bg-amber-500 border-amber-400 text-slate-950'
                              : 'bg-slate-900 border-slate-700 text-slate-200'
                          }`}
                        >
                          <span className="font-mono-num">ح{dp.periodIndex + 1}</span> · {dp.classId} ({dp.room})
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={subNote}
                  onChange={(e) => setSubNote(e.target.value)}
                  placeholder="ملاحظة أو سبب الاستخلاف (اختياري)..."
                  className="flex-1 min-w-[200px] min-h-[40px] px-3 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold text-white"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!subAbsentId || !subSubstituteId || subAbsentId === subSubstituteId) {
                      onNotify('اختر الأستاذ الغائب والأستاذ المستخلِف أولًا.', 'warning');
                      return;
                    }
                    onSaveSubstitution({
                      dateISO: subDate,
                      absentTeacherId: subAbsentId,
                      substituteTeacherId: subSubstituteId,
                      periodIndices: subPeriodIndices.length > 0 ? subPeriodIndices : undefined,
                      note: subNote.trim() || undefined,
                    });
                    setSubNote('');
                    setSubPeriodIndices([]);
                  }}
                  className="min-h-[40px] px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold whitespace-nowrap"
                >
                  تعيين استخلاف مؤقت
                </button>
              </div>
            </div>

            {sortedSubstitutions.length > 0 && (
              <div className="divide-y divide-slate-800 border border-slate-800 rounded-xl overflow-hidden">
                {sortedSubstitutions.map((sub) => {
                  const absentT = teacherNameById.get(sub.absentTeacherId);
                  const subT = teacherNameById.get(sub.substituteTeacherId);
                  return (
                    <div
                      key={sub.id}
                      className="px-3 py-2.5 bg-slate-900/50 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="space-y-0.5 text-xs">
                        <div className="font-extrabold text-white flex flex-wrap items-center gap-1.5">
                          <span className="font-mono-num text-amber-300">{sub.dateISO}</span>
                          <span>·</span>
                          <span>المستخلِف: {subT?.name || sub.substituteTeacherId}</span>
                          <span className="text-slate-400">بدل</span>
                          <span>{absentT?.name || sub.absentTeacherId}</span>
                          <span
                            className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold border ${
                              sub.active
                                ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                                : 'bg-slate-800 border-slate-700 text-slate-400'
                            }`}
                          >
                            {sub.active ? 'نشط' : 'منتهٍ (محفوظ)'}
                          </span>
                        </div>
                        <div className="text-[11px] font-semibold text-slate-400">
                          {sub.periodIndices && sub.periodIndices.length > 0
                            ? `الحصص: ${sub.periodIndices.map((p) => `ح${p + 1}`).join('، ')}`
                            : 'كامل حصص اليوم'}
                          {sub.note ? ` · ${sub.note}` : ''}
                        </div>
                      </div>
                      {sub.active && (
                        <button
                          type="button"
                          onClick={() => onRevokeSubstitution(sub.id)}
                          className="min-h-[32px] px-3 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-200 text-xs font-extrabold whitespace-nowrap"
                        >
                          إنهاء الاستخلاف
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION 3: SCHEDULE */}
      {activeSection === 'schedule' && canManageRoomsAndSchedules && (
        <div className="space-y-4">
          <div className="bg-[#0f172a] border border-slate-800 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm sm:text-base font-extrabold text-white flex items-center gap-2">
                  <CalendarDays className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>تعديل جدول الحصص وتبديلها وتغيير القاعات</span>
                </h3>
                <p className="text-xs font-semibold text-slate-400">
                  اختر قسمًا لتعديل حصة أو تغيير قاعتها أو تبديل حصتين ببعضهما مباشرة.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="اختيار القسم في الجدول"
                  value={schedClassId}
                  onChange={(e) => {
                    setSchedClassId(e.target.value);
                    setSwapFirstCell(null);
                    setQuickRoomCell(null);
                  }}
                  className="min-h-[38px] px-3 rounded-xl bg-slate-950 border border-slate-700 text-xs font-mono-num font-extrabold text-white"
                >
                  {state.classes.map((c) => (
                    <option key={c} value={c}>
                      قسم {c}
                    </option>
                  ))}
                </select>
                <div className="inline-flex items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setSchedMode('edit');
                      setSwapFirstCell(null);
                    }}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-extrabold whitespace-nowrap ${
                      schedMode === 'edit'
                        ? 'bg-emerald-500 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    تعديل حصة / قاعة
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSchedMode('swap_slots');
                      setQuickRoomCell(null);
                    }}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-extrabold whitespace-nowrap flex items-center gap-1 ${
                      schedMode === 'swap_slots'
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                    <span>تبديل حصتين</span>
                  </button>
                </div>
              </div>
            </div>

            {schedMode === 'swap_slots' && (
              <div className="px-3 py-2 rounded-xl bg-amber-500/15 border border-amber-400/40 text-xs font-bold text-amber-200 flex flex-wrap items-center justify-between gap-2">
                <span>
                  {swapFirstCell
                    ? `تم اختيار الحصة الأولى (${SCHOOL_DAYS[swapFirstCell.dayIndex]?.name} · ح${swapFirstCell.periodIndex + 1}) — اضغط الآن على الحصة الثانية للتبديل.`
                    : 'وضع تبديل الحصص: اضغط على الحصة الأولى ثم اضغط على الحصة الثانية في الجدول أدناه.'}
                </span>
                {swapFirstCell && (
                  <button
                    type="button"
                    onClick={() => setSwapFirstCell(null)}
                    className="px-2.5 py-1 rounded-lg bg-slate-900 text-slate-200 text-[11px] font-extrabold"
                  >
                    إلغاء التحديد
                  </button>
                )}
              </div>
            )}

            {/* Quick Room Change Strip */}
            {schedMode === 'edit' && (
              <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-2.5 flex flex-wrap items-center gap-2 text-xs">
                <span className="font-extrabold text-sky-200 whitespace-nowrap">
                  تغيير سريع لقاعة حصة:
                </span>
                <select
                  aria-label="اختيار اليوم والحصة لتغيير القاعة"
                  value={quickRoomCell ? `${quickRoomCell.dayIndex}:${quickRoomCell.periodIndex}` : ''}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (!val) {
                      setQuickRoomCell(null);
                      return;
                    }
                    const [d, p] = val.split(':').map(Number);
                    setQuickRoomCell({ dayIndex: d, periodIndex: p });
                    const slot = schedMatrix[d]?.[p];
                    setQuickRoomValue(slot?.room || 'غير محددة');
                  }}
                  className="min-h-[36px] px-2.5 rounded-lg bg-slate-900 border border-slate-700 text-xs font-bold text-white"
                >
                  <option value="">اختر حصة من هذا القسم...</option>
                  {SCHOOL_DAYS.map((day, dIdx) =>
                    PERIODS.map((p, pIdx) => {
                      const slot = schedMatrix[dIdx]?.[pIdx];
                      if (!slot) return null;
                      return (
                        <option key={`${dIdx}:${pIdx}`} value={`${dIdx}:${pIdx}`}>
                          {day.name} · ح{pIdx + 1} ({p.label}) — {slot.subject} ({slot.room || 'غير محددة'})
                        </option>
                      );
                    })
                  )}
                </select>
                {quickRoomCell && (
                  <>
                    <select
                      aria-label="القاعة الجديدة"
                      value={quickRoomValue}
                      onChange={(e) => setQuickRoomValue(e.target.value)}
                      className="min-h-[36px] px-2.5 rounded-lg bg-slate-900 border border-slate-700 text-xs font-bold text-white"
                    >
                      <option value="غير محددة">غير محددة</option>
                      {activeRooms.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleQuickRoomChange}
                      className="min-h-[36px] px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold whitespace-nowrap"
                    >
                      حفظ القاعة
                    </button>
                  </>
                )}
              </div>
            )}

            {/* 5x8 Weekly Matrix */}
            <div className="overflow-x-auto border border-slate-800 rounded-xl">
              <table className="w-full min-w-[680px] text-right border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-950 border-b border-slate-800 text-slate-300">
                    <th className="p-2 font-extrabold w-24">اليوم / الحصة</th>
                    {PERIODS.map((p, pIdx) => (
                      <th key={p.index} className="p-2 font-extrabold text-center border-r border-slate-800">
                        <div className="font-mono-num text-emerald-300">ح{pIdx + 1}</div>
                        <div className="text-[10px] text-slate-400 font-mono-num">{p.start}</div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {SCHOOL_DAYS.map((day, dIdx) => (
                    <tr key={day.index} className="border-b border-slate-800 last:border-b-0">
                      <td className="p-2 bg-slate-950/80 font-extrabold text-white whitespace-nowrap">
                        {day.name}
                      </td>
                      {PERIODS.map((p, pIdx) => {
                        const slot = schedMatrix[dIdx]?.[pIdx] ?? null;
                        const primaryTid = getSlotTeacherId(schedClassId, slot, assignments);
                        const primaryT = primaryTid ? teacherNameById.get(primaryTid) : null;
                        const isSwapSource =
                          swapFirstCell?.dayIndex === dIdx && swapFirstCell?.periodIndex === pIdx;
                        return (
                          <td
                            key={`${dIdx}-${p.index}`}
                            className="p-1 border-r border-slate-800 align-top bg-slate-900/40"
                          >
                            <button
                              type="button"
                              onClick={() => handleScheduleCellClick(dIdx, pIdx)}
                              className={`w-full min-h-[64px] p-1.5 rounded-lg border text-right transition-colors flex flex-col justify-between gap-1 ${
                                isSwapSource
                                  ? 'bg-amber-500/25 border-amber-400 ring-1 ring-amber-400'
                                  : slot
                                    ? 'bg-slate-950/90 hover:bg-slate-800/90 border-slate-800'
                                    : 'bg-slate-950/30 hover:bg-slate-900/60 border-dashed border-slate-800 text-slate-500'
                              }`}
                            >
                              {slot ? (
                                <>
                                  <div className="font-extrabold text-white text-[11px] leading-tight">
                                    {slot.subject}
                                  </div>
                                  <div className="text-[10px] font-semibold text-slate-300 truncate">
                                    {primaryT?.name || 'أستاذ غير محدد'}
                                  </div>
                                  <div className="text-[10px] font-mono-num font-bold text-sky-300">
                                    {slot.room || 'غير محددة'}
                                  </div>
                                </>
                              ) : (
                                <span className="m-auto text-[10px] font-semibold">فارغة</span>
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

          {/* Weekly Teacher Swap / Replace */}
          <div className="bg-[#0f172a] border border-slate-800 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm sm:text-base font-extrabold text-white flex items-center gap-2">
                  <ArrowLeftRight className="w-4 h-4 text-purple-400 shrink-0" />
                  <span>تبديل أو نقل إسناد الأساتذة طوال الأسبوع</span>
                </h3>
                <p className="text-xs font-semibold text-slate-400">
                  تبادل الإسناد بين أستاذين أو نقل أقسام محددة أو استبدال دائم لأستاذ بآخر.
                </p>
              </div>
              {hasCustomSchedule && (
                confirmResetSched ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onResetScheduleCustomizations();
                        setConfirmResetSched(false);
                      }}
                      className="min-h-[34px] px-3 rounded-lg bg-rose-500 text-white text-xs font-extrabold whitespace-nowrap"
                    >
                      تأكيد استعادة الافتراضي
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmResetSched(false)}
                      className="min-h-[34px] px-2.5 rounded-lg bg-slate-800 text-slate-300 text-xs font-bold"
                    >
                      إلغاء
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmResetSched(true)}
                    className="min-h-[34px] px-3 rounded-lg bg-rose-500/15 border border-rose-500/35 text-rose-200 text-xs font-extrabold flex items-center gap-1 whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>استعادة الجدول الافتراضي</span>
                  </button>
                )
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div>
                <label className="block text-[11px] font-bold text-slate-400 mb-1">
                  الأستاذ الأول ({fromTeacherAssignments.length} إسناد):
                </label>
                <select
                  value={swapFromTid}
                  onChange={(e) => {
                    setSwapFromTid(e.target.value);
                    setSwapAssignmentKeys([]);
                  }}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-white"
                >
                  {activeTeachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.subject})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-400 mb-1">
                  الأستاذ الثاني ({toTeacherAssignments.length} إسناد):
                </label>
                <select
                  value={swapToTid}
                  onChange={(e) => setSwapToTid(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-white"
                >
                  {activeTeachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.subject})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-400 mb-1">
                  نوع العملية:
                </label>
                <select
                  value={swapTeacherMode}
                  onChange={(e) => setSwapTeacherMode(e.target.value as TeacherSwapMode)}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-white"
                >
                  <option value="swap">تبادل كامل الإسناد بينهما</option>
                  <option value="replace">إحلال الثاني محل الأول نهائيًا</option>
                  <option value="move_classes">نقل أقسام مختارة فقط للثاني</option>
                </select>
              </div>
            </div>

            {swapTeacherMode === 'move_classes' && (
              <div className="flex flex-wrap gap-1.5">
                {fromTeacherAssignments.map((a) => {
                  const selected = swapAssignmentKeys.includes(a.key);
                  return (
                    <button
                      key={a.key}
                      type="button"
                      onClick={() =>
                        setSwapAssignmentKeys((prev) =>
                          prev.includes(a.key) ? prev.filter((k) => k !== a.key) : [...prev, a.key]
                        )
                      }
                      className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-bold border ${
                        selected
                          ? 'bg-purple-500 border-purple-400 text-slate-950'
                          : 'bg-slate-950 border-slate-700 text-slate-200'
                      }`}
                    >
                      <span className="font-mono-num">{a.classId}</span> · {a.subject}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  if (!swapFromTid || !swapToTid || swapFromTid === swapToTid) {
                    onNotify('اختر أستاذين مختلفين أولًا.', 'warning');
                    return;
                  }
                  if (swapTeacherMode === 'move_classes' && swapAssignmentKeys.length === 0) {
                    onNotify('اختر قسمًا واحدًا على الأقل للنقل.', 'warning');
                    return;
                  }
                  onSwapTeachers(
                    swapFromTid,
                    swapToTid,
                    swapTeacherMode,
                    swapTeacherMode === 'move_classes' ? swapAssignmentKeys : undefined
                  );
                }}
                className="min-h-[40px] px-4 rounded-xl bg-purple-500 hover:bg-purple-400 text-slate-950 text-xs font-extrabold whitespace-nowrap"
              >
                تنفيذ التغيير الأسبوعي
              </button>
            </div>
          </div>
        </div>
      )}

      {/* INTEGRATED AUDIT LOG SECTION */}
      <div className="bg-[#0f172a] border border-slate-800 rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-extrabold text-white flex items-center gap-2">
              <History className="w-4 h-4 text-sky-400 shrink-0" />
              <span>سجل التعديلات ({auditLogs.length})</span>
            </h3>
            <p className="text-xs font-semibold text-slate-400">
              توثيق غير قابل للحذف لكل تعديل إداري على التلاميذ والأساتذة والقاعات والجداول والغيابات.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              aria-label="تاريخ سجل التعديلات"
              value={auditDate}
              onChange={(e) => {
                if (e.target.value) setAuditDate(e.target.value);
              }}
              className="min-h-[36px] px-2.5 rounded-xl bg-slate-950 border border-slate-700 font-mono-num text-xs font-bold text-white"
            />
            <div className="relative min-w-[180px] sm:w-60">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder="بحث في السجل..."
                className="w-full min-h-[36px] pr-8 pl-3 rounded-xl bg-slate-950 border border-slate-700 text-xs font-semibold text-white placeholder:text-slate-500"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'الكل' },
              { id: 'admin_student', label: 'التلاميذ' },
              { id: 'admin_teacher', label: 'الأساتذة والمشرفون' },
              { id: 'admin_room', label: 'الأقسام والقاعات' },
              { id: 'admin_schedule', label: 'الجدول' },
              { id: 'absences', label: 'الغيابات' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setAuditFilter(f.id)}
              className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-extrabold border whitespace-nowrap ${
                auditFilter === f.id
                  ? 'bg-sky-500 border-sky-400 text-slate-950'
                  : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-600'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {auditLogs.length === 0 ? (
          <div className="py-5 text-center text-xs font-semibold text-slate-400 border border-slate-800 rounded-xl bg-slate-950/50">
            لا توجد تعديلات مسجّلة في هذا التاريخ بعد.
          </div>
        ) : (
          <div className="divide-y divide-slate-800 border border-slate-800 rounded-xl overflow-hidden max-h-[320px] overflow-y-auto">
            {auditLogs.map((log) => {
              const badge = getAuditBadge(log.action);
              return (
                <div
                  key={log.id}
                  className="px-3 py-2.5 bg-slate-900/60 flex flex-col gap-1.5"
                >
                  <div className="min-w-0 w-full space-y-0.5">
                    <div className="text-xs sm:text-sm font-extrabold text-white flex flex-wrap items-center gap-1.5">
                      <span className="break-words">{log.studentName}</span>
                      {log.classId && log.classId !== 'إدارة' && (
                        <span className="font-mono-num text-sky-300 shrink-0">· {log.classId}</span>
                      )}
                      {log.periodIndex !== undefined && log.periodIndex >= 0 && (
                        <span className="font-mono-num text-[11px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 shrink-0">
                          ح{log.periodIndex + 1}
                        </span>
                      )}
                    </div>
                    {log.details && (
                      <div className="text-[11px] font-semibold text-slate-400 break-words">{log.details}</div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 w-full">
                    <span className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold border ${badge.cls}`}>
                      {badge.label}
                    </span>
                    <span className="px-2 py-0.5 rounded-lg bg-slate-800/80 border border-slate-700 text-[11px] font-bold text-slate-200">
                      {log.actorName}
                    </span>
                    <span className="text-[11px] font-mono-num text-slate-400 mr-auto">
                      {formatClockArabic(log.timestampMs)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Quick Slot Edit Modal for Schedule Matrix */}
      {editingCell && (
        <QuickSlotEditModal
          isOpen={!!editingCell}
          onClose={() => setEditingCell(null)}
          state={state}
          classId={schedClassId}
          dayIndex={editingCell.dayIndex}
          periodIndex={editingCell.periodIndex}
          onSaveSlot={(input) => {
            onSaveSlot(input);
            setEditingCell(null);
          }}
        />
      )}
    </div>
  );
};
