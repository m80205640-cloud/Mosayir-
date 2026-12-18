export type ResidenceType = 'خ' | 'ن';
export type ShiftType = 'morning' | 'afternoon' | 'full';
export type NoticeStage = 'notice1' | 'notice2' | 'certified' | 'removal';
export type TabId = 'capture' | 'followup' | 'report' | 'students';

export interface Student {
  id: string;
  name: string;
  classId: string;
  residence: ResidenceType;
}

export interface ArchivedStudentInfo {
  id: string;
  name: string;
  classId: string;
  residence: ResidenceType;
  reason: 'removal' | 'transfer_out';
  date: string;
}

export interface RawStudent {
  id: string;
  name: string;
  classId: string;
}

export interface Teacher {
  id: string;
  name: string;
  subject: string;
  suspended?: boolean;
  archived?: boolean;
  archivedAt?: string;
}

export interface Supervisor {
  id: string;
  name: string;
  suspended?: boolean;
  archived?: boolean;
  archivedAt?: string;
}

export interface ArchivedClassInfo {
  id: string;
  archivedAt: string;
  reason?: string;
}

export interface ArchivedRoomInfo {
  id: string;
  archivedAt: string;
  reason?: string;
}

export interface TeacherSubstitution {
  id: string;
  dateISO: string;
  absentTeacherId: string;
  substituteTeacherId: string;
  periodIndices?: number[];
  note?: string;
  active: boolean;
  createdAtMs: number;
  createdByName: string;
  revokedAtMs?: number;
  revokedByName?: string;
}

export interface ScheduleSlot {
  subject: string;
  room: string;
  kind: string;
  secondarySubject?: string;
  secondaryRoom?: string;
  teacherOverrideId?: string;
  secondaryTeacherId?: string;
}

export interface DayInfo {
  index: number;
  name: string;
  short: string;
  jsDay: number;
}

export interface PeriodInfo {
  index: number;
  label: string;
  start: string;
  end: string;
  startMinutes: number;
  endMinutes: number;
  shift: string;
  isLastInShift: boolean;
  isFirstAfternoon: boolean;
  isLastOfDay: boolean;
}

export interface StudentAbsenceEntry {
  studentId: string;
  classId: string;
  shift: ShiftType;
  hours: number;
  periods?: boolean[];
  justified: boolean;
  note: string;
  carriedFromDate?: string;
  recordedByUid?: string;
  recordedByName?: string;
  recordedAtMs?: number;
  updatedByUid?: string;
  updatedByName?: string;
  updatedAtMs?: number;
  justifiedByUid?: string;
  justifiedBy?: string;
  justifiedAtMs?: number;
}

export interface JustificationLogEntry {
  studentId: string;
  studentName: string;
  classId: string;
  byName: string;
  atMs: number;
  source: 'yesterday' | 'today';
}

export type AuditLogAction =
  | 'mark_absent'
  | 'mark'
  | 'undo'
  | 'justify'
  | 'unjustify'
  | 'carry_over'
  | 'restore'
  | 'update_periods'
  | 'update'
  | 'clear_class'
  | 'admin_student'
  | 'admin_teacher'
  | 'admin_room'
  | 'admin_schedule';

export interface AuditLogEntry {
  id: string;
  schoolId?: string;
  dayId: string;
  studentId: string;
  studentName: string;
  classId: string;
  periodIndex?: number;
  action: AuditLogAction;
  actorUid: string;
  actorName: string;
  timestampMs: number;
  details?: string;
}

export interface TeacherAbsenceEntry {
  id: string;
  teacherId: string;
  teacherName: string;
  subject: string;
  periods: boolean[];
  note: string;
}

export interface SupervisorAbsenceEntry {
  id: string;
  supervisorId: string;
  name: string;
  morning: boolean;
  afternoon: boolean;
  reason: string;
}

export interface PeriodCheckInfo {
  classId: string;
  periodIndex: number;
  room?: string;
  checkedByUid: string;
  checkedByName: string;
  checkedAtMs: number;
  absentCount: number;
}

export interface DailyRecord {
  date: string;
  reportNumber: number;
  classChecked: Record<string, boolean>;
  studentAbsences: Record<string, StudentAbsenceEntry>;
  dismissedCarryOverIds?: Record<string, boolean>;
  periodChecks?: Record<string, PeriodCheckInfo>;
  justificationLogs?: Record<string, JustificationLogEntry>;
  auditLogs?: AuditLogEntry[];
  teacherAbsences: TeacherAbsenceEntry[];
  supervisorAbsences: SupervisorAbsenceEntry[];
  actionsTaken: string;
  studentAbsenceNotes: string;
  advisorNotes: string;
  vicePrincipalNotes: string;
  principalNotes: string;
  hourlyVolumePerStudent: number;
}

