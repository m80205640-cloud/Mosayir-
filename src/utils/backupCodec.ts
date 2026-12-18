import type {
  AppState,
  ArchivedClassInfo,
  ArchivedRoomInfo,
  ArchivedStudentInfo,
  DailyRecord,
  NoticeStage,
  RawStudent,
  ScheduleSlot,
  ShiftType,
  Student,
  Teacher,
  TeacherSubstitution,
} from '../types/attendance';
import {
  computeShiftAndHoursFromPeriods,
  createEmptyDailyRecord,
  createInitialAppState,
  formatArabicDateLine,
  normalizeArabicText,
  resolveAbsencePeriods,
  resolveTeachers,
  syncAutoCarryOverForDate,
} from './attendanceLogic';
import { mergeSyncPacketIntoState, parseSyncInput } from './syncEngine';

type IssuedNoticeMap = Record<string, Partial<Record<NoticeStage, string>>>;

interface CompactBackupPayloadV1 {
  backupFormat: 'compact-v1';
  version: number;
  schoolName: string;
  directorateName: string;
  classes: string[];
  supervisors: AppState['supervisors'];
  dailyRecords: Record<string, DailyRecord>;
  nextReportNumber: number;
  issuedNotices: IssuedNoticeMap;
  archivedStudents: Record<string, ArchivedStudentInfo>;
  archivedClasses?: Record<string, ArchivedClassInfo>;
  archivedRooms?: Record<string, ArchivedRoomInfo>;
  teacherSubstitutions?: TeacherSubstitution[];
  customTeachers?: Teacher[];
  customAssignments?: Record<string, string>;
  customClassSchedules?: Record<string, (ScheduleSlot | null)[][]>;
  customRooms?: string[];
  residenceNIds: string[];
  removedDefaultStudentIds?: string[];
  modifiedDefaultStudents?: Student[];
  addedStudents?: Student[];
}

function decodeBytesWithEncodingFallback(bytes: Uint8Array): string {
  if (bytes.length === 0) return '';

  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(bytes.subarray(3));
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  }

  const sampleLen = Math.min(bytes.length, 256);
  let evenNulls = 0;
  let oddNulls = 0;
  for (let i = 0; i < sampleLen; i++) {
    if (bytes[i] === 0) {
      if (i % 2 === 0) evenNulls++;
      else oddNulls++;
    }
  }
  if (oddNulls > sampleLen / 6 && evenNulls < sampleLen / 16) {
    return new TextDecoder('utf-16le').decode(bytes);
  }
  if (evenNulls > sampleLen / 6 && oddNulls < sampleLen / 16) {
    return new TextDecoder('utf-16be').decode(bytes);
  }

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    try {
      return new TextDecoder('windows-1256').decode(bytes);
    } catch {
      return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    }
  }
}

export async function readTextFileSmart(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);

  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    throw new Error('DOCX_OR_ZIP');
  }

  return decodeBytesWithEncodingFallback(bytes);
}

/**
 * Produces a portable JSON string for backup export/copy.
 * When `compact` is true (for text copy / WhatsApp / Android share), unchanged default
 * students are omitted via diffs, reducing ~105 KB down to ~2–12 KB so Android clipboard
 * and WhatsApp never truncate the backup.
 * Priority data (dailyRecords, notices, archives, custom schedules) is always placed FIRST.
 */
export function serializePortableBackupJson(state: AppState, compact = true): string {
  if (!compact) {
    const orderedFull: AppState = {
      version: state.version,
      schoolName: state.schoolName,
      directorateName: state.directorateName,
      dailyRecords: state.dailyRecords,
      issuedNotices: state.issuedNotices || {},
      archivedStudents: state.archivedStudents || {},
      ...(state.archivedClasses ? { archivedClasses: state.archivedClasses } : {}),
      ...(state.archivedRooms ? { archivedRooms: state.archivedRooms } : {}),
      ...(state.teacherSubstitutions ? { teacherSubstitutions: state.teacherSubstitutions } : {}),
      nextReportNumber: state.nextReportNumber,
      classes: state.classes,
      supervisors: state.supervisors,
      ...(state.customTeachers ? { customTeachers: state.customTeachers } : {}),
      ...(state.customAssignments ? { customAssignments: state.customAssignments } : {}),
      ...(state.customClassSchedules ? { customClassSchedules: state.customClassSchedules } : {}),
      ...(state.customRooms ? { customRooms: state.customRooms } : {}),
      students: state.students,
    };
    return JSON.stringify(orderedFull, null, 2);
  }

  const defaultStudents = createInitialAppState().students;
  const defaultById = new Map<string, Student>(defaultStudents.map((s) => [s.id, s]));
  const currentById = new Map<string, Student>(state.students.map((s) => [s.id, s]));

  const residenceNIds: string[] = [];
  const modifiedDefaultStudents: Student[] = [];
  const addedStudents: Student[] = [];
  const removedDefaultStudentIds: string[] = [];

  for (const stu of state.students) {
    const def = defaultById.get(stu.id);
    if (!def) {
      addedStudents.push(stu);
    } else {
      if (stu.residence === 'ن') {
        residenceNIds.push(stu.id);
      }
      if (stu.name !== def.name || stu.classId !== def.classId) {
        modifiedDefaultStudents.push(stu);
      }
    }
  }

  for (const def of defaultStudents) {
    if (!currentById.has(def.id)) {
      removedDefaultStudentIds.push(def.id);
    }
  }

  const compactPayload: CompactBackupPayloadV1 = {
    backupFormat: 'compact-v1',
    version: state.version,
    schoolName: state.schoolName,
    directorateName: state.directorateName,
    dailyRecords: state.dailyRecords,
    issuedNotices: state.issuedNotices || {},
    archivedStudents: state.archivedStudents || {},
    ...(state.archivedClasses ? { archivedClasses: state.archivedClasses } : {}),
    ...(state.archivedRooms ? { archivedRooms: state.archivedRooms } : {}),
    ...(state.teacherSubstitutions ? { teacherSubstitutions: state.teacherSubstitutions } : {}),
    nextReportNumber: state.nextReportNumber,
    classes: state.classes,
    supervisors: state.supervisors,
    ...(state.customTeachers ? { customTeachers: state.customTeachers } : {}),
    ...(state.customAssignments ? { customAssignments: state.customAssignments } : {}),
    ...(state.customClassSchedules ? { customClassSchedules: state.customClassSchedules } : {}),
    ...(state.customRooms ? { customRooms: state.customRooms } : {}),
    residenceNIds,
    ...(removedDefaultStudentIds.length > 0 ? { removedDefaultStudentIds } : {}),
    ...(modifiedDefaultStudents.length > 0 ? { modifiedDefaultStudents } : {}),
    ...(addedStudents.length > 0 ? { addedStudents } : {}),
  };

  return JSON.stringify(compactPayload);
}

