import {
  ASSIGNMENTS,
  CLASSES,
  CLASS_SCHEDULES,
  DEFAULT_STUDENTS,
  DEFAULT_SUPERVISORS,
  PERIODS,
  ROOMS,
  SUBJECT_PALETTE,
  TEACHERS,
  getSpecialTeacherDefaults,
  getSubjectVisualMeta,
  type SubjectVisualMeta,
} from '../data/schoolData';

export { SUBJECT_PALETTE, getSpecialTeacherDefaults, getSubjectVisualMeta, type SubjectVisualMeta };
import type {
  AbsentStudentReportRow,
  AppState,
  DailyRecord,
  DailyReportSummary,
  LevelCellReport,
  LevelReport,
  MonthlyClassAbsenceStat,
  NoticeStage,
  QuickSlotEditInput,
  RoomClassSession,
  ScheduleSlot,
  ShiftType,
  StudentAbsenceEntry,
  StudentNoticeEvaluation,
  Supervisor,
  Teacher,
  TeacherSubstitution,
  TeacherSwapMode,
} from '../types/attendance';

export type ScheduleAwareState = Pick<
  AppState,
  | 'classes'
  | 'customTeachers'
  | 'customAssignments'
  | 'customClassSchedules'
  | 'customRooms'
  | 'archivedRooms'
  | 'teacherSubstitutions'
>;

export const STORAGE_KEY = 'cem_abou_bakr_attendance_v1';

export const NOTICE_STAGE_META: Record<
  NoticeStage,
  {
    id: NoticeStage;
    order: number;
    label: string;
    shortLabel: string;
    ruleLabel: string;
    description: string;
  }
> = {
  notice1: {
    id: 'notice1',
    order: 1,
    label: 'إشعار أول بالغياب',
    shortLabel: 'إشعار أول',
    ruleLabel: 'من غاب 4 أيام تقويمية',
    description: 'يُسجّل عند بلوغ 4 أيام متتالية من أول غياب (تُحتسب كل الأيام بما فيها الجمعة والسبت).',
  },
  notice2: {
    id: 'notice2',
    order: 2,
    label: 'إشعار ثاني بالغياب',
    shortLabel: 'إشعار ثاني',
    ruleLabel: '7 أيام من أول غياب',
    description: 'يُسجّل عند تمادي التلميذ في الغياب إلى اليوم السابع منذ أول غياب (شاملاً العطلة).',
  },
  certified: {
    id: 'certified',
    order: 3,
    label: 'إعذار مضمون الوصول',
    shortLabel: 'إعذار مضمون',
    ruleLabel: 'أسبوعان (14 يومًا)',
    description: 'يُسجّل بعد مرور أسبوعين (14 يومًا) متواصلين منذ تاريخ أول غياب.',
  },
  removal: {
    id: 'removal',
    order: 4,
    label: 'شطب من قوائم التلاميذ',
    shortLabel: 'شطب',
    ruleLabel: '32 يومًا من أول غياب',
    description: 'يُسجّل عند بلوغ 32 يومًا منذ أول غياب دون التحاق أو تبرير.',
  },
};

export const NOTICE_STAGE_ORDER: NoticeStage[] = ['notice1', 'notice2', 'certified', 'removal'];

export function normalizeArabicChar(ch: string): string {
  if ('أإآٱ'.includes(ch)) return 'ا';
  if (ch === 'ة') return 'ه';
  if (ch === 'ى') return 'ي';
  return ch;
}

export function getFirstArabicLetter(text: string): string {
  const trimmed = text.trim();
  return trimmed ? normalizeArabicChar(trimmed[0]) : '';
}

export function getTeacherFirstLetter(name: string): string {
  const clean = name.replace(/^أ\.\s*/, '').trim();
  return clean ? normalizeArabicChar(clean[0]) : '';
}

export function normalizeArabicText(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[ً-ٟ]/g, '');
}

export function formatDateISO(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTodayISO(): string {
  return formatDateISO(new Date());
}

export function addDaysISO(dateISO: string, delta: number): string {
  const [y, m, d] = dateISO.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1, 12, 0, 0);
  dt.setDate(dt.getDate() + delta);
  return formatDateISO(dt);
}

export function diffDaysISO(fromISO: string, toISO: string): number {
  const [fy, fm, fd] = fromISO.split('-').map(Number);
  const [ty, tm, td] = toISO.split('-').map(Number);
  const f = Date.UTC(fy, (fm || 1) - 1, fd || 1);
  const t = Date.UTC(ty, (tm || 1) - 1, td || 1);
  return Math.round((t - f) / 86_400_000);
}

export function getSchoolDayIndex(dateISO: string): number | null {
  const [y, m, d] = dateISO.split('-').map(Number);
  const day = new Date(y, (m || 1) - 1, d || 1, 12, 0, 0).getDay();
  return day >= 0 && day <= 4 ? day : null;
}

export function getPreviousSchoolDay(dateISO: string): string {
  let cursor = addDaysISO(dateISO, -1);
  for (let i = 0; i < 4; i++) {
    if (getSchoolDayIndex(cursor) !== null) return cursor;
    cursor = addDaysISO(cursor, -1);
  }
  return addDaysISO(dateISO, -1);
}

export function findCarryOverSourceDate(
  dailyRecords: Record<string, DailyRecord>,
  targetDate: string
): string | null {
  const expectedPrev = getPreviousSchoolDay(targetDate);
  const expectedRec = dailyRecords[expectedPrev];
  if (
    expectedRec &&
    Object.values(expectedRec.studentAbsences || {}).some((entry) => !entry.justified)
  ) {
    return expectedPrev;
  }

  // Search up to 120 calendar days backwards for the most recent recorded day with unjustified absences
  const candidates = Object.keys(dailyRecords)
    .filter((d) => d < targetDate && diffDaysISO(d, targetDate) <= 120)
    .sort()
    .reverse();

  for (const d of candidates) {
    const rec = dailyRecords[d];
    if (
      rec &&
      Object.values(rec.studentAbsences || {}).some((entry) => !entry.justified)
    ) {
      return d;
    }
  }

  if (expectedRec) return expectedPrev;
  return candidates[0] ?? null;
}

export function getDefaultPeriodIndex(): number {
  const now = new Date();
  const minutes = now.getHours() * 60 + now.getMinutes();
  const isSchoolDay = now.getDay() >= 0 && now.getDay() <= 4;
  if (!isSchoolDay) return 0;

  for (const p of PERIODS) {
    if (minutes >= p.startMinutes && minutes < p.endMinutes) return p.index;
  }
  for (const p of PERIODS) {
    if (minutes < p.startMinutes) return p.index;
  }
  return 0;
}

export function formatArabicDateLine(dateISO: string): string {
  const [y, m, d] = dateISO.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1, 12, 0, 0);
  const dayNames = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const dayName = dayNames[dt.getDay()] || '';
  return `${dayName} ${String(d).padStart(2, '0')}-${String(m).padStart(2, '0')}-${y}`;
}

export function formatArabicFullDateTitle(dateISO: string): string {
  const [y, m, d] = dateISO.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1, 12, 0, 0);
  const dayNames = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const monthNames = [
    'يناير',
    'فبراير',
    'مارس',
    'أبريل',
    'مايو',
    'يونيو',
    'يوليو',
    'أغسطس',
    'سبتمبر',
    'أكتوبر',
    'نوفمبر',
    'ديسمبر',
  ];
  const dayName = dayNames[dt.getDay()] || '';
  const monthName = monthNames[(m || 1) - 1] || String(m);
  return `${dayName} ${d} ${monthName} ${y}`.trim();
}

export function createInitialAppState(): AppState {
  return {
    version: 2,
    schoolName: 'متوسطة أبو بكر علي بوعمامة 2 - وهران',
    directorateName: 'مديرية التربية لولاية وهران',
    classes: [...CLASSES],
    students: DEFAULT_STUDENTS.map((s) => ({
      id: s.id,
      name: s.name,
      classId: s.classId,
      residence: 'خ',
    })),
    supervisors: [...DEFAULT_SUPERVISORS],
    dailyRecords: {},
    nextReportNumber: 1,
    issuedNotices: {},
    archivedStudents: {},
  };
}

export function loadAppState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AppState;
      if (parsed && Array.isArray(parsed.classes) && Array.isArray(parsed.students)) {
        return {
          ...createInitialAppState(),
          ...parsed,
          issuedNotices: parsed.issuedNotices || {},
          archivedStudents: parsed.archivedStudents || {},
        };
      }
    }
  } catch {
    // Fallback to clean initial state
  }
  return createInitialAppState();
}

export function createEmptyDailyRecord(dateISO: string, reportNumber: number): DailyRecord {
  return {
    date: dateISO,
    reportNumber,
    classChecked: {},
    studentAbsences: {},
    dismissedCarryOverIds: {},
    teacherAbsences: [],
    supervisorAbsences: [],
    actionsTaken: '',
    studentAbsenceNotes: '',
    advisorNotes: '',
    vicePrincipalNotes: '',
    principalNotes: '',
    hourlyVolumePerStudent: 7,
  };
}

export function resolveTeachers(
  state?: Pick<AppState, 'customTeachers'>,
  includeInactive = false
): Teacher[] {
  const list =
    state?.customTeachers && state.customTeachers.length > 0 ? state.customTeachers : TEACHERS;
  return includeInactive ? list : list.filter((t) => !t.archived && !t.suspended);
}

export function resolveSupervisors(
  state?: Pick<AppState, 'supervisors'>,
  includeInactive = false
): Supervisor[] {
  const list = state?.supervisors || [];
  return includeInactive ? list : list.filter((s) => !s.archived && !s.suspended);
}

export function getActiveSubstitutionsForDate(
  dateISO: string,
  state?: Pick<AppState, 'teacherSubstitutions'>
): TeacherSubstitution[] {
  return (state?.teacherSubstitutions || []).filter((s) => s.active && s.dateISO === dateISO);
}

export function resolveAssignments(
  state?: Pick<AppState, 'customAssignments'>
): Record<string, string> {
  if (!state?.customAssignments) return ASSIGNMENTS;
  return { ...ASSIGNMENTS, ...state.customAssignments };
}

export function resolveClassSchedules(
  state?: Pick<AppState, 'customClassSchedules'>
): Record<string, (ScheduleSlot | null)[][]> {
  if (!state?.customClassSchedules) return CLASS_SCHEDULES;
  return { ...CLASS_SCHEDULES, ...state.customClassSchedules };
}

function findExistingRoomFuzzy(roomsList: string[], targetRoom: string): string | null {
  const norm = normalizeArabicText(targetRoom).replace(/\s+/g, ' ');
  if (!norm) return null;
  for (const r of roomsList) {
    if (normalizeArabicText(r).replace(/\s+/g, ' ') === norm) return r;
  }
  return null;
}

function resolveTeacherRoom(
  rawRoom: string | undefined,
  teacherName: string | undefined,
  existingRooms: string[]
): string {
  const clean = (rawRoom || '').trim();
  if (clean && clean !== 'غير محددة') return clean;
  const special = getSpecialTeacherDefaults(teacherName);
  if (!special) return '';
  return findExistingRoomFuzzy(existingRooms, special.canonicalRoom) || special.canonicalRoom;
}