export interface AppState {
  version: number;
  schoolName: string;
  directorateName: string;
  classes: string[];
  students: Student[];
  supervisors: Supervisor[];
  dailyRecords: Record<string, DailyRecord>;
  nextReportNumber: number;
  issuedNotices?: Record<string, Partial<Record<NoticeStage, string>>>;
  archivedStudents?: Record<string, ArchivedStudentInfo>;
  archivedClasses?: Record<string, ArchivedClassInfo>;
  archivedRooms?: Record<string, ArchivedRoomInfo>;
  teacherSubstitutions?: TeacherSubstitution[];
  customTeachers?: Teacher[];
  customAssignments?: Record<string, string>;
  customClassSchedules?: Record<string, (ScheduleSlot | null)[][]>;
  customRooms?: string[];
}

export type TeacherSwapMode = 'swap' | 'replace' | 'move_classes';

export interface QuickSlotEditInput {
  classId: string;
  dayIndex: number;
  periodIndex: number;
  subject: string;
  room: string;
  kind: string;
  teacherId?: string;
  secondarySubject?: string;
  secondaryRoom?: string;
  secondaryTeacherId?: string;
  applyTeacherWholeWeek?: boolean;
  clearSlot?: boolean;
}

export interface RoomClassSession {
  room: string;
  classId: string;
  subject: string;
  teacherId?: string;
  teacherName: string;
  kind: string;
}

export interface LevelCellReport {
  classId: string;
  classNumber: string;
  exists: boolean;
  enrolledKh: number;
  enrolledNd: number;
  absentKh: number;
  absentNd: number;
}

export interface LevelReport {
  levelDigit: string;
  levelLabel: string;
  cells: LevelCellReport[];
  totalEnrolled: number;
  totalAbsent: number;
  absencePercent: string;
}

export interface AbsentStudentReportRow {
  rowNumber: number;
  studentId: string;
  studentName: string;
  classId: string;
  classLabelForPrint: string;
  hours: number;
  consecutiveDays: number;
  residence: ResidenceType;
  note: string;
}

export interface DailyReportSummary {
  date: string;
  arabicDateLine: string;
  reportNumber: number;
  levels: LevelReport[];
  totalStudents: number;
  absentStudents: number;
  presentStudents: number;
  studentAbsencePercent: string;
  totalTeachersToday: number;
  absentTeachersCount: number;
  presentTeachersCount: number;
  teacherAbsencePercent: string;
  totalSupervisors: number;
  absentSupervisorsCount: number;
  presentSupervisorsCount: number;
  supervisorAbsencePercent: string;
  totalHourlyVolume: number;
  totalAbsenceHours: number;
  absentStudentRows: AbsentStudentReportRow[];
}

export interface StudentNoticeEvaluation {
  student: Student;
  noticeKey: string;
  firstAbsenceDate: string;
  consecutiveSchoolDays: number;
  elapsedCalendarDays: number;
  highestStage: NoticeStage;
  reachedStages: NoticeStage[];
  registeredStages: Partial<Record<NoticeStage, string>>;
  isCurrentStageRegistered: boolean;
  pendingStages: NoticeStage[];
}

export interface ToastMessage {
  id: string;
  text: string;
  tone: 'info' | 'success' | 'warning';
}

export interface SyncPacketV1 {
  v: 1;
  date: string;
  sender: string;
  createdAt: string;
  scopeLabel?: string;
  // [studentId, shift ('m'|'a'|'f'), hours, justified (0|1), note, optional periodsBitmask]
  sa: Array<[string, 'm' | 'a' | 'f', number, 0 | 1, string, number?]>;
  // Dismissed carry-over studentIds (marked present today & justified yesterday)
  dc?: string[];
  // Checked classIds
  cc?: string[];
  // Teacher absences: [teacherId, periodsBitmask, note]
  ta?: Array<[string, number, string]>;
  // Supervisor absences: [supervisorId, morning (0|1), afternoon (0|1), reason]
  sup?: Array<[string, 0 | 1, 0 | 1, string]>;
}

export interface SyncInboxItem {
  id: string;
  receivedAt: string;
  packet: SyncPacketV1;
}

export interface SyncMergePreview {
  date: string;
  sender: string;
  createdAt: string;
  scopeLabel?: string;
  newStudentsCount: number;
  alreadyAbsentCount: number;
  incomingJustifyCount: number;
  newClassesCheckedCount: number;
  newTeacherAbsencesCount: number;
  newSupervisorAbsencesCount: number;
}

export interface SyncMergeResult {
  addedStudents: number;
  keptExistingStudents: number;
  appliedJustifications: number;
  addedTeacherAbsences: number;
  addedSupervisorAbsences: number;
  date: string;
  sender: string;
}

export interface MonthlyClassAbsenceStat {
  classId: string;
  studentCount: number;
  weeklyRequiredHours: number;
  absenceHours: number;
  monthlyRatePercent: number;
}