function hydrateCompactBackup(parsed: Partial<CompactBackupPayloadV1>): AppState {
  const base = createInitialAppState();
  const removedSet = new Set(Array.isArray(parsed.removedDefaultStudentIds) ? parsed.removedDefaultStudentIds : []);
  const residenceNSet = new Set(Array.isArray(parsed.residenceNIds) ? parsed.residenceNIds : []);
  const modifiedMap = new Map<string, Student>();
  if (Array.isArray(parsed.modifiedDefaultStudents)) {
    for (const s of parsed.modifiedDefaultStudents) {
      if (s && s.id) modifiedMap.set(s.id, s);
    }
  }

  const hydratedStudents: Student[] = [];
  for (const def of base.students) {
    if (removedSet.has(def.id)) continue;
    const mod = modifiedMap.get(def.id);
    const residence: 'خ' | 'ن' = residenceNSet.has(def.id) ? 'ن' : mod?.residence || 'خ';
    hydratedStudents.push({
      id: def.id,
      name: mod?.name ?? def.name,
      classId: mod?.classId ?? def.classId,
      residence,
    });
  }

  if (Array.isArray(parsed.addedStudents)) {
    const existingIds = new Set(hydratedStudents.map((s) => s.id));
    for (const extra of parsed.addedStudents) {
      if (extra && extra.id && extra.name && extra.classId && !existingIds.has(extra.id)) {
        hydratedStudents.push({
          id: extra.id,
          name: extra.name,
          classId: extra.classId,
          residence: extra.residence === 'ن' ? 'ن' : 'خ',
        });
      }
    }
  }

  return {
    ...base,
    version: typeof parsed.version === 'number' ? parsed.version : base.version,
    schoolName: typeof parsed.schoolName === 'string' && parsed.schoolName ? parsed.schoolName : base.schoolName,
    directorateName:
      typeof parsed.directorateName === 'string' && parsed.directorateName
        ? parsed.directorateName
        : base.directorateName,
    classes: Array.isArray(parsed.classes) && parsed.classes.length > 0 ? parsed.classes : base.classes,
    supervisors:
      Array.isArray(parsed.supervisors) && parsed.supervisors.length > 0 ? parsed.supervisors : base.supervisors,
    students: hydratedStudents,
    dailyRecords:
      parsed.dailyRecords && typeof parsed.dailyRecords === 'object' ? parsed.dailyRecords : {},
    nextReportNumber: typeof parsed.nextReportNumber === 'number' ? parsed.nextReportNumber : base.nextReportNumber,
    issuedNotices:
      parsed.issuedNotices && typeof parsed.issuedNotices === 'object' ? parsed.issuedNotices : {},
    archivedStudents:
      parsed.archivedStudents && typeof parsed.archivedStudents === 'object' ? parsed.archivedStudents : {},
    ...(parsed.archivedClasses && typeof parsed.archivedClasses === 'object'
      ? { archivedClasses: parsed.archivedClasses }
      : {}),
    ...(parsed.archivedRooms && typeof parsed.archivedRooms === 'object'
      ? { archivedRooms: parsed.archivedRooms }
      : {}),
    ...(Array.isArray(parsed.teacherSubstitutions)
      ? { teacherSubstitutions: parsed.teacherSubstitutions }
      : {}),
    ...(Array.isArray(parsed.customTeachers) ? { customTeachers: parsed.customTeachers } : {}),
    ...(parsed.customAssignments ? { customAssignments: parsed.customAssignments } : {}),
    ...(parsed.customClassSchedules ? { customClassSchedules: parsed.customClassSchedules } : {}),
    ...(Array.isArray(parsed.customRooms) ? { customRooms: parsed.customRooms } : {}),
  };
}

function stripInvisibleAndNormalizeText(raw: string): string {
  let text = raw
    .replace(/^\uFEFF/, '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2069]/g, '')
    .trim();

  // Strip optional markdown ```json ... ``` wrapper
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenced) text = fenced[1].trim();

  // Replace curly quotes produced by some mobile editors only when text looks like JSON
  const looksLikeJson = text.includes('{') && (text.includes('“') || text.includes('”'));
  if (looksLikeJson) {
    text = text.replace(/[\u201C\u201D]/g, '"');
  }

  // Strip leading/trailing WhatsApp/messenger chatter around JSON if full object exists
  const firstBrace = text.indexOf('{');
  const lastBrace = text.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    const prefix = text.slice(0, firstBrace).trim();
    const suffix = text.slice(lastBrace + 1).trim();
    // If prefix is chat header (no '{') or suffix is footer, slice to JSON boundaries
    if (firstBrace > 0 && !prefix.includes('{')) {
      text = text.slice(firstBrace);
    }
    const updatedLastBrace = text.lastIndexOf('}');
    if (updatedLastBrace > 0 && suffix && !suffix.includes('}') && !text.startsWith('{')) {
      // handled above
    } else if (updatedLastBrace > 0 && updatedLastBrace < text.length - 1) {
      const tail = text.slice(updatedLastBrace + 1).trim();
      // Keep full string if JSON itself was truncated past the last valid '}'
      if (!tail.startsWith(',') && !tail.startsWith('"') && !tail.startsWith('[')) {
        text = text.slice(0, updatedLastBrace + 1);
      }
    }
  }

  return text;
}

/**
 * Extracts balanced JSON value starting immediately after `"key":` in a possibly truncated JSON string.
 */