export function resolveRooms(
  state?: Pick<AppState, 'customRooms' | 'customClassSchedules' | 'archivedRooms' | 'customTeachers'>,
  includeArchived = false
): string[] {
  const seen = new Set<string>();
  const list: string[] = [];
  const archived = state?.archivedRooms || {};
  const pushRoom = (r?: string) => {
    const clean = (r || '').trim();
    if (!clean || clean === 'غير محددة' || seen.has(clean)) return;
    if (!includeArchived && archived[clean]) return;
    seen.add(clean);
    list.push(clean);
  };
  for (const r of ROOMS) pushRoom(r);
  for (const r of state?.customRooms || []) pushRoom(r);
  const schedules = resolveClassSchedules(state);
  for (const days of Object.values(schedules)) {
    for (const day of days || []) {
      for (const slot of day || []) {
        if (!slot) continue;
        pushRoom(slot.room);
        if (slot.kind === 'مزدوج') pushRoom(slot.secondaryRoom);
      }
    }
  }
  // Ensure dedicated rooms exist (without duplicating hamza variants) for special teachers present in the school
  for (const t of resolveTeachers(state, false)) {
    const special = getSpecialTeacherDefaults(t.name);
    if (special && !findExistingRoomFuzzy(list, special.canonicalRoom)) {
      pushRoom(special.canonicalRoom);
    }
  }
  return list;
}

export function resolveSubjects(
  state?: Pick<AppState, 'customTeachers' | 'customAssignments' | 'customClassSchedules'>
): string[] {
  const set = new Set<string>();
  for (const t of resolveTeachers(state, true)) {
    if (t.subject && !/^U\d+$/i.test(t.subject.trim())) set.add(t.subject.trim());
  }
  for (const key of Object.keys(resolveAssignments(state))) {
    const idx = key.indexOf('::');
    if (idx > 0) {
      const subj = key.slice(idx + 2).trim();
      if (subj) set.add(subj);
    }
  }
  for (const days of Object.values(resolveClassSchedules(state))) {
    for (const day of days || []) {
      for (const slot of day || []) {
        if (slot?.subject) set.add(slot.subject.trim());
        if (slot?.secondarySubject) set.add(slot.secondarySubject.trim());
      }
    }
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
}

export function hasCustomScheduleChanges(state?: ScheduleAwareState): boolean {
  if (!state) return false;
  return Boolean(
    (state.customAssignments && Object.keys(state.customAssignments).length > 0) ||
      (state.customClassSchedules && Object.keys(state.customClassSchedules).length > 0) ||
      (state.customTeachers && state.customTeachers.length > 0) ||
      (state.customRooms && state.customRooms.length > 0) ||
      (state.archivedRooms && Object.keys(state.archivedRooms).length > 0) ||
      (state.teacherSubstitutions && state.teacherSubstitutions.length > 0)
  );
}

export function getSlotTeacherId(
  classId: string,
  slot: ScheduleSlot | null,
  assignmentsMap: Record<string, string> = ASSIGNMENTS
): string | undefined {
  if (!slot) return undefined;
  return slot.teacherOverrideId || assignmentsMap[`${classId}::${slot.subject}`];
}

export function getSlotSecondaryTeacherId(
  classId: string,
  slot: ScheduleSlot | null,
  assignmentsMap: Record<string, string> = ASSIGNMENTS
): string | undefined {
  if (!slot || slot.kind !== 'مزدوج' || !slot.secondarySubject) return undefined;
  return slot.secondaryTeacherId || assignmentsMap[`${classId}::${slot.secondarySubject}`];
}

function findSubstituteTeacherForPeriod(
  teacherId: string | undefined,
  periodIndex: number,
  activeSubs: TeacherSubstitution[],
  teacherNameMap: Map<string, string>
): { teacherId?: string; teacherName?: string } {
  if (!teacherId) return {};
  const sub = activeSubs.find(
    (s) =>
      s.absentTeacherId === teacherId &&
      (!s.periodIndices || s.periodIndices.length === 0 || s.periodIndices.includes(periodIndex))
  );
  if (!sub) return {};
  const subName = teacherNameMap.get(sub.substituteTeacherId);
  const origName = teacherNameMap.get(teacherId);
  return {
    teacherId: sub.substituteTeacherId,
    teacherName: subName
      ? origName
        ? `${subName} (استخلاف لـ ${origName})`
        : `${subName} (مستخلف)`
      : undefined,
  };
}

export function getRoomClassesAtPeriod(
  dateISO: string,
  periodIndex: number,
  state?: ScheduleAwareState
): Record<string, RoomClassSession[]> {
  const dayIndex = getSchoolDayIndex(dateISO);
  const rooms = resolveRooms(state);
  const result: Record<string, RoomClassSession[]> = {};
  for (const room of rooms) result[room] = [];
  if (dayIndex === null) return result;

  const teachers = resolveTeachers(state, true);
  const assignments = resolveAssignments(state);
  const schedules = resolveClassSchedules(state);
  const classesList = state?.classes && state.classes.length > 0 ? state.classes : CLASSES;
  const activeSubs = getActiveSubstitutionsForDate(dateISO, state);

  const teacherNameMap = new Map<string, string>();
  for (const t of teachers) teacherNameMap.set(t.id, t.name);

  for (const classId of classesList) {
    const slot = schedules[classId]?.[dayIndex]?.[periodIndex] || null;
    if (!slot) continue;

    const baseTeacherId = getSlotTeacherId(classId, slot, assignments);
    const subOverride = findSubstituteTeacherForPeriod(
      baseTeacherId,
      periodIndex,
      activeSubs,
      teacherNameMap
    );
    const teacherId = subOverride.teacherId || baseTeacherId;
    const baseTeacherName = (baseTeacherId && teacherNameMap.get(baseTeacherId)) || '';
    const teacherName =
      subOverride.teacherName || (teacherId && teacherNameMap.get(teacherId)) || '—';

    const room = resolveTeacherRoom(slot.room, baseTeacherName, rooms);
    const primarySubject =
      slot.subject || getSpecialTeacherDefaults(baseTeacherName)?.subjectLabel || '';
    if (room && room !== 'غير محددة') {
      if (!result[room]) result[room] = [];
      result[room].push({
        room,
        classId,
        subject: primarySubject,
        teacherId,
        teacherName,
        kind: slot.kind,
      });
    }

    if (slot.kind === 'مزدوج' && slot.secondarySubject) {
      const baseSecondaryTeacherId = getSlotSecondaryTeacherId(classId, slot, assignments);
      const secOverride = findSubstituteTeacherForPeriod(
        baseSecondaryTeacherId,
        periodIndex,
        activeSubs,
        teacherNameMap
      );
      const secondaryTeacherId = secOverride.teacherId || baseSecondaryTeacherId;
      const baseSecondaryTeacherName =
        (baseSecondaryTeacherId && teacherNameMap.get(baseSecondaryTeacherId)) || '';
      const secondaryTeacherName =
        secOverride.teacherName ||
        (secondaryTeacherId && teacherNameMap.get(secondaryTeacherId)) ||
        teacherName;
      const secondaryRawRoom =
        (slot.secondaryRoom || '').trim() ||
        (getSpecialTeacherDefaults(baseSecondaryTeacherName) ? '' : slot.room);
      const secondaryRoom = resolveTeacherRoom(secondaryRawRoom, baseSecondaryTeacherName, rooms);
      const resolvedSecTeacherId = secondaryTeacherId || teacherId;
      if (secondaryRoom && secondaryRoom !== 'غير محددة') {
        if (!result[secondaryRoom]) result[secondaryRoom] = [];
        if (
          !result[secondaryRoom].some(
            (x) => x.classId === classId && x.teacherId === resolvedSecTeacherId
          )
        ) {
          result[secondaryRoom].push({
            room: secondaryRoom,
            classId,
            subject: slot.secondarySubject,
            teacherId: resolvedSecTeacherId,
            teacherName: secondaryTeacherName,
            kind: slot.kind,
          });
        }
      }
    }
  }
  return result;
}

export function getUnassignedRoomClassesAtPeriod(
  dateISO: string,
  periodIndex: number,
  state?: ScheduleAwareState
): RoomClassSession[] {
  const dayIndex = getSchoolDayIndex(dateISO);
  if (dayIndex === null) return [];

  const teachers = resolveTeachers(state, true);
  const assignments = resolveAssignments(state);
  const schedules = resolveClassSchedules(state);
  const classesList = state?.classes && state.classes.length > 0 ? state.classes : CLASSES;
  const activeSubs = getActiveSubstitutionsForDate(dateISO, state);

  const rooms = resolveRooms(state);
  const teacherNameMap = new Map<string, string>();
  for (const t of teachers) teacherNameMap.set(t.id, t.name);

  const list: RoomClassSession[] = [];
  for (const classId of classesList) {
    const slot = schedules[classId]?.[dayIndex]?.[periodIndex] || null;
    if (!slot) continue;
    const baseTeacherId = getSlotTeacherId(classId, slot, assignments);
    const baseTeacherName = (baseTeacherId && teacherNameMap.get(baseTeacherId)) || '';
    const room = resolveTeacherRoom(slot.room, baseTeacherName, rooms);
    if (!room || room === 'غير محددة') {
      const subOverride = findSubstituteTeacherForPeriod(
        baseTeacherId,
        periodIndex,
        activeSubs,
        teacherNameMap
      );
      const teacherId = subOverride.teacherId || baseTeacherId;
      list.push({
        room: 'غير محددة',
        classId,
        subject: slot.subject,
        teacherId,
        teacherName:
          subOverride.teacherName || (teacherId && teacherNameMap.get(teacherId)) || '—',
        kind: slot.kind,
      });
    }
  }
  return list;
}

export function getClassScheduledHours(
  classId: string,
  dateISO: string,
  shift: ShiftType,
  state?: Pick<AppState, 'customClassSchedules'>
): number {
  const dayIndex = getSchoolDayIndex(dateISO);
  if (dayIndex === null) return shift === 'full' ? 7 : shift === 'morning' ? 4 : 3;

  const schedules = resolveClassSchedules(state);
  const daySchedule = schedules[classId]?.[dayIndex];
  if (!daySchedule) return shift === 'full' ? 7 : shift === 'morning' ? 4 : 3;

  const morningCount = daySchedule.slice(0, 4).filter(Boolean).length;
  const afternoonCount = daySchedule.slice(4, 8).filter(Boolean).length;

  if (shift === 'morning') return morningCount > 0 ? morningCount : 4;
  if (shift === 'afternoon') return afternoonCount > 0 ? afternoonCount : 3;
  const full = morningCount + afternoonCount;
  return full > 0 ? full : 7;
}

export function getTeacherDayPeriods(
  teacherId: string,
  dateISO: string,
  state?: ScheduleAwareState
): Array<{
  periodIndex: number;
  classId: string;
  subject: string;
  room: string;
  substitutedFromTeacherId?: string;
  substitutedFromTeacherName?: string;
}> {
  const dayIndex = getSchoolDayIndex(dateISO);
  if (dayIndex === null) return [];

  const assignments = resolveAssignments(state);
  const schedules = resolveClassSchedules(state);
  const classesList = state?.classes && state.classes.length > 0 ? state.classes : CLASSES;
  const activeSubs = getActiveSubstitutionsForDate(dateISO, state);
  const incomingSubs = activeSubs.filter((s) => s.substituteTeacherId === teacherId);
  const allTeachersList = resolveTeachers(state, true);
  const teacherNameMap = new Map(allTeachersList.map((t) => [t.id, t.name]));
  const knownRooms = resolveRooms(state);

  const list: Array<{
    periodIndex: number;
    classId: string;
    subject: string;
    room: string;
    substitutedFromTeacherId?: string;
    substitutedFromTeacherName?: string;
  }> = [];
  const seenKey = new Set<string>();

  for (const classId of classesList) {
    const daySchedule = schedules[classId]?.[dayIndex];
    if (!daySchedule) continue;
    for (let i = 0; i < 8; i++) {
      const slot = daySchedule[i];
      if (!slot) continue;
      const primaryId = getSlotTeacherId(classId, slot, assignments);
      const secondaryId = getSlotSecondaryTeacherId(classId, slot, assignments);
      const primaryName = (primaryId && teacherNameMap.get(primaryId)) || '';
      const secondaryName = (secondaryId && teacherNameMap.get(secondaryId)) || '';
      const primaryRoomResolved =
        resolveTeacherRoom(slot.room, primaryName, knownRooms) || 'غير محددة';
      const secondaryRawRoom =
        (slot.secondaryRoom || '').trim() ||
        (getSpecialTeacherDefaults(secondaryName) ? '' : slot.room);
      const secondaryRoomResolved =
        resolveTeacherRoom(secondaryRawRoom, secondaryName, knownRooms) || 'غير محددة';

      if (primaryId === teacherId) {
        const key = `${i}::${classId}`;
        if (!seenKey.has(key)) {
          seenKey.add(key);
          list.push({
            periodIndex: i,
            classId,
            subject: slot.subject,
            room: primaryRoomResolved,
          });
        }
      } else if (secondaryId === teacherId && slot.secondarySubject) {
        const key = `${i}::${classId}`;
        seenKey.add(key);
        list.push({
          periodIndex: i,
          classId,
          subject: slot.secondarySubject,
          room: secondaryRoomResolved,
        });
      }

      for (const sub of incomingSubs) {
        if (
          sub.periodIndices &&
          sub.periodIndices.length > 0 &&
          !sub.periodIndices.includes(i)
        ) {
          continue;
        }
        if (primaryId === sub.absentTeacherId) {
          const key = `${i}::${classId}`;
          if (!seenKey.has(key)) {
            seenKey.add(key);
            list.push({
              periodIndex: i,
              classId,
              subject: slot.subject,
              room: primaryRoomResolved,
              substitutedFromTeacherId: sub.absentTeacherId,
              substitutedFromTeacherName:
                teacherNameMap.get(sub.absentTeacherId) || sub.absentTeacherId,
            });
          }
        } else if (secondaryId === sub.absentTeacherId && slot.secondarySubject) {
          const key = `${i}::${classId}`;
          if (!seenKey.has(key)) {
            seenKey.add(key);
            list.push({
              periodIndex: i,
              classId,
              subject: slot.secondarySubject,
              room: secondaryRoomResolved,
              substitutedFromTeacherId: sub.absentTeacherId,
              substitutedFromTeacherName:
                teacherNameMap.get(sub.absentTeacherId) || sub.absentTeacherId,
            });
          }
        }
      }
    }
  }
  return list.sort((a, b) => a.periodIndex - b.periodIndex);
}

export interface OfficialStaffDirectoryEntry {
  id: string;
  label: string;
  roleHint: 'teacher' | 'supervisor' | 'staff';
  subtitle: string;
}

export function normalizeStaffIdentityName(rawName: string): string {
  return normalizeArabicText(rawName.replace(/^أ\.\s*/g, '').replace(/^الأستاذ\s+/g, '')).replace(
    /\s+/g,
    ' '
  );
}

export function getOfficialStaffDirectory(
  state: Pick<AppState, 'customTeachers' | 'supervisors'>
): OfficialStaffDirectoryEntry[] {
  const entries: OfficialStaffDirectoryEntry[] = [
    { id: 'role_advisor', label: 'المستشار', roleHint: 'staff', subtitle: 'إدارة التلاميذ والأساتذة والتقرير' },
    { id: 'role_collector', label: 'جامع الغيابات', roleHint: 'staff', subtitle: 'جمع غيابات الأقسام والقاعات' },
  ];
  const seen = new Set<string>(entries.map((e) => normalizeStaffIdentityName(e.label)));

  for (const sup of resolveSupervisors(state)) {
    const clean = sup.name.trim();
    const norm = normalizeStaffIdentityName(clean);
    if (!clean || !norm || seen.has(norm)) continue;
    seen.add(norm);
    entries.push({
      id: sup.id,
      label: clean,
      roleHint: 'supervisor',
      subtitle: 'مشرف تربوي',
    });
  }

  for (const t of resolveTeachers(state)) {
    const clean = t.name.trim();
    const norm = normalizeStaffIdentityName(clean);
    if (!clean || !norm || seen.has(norm)) continue;
    seen.add(norm);
    entries.push({
      id: t.id,
      label: clean,
      roleHint: 'teacher',
      subtitle: t.subject ? `أستاذ · ${t.subject}` : 'أستاذ',
    });
  }

  return entries;
}

export function matchOfficialStaffMember(
  rawName: string,
  state: Pick<AppState, 'customTeachers' | 'supervisors'>
): {
  canonicalLabel: string;
  kind: 'owner' | 'teacher' | 'supervisor' | 'staff';
  teacher?: Teacher;
} | null {
  const trimmed = rawName.trim();
  if (!trimmed) return null;
  if (trimmed.toLowerCase() === 'ih31') {
    return { canonicalLabel: 'ih31', kind: 'owner' };
  }

  const targetNorm = normalizeStaffIdentityName(trimmed);
  if (!targetNorm) return null;

  if (
    targetNorm === normalizeStaffIdentityName('المستشار') ||
    targetNorm === normalizeStaffIdentityName('المستشارة') ||
    targetNorm === normalizeStaffIdentityName('مستشار التربية') ||
    targetNorm === normalizeStaffIdentityName('مستشارة التربية')
  ) {
    return { canonicalLabel: 'المستشار', kind: 'staff' };
  }
  if (targetNorm === normalizeStaffIdentityName('جامع الغيابات')) {
    return { canonicalLabel: 'جامع الغيابات', kind: 'staff' };
  }

  for (const t of resolveTeachers(state)) {
    if (normalizeStaffIdentityName(t.name) === targetNorm) {
      return { canonicalLabel: t.name.trim(), kind: 'teacher', teacher: t };
    }
  }

  for (const sup of resolveSupervisors(state)) {
    if (normalizeStaffIdentityName(sup.name) === targetNorm) {
      return { canonicalLabel: sup.name.trim(), kind: 'supervisor' };
    }
  }

  return null;
}

export interface TeacherDutyStatus {
  teacher: Teacher;
  dateISO: string;
  hasClassesToday: boolean;
  isToday: boolean;
  isWithinDuty: boolean;
  shiftType: 'none' | 'morning' | 'afternoon' | 'full';
  shiftLabel: string;
  dutyWindowLabel: string;
  startMinutes: number;
  endMinutes: number;
  dayPeriods: Array<{
    periodIndex: number;
    classId: string;
    subject: string;
    room: string;
    substitutedFromTeacherId?: string;
    substitutedFromTeacherName?: string;
  }>;
  allowedPeriodIndices: number[];
  allowedRooms: string[];
}

export function getTeacherDutyStatus(
  teacher: Teacher,
  dateISO: string,
  state: ScheduleAwareState,
  nowDate: Date = new Date()
): TeacherDutyStatus {
  const todayISO = formatDateISO(nowDate);
  const isToday = dateISO === todayISO;
  const dayPeriods = getTeacherDayPeriods(teacher.id, dateISO, state);

  if (dayPeriods.length === 0) {
    return {
      teacher,
      dateISO,
      hasClassesToday: false,
      isToday,
      isWithinDuty: false,
      shiftType: 'none',
      shiftLabel: 'بدون حصص مبرمجة اليوم',
      dutyWindowLabel: 'لا توجد حصص اليوم',
      startMinutes: 0,
      endMinutes: 0,
      dayPeriods: [],
      allowedPeriodIndices: [],
      allowedRooms: [],
    };
  }

  const hasMorning = dayPeriods.some((p) => p.periodIndex < 4);
  const hasAfternoon = dayPeriods.some((p) => p.periodIndex >= 4);
  const shiftType = hasMorning && hasAfternoon ? 'full' : hasMorning ? 'morning' : 'afternoon';
  const shiftLabel =
    shiftType === 'full'
      ? 'دوام يوم كامل (صباحًا ومساءً)'
      : shiftType === 'morning'
        ? 'دوام صباحي'
        : 'دوام مسائي';

  const firstP = PERIODS[dayPeriods[0].periodIndex];
  const lastP = PERIODS[dayPeriods[dayPeriods.length - 1].periodIndex];
  const startMinutes = firstP?.startMinutes ?? 480;
  const endMinutes = lastP?.endMinutes ?? 1020;
  const nowMinutes = nowDate.getHours() * 60 + nowDate.getMinutes();

  // Allow registration strictly from start of first scheduled class until 10 minutes after last scheduled class
  const isWithinDuty = isToday && nowMinutes >= startMinutes && nowMinutes <= endMinutes + 10;

  const allowedPeriodIndices = Array.from(new Set(dayPeriods.map((p) => p.periodIndex))).sort(
    (a, b) => a - b
  );
  const allowedRooms = Array.from(
    new Set(dayPeriods.map((p) => p.room).filter((r) => r && r !== 'غير محددة'))
  );

  return {
    teacher,
    dateISO,
    hasClassesToday: true,
    isToday,
    isWithinDuty,
    shiftType,
    shiftLabel,
    dutyWindowLabel: `${firstP?.start || '08:00'} – ${lastP?.end || '17:00'}`,
    startMinutes,
    endMinutes,
    dayPeriods,
    allowedPeriodIndices,
    allowedRooms,
  };
}

export function getTotalTeachersScheduledOnDate(
  dateISO: string,
  state?: ScheduleAwareState
): number {
  const dayIndex = getSchoolDayIndex(dateISO);
  if (dayIndex === null) return 0;

  const teachers = resolveTeachers(state);
  const assignments = resolveAssignments(state);
  const schedules = resolveClassSchedules(state);
  const classesList = state?.classes && state.classes.length > 0 ? state.classes : CLASSES;

  const set = new Set<string>();
  for (const classId of classesList) {
    const daySchedule = schedules[classId]?.[dayIndex];
    if (!daySchedule) continue;
    for (let i = 0; i < 8; i++) {
      const slot = daySchedule[i];
      if (!slot) continue;
      const t1 = getSlotTeacherId(classId, slot, assignments);
      if (t1) set.add(t1);
      const t2 = getSlotSecondaryTeacherId(classId, slot, assignments);
      if (t2) set.add(t2);
    }
  }
  return set.size || teachers.length;
}

function cloneClassSchedule(
  source: (ScheduleSlot | null)[][] | undefined
): (ScheduleSlot | null)[][] {
  return Array.from({ length: 5 }, (_, d) =>
    Array.from({ length: 8 }, (_, p) => {
      const slot = source?.[d]?.[p];
      return slot ? { ...slot } : null;
    })
  );
}

export function updateQuickSlotInState(state: AppState, input: QuickSlotEditInput): AppState {
  const {
    classId,
    dayIndex,
    periodIndex,
    subject,
    room,
    kind,
    teacherId,
    secondarySubject,
    secondaryRoom,
    secondaryTeacherId,
    applyTeacherWholeWeek = true,
    clearSlot = false,
  } = input;

  if (dayIndex < 0 || dayIndex >= 5 || periodIndex < 0 || periodIndex >= 8) return state;

  const currentSchedules = resolveClassSchedules(state);
  const classMatrix = cloneClassSchedule(currentSchedules[classId]);
  const nextCustomAssignments = { ...(state.customAssignments || {}) };
  const mergedAssignments = { ...ASSIGNMENTS, ...nextCustomAssignments };

  if (clearSlot) {
    classMatrix[dayIndex][periodIndex] = null;
    return {
      ...state,
      customClassSchedules: {
        ...(state.customClassSchedules || {}),
        [classId]: classMatrix,
      },
    };
  }

  const cleanSubject = subject.trim() || 'مادة غير محددة';
  const cleanRoom = room.trim() || 'غير محددة';
  const cleanKind = kind === 'مزدوج' ? 'مزدوج' : 'عادي';

  const newSlot: ScheduleSlot = {
    subject: cleanSubject,
    room: cleanRoom,
    kind: cleanKind,
  };

  if (teacherId) {
    if (applyTeacherWholeWeek) {
      const assignKey = `${classId}::${cleanSubject}`;
      nextCustomAssignments[assignKey] = teacherId;
      mergedAssignments[assignKey] = teacherId;
      for (let d = 0; d < 5; d++) {
        for (let p = 0; p < 8; p++) {
          const s = classMatrix[d][p];
          if (!s) continue;
          if (s.subject === cleanSubject && s.teacherOverrideId) {
            delete s.teacherOverrideId;
          }
          if (s.kind === 'مزدوج' && s.secondarySubject === cleanSubject && s.secondaryTeacherId) {
            delete s.secondaryTeacherId;
          }
        }
      }
    } else if (mergedAssignments[`${classId}::${cleanSubject}`] !== teacherId) {
      newSlot.teacherOverrideId = teacherId;
    }
  }

  if (cleanKind === 'مزدوج' && secondarySubject?.trim()) {
    const cleanSecSubject = secondarySubject.trim();
    const cleanSecRoom = (secondaryRoom || cleanRoom).trim() || 'غير محددة';
    newSlot.secondarySubject = cleanSecSubject;
    newSlot.secondaryRoom = cleanSecRoom;

    if (secondaryTeacherId) {
      if (applyTeacherWholeWeek) {
        const secKey = `${classId}::${cleanSecSubject}`;
        nextCustomAssignments[secKey] = secondaryTeacherId;
        mergedAssignments[secKey] = secondaryTeacherId;
        for (let d = 0; d < 5; d++) {
          for (let p = 0; p < 8; p++) {
            const s = classMatrix[d][p];
            if (!s) continue;
            if (s.subject === cleanSecSubject && s.teacherOverrideId) {
              delete s.teacherOverrideId;
            }
            if (s.kind === 'مزدوج' && s.secondarySubject === cleanSecSubject && s.secondaryTeacherId) {
              delete s.secondaryTeacherId;
            }
          }
        }
      } else if (mergedAssignments[`${classId}::${cleanSecSubject}`] !== secondaryTeacherId) {
        newSlot.secondaryTeacherId = secondaryTeacherId;
      }
    }
  }

  classMatrix[dayIndex][periodIndex] = newSlot;

  const knownRooms = resolveRooms(state);
  const nextCustomRooms = [...(state.customRooms || [])];
  for (const r of [cleanRoom, newSlot.secondaryRoom]) {
    if (r && r !== 'غير محددة' && !knownRooms.includes(r) && !nextCustomRooms.includes(r)) {
      nextCustomRooms.push(r);
    }
  }

  return {
    ...state,
    customAssignments: Object.keys(nextCustomAssignments).length > 0 ? nextCustomAssignments : undefined,
    customClassSchedules: {
      ...(state.customClassSchedules || {}),
      [classId]: classMatrix,
    },
    customRooms: nextCustomRooms.length > 0 ? nextCustomRooms : undefined,
  };
}

export function swapOrReplaceTeachersInState(
  state: AppState,
  fromTeacherId: string,
  toTeacherId: string,
  mode: TeacherSwapMode,
  assignmentKeysToMove?: string[]
): { nextState: AppState; affectedAssignments: number } {
  if (!fromTeacherId || !toTeacherId || fromTeacherId === toTeacherId) {
    return { nextState: state, affectedAssignments: 0 };
  }

  const mergedAssignments = resolveAssignments(state);
  const nextCustomAssignments = { ...(state.customAssignments || {}) };
  const schedules = resolveClassSchedules(state);
  const nextCustomSchedules = { ...(state.customClassSchedules || {}) };

  let affectedAssignments = 0;
  const moveKeySet = assignmentKeysToMove ? new Set(assignmentKeysToMove) : null;

  for (const [key, tid] of Object.entries(mergedAssignments)) {
    if (mode === 'swap') {
      if (tid === fromTeacherId) {
        nextCustomAssignments[key] = toTeacherId;
        affectedAssignments++;
      } else if (tid === toTeacherId) {
        nextCustomAssignments[key] = fromTeacherId;
        affectedAssignments++;
      }
    } else if (mode === 'replace') {
      if (tid === fromTeacherId) {
        nextCustomAssignments[key] = toTeacherId;
        affectedAssignments++;
      }
    } else if (mode === 'move_classes') {
      if (tid === fromTeacherId && moveKeySet?.has(key)) {
        nextCustomAssignments[key] = toTeacherId;
        affectedAssignments++;
      }
    }
  }

  // Also ensure any explicit slot overrides (teacherOverrideId / secondaryTeacherId) stay synchronized whole-week
  for (const classId of state.classes) {
    const matrix = schedules[classId];
    if (!matrix) continue;
    let matrixChanged = false;
    const cloned = cloneClassSchedule(matrix);

    for (let d = 0; d < 5; d++) {
      for (let p = 0; p < 8; p++) {
        const slot = cloned[d][p];
        if (!slot) continue;

        if (slot.teacherOverrideId) {
          const slotKey = `${classId}::${slot.subject}`;
          if (mode === 'swap') {
            if (slot.teacherOverrideId === fromTeacherId) {
              slot.teacherOverrideId = toTeacherId;
              matrixChanged = true;
            } else if (slot.teacherOverrideId === toTeacherId) {
              slot.teacherOverrideId = fromTeacherId;
              matrixChanged = true;
            }
          } else if (
            slot.teacherOverrideId === fromTeacherId &&
            (mode === 'replace' || (mode === 'move_classes' && moveKeySet?.has(slotKey)))
          ) {
            slot.teacherOverrideId = toTeacherId;
            matrixChanged = true;
          }
        }

        if (slot.kind === 'مزدوج' && slot.secondaryTeacherId && slot.secondarySubject) {
          const secKey = `${classId}::${slot.secondarySubject}`;
          if (mode === 'swap') {
            if (slot.secondaryTeacherId === fromTeacherId) {
              slot.secondaryTeacherId = toTeacherId;
              matrixChanged = true;
            } else if (slot.secondaryTeacherId === toTeacherId) {
              slot.secondaryTeacherId = fromTeacherId;
              matrixChanged = true;
            }
          } else if (
            slot.secondaryTeacherId === fromTeacherId &&
            (mode === 'replace' || (mode === 'move_classes' && moveKeySet?.has(secKey)))
          ) {
            slot.secondaryTeacherId = toTeacherId;
            matrixChanged = true;
          }
        }
      }
    }

    if (matrixChanged) {
      nextCustomSchedules[classId] = cloned;
    }
  }

  return {
    nextState: {
      ...state,
      customAssignments:
        Object.keys(nextCustomAssignments).length > 0 ? nextCustomAssignments : undefined,
      customClassSchedules:
        Object.keys(nextCustomSchedules).length > 0 ? nextCustomSchedules : undefined,
    },
    affectedAssignments,
  };
}

export function resetScheduleCustomizationsInState(state: AppState): AppState {
  const next = { ...state };
  delete next.customTeachers;
  delete next.customAssignments;
  delete next.customClassSchedules;
  delete next.customRooms;
  delete next.archivedRooms;
  delete next.teacherSubstitutions;
  return next;
}

export function addOfficialTeacherInState(
  state: AppState,
  name: string,
  subject: string
): AppState {
  const cleanName = name.trim();
  const cleanSubject = subject.trim() || 'مادة عامة';
  if (cleanName.length < 2) return state;

  const currentTeachers = [...resolveTeachers(state, true)];
  const norm = normalizeStaffIdentityName(cleanName);
  const existingIdx = currentTeachers.findIndex((t) => normalizeStaffIdentityName(t.name) === norm);
  if (existingIdx >= 0) {
    const existing = currentTeachers[existingIdx];
    if (existing.archived || existing.suspended) {
      currentTeachers[existingIdx] = {
        ...existing,
        name: cleanName,
        subject: cleanSubject,
        archived: false,
        suspended: false,
        archivedAt: undefined,
      };
      return { ...state, customTeachers: currentTeachers };
    }
    return state;
  }

  const newTeacher: Teacher = {
    id: `t_custom_${Date.now().toString(36)}`,
    name: cleanName,
    subject: cleanSubject,
  };

  return {
    ...state,
    customTeachers: [...currentTeachers, newTeacher],
  };
}

export function removeOfficialTeacherInState(
  state: AppState,
  teacherId: string
): AppState {
  const currentTeachers = resolveTeachers(state, true);
  let changed = false;
  const archivedList = currentTeachers.map((t) => {
    if (t.id !== teacherId || t.archived) return t;
    changed = true;
    return {
      ...t,
      archived: true,
      archivedAt: getTodayISO(),
    };
  });
  if (!changed) return state;
  return {
    ...state,
    customTeachers: archivedList,
  };
}

export function setOfficialTeacherStatusInState(
  state: AppState,
  teacherId: string,
  patch: { suspended?: boolean; archived?: boolean }
): AppState {
  const currentTeachers = resolveTeachers(state, true);
  let changed = false;
  const nextTeachers = currentTeachers.map((t) => {
    if (t.id !== teacherId) return t;
    changed = true;
    const nextArchived = patch.archived !== undefined ? patch.archived : t.archived;
    return {
      ...t,
      ...(patch.suspended !== undefined ? { suspended: patch.suspended } : {}),
      ...(patch.archived !== undefined ? { archived: patch.archived } : {}),
      ...(nextArchived
        ? { archivedAt: t.archivedAt || getTodayISO() }
        : { archivedAt: undefined }),
    };
  });
  if (!changed) return state;
  return {
    ...state,
    customTeachers: nextTeachers,
  };
}

export function editOfficialTeacherInState(
  state: AppState,
  teacherId: string,
  name: string,
  subject: string,
  assignedClassIds?: string[]
): AppState {
  const cleanName = name.trim();
  const cleanSubject = subject.trim() || 'مادة عامة';
  if (cleanName.length < 2) return state;

  const currentTeachers = resolveTeachers(state, true);
  const existing = currentTeachers.find((t) => t.id === teacherId);
  if (!existing) return state;

  const oldSubject = existing.subject;
  const nextTeachers = currentTeachers.map((t) =>
    t.id === teacherId ? { ...t, name: cleanName, subject: cleanSubject } : t
  );

  let nextCustomAssignments = state.customAssignments ? { ...state.customAssignments } : undefined;
  let nextCustomSchedules = state.customClassSchedules
    ? { ...state.customClassSchedules }
    : undefined;

  if (assignedClassIds !== undefined) {
    nextCustomAssignments = { ...(state.customAssignments || {}) };
    const mergedAssignments = { ...ASSIGNMENTS, ...nextCustomAssignments };
    const selectedSet = new Set(assignedClassIds);

    for (const [key, tid] of Object.entries(mergedAssignments)) {
      if (tid === teacherId) {
        const [cls, subj] = key.split('::');
        if (subj === oldSubject || subj === cleanSubject) {
          if (!selectedSet.has(cls) || oldSubject !== cleanSubject) {
            nextCustomAssignments[key] = '';
          }
        }
      }
    }

    for (const cls of selectedSet) {
      nextCustomAssignments[`${cls}::${cleanSubject}`] = teacherId;
    }

    if (oldSubject !== cleanSubject) {
      const schedules = resolveClassSchedules(state);
      nextCustomSchedules = { ...(state.customClassSchedules || {}) };
      for (const cls of state.classes) {
        const matrix = schedules[cls];
        if (!matrix) continue;
        let mutated = false;
        const cloned = cloneClassSchedule(matrix);
        for (let d = 0; d < 5; d++) {
          for (let p = 0; p < 8; p++) {
            const slot = cloned[d][p];
            if (!slot) continue;
            if (
              slot.subject === oldSubject &&
              getSlotTeacherId(cls, slot, mergedAssignments) === teacherId
            ) {
              slot.subject = cleanSubject;
              mutated = true;
            }
            if (
              slot.kind === 'مزدوج' &&
              slot.secondarySubject === oldSubject &&
              getSlotSecondaryTeacherId(cls, slot, mergedAssignments) === teacherId
            ) {
              slot.secondarySubject = cleanSubject;
              mutated = true;
            }
          }
        }
        if (mutated) nextCustomSchedules[cls] = cloned;
      }
    }
  }

  return {
    ...state,
    customTeachers: nextTeachers,
    ...(nextCustomAssignments !== undefined
      ? {
          customAssignments:
            Object.keys(nextCustomAssignments).length > 0 ? nextCustomAssignments : undefined,
        }
      : {}),
    ...(nextCustomSchedules !== undefined
      ? {
          customClassSchedules:
            Object.keys(nextCustomSchedules).length > 0 ? nextCustomSchedules : undefined,
        }
      : {}),
  };
}

export function editStudentNameInState(
  state: AppState,
  studentId: string,
  newName: string
): AppState {
  const cleanName = newName.trim();
  if (cleanName.length < 2) return state;
  let changed = false;
  const nextStudents = state.students.map((st) => {
    if (st.id !== studentId || st.name === cleanName) return st;
    changed = true;
    return { ...st, name: cleanName };
  });
  return changed ? { ...state, students: nextStudents } : state;
}

export function addClassInState(state: AppState, classId: string): AppState {
  const clean = classId.trim();
  if (!clean || state.classes.includes(clean)) return state;
  const nextClasses = [...state.classes, clean].sort(compareClassIds);
  const nextArchived = { ...(state.archivedClasses || {}) };
  delete nextArchived[clean];
  return {
    ...state,
    classes: nextClasses,
    archivedClasses: Object.keys(nextArchived).length > 0 ? nextArchived : undefined,
  };
}

export function renameClassInState(
  state: AppState,
  oldClassId: string,
  newClassId: string
): AppState {
  const oldClean = oldClassId.trim();
  const newClean = newClassId.trim();
  if (!oldClean || !newClean || oldClean === newClean) return state;
  if (!state.classes.includes(oldClean) || state.classes.includes(newClean)) return state;

  const nextClasses = state.classes
    .map((c) => (c === oldClean ? newClean : c))
    .sort(compareClassIds);

  const nextStudents = state.students.map((s) =>
    s.classId === oldClean ? { ...s, classId: newClean } : s
  );

  const mergedAssignments = resolveAssignments(state);
  const nextCustomAssignments = { ...(state.customAssignments || {}) };
  for (const [key, tid] of Object.entries(mergedAssignments)) {
    if (key.startsWith(`${oldClean}::`)) {
      const subj = key.slice(oldClean.length + 2);
      nextCustomAssignments[`${newClean}::${subj}`] = tid;
      nextCustomAssignments[key] = '';
    }
  }

  const schedules = resolveClassSchedules(state);
  const nextCustomSchedules = { ...(state.customClassSchedules || {}) };
  if (schedules[oldClean]) {
    nextCustomSchedules[newClean] = cloneClassSchedule(schedules[oldClean]);
    delete nextCustomSchedules[oldClean];
  }

  return {
    ...state,
    classes: nextClasses,
    students: nextStudents,
    customAssignments:
      Object.keys(nextCustomAssignments).length > 0 ? nextCustomAssignments : undefined,
    customClassSchedules:
      Object.keys(nextCustomSchedules).length > 0 ? nextCustomSchedules : undefined,
  };
}

export function archiveClassInState(
  state: AppState,
  classId: string,
  reason?: string
): AppState {
  if (!state.classes.includes(classId)) return state;
  return {
    ...state,
    classes: state.classes.filter((c) => c !== classId),
    archivedClasses: {
      ...(state.archivedClasses || {}),
      [classId]: {
        id: classId,
        archivedAt: getTodayISO(),
        ...(reason ? { reason } : {}),
      },
    },
  };
}

export function restoreClassInState(state: AppState, classId: string): AppState {
  const nextArchived = { ...(state.archivedClasses || {}) };
  delete nextArchived[classId];
  const nextClasses = state.classes.includes(classId)
    ? state.classes
    : [...state.classes, classId].sort(compareClassIds);
  return {
    ...state,
    classes: nextClasses,
    archivedClasses: Object.keys(nextArchived).length > 0 ? nextArchived : undefined,
  };
}

export function addRoomInState(state: AppState, roomName: string): AppState {
  const clean = roomName.trim();
  if (!clean || clean === 'غير محددة') return state;
  const nextArchived = { ...(state.archivedRooms || {}) };
  delete nextArchived[clean];
  const existingCustom = state.customRooms || [];
  const nextCustomRooms = existingCustom.includes(clean)
    ? existingCustom
    : [...existingCustom, clean];
  return {
    ...state,
    customRooms: nextCustomRooms,
    archivedRooms: Object.keys(nextArchived).length > 0 ? nextArchived : undefined,
  };
}

export function renameRoomInState(
  state: AppState,
  oldRoom: string,
  newRoom: string
): AppState {
  const oldClean = oldRoom.trim();
  const newClean = newRoom.trim();
  if (!oldClean || !newClean || oldClean === newClean || newClean === 'غير محددة') return state;

  const schedules = resolveClassSchedules(state);
  const nextCustomSchedules = { ...(state.customClassSchedules || {}) };
  for (const classId of state.classes) {
    const matrix = schedules[classId];
    if (!matrix) continue;
    let mutated = false;
    const cloned = cloneClassSchedule(matrix);
    for (let d = 0; d < 5; d++) {
      for (let p = 0; p < 8; p++) {
        const slot = cloned[d][p];
        if (!slot) continue;
        if ((slot.room || '').trim() === oldClean) {
          slot.room = newClean;
          mutated = true;
        }
        if ((slot.secondaryRoom || '').trim() === oldClean) {
          slot.secondaryRoom = newClean;
          mutated = true;
        }
      }
    }
    if (mutated) nextCustomSchedules[classId] = cloned;
  }

  const nextCustomRooms = (state.customRooms || [])
    .map((r) => (r === oldClean ? newClean : r))
    .filter((r, idx, arr) => arr.indexOf(r) === idx);
  if (!nextCustomRooms.includes(newClean)) nextCustomRooms.push(newClean);

  const nextArchivedRooms = { ...(state.archivedRooms || {}) };
  delete nextArchivedRooms[newClean];
  if (ROOMS.includes(oldClean)) {
    nextArchivedRooms[oldClean] = { id: oldClean, archivedAt: getTodayISO(), reason: `استُبدلت بـ ${newClean}` };
  }

  return {
    ...state,
    customRooms: nextCustomRooms,
    customClassSchedules:
      Object.keys(nextCustomSchedules).length > 0 ? nextCustomSchedules : undefined,
    archivedRooms: Object.keys(nextArchivedRooms).length > 0 ? nextArchivedRooms : undefined,
  };
}

export function archiveRoomInState(
  state: AppState,
  roomName: string,
  reason?: string
): AppState {
  const clean = roomName.trim();
  if (!clean || clean === 'غير محددة') return state;
  return {
    ...state,
    archivedRooms: {
      ...(state.archivedRooms || {}),
      [clean]: {
        id: clean,
        archivedAt: getTodayISO(),
        ...(reason ? { reason } : {}),
      },
    },
  };
}

export function restoreRoomInState(state: AppState, roomName: string): AppState {
  const clean = roomName.trim();
  const nextArchived = { ...(state.archivedRooms || {}) };
  delete nextArchived[clean];
  const existingCustom = state.customRooms || [];
  const nextCustomRooms =
    ROOMS.includes(clean) || existingCustom.includes(clean)
      ? existingCustom
      : [...existingCustom, clean];
  return {
    ...state,
    customRooms: nextCustomRooms.length > 0 ? nextCustomRooms : undefined,
    archivedRooms: Object.keys(nextArchived).length > 0 ? nextArchived : undefined,
  };
}

export function swapScheduleSlotsInState(
  state: AppState,
  classId: string,
  slotA: { dayIndex: number; periodIndex: number },
  slotB: { dayIndex: number; periodIndex: number }
): AppState {
  if (
    slotA.dayIndex < 0 ||
    slotA.dayIndex >= 5 ||
    slotB.dayIndex < 0 ||
    slotB.dayIndex >= 5 ||
    slotA.periodIndex < 0 ||
    slotA.periodIndex >= 8 ||
    slotB.periodIndex < 0 ||
    slotB.periodIndex >= 8
  ) {
    return state;
  }
  if (slotA.dayIndex === slotB.dayIndex && slotA.periodIndex === slotB.periodIndex) {
    return state;
  }

  const currentSchedules = resolveClassSchedules(state);
  const classMatrix = cloneClassSchedule(currentSchedules[classId]);
  const aVal = classMatrix[slotA.dayIndex][slotA.periodIndex];
  const bVal = classMatrix[slotB.dayIndex][slotB.periodIndex];
  classMatrix[slotA.dayIndex][slotA.periodIndex] = bVal;
  classMatrix[slotB.dayIndex][slotB.periodIndex] = aVal;

  return {
    ...state,
    customClassSchedules: {
      ...(state.customClassSchedules || {}),
      [classId]: classMatrix,
    },
  };
}

export function upsertTeacherSubstitutionInState(
  state: AppState,
  input: Omit<TeacherSubstitution, 'id' | 'createdAtMs' | 'active'> & { id?: string }
): AppState {
  if (!input.absentTeacherId || !input.substituteTeacherId || input.absentTeacherId === input.substituteTeacherId) {
    return state;
  }
  const existing = state.teacherSubstitutions || [];
  const entry: TeacherSubstitution = {
    id: input.id || `sub_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    dateISO: input.dateISO,
    absentTeacherId: input.absentTeacherId,
    substituteTeacherId: input.substituteTeacherId,
    ...(input.periodIndices && input.periodIndices.length > 0
      ? { periodIndices: [...input.periodIndices].sort((a, b) => a - b) }
      : {}),
    ...(input.note?.trim() ? { note: input.note.trim() } : {}),
    active: true,
    createdAtMs: Date.now(),
    createdByName: input.createdByName,
  };
  const filtered = existing.some((s) => s.id === entry.id)
    ? existing.map((s) => (s.id === entry.id ? entry : s))
    : [entry, ...existing];
  return {
    ...state,
    teacherSubstitutions: filtered,
  };
}

export function revokeTeacherSubstitutionInState(
  state: AppState,
  subId: string,
  actorName: string
): AppState {
  const existing = state.teacherSubstitutions || [];
  let changed = false;
  const next = existing.map((s) => {
    if (s.id !== subId || !s.active) return s;
    changed = true;
    return {
      ...s,
      active: false,
      revokedAtMs: Date.now(),
      revokedByName: actorName,
    };
  });
  return changed ? { ...state, teacherSubstitutions: next } : state;
}

/**
 * Collects all prior recorded dates (< beforeDateISO, within 120 calendar days) where `studentId`
 * has an unjustified absence that has NOT been broken by a justification or an explicit dismissal.
 * Returned in descending chronological order (most recent first, earliest absence last).
 */
export function getUnbrokenAbsenceDates(
  dailyRecords: Record<string, DailyRecord>,
  beforeDateISO: string,
  studentId: string
): string[] {
  const candidates = Object.keys(dailyRecords)
    .filter((d) => d < beforeDateISO && diffDaysISO(d, beforeDateISO) <= 120)
    .sort()
    .reverse();

  const unbroken: string[] = [];
  for (const d of candidates) {
    const rec = dailyRecords[d];
    if (!rec) continue;
    if (rec.dismissedCarryOverIds?.[studentId]) {
      break;
    }
    const entry = rec.studentAbsences?.[studentId];
    if (entry) {
      if (entry.justified) {
        break;
      }
      unbroken.push(d);
    }
  }
  return unbroken;
}

/**
 * Walks backwards through continuous unjustified absence days up to `dateISO`.
 * Returns both consecutive recorded absence count and the earliest date in the unbroken chain.
 */
export function getAbsenceChainInfo(
  dailyRecords: Record<string, DailyRecord>,
  dateISO: string,
  studentId: string
): { consecutiveSchoolDays: number; firstAbsenceDate: string | null } {
  const currentEntry = dailyRecords[dateISO]?.studentAbsences[studentId];
  if (!currentEntry || currentEntry.justified) {
    return { consecutiveSchoolDays: 0, firstAbsenceDate: null };
  }

  const prevDates = getUnbrokenAbsenceDates(dailyRecords, dateISO, studentId);
  const consecutiveSchoolDays = 1 + prevDates.length;
  const firstAbsenceDate =
    prevDates.length > 0 ? prevDates[prevDates.length - 1] : dateISO;

  return { consecutiveSchoolDays, firstAbsenceDate };
}

export function getConsecutiveAbsenceDays(
  dailyRecords: Record<string, DailyRecord>,
  dateISO: string,
  studentId: string
): number {
  return getAbsenceChainInfo(dailyRecords, dateISO, studentId).consecutiveSchoolDays;
}

/**
 * Automatically carries over ALL unresolved unjustified absentees from prior recorded days (up to 120 days back)
 * into `targetDate`, skipping any student explicitly dismissed/present or justified on a later date.
 */
export function syncAutoCarryOverForDate(state: AppState, targetDate: string): AppState {
  const priorDates = Object.keys(state.dailyRecords)
    .filter((d) => d < targetDate && diffDaysISO(d, targetDate) <= 120)
    .sort();

  const pendingByStudent = new Map<
    string,
    { sourceDate: string; entry: StudentAbsenceEntry }
  >();

  for (const d of priorDates) {
    const rec = state.dailyRecords[d];
    if (!rec) continue;

    if (rec.dismissedCarryOverIds) {
      for (const [stuId, isDismissed] of Object.entries(rec.dismissedCarryOverIds)) {
        if (isDismissed) {
          pendingByStudent.delete(stuId);
        }
      }
    }

    for (const [stuId, entry] of Object.entries(rec.studentAbsences || {})) {
      if (entry.justified) {
        pendingByStudent.delete(stuId);
      } else {
        pendingByStudent.set(stuId, { sourceDate: d, entry });
      }
    }
  }

  const existingRecord = state.dailyRecords[targetDate];
  if (pendingByStudent.size === 0 && !existingRecord) return state;

  const activeStudentMap = new Map(state.students.map((s) => [s.id, s]));
  const baseRecord =
    existingRecord ||
    createEmptyDailyRecord(
      targetDate,
      Math.max(state.nextReportNumber, Object.keys(state.dailyRecords).length + 1)
    );

  const dismissed = baseRecord.dismissedCarryOverIds || {};
  let changed = false;
  const nextAbsences = { ...baseRecord.studentAbsences };

  // Remove carried-over entries for students who were dropped, transferred out, or whose source absence was removed/justified
  for (const [stuId, entry] of Object.entries(nextAbsences)) {
    const activeStudent = activeStudentMap.get(stuId);
    if ((!activeStudent || !pendingByStudent.has(stuId)) && entry.carriedFromDate) {
      delete nextAbsences[stuId];
      changed = true;
    } else if (activeStudent && entry.classId !== activeStudent.classId) {
      nextAbsences[stuId] = { ...entry, classId: activeStudent.classId };
      changed = true;
    }
  }

  for (const [stuId, { sourceDate, entry: prevEntry }] of pendingByStudent.entries()) {
    const activeStudent = activeStudentMap.get(stuId);
    if (!activeStudent) continue;
    if (dismissed[stuId]) continue;
    if (nextAbsences[stuId]) continue;

    const fullPeriods = buildShiftPeriods(activeStudent.classId, targetDate, 'full', state);
    nextAbsences[stuId] = {
      studentId: stuId,
      classId: activeStudent.classId,
      shift: 'full',
      hours:
        fullPeriods.filter(Boolean).length ||
        getClassScheduledHours(activeStudent.classId, targetDate, 'full', state),
      periods: fullPeriods,
      justified: false,
      note: prevEntry.note || '',
      carriedFromDate: sourceDate,
    };
    changed = true;
  }

  if (!changed) return state;

  const updatedRecord: DailyRecord = {
    ...baseRecord,
    studentAbsences: nextAbsences,
  };

  return {
    ...state,
    nextReportNumber: existingRecord
      ? state.nextReportNumber
      : Math.max(state.nextReportNumber, updatedRecord.reportNumber + 1),
    dailyRecords: {
      ...state.dailyRecords,
      [targetDate]: updatedRecord,
    },
  };
}

export function computeStudentNotices(
  state: AppState,
  activeDate: string
): StudentNoticeEvaluation[] {
  const record = state.dailyRecords[activeDate];
  if (!record) return [];

  const studentMap = new Map(state.students.map((s) => [s.id, s]));
  const evaluations: StudentNoticeEvaluation[] = [];

  for (const absence of Object.values(record.studentAbsences)) {
    if (absence.justified) continue;
    const student = studentMap.get(absence.studentId);
    if (!student) continue;

    const { consecutiveSchoolDays, firstAbsenceDate } = getAbsenceChainInfo(
      state.dailyRecords,
      activeDate,
      student.id
    );
    if (!firstAbsenceDate) continue;

    const elapsedCalendarDays = Math.max(
      1,
      consecutiveSchoolDays,
      diffDaysISO(firstAbsenceDate, activeDate) + 1
    );

    const reachedStages: NoticeStage[] = [];
    // Rule 1: 4+ calendar days (including Friday/Saturday) from first absence -> 1st Notice
    if (elapsedCalendarDays >= 4) {
      reachedStages.push('notice1');
    }
    // Rule 2: 7+ calendar days from first absence -> 2nd Notice
    if (elapsedCalendarDays >= 7) {
      reachedStages.push('notice2');
    }
    // Rule 3: 14+ calendar days from first absence -> Certified Mail Notice (إعذار مضمون)
    if (elapsedCalendarDays >= 14) {
      reachedStages.push('certified');
    }
    // Rule 4: 32+ calendar days from first absence -> Removal (شطب)
    if (elapsedCalendarDays >= 32) {
      reachedStages.push('removal');
    }

    if (reachedStages.length === 0) continue;

    const highestStage = reachedStages[reachedStages.length - 1];
    const noticeKey = `${student.id}::${firstAbsenceDate}`;
    const registeredStages = state.issuedNotices?.[noticeKey] || {};
    const pendingStages = reachedStages.filter((st) => !registeredStages[st]);

    evaluations.push({
      student,
      noticeKey,
      firstAbsenceDate,
      consecutiveSchoolDays,
      elapsedCalendarDays,
      highestStage,
      reachedStages,
      registeredStages,
      isCurrentStageRegistered: !!registeredStages[highestStage],
      pendingStages,
    });
  }

  return evaluations.sort((a, b) => {
    const stageDiff =
      NOTICE_STAGE_META[b.highestStage].order - NOTICE_STAGE_META[a.highestStage].order;
    if (stageDiff !== 0) return stageDiff;
    const dayDiff = b.elapsedCalendarDays - a.elapsedCalendarDays;
    if (dayDiff !== 0) return dayDiff;
    return compareClassIds(a.student.classId, b.student.classId);
  });
}

export interface ActiveAbsenceNoticeItem {
  student: StudentNoticeEvaluation['student'];
  noticeKey: string;
  firstAbsenceDate: string;
  consecutiveSchoolDays: number;
  elapsedCalendarDays: number;
  daysUntilFirstNotice: number;
  note: string;
  hours: number;
  dueNotice: StudentNoticeEvaluation | null;
}

/**
 * Returns EVERY currently unjustified absent student from Day 1 onwards so they immediately
 * enter the notices calculation pipeline until justified.
 */
export function computeAllActiveNoticeTrackings(
  state: AppState,
  activeDate: string
): ActiveAbsenceNoticeItem[] {
  const record = state.dailyRecords[activeDate];
  if (!record) return [];

  const dueByStudentId = new Map(
    computeStudentNotices(state, activeDate).map((ev) => [ev.student.id, ev])
  );
  const studentMap = new Map(state.students.map((s) => [s.id, s]));
  const items: ActiveAbsenceNoticeItem[] = [];

  for (const absence of Object.values(record.studentAbsences)) {
    if (absence.justified) continue;
    const student = studentMap.get(absence.studentId);
    if (!student) continue;

    const { consecutiveSchoolDays, firstAbsenceDate } = getAbsenceChainInfo(
      state.dailyRecords,
      activeDate,
      student.id
    );
    const startDate = firstAbsenceDate || activeDate;
    const schoolDays = Math.max(1, consecutiveSchoolDays || 1);
    const elapsedCalendarDays = Math.max(schoolDays, diffDaysISO(startDate, activeDate) + 1);
    const dueNotice = dueByStudentId.get(student.id) || null;

    items.push({
      student,
      noticeKey: dueNotice?.noticeKey || `${student.id}::${startDate}`,
      firstAbsenceDate: startDate,
      consecutiveSchoolDays: schoolDays,
      elapsedCalendarDays,
      daysUntilFirstNotice: Math.max(0, 4 - elapsedCalendarDays),
      note: absence.note || '',
      hours: absence.hours || 0,
      dueNotice,
    });
  }

  return items.sort((a, b) => {
    const aOrder = a.dueNotice ? NOTICE_STAGE_META[a.dueNotice.highestStage].order : 0;
    const bOrder = b.dueNotice ? NOTICE_STAGE_META[b.dueNotice.highestStage].order : 0;
    if (bOrder !== aOrder) return bOrder - aOrder;
    if (b.elapsedCalendarDays !== a.elapsedCalendarDays) {
      return b.elapsedCalendarDays - a.elapsedCalendarDays;
    }
    if (b.consecutiveSchoolDays !== a.consecutiveSchoolDays) {
      return b.consecutiveSchoolDays - a.consecutiveSchoolDays;
    }
    return compareClassIds(a.student.classId, b.student.classId);
  });
}

export function formatClassLabelForPrint(classId: string): string {
  const m = classId.match(/^(\d+)م(\d+)$/);
  return m ? `${m[1]} م ${m[2]}` : classId;
}

export function compareClassIds(a: string, b: string): number {
  const ma = a.match(/^(\d+)م(\d+)$/);
  const mb = b.match(/^(\d+)م(\d+)$/);
  if (!ma || !mb) return a.localeCompare(b, 'ar');
  const levelDiff = Number(ma[1]) - Number(mb[1]);
  return levelDiff !== 0 ? levelDiff : Number(ma[2]) - Number(mb[2]);
}

export function buildDailyReportSummary(state: AppState, dateISO: string): DailyReportSummary {
  const record = state.dailyRecords[dateISO] || createEmptyDailyRecord(dateISO, state.nextReportNumber);
  const studentMap = new Map(state.students.map((s) => [s.id, s]));
  const studentsByClass = new Map<string, typeof state.students>();
  const studentIndexMap = new Map<string, number>();

  state.students.forEach((s, idx) => {
    studentIndexMap.set(s.id, idx);
    const list = studentsByClass.get(s.classId);
    if (list) list.push(s);
    else studentsByClass.set(s.classId, [s]);
  });

  const unjustifiedAbsences = Object.values(record.studentAbsences).filter((a) => !a.justified);

  const levels: LevelReport[] = ['4', '3', '2', '1'].map((levelDigit) => {
    const cells: LevelCellReport[] = [];
    let totalEnrolled = 0;
    let totalAbsent = 0;

    for (let num = 1; num <= 10; num++) {
      const classId = `${levelDigit}م${num}`;
      const classNumber = String(num).padStart(2, '0');
      if (!state.classes.includes(classId)) {
        cells.push({
          classId,
          classNumber,
          exists: false,
          enrolledKh: 0,
          enrolledNd: 0,
          absentKh: 0,
          absentNd: 0,
        });
        continue;
      }

      const classStudents = studentsByClass.get(classId) || [];
      let enrolledKh = 0;
      let enrolledNd = 0;
      for (const st of classStudents) {
        if (st.residence === 'ن') enrolledNd++;
        else enrolledKh++;
      }

      let absentKh = 0;
      let absentNd = 0;
      for (const ab of unjustifiedAbsences) {
        if (ab.classId !== classId) continue;
        const st = studentMap.get(ab.studentId) || state.archivedStudents?.[ab.studentId];
        if (st?.residence === 'ن') absentNd++;
        else absentKh++;
      }

      totalEnrolled += enrolledKh + enrolledNd;
      totalAbsent += absentKh + absentNd;
      cells.push({
        classId,
        classNumber,
        exists: true,
        enrolledKh,
        enrolledNd,
        absentKh,
        absentNd,
      });
    }

    // Account for any active custom classes beyond 1..10 in this level
    for (const extraClassId of state.classes) {
      if (!extraClassId.startsWith(`${levelDigit}م`)) continue;
      if (cells.some((c) => c.classId === extraClassId)) continue;
      const classStudents = studentsByClass.get(extraClassId) || [];
      totalEnrolled += classStudents.length;
      for (const ab of unjustifiedAbsences) {
        if (ab.classId === extraClassId) totalAbsent += 1;
      }
    }

    const absencePercent = totalEnrolled > 0 ? ((totalAbsent / totalEnrolled) * 100).toFixed(2) : '0.00';
    return {
      levelDigit,
      levelLabel: `${levelDigit} متوسط`,
      cells,
      totalEnrolled,
      totalAbsent,
      absencePercent,
    };
  });

  const extraNonStandardClasses = state.classes.filter((c) => !/^[1-4]م\d+$/.test(c));
  const extraEnrolled = extraNonStandardClasses.reduce(
    (sum, c) => sum + (studentsByClass.get(c)?.length || 0),
    0
  );
  const extraAbsent = extraNonStandardClasses.reduce(
    (sum, c) => sum + unjustifiedAbsences.filter((ab) => ab.classId === c).length,
    0
  );

  const totalStudents = levels.reduce((acc, lvl) => acc + lvl.totalEnrolled, 0) + extraEnrolled;
  const absentStudents = levels.reduce((acc, lvl) => acc + lvl.totalAbsent, 0) + extraAbsent;
  const presentStudents = Math.max(0, totalStudents - absentStudents);
  const studentAbsencePercent =
    totalStudents > 0 ? ((absentStudents / totalStudents) * 100).toFixed(2) : '0.00';

  const totalTeachersToday = getTotalTeachersScheduledOnDate(dateISO, state);
  const absentTeachersCount = new Set(record.teacherAbsences.map((t) => t.teacherId)).size;
  const presentTeachersCount = Math.max(0, totalTeachersToday - absentTeachersCount);
  const teacherAbsencePercent =
    totalTeachersToday > 0 ? ((absentTeachersCount / totalTeachersToday) * 100).toFixed(2) : '0.00';

  const totalSupervisors = resolveSupervisors(state).length;
  const absentSupervisorsCount = record.supervisorAbsences.length;
  const presentSupervisorsCount = Math.max(0, totalSupervisors - absentSupervisorsCount);
  const supervisorAbsencePercent =
    totalSupervisors > 0 ? ((absentSupervisorsCount / totalSupervisors) * 100).toFixed(2) : '0.00';

  const totalHourlyVolume = totalStudents * (record.hourlyVolumePerStudent || 7);
  const totalAbsenceHours = unjustifiedAbsences.reduce((acc, a) => acc + (a.hours || 0), 0);

  const absentStudentRows: AbsentStudentReportRow[] = [...unjustifiedAbsences]
    .sort((a, b) => {
      const c = compareClassIds(a.classId, b.classId);
      if (c !== 0) return c;
      return (studentIndexMap.get(a.studentId) ?? 0) - (studentIndexMap.get(b.studentId) ?? 0);
    })
    .map((ab, idx) => {
      const st = studentMap.get(ab.studentId);
      const archived = state.archivedStudents?.[ab.studentId];
      return {
        rowNumber: idx + 1,
        studentId: ab.studentId,
        studentName: st?.name || archived?.name || 'تلميذ غير معروف',
        classId: ab.classId,
        classLabelForPrint: formatClassLabelForPrint(ab.classId),
        hours: ab.hours,
        consecutiveDays: getConsecutiveAbsenceDays(state.dailyRecords, dateISO, ab.studentId),
        residence: st?.residence || archived?.residence || 'خ',
        note: ab.note || '',
      };
    });

  return {
    date: dateISO,
    arabicDateLine: formatArabicDateLine(dateISO),
    reportNumber: record.reportNumber,
    levels,
    totalStudents,
    absentStudents,
    presentStudents,
    studentAbsencePercent,
    totalTeachersToday,
    absentTeachersCount,
    presentTeachersCount,
    teacherAbsencePercent,
    totalSupervisors,
    absentSupervisorsCount,
    presentSupervisorsCount,
    supervisorAbsencePercent,
    totalHourlyVolume,
    totalAbsenceHours,
    absentStudentRows,
  };
}

export function getClassWeeklyScheduledHours(
  classId: string,
  state?: ScheduleAwareState
): number {
  const schedules = resolveClassSchedules(state);
  const matrix = schedules[classId];
  if (!matrix) return 27;
  let total = 0;
  for (let d = 0; d < 5; d++) {
    const day = matrix[d];
    if (!day) continue;
    for (let p = 0; p < 8; p++) {
      if (day[p]) total += 1;
    }
  }
  return total > 0 ? total : 27;
}

export function getClassScheduledPeriodFlags(
  classId: string,
  dateISO: string,
  state?: ScheduleAwareState
): boolean[] {
  const dayIndex = getSchoolDayIndex(dateISO);
  if (dayIndex === null) {
    return [true, true, true, true, true, true, true, false];
  }
  const schedules = resolveClassSchedules(state);
  const daySchedule = schedules[classId]?.[dayIndex];
  if (!daySchedule) {
    return [true, true, true, true, true, true, true, false];
  }
  const flags = Array.from({ length: 8 }, (_, i) => Boolean(daySchedule[i]));
  return flags.some(Boolean) ? flags : [true, true, true, true, true, true, true, false];
}

export function buildShiftPeriods(
  classId: string,
  dateISO: string,
  shift: ShiftType,
  state?: ScheduleAwareState
): boolean[] {
  const scheduled = getClassScheduledPeriodFlags(classId, dateISO, state);
  const result = Array(8).fill(false) as boolean[];
  if (shift === 'morning' || shift === 'full') {
    for (let i = 0; i < 4; i++) result[i] = scheduled[i];
    if (!result.slice(0, 4).some(Boolean)) {
      result[0] = true;
      result[1] = true;
      result[2] = true;
      result[3] = true;
    }
  }
  if (shift === 'afternoon' || shift === 'full') {
    for (let i = 4; i < 8; i++) result[i] = scheduled[i];
    if (shift === 'afternoon' && !result.slice(4, 8).some(Boolean)) {
      result[4] = true;
      result[5] = true;
      result[6] = true;
    }
  }
  return result;
}

export function resolveAbsencePeriods(
  entry: Pick<StudentAbsenceEntry, 'classId' | 'shift' | 'hours' | 'periods'>,
  dateISO: string,
  state?: ScheduleAwareState
): boolean[] {
  if (entry.periods && entry.periods.length === 8 && entry.periods.some(Boolean)) {
    return [...entry.periods];
  }
  const base = buildShiftPeriods(entry.classId, dateISO, entry.shift, state);
  const activeCount = base.filter(Boolean).length;
  if (entry.hours > 0 && entry.hours < activeCount) {
    let remaining = entry.hours;
    return base.map((flag) => {
      if (!flag || remaining <= 0) return false;
      remaining -= 1;
      return true;
    });
  }
  return base;
}

export function computeShiftAndHoursFromPeriods(periods: boolean[]): {
  shift: ShiftType;
  hours: number;
} {
  const hasMorning = periods.slice(0, 4).some(Boolean);
  const hasAfternoon = periods.slice(4, 8).some(Boolean);
  const hours = periods.filter(Boolean).length;
  const shift: ShiftType =
    hasMorning && hasAfternoon ? 'full' : hasAfternoon ? 'afternoon' : 'morning';
  return { shift, hours };
}

export function formatPeriodsArabicShort(periods: boolean[]): string {
  const indices: number[] = [];
  for (let i = 0; i < 8; i++) {
    if (periods[i]) indices.push(i + 1);
  }
  if (indices.length === 0) return '—';
  if (indices.length === 1) return `ح${indices[0]}`;
  // Condense contiguous run of 3+ periods like ح1-ح4
  const isContiguous = indices.every((val, idx) => idx === 0 || val === indices[idx - 1] + 1);
  if (isContiguous && indices.length >= 3) {
    return `ح${indices[0]}-ح${indices[indices.length - 1]}`;
  }
  return indices.map((n) => `ح${n}`).join('، ');
}

/**
 * Computes monthly class absence rate per user formula:
 * (student absence hours * 100) / (weekly required hours * class student count)
 */
export function computeMonthlyClassAbsenceStats(
  state: AppState,
  monthPrefix: string
): {
  rows: MonthlyClassAbsenceStat[];
  totalStudents: number;
  totalAbsenceHours: number;
  totalDenominator: number;
  overallRatePercent: number;
} {
  const studentCounts = new Map<string, number>();
  for (const st of state.students) {
    studentCounts.set(st.classId, (studentCounts.get(st.classId) || 0) + 1);
  }

  const classAbsenceHours = new Map<string, number>();
  for (const [dateKey, rec] of Object.entries(state.dailyRecords)) {
    if (!dateKey.startsWith(`${monthPrefix}-`)) continue;
    for (const entry of Object.values(rec.studentAbsences || {})) {
      if (entry.justified) continue;
      classAbsenceHours.set(
        entry.classId,
        (classAbsenceHours.get(entry.classId) || 0) + (entry.hours || 0)
      );
    }
  }

  const sortedClasses = [...state.classes].sort(compareClassIds);
  let totalStudents = 0;
  let totalAbsenceHours = 0;
  let totalDenominator = 0;

  const rows: MonthlyClassAbsenceStat[] = sortedClasses.map((classId) => {
    const studentCount = studentCounts.get(classId) || 0;
    const weeklyRequiredHours = getClassWeeklyScheduledHours(classId, state);
    const absenceHours = classAbsenceHours.get(classId) || 0;
    const denominator = weeklyRequiredHours * studentCount;
    const monthlyRatePercent = denominator > 0 ? (absenceHours * 100) / denominator : 0;

    totalStudents += studentCount;
    totalAbsenceHours += absenceHours;
    totalDenominator += denominator;

    return {
      classId,
      studentCount,
      weeklyRequiredHours,
      absenceHours,
      monthlyRatePercent,
    };
  });

  const overallRatePercent =
    totalDenominator > 0 ? (totalAbsenceHours * 100) / totalDenominator : 0;

  return {
    rows,
    totalStudents,
    totalAbsenceHours,
    totalDenominator,
    overallRatePercent,
  };
}

export function formatHijriDateArabic(dateISO: string): string {
  const [y, m, d] = dateISO.split('-').map(Number);
  const dt = new Date(y || 2026, (m || 1) - 1, d || 1, 12, 0, 0);
  const locales = [
    'ar-SA-u-ca-islamic-umalqura-nu-latn',
    'ar-SA-u-ca-islamic-nu-latn',
    'ar-DZ-u-ca-islamic-nu-latn',
    'ar-u-ca-islamic',
  ];
  for (const loc of locales) {
    try {
      const formatted = new Intl.DateTimeFormat(loc, {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }).format(dt);
      if (formatted && /\d/.test(formatted)) {
        return formatted.includes('هـ') ? formatted : `${formatted} هـ`;
      }
    } catch {
      // try next calendar locale
    }
  }
  return '';
}

export interface TeacherWeeklyShiftSummary {
  shiftKind: 'morning' | 'afternoon' | 'full' | 'none';
  shiftLabel: string;
  classes: string[];
}

export function computeTeacherShiftSummary(
  teacherId: string,
  state?: ScheduleAwareState
): TeacherWeeklyShiftSummary {
  const assignments = resolveAssignments(state);
  const schedules = resolveClassSchedules(state);
  const classesList = state?.classes && state.classes.length > 0 ? state.classes : CLASSES;

  let hasMorning = false;
  let hasAfternoon = false;
  const classSet = new Set<string>();

  for (const classId of classesList) {
    const matrix = schedules[classId];
    if (!matrix) continue;
    for (let d = 0; d < 5; d++) {
      const daySlots = matrix[d];
      if (!daySlots) continue;
      for (let p = 0; p < 8; p++) {
        const slot = daySlots[p];
        if (!slot) continue;
        const primaryId = getSlotTeacherId(classId, slot, assignments);
        const secondaryId = getSlotSecondaryTeacherId(classId, slot, assignments);
        if (primaryId === teacherId || secondaryId === teacherId) {
          classSet.add(classId);
          if (p < 4) hasMorning = true;
          else hasAfternoon = true;
        }
      }
    }
  }

  for (const [key, tid] of Object.entries(assignments)) {
    if (tid === teacherId) {
      const cls = key.split('::')[0];
      if (cls) classSet.add(cls);
    }
  }

  const classes = Array.from(classSet).sort(compareClassIds);
  if (hasMorning && hasAfternoon) {
    return { shiftKind: 'full', shiftLabel: 'صباحي ومسائي معاً', classes };
  }
  if (hasMorning) {
    return { shiftKind: 'morning', shiftLabel: 'صباحي', classes };
  }
  if (hasAfternoon) {
    return { shiftKind: 'afternoon', shiftLabel: 'مسائي', classes };
  }
  return { shiftKind: 'none', shiftLabel: 'بدون توقيت', classes };
}

export function getTeacherNextSlotInfo(
  duty: TeacherDutyStatus,
  nowDate: Date = new Date()
): {
  kind: 'upcoming' | 'finished' | 'no_classes';
  nextPeriod?: {
    periodIndex: number;
    classId: string;
    subject: string;
    room: string;
    start: string;
    end: string;
    minutesUntil: number;
  };
} {
  if (!duty.hasClassesToday || duty.dayPeriods.length === 0) {
    return { kind: 'no_classes' };
  }
  const nowMinutes = nowDate.getHours() * 60 + nowDate.getMinutes();
  for (const dp of duty.dayPeriods) {
    const pInfo = PERIODS[dp.periodIndex];
    if (!pInfo) continue;
    if (pInfo.startMinutes > nowMinutes) {
      return {
        kind: 'upcoming',
        nextPeriod: {
          ...dp,
          start: pInfo.start,
          end: pInfo.end,
          minutesUntil: Math.max(1, pInfo.startMinutes - nowMinutes),
        },
      };
    }
  }
  return { kind: 'finished' };
}

export function addSupervisorInState(state: AppState, name: string): AppState {
  const cleanName = name.trim();
  if (!cleanName) return state;
  const targetNorm = normalizeStaffIdentityName(cleanName);
  const existing = state.supervisors || [];
  const matchIdx = existing.findIndex((sup) => normalizeStaffIdentityName(sup.name) === targetNorm);
  if (matchIdx >= 0) {
    const found = existing[matchIdx];
    if (found.archived || found.suspended) {
      const next = [...existing];
      next[matchIdx] = {
        ...found,
        name: cleanName,
        archived: false,
        suspended: false,
        archivedAt: undefined,
      };
      return { ...state, supervisors: next };
    }
    return state;
  }
  const id = `sup_${Date.now().toString(36)}_${Math.floor(Math.random() * 1000)}`;
  return {
    ...state,
    supervisors: [...existing, { id, name: cleanName }],
  };
}

export function removeSupervisorInState(state: AppState, supervisorId: string): AppState {
  const existing = state.supervisors || [];
  let changed = false;
  const next = existing.map((sup) => {
    if (sup.id !== supervisorId || sup.archived) return sup;
    changed = true;
    return {
      ...sup,
      archived: true,
      archivedAt: getTodayISO(),
    };
  });
  return changed ? { ...state, supervisors: next } : state;
}

export function editSupervisorInState(
  state: AppState,
  supervisorId: string,
  name: string
): AppState {
  const cleanName = name.trim();
  if (cleanName.length < 2) return state;
  let changed = false;
  const next = (state.supervisors || []).map((sup) => {
    if (sup.id !== supervisorId || sup.name === cleanName) return sup;
    changed = true;
    return { ...sup, name: cleanName };
  });
  return changed ? { ...state, supervisors: next } : state;
}

export function setSupervisorStatusInState(
  state: AppState,
  supervisorId: string,
  patch: { suspended?: boolean; archived?: boolean }
): AppState {
  let changed = false;
  const next = (state.supervisors || []).map((sup) => {
    if (sup.id !== supervisorId) return sup;
    changed = true;
    const nextArchived = patch.archived !== undefined ? patch.archived : sup.archived;
    return {
      ...sup,
      ...(patch.suspended !== undefined ? { suspended: patch.suspended } : {}),
      ...(patch.archived !== undefined ? { archived: patch.archived } : {}),
      ...(nextArchived
        ? { archivedAt: sup.archivedAt || getTodayISO() }
        : { archivedAt: undefined }),
    };
  });
  return changed ? { ...state, supervisors: next } : state;
}