function extractCompleteJsonField<T>(jsonText: string, key: string): T | undefined {
  const keyPattern = new RegExp(`"${key}"\\s*:\\s*`);
  const match = keyPattern.exec(jsonText);
  if (!match) return undefined;

  const startIdx = match.index + match[0].length;
  const firstChar = jsonText[startIdx];
  if (firstChar !== '{' && firstChar !== '[') {
    const primitiveMatch = jsonText
      .slice(startIdx)
      .match(/^("(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?|true|false|null)/);
    if (!primitiveMatch) return undefined;
    try {
      return JSON.parse(primitiveMatch[1]) as T;
    } catch {
      return undefined;
    }
  }

  const openChar = firstChar;
  const closeChar = openChar === '{' ? '}' : ']';
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = startIdx; i < jsonText.length; i++) {
    const ch = jsonText[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === openChar) depth++;
    else if (ch === closeChar) {
      depth--;
      if (depth === 0) {
        const slice = jsonText.slice(startIdx, i + 1);
        try {
          return JSON.parse(slice) as T;
        } catch {
          return undefined;
        }
      }
    }
  }
  return undefined;
}

/**
 * If `"dailyRecords":{...}` was itself truncated at the end, salvage all complete `"YYYY-MM-DD": {...}` entries.
 */
function salvagePartialDailyRecords(jsonText: string): Record<string, DailyRecord> {
  const result: Record<string, DailyRecord> = {};
  const match = /"dailyRecords"\s*:\s*\{/.exec(jsonText);
  if (!match) return result;

  const section = jsonText.slice(match.index + match[0].length);
  const dateKeyRegex = /"(\d{4}-\d{2}-\d{2})"\s*:\s*\{/g;
  let m: RegExpExecArray | null;

  while ((m = dateKeyRegex.exec(section)) !== null) {
    const dateKey = m[1];
    const objStart = m.index + m[0].length - 1;
    let depth = 0;
    let inString = false;
    let escaped = false;
    let endIdx = -1;

    for (let i = objStart; i < section.length; i++) {
      const ch = section[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\' && inString) {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        continue;
      }
      if (inString) continue;
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) {
          endIdx = i;
          break;
        }
      }
    }

    if (endIdx > objStart) {
      try {
        result[dateKey] = JSON.parse(section.slice(objStart, endIdx + 1)) as DailyRecord;
      } catch {
        // ignore broken entry
      }
    }
  }
  return result;
}

function trySalvageTruncatedJsonBackup(
  text: string,
  currentState: AppState,
  activeDate: string
): ParsedRestoreOutcome | null {
  if (!text.includes('{')) return null;

  const hasAttendanceMarkers =
    text.includes('"dailyRecords"') ||
    text.includes('"issuedNotices"') ||
    text.includes('"archivedStudents"') ||
    text.includes('"students"') ||
    text.includes('"backupFormat"');

  if (!hasAttendanceMarkers) return null;

  const base = createInitialAppState();
  const fullDailyRecords = extractCompleteJsonField<Record<string, DailyRecord>>(text, 'dailyRecords');
  const salvagedDailyRecords = fullDailyRecords || salvagePartialDailyRecords(text);
  const dailyCount = Object.keys(salvagedDailyRecords).length;

  const issuedNotices =
    extractCompleteJsonField<IssuedNoticeMap>(text, 'issuedNotices') || {};
  const archivedStudents =
    extractCompleteJsonField<Record<string, ArchivedStudentInfo>>(text, 'archivedStudents') || {};
  const customTeachers = extractCompleteJsonField<Teacher[]>(text, 'customTeachers');
  const customAssignments = extractCompleteJsonField<Record<string, string>>(text, 'customAssignments');
  const customClassSchedules = extractCompleteJsonField<Record<string, (ScheduleSlot | null)[][]>>(
    text,
    'customClassSchedules'
  );
  const customRooms = extractCompleteJsonField<string[]>(text, 'customRooms');
  const archivedClasses = extractCompleteJsonField<Record<string, ArchivedClassInfo>>(
    text,
    'archivedClasses'
  );
  const archivedRooms = extractCompleteJsonField<Record<string, ArchivedRoomInfo>>(
    text,
    'archivedRooms'
  );
  const teacherSubstitutions = extractCompleteJsonField<TeacherSubstitution[]>(
    text,
    'teacherSubstitutions'
  );
  const schoolName = extractCompleteJsonField<string>(text, 'schoolName');
  const directorateName = extractCompleteJsonField<string>(text, 'directorateName');
  const nextReportNumber = extractCompleteJsonField<number>(text, 'nextReportNumber');
  const fullStudents = extractCompleteJsonField<Student[]>(text, 'students');
  const residenceNIds = extractCompleteJsonField<string[]>(text, 'residenceNIds');

  const hasRecoveredData =
    dailyCount > 0 ||
    Object.keys(issuedNotices).length > 0 ||
    Object.keys(archivedStudents).length > 0 ||
    Boolean(customClassSchedules) ||
    Boolean(fullStudents && fullStudents.length > 0) ||
    Boolean(residenceNIds && residenceNIds.length > 0);

  if (!hasRecoveredData) {
    return null;
  }

  let recoveredStudents = currentState.students;
  if (fullStudents && fullStudents.length > 0) {
    recoveredStudents = fullStudents;
  } else if (residenceNIds) {
    const nSet = new Set(residenceNIds);
    recoveredStudents = base.students.map((s) => ({
      ...s,
      residence: nSet.has(s.id) ? 'ن' : s.residence,
    }));
  }

  const merged: AppState = {
    ...base,
    ...currentState,
    ...(schoolName ? { schoolName } : {}),
    ...(directorateName ? { directorateName } : {}),
    ...(typeof nextReportNumber === 'number' ? { nextReportNumber } : {}),
    students: recoveredStudents,
    dailyRecords: {
      ...currentState.dailyRecords,
      ...salvagedDailyRecords,
    },
    issuedNotices: {
      ...(currentState.issuedNotices || {}),
      ...issuedNotices,
    },
    archivedStudents: {
      ...(currentState.archivedStudents || {}),
      ...archivedStudents,
    },
    ...(archivedClasses ? { archivedClasses } : {}),
    ...(archivedRooms ? { archivedRooms } : {}),
    ...(teacherSubstitutions ? { teacherSubstitutions } : {}),
    ...(customTeachers ? { customTeachers } : {}),
    ...(customAssignments ? { customAssignments } : {}),
    ...(customClassSchedules ? { customClassSchedules } : {}),
    ...(customRooms ? { customRooms } : {}),
  };

  return {
    ok: true,
    kind: 'attendance_backup',
    nextState: syncAutoCarryOverForDate(merged, activeDate),
    message:
      dailyCount > 0
        ? `تم إنقاذ واستعادة ${dailyCount} يوم/أيام من الغيابات من النص رغم نقصان نهايته ✓`
        : 'تم إنقاذ البيانات المتوفرة من النص رغم نقصان نهايته ✓',
  };
}

function sanitizeTxtField(text: string): string {
  return text.replace(/\|/g, '،').replace(/\r?\n+/g, ' — ').trim();
}

function shiftToArabicTxt(shift: ShiftType): string {
  if (shift === 'morning') return 'صباحي';
  if (shift === 'afternoon') return 'مسائي';
  return 'كامل اليوم';
}

function arabicTxtToShift(text: string): ShiftType {
  if (text.includes('صباح')) return 'morning';
  if (text.includes('مسائ') || text.includes('مساء')) return 'afternoon';
  return 'full';
}

function periodsToArabicTxt(periods: boolean[]): string {
  const list: string[] = [];
  for (let i = 0; i < 8; i++) {
    if (periods[i]) list.push(`ح${i + 1}`);
  }
  return list.length > 0 ? list.join('، ') : 'ح1';
}

function arabicTxtToPeriods(text: string): boolean[] {
  const arr = Array(8).fill(false) as boolean[];
  for (const m of text.matchAll(/ح\s*([1-8])/g)) {
    const idx = Number(m[1]) - 1;
    if (idx >= 0 && idx < 8) arr[idx] = true;
  }
  if (!arr.some(Boolean)) arr[0] = true;
  return arr;
}

/**
 * Exports a clean, human-readable 100% Arabic .txt backup file with NO JSON braces,
 * NO Base64 strings, and NO weird symbols. All absences appear clearly in Arabic.
 */
export function serializeArabicBackupTxt(state: AppState, activeDate: string): string {
  const studentMap = new Map(state.students.map((s) => [s.id, s]));
  const defaultStudents = createInitialAppState().students;
  const defaultById = new Map(defaultStudents.map((s) => [s.id, s]));
  const teacherList = resolveTeachers(state, true);
  const teacherMap = new Map(teacherList.map((t) => [t.id, t]));
  const supervisorMap = new Map(state.supervisors.map((s) => [s.id, s]));

  const sortedDates = Object.keys(state.dailyRecords).sort((a, b) => b.localeCompare(a));
  const lines: string[] = [
    `نسخة احتياطية لمسيّر الغيابات — ${sanitizeTxtField(state.schoolName)}`,
    `مديرية التربية: ${sanitizeTxtField(state.directorateName)}`,
    `تاريخ النسخة: ${formatArabicDateLine(activeDate)} | ${activeDate}`,
    `رقم التقرير القادم: ${state.nextReportNumber}`,
    `الأيام المحفوظة: ${sortedDates.length}`,
  ];

  for (const dateISO of sortedDates) {
    const rec = state.dailyRecords[dateISO];
    if (!rec) continue;
    lines.push(
      '',
      `=== يوم: ${dateISO} | ${formatArabicDateLine(dateISO)} | التقرير رقم: ${rec.reportNumber} ===`
    );

    const absences = Object.values(rec.studentAbsences || {});
    lines.push(`--- التلاميذ الغائبون (${absences.length}) ---`);
    if (absences.length === 0) {
      lines.push('لا يوجد غياب مسجّل');
    } else {
      absences.forEach((entry, idx) => {
        const st = studentMap.get(entry.studentId);
        const name = sanitizeTxtField(st?.name || entry.studentId);
        const cls = entry.classId || st?.classId || '—';
        const shiftAr = shiftToArabicTxt(entry.shift);
        const resolvedPeriods = resolveAbsencePeriods(entry, dateISO, state);
        const periodsPart = resolvedPeriods.some(Boolean)
          ? ` | الحصص: ${periodsToArabicTxt(resolvedPeriods)}`
          : '';
        const statusAr = entry.justified ? 'مبرر' : 'غير مبرر';
        const notePart = entry.note ? ` | ملاحظة: ${sanitizeTxtField(entry.note)}` : '';
        const carriedPart = entry.carriedFromDate ? ` | ممدد من: ${entry.carriedFromDate}` : '';
        lines.push(
          `${idx + 1}. ${name} | قسم: ${cls} | ${shiftAr}${periodsPart} | ${entry.hours} سا | ${statusAr}${notePart}${carriedPart}`
        );
      });
    }

    const dismissedIds = Object.entries(rec.dismissedCarryOverIds || {})
      .filter(([, v]) => Boolean(v))
      .map(([id]) => id);
    if (dismissedIds.length > 0) {
      lines.push('--- المبررون من الأمس ---');
      for (const id of dismissedIds) {
        const st = studentMap.get(id);
        if (st) lines.push(`- ${sanitizeTxtField(st.name)} | قسم: ${st.classId}`);
      }
    }

    if (rec.teacherAbsences && rec.teacherAbsences.length > 0) {
      lines.push('--- الأساتذة الغائبون ---');
      for (const ta of rec.teacherAbsences) {
        const t = teacherMap.get(ta.teacherId);
        const tName = sanitizeTxtField(ta.teacherName || t?.name || ta.teacherId);
        const tSub = sanitizeTxtField(ta.subject || t?.subject || 'مادة');
        const notePart = ta.note ? ` | ملاحظة: ${sanitizeTxtField(ta.note)}` : '';
        lines.push(`- ${tName} | ${tSub} | الحصص: ${periodsToArabicTxt(ta.periods)}${notePart}`);
      }
    }

    if (rec.supervisorAbsences && rec.supervisorAbsences.length > 0) {
      lines.push('--- المشرفون الغائبون ---');
      for (const sup of rec.supervisorAbsences) {
        const s = supervisorMap.get(sup.supervisorId);
        const sName = sanitizeTxtField(sup.name || s?.name || sup.supervisorId);
        const pList = [...(sup.morning ? ['صباح'] : []), ...(sup.afternoon ? ['مساء'] : [])];
        const reasonPart = sup.reason ? ` | السبب: ${sanitizeTxtField(sup.reason)}` : '';
        lines.push(`- ${sName} | ${pList.join('، ') || 'صباح'}${reasonPart}`);
      }
    }

    const checkedClasses = Object.entries(rec.classChecked || {})
      .filter(([, v]) => Boolean(v))
      .map(([cls]) => cls);
    if (checkedClasses.length > 0) {
      lines.push('--- الأقسام المراقبة ---', checkedClasses.join('، '));
    }

    if (rec.actionsTaken?.trim()) lines.push(`الإجراءات المتخذة: ${sanitizeTxtField(rec.actionsTaken)}`);
    if (rec.studentAbsenceNotes?.trim())
      lines.push(`ملاحظات غياب التلاميذ: ${sanitizeTxtField(rec.studentAbsenceNotes)}`);
    if (rec.advisorNotes?.trim()) lines.push(`توجيهات المستشار: ${sanitizeTxtField(rec.advisorNotes)}`);
    if (rec.vicePrincipalNotes?.trim())
      lines.push(`توجيهات النائب العام: ${sanitizeTxtField(rec.vicePrincipalNotes)}`);
    if (rec.principalNotes?.trim()) lines.push(`توجيهات المدير: ${sanitizeTxtField(rec.principalNotes)}`);
  }

  const halfBoard = state.students.filter((s) => s.residence === 'ن');
  if (halfBoard.length > 0) {
    lines.push('', '--- التلاميذ نصف داخلي ---');
    for (const st of halfBoard) {
      lines.push(`- ${sanitizeTxtField(st.name)} | قسم: ${st.classId}`);
    }
  }

  const addedOrMoved = state.students.filter((s) => {
    const def = defaultById.get(s.id);
    return !def || def.name !== s.name || def.classId !== s.classId;
  });
  if (addedOrMoved.length > 0) {
    lines.push('', '--- التلاميذ المضافون أو المنقولون ---');
    for (const st of addedOrMoved) {
      lines.push(`- ${sanitizeTxtField(st.name)} | قسم: ${st.classId} | الصفة: ${st.residence}`);
    }
  }

  const archivedList = Object.values(state.archivedStudents || {});
  if (archivedList.length > 0) {
    lines.push('', '--- أرشيف المشطوبين والمنتقلين ---');
    for (const item of archivedList) {
      const reasonAr = item.reason === 'removal' ? 'شطب' : 'انتقال لمؤسسة أخرى';
      lines.push(
        `- ${sanitizeTxtField(item.name)} | قسم: ${item.classId} | السبب: ${reasonAr} | التاريخ: ${item.date} | الصفة: ${item.residence}`
      );
    }
  }

  const noticeEntries = Object.entries(state.issuedNotices || {});
  if (noticeEntries.length > 0) {
    const stageLines: string[] = [];
    for (const [key, stages] of noticeEntries) {
      const [stuId, firstDate] = key.split('::');
      const st = studentMap.get(stuId) || defaultById.get(stuId);
      if (!st || !firstDate || !stages) continue;
      const parts: string[] = [];
      if (stages.notice1) parts.push(`إشعار أول: ${stages.notice1}`);
      if (stages.notice2) parts.push(`إشعار ثاني: ${stages.notice2}`);
      if (stages.certified) parts.push(`مسجل: ${stages.certified}`);
      if (stages.removal) parts.push(`شطب: ${stages.removal}`);
      if (parts.length > 0) {
        stageLines.push(
          `- ${sanitizeTxtField(st.name)} | قسم: ${st.classId} | بداية الغياب: ${firstDate} | ${parts.join(' | ')}`
        );
      }
    }
    if (stageLines.length > 0) {
      lines.push('', '--- الإشعارات الرسمية المسجلة ---', ...stageLines);
    }
  }

  return lines.join('\n');
}

function parseArabicHumanBackupTxt(
  rawText: string,
  currentState: AppState,
  activeDate: string
): ParsedRestoreOutcome | null {
  const cleaned = rawText
    .replace(/^\uFEFF/, '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2069]/g, '')
    .trim();

  const isMultiDayBackup =
    cleaned.includes('نسخة احتياطية لمسيّر الغيابات') || cleaned.includes('=== يوم:');
  const isSingleDaySync =
    cleaned.includes('--- التلاميذ الغائبون ---') || cleaned.includes('مسيّر الغيابات —');

  if (!isMultiDayBackup && !isSingleDaySync) {
    return null;
  }

  // If it's a single-day Arabic sync report (no `=== يوم:` multi-day markers), delegate to parseSyncInput + merge
  if (!isMultiDayBackup && isSingleDaySync) {
    const syncPacket = parseSyncInput(cleaned, currentState);
    if (!syncPacket) return null;
    const merged = mergeSyncPacketIntoState(currentState, syncPacket, { applyJustifications: true });
    return {
      ok: true,
      kind: 'attendance_backup',
      nextState: syncAutoCarryOverForDate(merged.nextState, activeDate),
      message: `تم استيراد ودمج الغيابات ليوم ${syncPacket.date} (${syncPacket.sa.length} تلميذ) ✓`,
    };
  }

  const base = createInitialAppState();
  const nextStudents = currentState.students.map((s) => ({ ...s }));
  const byClassAndNorm = new Map<string, Student>();
  const byNormOnly = new Map<string, Student>();

  const indexStudent = (st: Student) => {
    const norm = normalizeArabicText(st.name);
    byClassAndNorm.set(`${st.classId}::${norm}`, st);
    if (!byNormOnly.has(norm)) byNormOnly.set(norm, st);
  };
  for (const st of nextStudents) indexStudent(st);
  for (const def of base.students) {
    const key = `${def.classId}::${normalizeArabicText(def.name)}`;
    if (!byClassAndNorm.has(key)) {
      const copy = { ...def };
      nextStudents.push(copy);
      indexStudent(copy);
    }
  }

  const findOrCreateStudent = (name: string, classId: string, fallbackRes: 'خ' | 'ن' = 'خ'): Student => {
    const norm = normalizeArabicText(name);
    const exact = classId ? byClassAndNorm.get(`${classId}::${norm}`) : undefined;
    if (exact) return exact;
    const byName = byNormOnly.get(norm);
    if (byName) {
      if (classId && byName.classId !== classId) {
        byName.classId = classId;
        indexStudent(byName);
      }
      return byName;
    }
    const created: Student = {
      id: `stu_txt_${nextStudents.length + 1}`,
      name: name.trim(),
      classId: classId || currentState.classes[0] || '1م1',
      residence: fallbackRes,
    };
    nextStudents.push(created);
    indexStudent(created);
    return created;
  };

  const lines = cleaned.split(/\r?\n/);

  // Pass 1: Read metadata, added/moved students, and half-board flags before resolving daily absences
  let schoolName = currentState.schoolName;
  let directorateName = currentState.directorateName;
  let nextReportNumber = currentState.nextReportNumber;
  const halfBoardKeys = new Set<string>();
  const archivedStudents: Record<string, ArchivedStudentInfo> = {
    ...(currentState.archivedStudents || {}),
  };
  const issuedNotices: IssuedNoticeMap = {
    ...(currentState.issuedNotices || {}),
  };

  let preSection: 'none' | 'half' | 'added' | 'archived' | 'notices' = 'none';
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('نسخة احتياطية لمسيّر الغيابات —')) {
      const val = line.replace('نسخة احتياطية لمسيّر الغيابات —', '').trim();
      if (val) schoolName = val;
      continue;
    }
    if (line.startsWith('مديرية التربية:')) {
      const val = line.replace('مديرية التربية:', '').trim();
      if (val) directorateName = val;
      continue;
    }
    if (line.startsWith('رقم التقرير القادم:')) {
      const num = parseInt(line.replace('رقم التقرير القادم:', '').trim(), 10);
      if (!Number.isNaN(num) && num > 0) nextReportNumber = num;
      continue;
    }
    if (line.startsWith('=== يوم:')) {
      preSection = 'none';
      continue;
    }
    if (line.startsWith('--- التلاميذ نصف داخلي')) {
      preSection = 'half';
      continue;
    }
    if (line.startsWith('--- التلاميذ المضافون')) {
      preSection = 'added';
      continue;
    }
    if (line.startsWith('--- أرشيف المشطوبين')) {
      preSection = 'archived';
      continue;
    }
    if (line.startsWith('--- الإشعارات الرسمية')) {
      preSection = 'notices';
      continue;
    }
    if (line.startsWith('--- ')) {
      preSection = 'none';
      continue;
    }

    if (preSection === 'added') {
      const parts = line.replace(/^-\s*/, '').split('|').map((p) => p.trim());
      const name = parts[0];
      const cls = (parts.find((p) => p.startsWith('قسم:')) || '').replace(/^قسم:\s*/, '').trim();
      const resText = (parts.find((p) => p.startsWith('الصفة:')) || '').replace(/^الصفة:\s*/, '').trim();
      if (name) {
        const st = findOrCreateStudent(name, cls, resText === 'ن' ? 'ن' : 'خ');
        if (resText === 'ن') st.residence = 'ن';
      }
    } else if (preSection === 'half') {
      const parts = line.replace(/^-\s*/, '').split('|').map((p) => p.trim());
      const name = parts[0];
      const cls = (parts.find((p) => p.startsWith('قسم:')) || '').replace(/^قسم:\s*/, '').trim();
      if (name) {
        halfBoardKeys.add(`${cls}::${normalizeArabicText(name)}`);
        const st = findOrCreateStudent(name, cls, 'ن');
        st.residence = 'ن';
      }
    } else if (preSection === 'archived') {
      const parts = line.replace(/^-\s*/, '').split('|').map((p) => p.trim());
      const name = parts[0];
      const cls = (parts.find((p) => p.startsWith('قسم:')) || '').replace(/^قسم:\s*/, '').trim();
      const reasonPart = (parts.find((p) => p.startsWith('السبب:')) || '').replace(/^السبب:\s*/, '').trim();
      const datePart = (parts.find((p) => p.startsWith('التاريخ:')) || '').replace(/^التاريخ:\s*/, '').trim();
      const resPart = (parts.find((p) => p.startsWith('الصفة:')) || '').replace(/^الصفة:\s*/, '').trim();
      if (name) {
        const st = findOrCreateStudent(name, cls, resPart === 'ن' ? 'ن' : 'خ');
        archivedStudents[st.id] = {
          id: st.id,
          name: st.name,
          classId: cls || st.classId,
          residence: resPart === 'ن' ? 'ن' : 'خ',
          reason: reasonPart.includes('انتقال') ? 'transfer_out' : 'removal',
          date: /^\d{4}-\d{2}-\d{2}$/.test(datePart) ? datePart : activeDate,
        };
      }
    } else if (preSection === 'notices') {
      const parts = line.replace(/^-\s*/, '').split('|').map((p) => p.trim());
      const name = parts[0];
      const cls = (parts.find((p) => p.startsWith('قسم:')) || '').replace(/^قسم:\s*/, '').trim();
      const firstDate = (parts.find((p) => p.startsWith('بداية الغياب:')) || '')
        .replace(/^بداية الغياب:\s*/, '')
        .trim();
      if (name && /^\d{4}-\d{2}-\d{2}$/.test(firstDate)) {
        const st = findOrCreateStudent(name, cls);
        const rec: Partial<Record<NoticeStage, string>> = {};
        for (const p of parts) {
          if (p.startsWith('إشعار أول:')) rec.notice1 = p.replace('إشعار أول:', '').trim();
          else if (p.startsWith('إشعار ثاني:')) rec.notice2 = p.replace('إشعار ثاني:', '').trim();
          else if (p.startsWith('مسجل:')) rec.certified = p.replace('مسجل:', '').trim();
          else if (p.startsWith('شطب:')) rec.removal = p.replace('شطب:', '').trim();
        }
        issuedNotices[`${st.id}::${firstDate}`] = rec;
      }
    }
  }

  for (const st of nextStudents) {
    if (halfBoardKeys.has(`${st.classId}::${normalizeArabicText(st.name)}`)) {
      st.residence = 'ن';
    }
  }

  // Pass 2: Parse each `=== يوم: YYYY-MM-DD ===` record
  const teachers = resolveTeachers(currentState);
  const teacherByNorm = new Map<string, Teacher>(
    teachers.map((t) => [normalizeArabicText(t.name), t])
  );
  const supByNorm = new Map(
    currentState.supervisors.map((s) => [normalizeArabicText(s.name), s])
  );

  const parsedDailyRecords: Record<string, DailyRecord> = {};
  let currentRec: DailyRecord | null = null;
  let daySection: 'none' | 'sa' | 'dc' | 'ta' | 'sup' | 'cc' = 'none';

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('=== يوم:')) {
      const dateMatch = line.match(/(\d{4}-\d{2}-\d{2})/);
      const rptMatch = line.match(/التقرير رقم:\s*(\d+)/);
      if (dateMatch) {
        const dISO = dateMatch[1];
        const rptNum = rptMatch ? parseInt(rptMatch[1], 10) : Object.keys(parsedDailyRecords).length + 1;
        currentRec = createEmptyDailyRecord(dISO, rptNum);
        parsedDailyRecords[dISO] = currentRec;
        daySection = 'none';
      }
      continue;
    }

    if (!currentRec) continue;

    if (line.startsWith('--- التلاميذ الغائبون')) {
      daySection = 'sa';
      continue;
    }
    if (line.startsWith('--- المبررون من الأمس')) {
      daySection = 'dc';
      continue;
    }
    if (line.startsWith('--- الأساتذة الغائبون')) {
      daySection = 'ta';
      continue;
    }
    if (line.startsWith('--- المشرفون الغائبون')) {
      daySection = 'sup';
      continue;
    }
    if (line.startsWith('--- الأقسام المراقبة')) {
      daySection = 'cc';
      continue;
    }
    if (line.startsWith('--- ')) {
      daySection = 'none';
      continue;
    }

    if (line.startsWith('الإجراءات المتخذة:')) {
      currentRec.actionsTaken = line.replace('الإجراءات المتخذة:', '').trim();
      continue;
    }
    if (line.startsWith('ملاحظات غياب التلاميذ:')) {
      currentRec.studentAbsenceNotes = line.replace('ملاحظات غياب التلاميذ:', '').trim();
      continue;
    }
    if (line.startsWith('توجيهات المستشار:')) {
      currentRec.advisorNotes = line.replace('توجيهات المستشار:', '').trim();
      continue;
    }
    if (line.startsWith('توجيهات النائب العام:')) {
      currentRec.vicePrincipalNotes = line.replace('توجيهات النائب العام:', '').trim();
      continue;
    }
    if (line.startsWith('توجيهات المدير:')) {
      currentRec.principalNotes = line.replace('توجيهات المدير:', '').trim();
      continue;
    }

    if (daySection === 'sa') {
      if (line.startsWith('لا يوجد')) continue;
      const body = line.replace(/^\d+\.\s*/, '').replace(/^-\s*/, '').trim();
      const parts = body.split('|').map((p) => p.trim());
      if (parts.length < 2) continue;
      const stuName = parts[0];
      const cls = (parts.find((p) => p.startsWith('قسم:')) || '').replace(/^قسم:\s*/, '').trim();
      if (!stuName) continue;
      const st = findOrCreateStudent(stuName, cls);

      let shift: ShiftType = 'full';
      let hours = 7;
      let justified = false;
      let note = '';
      let carriedFromDate: string | undefined;
      let parsedPeriods: boolean[] | undefined;

      for (const part of parts.slice(1)) {
        if (part.startsWith('قسم:')) continue;
        if (part.startsWith('الحصص:')) {
          parsedPeriods = arabicTxtToPeriods(part);
        } else if (part.startsWith('ملاحظة:') || part.startsWith('السبب:')) {
          note = part.replace(/^(ملاحظة|السبب):\s*/, '').trim();
        } else if (part.startsWith('ممدد من:')) {
          const cf = part.replace('ممدد من:', '').trim();
          if (/^\d{4}-\d{2}-\d{2}$/.test(cf)) carriedFromDate = cf;
        } else if (part === 'مبرر' || part === 'غير مبرر') {
          justified = part === 'مبرر';
        } else if (/^\d+(?:\.\d+)?\s*(?:سا|ساعة|ساعات)/.test(part)) {
          const n = parseFloat(part);
          if (!Number.isNaN(n) && n > 0) hours = n;
        } else if (part.includes('صباح') || part.includes('مسائ') || part.includes('مساء') || part.includes('كامل')) {
          shift = arabicTxtToShift(part);
        }
      }

      if (parsedPeriods) {
        const computed = computeShiftAndHoursFromPeriods(parsedPeriods);
        shift = computed.shift;
        if (hours === 7 && computed.hours > 0) hours = computed.hours;
      }

      currentRec.studentAbsences[st.id] = {
        studentId: st.id,
        classId: cls || st.classId,
        shift,
        hours,
        ...(parsedPeriods ? { periods: parsedPeriods } : {}),
        justified,
        note,
        ...(carriedFromDate ? { carriedFromDate } : {}),
      };
    } else if (daySection === 'dc') {
      const parts = line.replace(/^-\s*/, '').split('|').map((p) => p.trim());
      const stuName = parts[0];
      const cls = (parts.find((p) => p.startsWith('قسم:')) || '').replace(/^قسم:\s*/, '').trim();
      if (stuName) {
        const st = findOrCreateStudent(stuName, cls);
        if (!currentRec.dismissedCarryOverIds) currentRec.dismissedCarryOverIds = {};
        currentRec.dismissedCarryOverIds[st.id] = true;
      }
    } else if (daySection === 'ta') {
      if (line.startsWith('لا يوجد')) continue;
      const parts = line.replace(/^-\s*/, '').split('|').map((p) => p.trim());
      const tName = parts[0];
      if (!tName) continue;
      const tMatch = teacherByNorm.get(normalizeArabicText(tName));
      const subject = parts[1] && !parts[1].startsWith('الحصص:') ? parts[1] : tMatch?.subject || 'مادة';
      const periodsPart = parts.find((p) => p.startsWith('الحصص:')) || '';
      const notePart = parts.find((p) => p.startsWith('ملاحظة:')) || '';
      const teacherId = tMatch?.id || `t_txt_${currentRec.teacherAbsences.length + 1}`;
      currentRec.teacherAbsences.push({
        id: `ta_${currentRec.date}_${teacherId}`,
        teacherId,
        teacherName: tMatch?.name || tName,
        subject,
        periods: arabicTxtToPeriods(periodsPart),
        note: notePart.replace(/^ملاحظة:\s*/, '').trim(),
      });
    } else if (daySection === 'sup') {
      if (line.startsWith('لا يوجد')) continue;
      const parts = line.replace(/^-\s*/, '').split('|').map((p) => p.trim());
      const sName = parts[0];
      if (!sName) continue;
      const supMatch = supByNorm.get(normalizeArabicText(sName));
      const periodText = parts[1] || '';
      const reasonPart = parts.find((p) => p.startsWith('السبب:') || p.startsWith('ملاحظة:')) || '';
      const supId = supMatch?.id || `sup_txt_${currentRec.supervisorAbsences.length + 1}`;
      currentRec.supervisorAbsences.push({
        id: `sa_${currentRec.date}_${supId}`,
        supervisorId: supId,
        name: supMatch?.name || sName,
        morning: periodText.includes('صباح') || !periodText.includes('مساء'),
        afternoon: periodText.includes('مساء') || periodText.includes('مسائ'),
        reason: reasonPart.replace(/^(السبب|ملاحظة):\s*/, '').trim(),
      });
    } else if (daySection === 'cc') {
      for (const token of line.split(/[،,]/)) {
        const cls = token.trim();
        if (cls) currentRec.classChecked[cls] = true;
      }
    }
  }

  const importedDayCount = Object.keys(parsedDailyRecords).length;
  if (importedDayCount === 0 && halfBoardKeys.size === 0 && Object.keys(archivedStudents).length === 0) {
    return null;
  }

  // Remove archived students from active list just like normal app state
  const activeStudents = nextStudents.filter((s) => !archivedStudents[s.id]);

  const restoredState: AppState = {
    ...currentState,
    schoolName,
    directorateName,
    nextReportNumber,
    students: activeStudents,
    dailyRecords: {
      ...currentState.dailyRecords,
      ...parsedDailyRecords,
    },
    issuedNotices,
    archivedStudents,
  };

  return {
    ok: true,
    kind: 'attendance_backup',
    nextState: syncAutoCarryOverForDate(restoredState, activeDate),
    message: `تمت استعادة النسخة النصية العربية (${importedDayCount} يوم/أيام) بنجاح ✓`,
  };
}

export type ParsedRestoreOutcome =
  | {
      ok: true;
      kind: 'attendance_backup' | 'timetable_import';
      nextState: AppState;
      message: string;
    }
  | {
      ok: false;
      error: string;
    };

export function parseSmartBackupOrTimetableText(
  rawText: string,
  currentState: AppState,
  activeDate: string
): ParsedRestoreOutcome {
  // First check pure Arabic .txt backup or sync report (when text does NOT start with `{`)
  const rawTrimmed = rawText
    .replace(/^\uFEFF/, '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2069]/g, '')
    .trim();
  if (!rawTrimmed) {
    return { ok: false, error: 'الملف أو النص فارغ.' };
  }

  if (!rawTrimmed.startsWith('{') && !rawTrimmed.includes('AB2SYNC1:')) {
    const arabicOutcome = parseArabicHumanBackupTxt(rawTrimmed, currentState, activeDate);
    if (arabicOutcome) {
      return arabicOutcome;
    }
  }

  const cleaned = stripInvisibleAndNormalizeText(rawText);
  if (!cleaned) {
    return { ok: false, error: 'الملف أو النص فارغ.' };
  }

  // Case 0: WhatsApp/file Sync Packet (`AB2SYNC1:...`) pasted directly into restore box
  if (cleaned.includes('AB2SYNC1:')) {
    const syncPacket = parseSyncInput(rawText, currentState);
    if (syncPacket) {
      const merged = mergeSyncPacketIntoState(currentState, syncPacket, { applyJustifications: true });
      return {
        ok: true,
        kind: 'attendance_backup',
        nextState: syncAutoCarryOverForDate(merged.nextState, activeDate),
        message: `تم استيراد ودمج حزمة المزامنة ليوم ${syncPacket.date} (${syncPacket.sa.length} غياب) ✓`,
      };
    }
    return {
      ok: false,
      error: 'رمز المزامنة (AB2SYNC1) تالف أو مقصوص — تأكد من نسخ كامل الرمز دون نقصان.',
    };
  }

  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = JSON.parse(cleaned) as Record<string, unknown>;
  } catch {
    // Attempt smart salvage if JSON was truncated (e.g., WhatsApp / clipboard length limit)
    const salvaged = trySalvageTruncatedJsonBackup(cleaned, currentState, activeDate);
    if (salvaged) {
      return salvaged;
    }

    const trimmed = cleaned.trim();
    if (trimmed.startsWith('{') && !trimmed.endsWith('}')) {
      return {
        ok: false,
        error: `النص الملصوق مقصوص ولم يكتمل نسخه (${trimmed.length} حرفاً ولا ينتهي بالرمز }). غالباً قصّته الحافظة أو واتساب لأنه كبير الحجم — جرّب ملف (.txt) أو (.json).`,
      };
    }

    return {
      ok: false,
      error:
        'لم يتم التعرف على نسخة صالحة داخل النص. تأكد من لصق ملف النسخة العربية (.txt) أو نصها الكامل.',
    };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'بيانات النسخة غير صالحة.' };
  }

  // Case 1A: Compact Backup JSON (`compact-v1`)
  if (parsed.backupFormat === 'compact-v1') {
    const hydrated = hydrateCompactBackup(parsed as Partial<CompactBackupPayloadV1>);
    return {
      ok: true,
      kind: 'attendance_backup',
      nextState: syncAutoCarryOverForDate(hydrated, activeDate),
      message: 'تمت استعادة النسخة الاحتياطية وجميع الغيابات والتعديلات بنجاح ✓',
    };
  }

  // Case 1B: Full Attendance Backup JSON
  if (parsed.dailyRecords && typeof parsed.dailyRecords === 'object' && Array.isArray(parsed.students)) {
    const base = createInitialAppState();
    const typed = parsed as unknown as AppState;
    const merged: AppState = {
      ...base,
      ...typed,
      issuedNotices: typed.issuedNotices || {},
      archivedStudents: typed.archivedStudents || {},
    };
    return {
      ok: true,
      kind: 'attendance_backup',
      nextState: syncAutoCarryOverForDate(merged, activeDate),
      message: 'تمت استعادة النسخة الاحتياطية وجميع الغيابات والتعديلات بنجاح ✓',
    };
  }

  // Case 1C: Partial Backup JSON containing `dailyRecords` without `students`
  if (parsed.dailyRecords && typeof parsed.dailyRecords === 'object') {
    const merged: AppState = {
      ...currentState,
      dailyRecords: {
        ...currentState.dailyRecords,
        ...(parsed.dailyRecords as Record<string, DailyRecord>),
      },
      ...(parsed.issuedNotices && typeof parsed.issuedNotices === 'object'
        ? {
            issuedNotices: {
              ...(currentState.issuedNotices || {}),
              ...(parsed.issuedNotices as IssuedNoticeMap),
            },
          }
        : {}),
      ...(parsed.archivedStudents && typeof parsed.archivedStudents === 'object'
        ? {
            archivedStudents: {
              ...(currentState.archivedStudents || {}),
              ...(parsed.archivedStudents as Record<string, ArchivedStudentInfo>),
            },
          }
        : {}),
    };
    return {
      ok: true,
      kind: 'attendance_backup',
      nextState: syncAutoCarryOverForDate(merged, activeDate),
      message: 'تمت استعادة سجل الغيابات بنجاح ✓',
    };
  }

  // Case 2: Timetable Builder Export JSON (classSchedules + assignments + optional teachers/students/classes)
  if (
    parsed.classSchedules &&
    typeof parsed.classSchedules === 'object' &&
    parsed.assignments &&
    typeof parsed.assignments === 'object'
  ) {
    const importedSchedules = parsed.classSchedules as Record<string, (ScheduleSlot | null)[][]>;
    const importedAssignments = parsed.assignments as Record<string, string>;
    const importedTeachers = Array.isArray(parsed.teachers)
      ? (parsed.teachers as Teacher[])
      : undefined;
    const importedClasses = Array.isArray(parsed.classes)
      ? (parsed.classes as string[])
      : currentState.classes;

    const existingResMap = new Map<string, 'خ' | 'ن'>();
    for (const st of currentState.students) {
      existingResMap.set(st.id, st.residence);
      existingResMap.set(`${st.classId}::${st.name.trim()}`, st.residence);
    }

    let nextStudents: Student[] = currentState.students;
    if (Array.isArray(parsed.students) && parsed.students.length > 0) {
      nextStudents = (parsed.students as RawStudent[]).map((s, idx) => ({
        id: s.id || `s_${idx + 1}`,
        name: s.name,
        classId: s.classId,
        residence:
          existingResMap.get(s.id) ||
          existingResMap.get(`${s.classId}::${(s.name || '').trim()}`) ||
          'خ',
      }));
    }

    const extractedRooms: string[] = Array.isArray(parsed.customRooms)
      ? [...(parsed.customRooms as string[])]
      : [];
    for (const days of Object.values(importedSchedules)) {
      for (const day of days || []) {
        for (const slot of day || []) {
          if (!slot) continue;
          if (slot.room && slot.room !== 'غير محددة' && !extractedRooms.includes(slot.room)) {
            extractedRooms.push(slot.room);
          }
          if (
            slot.secondaryRoom &&
            slot.secondaryRoom !== 'غير محددة' &&
            !extractedRooms.includes(slot.secondaryRoom)
          ) {
            extractedRooms.push(slot.secondaryRoom);
          }
        }
      }
    }

    const nextState: AppState = {
      ...currentState,
      classes: importedClasses,
      students: nextStudents,
      ...(importedTeachers && importedTeachers.length > 0 ? { customTeachers: importedTeachers } : {}),
      customAssignments: importedAssignments,
      customClassSchedules: importedSchedules,
      ...(extractedRooms.length > 0 ? { customRooms: extractedRooms } : {}),
    };

    return {
      ok: true,
      kind: 'timetable_import',
      nextState: syncAutoCarryOverForDate(nextState, activeDate),
      message: 'تم استيراد الجداول والإسناد من ملف استعمال الزمن مع الحفاظ على سجل الغيابات ✓',
    };
  }

  return {
    ok: false,
    error: 'الملف مقروء لكنه لا يطابق نسخة الغيابات أو ملف استعمال الزمن.',
  };
}
