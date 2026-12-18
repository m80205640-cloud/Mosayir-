import type {
  AppState,
  DailyRecord,
  ShiftType,
  SyncMergePreview,
  SyncMergeResult,
  SyncPacketV1,
} from '../types/attendance';
import {
  computeShiftAndHoursFromPeriods,
  createEmptyDailyRecord,
  createInitialAppState,
  diffDaysISO,
  findCarryOverSourceDate,
  formatArabicDateLine,
  getPreviousSchoolDay,
  getTodayISO,
  getUnbrokenAbsenceDates,
  normalizeArabicText,
  resolveAbsencePeriods,
  resolveTeachers,
} from './attendanceLogic';

const SYNC_PREFIX = 'AB2SYNC1:';

function shiftToShort(shift: ShiftType): 'm' | 'a' | 'f' {
  if (shift === 'morning') return 'm';
  if (shift === 'afternoon') return 'a';
  return 'f';
}

function shortToShift(code: 'm' | 'a' | 'f'): ShiftType {
  if (code === 'm') return 'morning';
  if (code === 'a') return 'afternoon';
  return 'full';
}

function periodsToMask(periods: boolean[]): number {
  let mask = 0;
  for (let i = 0; i < 8; i++) {
    if (periods[i]) mask |= 1 << i;
  }
  return mask;
}

function maskToPeriods(mask: number): boolean[] {
  return Array.from({ length: 8 }, (_, i) => Boolean(mask & (1 << i)));
}

function shiftShortToArabic(code: 'm' | 'a' | 'f'): string {
  if (code === 'm') return 'صباحي';
  if (code === 'a') return 'مسائي';
  return 'كامل اليوم';
}

function arabicToShiftShort(text: string): 'm' | 'a' | 'f' {
  if (text.includes('صباح')) return 'm';
  if (text.includes('مسائ') || text.includes('مساء')) return 'a';
  return 'f';
}

function maskToArabicPeriods(mask: number): string {
  const list: string[] = [];
  for (let i = 0; i < 8; i++) {
    if (mask & (1 << i)) list.push(`ح${i + 1}`);
  }
  return list.length > 0 ? list.join('، ') : 'ح1';
}

function arabicPeriodsToMask(text: string): number {
  let mask = 0;
  const matches = text.matchAll(/ح\s*([1-8])/g);
  for (const m of matches) {
    const num = Number(m[1]);
    if (num >= 1 && num <= 8) mask |= 1 << (num - 1);
  }
  return mask || 1;
}

function cleanFieldText(text: string): string {
  return text.replace(/\|/g, '،').replace(/\r?\n+/g, ' — ').trim();
}

function utf8ToBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToUtf8(b64url: string): string {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
  const binary = atob(b64 + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function buildSyncPacket(
  state: AppState,
  activeDate: string,
  options: {
    senderName: string;
    classIdsFilter?: string[];
    includeStaff?: boolean;
  }
): SyncPacketV1 {
  const rec = state.dailyRecords[activeDate] || createEmptyDailyRecord(activeDate, state.nextReportNumber);
  const classSet =
    options.classIdsFilter && options.classIdsFilter.length > 0
      ? new Set(options.classIdsFilter)
      : null;

  const sa: SyncPacketV1['sa'] = [];
  for (const entry of Object.values(rec.studentAbsences)) {
    if (classSet && !classSet.has(entry.classId)) continue;
    const mask =
      entry.periods && entry.periods.length === 8 && entry.periods.some(Boolean)
        ? periodsToMask(entry.periods)
        : undefined;
    sa.push(
      mask !== undefined
        ? [
            entry.studentId,
            shiftToShort(entry.shift),
            entry.hours,
            entry.justified ? 1 : 0,
            entry.note || '',
            mask,
          ]
        : [
            entry.studentId,
            shiftToShort(entry.shift),
            entry.hours,
            entry.justified ? 1 : 0,
            entry.note || '',
          ]
    );
  }

  const studentClassMap = new Map(state.students.map((s) => [s.id, s.classId]));
  const dc: string[] = [];
  for (const [stuId, dismissed] of Object.entries(rec.dismissedCarryOverIds || {})) {
    if (!dismissed) continue;
    const cls = studentClassMap.get(stuId);
    if (classSet && (!cls || !classSet.has(cls))) continue;
    dc.push(stuId);
  }

  const cc: string[] = [];
  for (const [clsId, checked] of Object.entries(rec.classChecked)) {
    if (!checked) continue;
    if (classSet && !classSet.has(clsId)) continue;
    cc.push(clsId);
  }

  const includeStaff = options.includeStaff !== false;
  const ta: SyncPacketV1['ta'] = includeStaff
    ? rec.teacherAbsences.map((t) => [t.teacherId, periodsToMask(t.periods), t.note || ''])
    : [];

  const sup: SyncPacketV1['sup'] = includeStaff
    ? rec.supervisorAbsences.map((s) => [
        s.supervisorId,
        s.morning ? 1 : 0,
        s.afternoon ? 1 : 0,
        s.reason || '',
      ])
    : [];

  return {
    v: 1,
    date: activeDate,
    sender: options.senderName.trim() || 'مشرف / أستاذ',
    createdAt: new Date().toISOString(),
    scopeLabel: classSet ? Array.from(classSet).join('، ') : 'جميع الأقسام',
    sa,
    ...(dc.length > 0 ? { dc } : {}),
    ...(cc.length > 0 ? { cc } : {}),
    ...(ta.length > 0 ? { ta } : {}),
    ...(sup.length > 0 ? { sup } : {}),
  };
}

export function encodeSyncCode(packet: SyncPacketV1): string {
  return `${SYNC_PREFIX}${utf8ToBase64Url(JSON.stringify(packet))}`;
}

export function formatWhatsAppSyncMessage(state: AppState, packet: SyncPacketV1): string {
  return buildSyncFileContent(state, packet);
}

export function buildSyncFileName(dateISO: string): string {
  return `غيابات_${dateISO}.txt`;
}

export function buildSyncFileContent(state: AppState, packet: SyncPacketV1): string {
  const studentMap = new Map(state.students.map((s) => [s.id, s]));
  const teacherMap = new Map(resolveTeachers(state, true).map((t) => [t.id, t]));
  const supervisorMap = new Map(state.supervisors.map((s) => [s.id, s]));
  const unjustifiedCount = packet.sa.filter((row) => row[3] === 0).length;
  const justifiedCount = packet.sa.filter((row) => row[3] === 1).length;

  const lines: string[] = [
    `مسيّر الغيابات — ${state.schoolName}`,
    `التاريخ: ${formatArabicDateLine(packet.date)} | ${packet.date}`,
    `المرسل: ${packet.sender}`,
    `الأقسام: ${packet.scopeLabel || 'جميع الأقسام'}`,
    `إجمالي الغائبين: ${unjustifiedCount}${justifiedCount > 0 ? ` · المبرّرون: ${justifiedCount}` : ''}`,
  ];

  if (packet.sa.length > 0) {
    lines.push('', '--- التلاميذ الغائبون ---');
    packet.sa.forEach(([stuId, shiftShort, hours, justifiedFlag, note, mask], idx) => {
      const st = studentMap.get(stuId);
      const stuName = cleanFieldText(st?.name || stuId);
      const cls = st?.classId || '—';
      const shiftAr = shiftShortToArabic(shiftShort);
      const statusAr = justifiedFlag === 1 ? 'مبرر' : 'غير مبرر';
      const periodsPart = mask ? ` | الحصص: ${maskToArabicPeriods(mask)}` : '';
      const noteClean = note ? cleanFieldText(note) : '';
      const notePart = noteClean ? ` | ملاحظة: ${noteClean}` : '';
      lines.push(
        `${idx + 1}. ${stuName} | قسم: ${cls} | ${shiftAr}${periodsPart} | ${hours} سا | ${statusAr}${notePart}`
      );
    });
  } else {
    lines.push('', '--- التلاميذ الغائبون ---', 'لا يوجد غياب مسجّل');
  }

  if (packet.dc && packet.dc.length > 0) {
    lines.push('', '--- المبررون من الأمس ---');
    for (const stuId of packet.dc) {
      const st = studentMap.get(stuId);
      if (!st) continue;
      lines.push(`- ${cleanFieldText(st.name)} | قسم: ${st.classId}`);
    }
  }

  if (packet.ta && packet.ta.length > 0) {
    lines.push('', '--- الأساتذة الغائبون ---');
    for (const [tid, mask, note] of packet.ta) {
      const t = teacherMap.get(tid);
      const noteClean = note ? cleanFieldText(note) : '';
      const notePart = noteClean ? ` | ملاحظة: ${noteClean}` : '';
      lines.push(
        `- ${cleanFieldText(t?.name || tid)} | ${cleanFieldText(t?.subject || 'مادة')} | الحصص: ${maskToArabicPeriods(mask)}${notePart}`
      );
    }
  }

  if (packet.sup && packet.sup.length > 0) {
    lines.push('', '--- المشرفون الغائبون ---');
    for (const [sid, morningFlag, afternoonFlag, reason] of packet.sup) {
      const sup = supervisorMap.get(sid);
      const periodsList = [
        ...(morningFlag ? ['صباح'] : []),
        ...(afternoonFlag ? ['مساء'] : []),
      ];
      const reasonClean = reason ? cleanFieldText(reason) : '';
      const reasonPart = reasonClean ? ` | السبب: ${reasonClean}` : '';
      lines.push(
        `- ${cleanFieldText(sup?.name || sid)} | ${periodsList.join('، ') || 'صباح'}${reasonPart}`
      );
    }
  }

  if (packet.cc && packet.cc.length > 0) {
    lines.push('', '--- الأقسام المراقبة ---', packet.cc.join('، '));
  }

  return lines.join('\n');
}

export function isValidSyncPacket(obj: unknown): obj is SyncPacketV1 {
  if (!obj || typeof obj !== 'object') return false;
  const p = obj as Record<string, unknown>;
  if (p.v !== 1 || typeof p.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(p.date)) {
    return false;
  }
  if (typeof p.sender !== 'string' || !Array.isArray(p.sa)) return false;
  return true;
}

function parseArabicHumanSyncText(rawText: string, state?: AppState): SyncPacketV1 | null {
  const cleaned = rawText
    .replace(/^\uFEFF/, '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2069]/g, '')
    .trim();

  if (
    !cleaned.includes('--- التلاميذ الغائبون ---') &&
    !cleaned.includes('مسيّر الغيابات') &&
    !cleaned.includes('=== يوم:')
  ) {
    return null;
  }

  const refState = state || createInitialAppState();
  const byClassAndNorm = new Map<string, string>();
  const byNormOnly = new Map<string, string>();
  for (const st of refState.students) {
    const norm = normalizeArabicText(st.name);
    byClassAndNorm.set(`${st.classId}::${norm}`, st.id);
    if (!byNormOnly.has(norm)) byNormOnly.set(norm, st.id);
  }
  // Fallback to default roster if state had partial/modified list
  for (const st of createInitialAppState().students) {
    const norm = normalizeArabicText(st.name);
    const key = `${st.classId}::${norm}`;
    if (!byClassAndNorm.has(key)) byClassAndNorm.set(key, st.id);
    if (!byNormOnly.has(norm)) byNormOnly.set(norm, st.id);
  }

  const teachers = resolveTeachers(refState, true);
  const teacherByNorm = new Map<string, string>();
  for (const t of teachers) {
    teacherByNorm.set(normalizeArabicText(t.name), t.id);
  }
  const supByNorm = new Map<string, string>();
  for (const s of refState.supervisors) {
    supByNorm.set(normalizeArabicText(s.name), s.id);
  }

  const lines = cleaned.split(/\r?\n/);
  let dateISO = '';
  let sender = 'ملف عربي';
  let scopeLabel = 'جميع الأقسام';
  let section: 'none' | 'sa' | 'dc' | 'ta' | 'sup' | 'cc' = 'none';

  const sa: SyncPacketV1['sa'] = [];
  const dc: string[] = [];
  const cc: string[] = [];
  const ta: NonNullable<SyncPacketV1['ta']> = [];
  const sup: NonNullable<SyncPacketV1['sup']> = [];
  let dayCount = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('=== يوم:')) {
      dayCount += 1;
      if (dayCount > 1) break; // Sync modal imports the first/latest day when given a multi-day backup
      const dMatch = line.match(/(\d{4}-\d{2}-\d{2})/);
      if (dMatch) dateISO = dMatch[1];
      section = 'none';
      continue;
    }
    if (line.startsWith('التاريخ:')) {
      const dMatch = line.match(/(\d{4}-\d{2}-\d{2})/);
      if (dMatch) dateISO = dMatch[1];
      continue;
    }
    if (line.startsWith('المرسل:')) {
      sender = line.replace(/^المرسل:\s*/, '').trim() || sender;
      continue;
    }
    if (line.startsWith('الأقسام:')) {
      scopeLabel = line.replace(/^الأقسام:\s*/, '').trim() || scopeLabel;
      continue;
    }

    if (line.includes('--- التلاميذ الغائبون ---')) {
      section = 'sa';
      continue;
    }
    if (line.includes('--- المبررون من الأمس ---')) {
      section = 'dc';
      continue;
    }
    if (line.includes('--- الأساتذة الغائبون ---')) {
      section = 'ta';
      continue;
    }
    if (line.includes('--- المشرفون الغائبون ---')) {
      section = 'sup';
      continue;
    }
    if (line.includes('--- الأقسام المراقبة ---')) {
      section = 'cc';
      continue;
    }
    if (line.startsWith('--- ')) {
      section = 'none';
      continue;
    }

    if (section === 'sa') {
      if (line.startsWith('لا يوجد')) continue;
      const body = line.replace(/^\d+\.\s*/, '').replace(/^-\s*/, '').trim();
      const parts = body.split('|').map((p) => p.trim());
      if (parts.length < 2) continue;
      const stuName = parts[0];
      const classPart = parts.find((p) => p.startsWith('قسم:')) || '';
      const classId = classPart.replace(/^قسم:\s*/, '').trim();
      const stuId =
        (classId ? byClassAndNorm.get(`${classId}::${normalizeArabicText(stuName)}`) : undefined) ||
        byNormOnly.get(normalizeArabicText(stuName));
      if (!stuId) continue;

      let shiftShort: 'm' | 'a' | 'f' = 'f';
      let hours = 7;
      let justifiedFlag: 0 | 1 = 0;
      let note = '';
      let mask: number | undefined;

      for (const part of parts.slice(1)) {
        if (part.startsWith('قسم:') || part.startsWith('ممدد من:')) continue;
        if (part.startsWith('الحصص:')) {
          mask = arabicPeriodsToMask(part);
        } else if (part.startsWith('ملاحظة:') || part.startsWith('السبب:')) {
          note = part.replace(/^(ملاحظة|السبب):\s*/, '').trim();
        } else if (part === 'مبرر' || part === 'غير مبرر') {
          justifiedFlag = part === 'مبرر' ? 1 : 0;
        } else if (/^\d+(?:\.\d+)?\s*(?:سا|ساعة|ساعات)/.test(part)) {
          const num = parseFloat(part);
          if (!Number.isNaN(num) && num > 0) hours = num;
        } else if (part.includes('صباح') || part.includes('مسائ') || part.includes('مساء') || part.includes('كامل')) {
          shiftShort = arabicToShiftShort(part);
        }
      }
      sa.push(
        mask !== undefined
          ? [stuId, shiftShort, hours, justifiedFlag, note, mask]
          : [stuId, shiftShort, hours, justifiedFlag, note]
      );
    } else if (section === 'dc') {
      const body = line.replace(/^-\s*/, '').trim();
      const parts = body.split('|').map((p) => p.trim());
      const stuName = parts[0] || '';
      const classPart = parts.find((p) => p.startsWith('قسم:')) || '';
      const classId = classPart.replace(/^قسم:\s*/, '').trim();
      const stuId =
        (classId ? byClassAndNorm.get(`${classId}::${normalizeArabicText(stuName)}`) : undefined) ||
        byNormOnly.get(normalizeArabicText(stuName));
      if (stuId) dc.push(stuId);
    } else if (section === 'ta') {
      if (line.startsWith('لا يوجد')) continue;
      const body = line.replace(/^-\s*/, '').trim();
      const parts = body.split('|').map((p) => p.trim());
      const tName = parts[0] || '';
      const tid = teacherByNorm.get(normalizeArabicText(tName));
      if (!tid) continue;
      const periodsPart = parts.find((p) => p.startsWith('الحصص:')) || '';
      const notePart = parts.find((p) => p.startsWith('ملاحظة:')) || '';
      const mask = arabicPeriodsToMask(periodsPart);
      const note = notePart.replace(/^ملاحظة:\s*/, '').trim();
      ta.push([tid, mask, note]);
    } else if (section === 'sup') {
      if (line.startsWith('لا يوجد')) continue;
      const body = line.replace(/^-\s*/, '').trim();
      const parts = body.split('|').map((p) => p.trim());
      const sName = parts[0] || '';
      const sid = supByNorm.get(normalizeArabicText(sName));
      if (!sid) continue;
      const periodText = parts[1] || '';
      const reasonPart = parts.find((p) => p.startsWith('السبب:') || p.startsWith('ملاحظة:')) || '';
      sup.push([
        sid,
        periodText.includes('صباح') ? 1 : 0,
        periodText.includes('مساء') || periodText.includes('مسائ') ? 1 : 0,
        reasonPart.replace(/^(السبب|ملاحظة):\s*/, '').trim(),
      ]);
    } else if (section === 'cc') {
      for (const token of line.split(/[،,]/)) {
        const cls = token.trim();
        if (cls && !cc.includes(cls)) cc.push(cls);
      }
    }
  }

  if (!dateISO && sa.length === 0 && ta.length === 0 && cc.length === 0) {
    return null;
  }

  return {
    v: 1,
    date: dateISO || getTodayISO(),
    sender,
    createdAt: new Date().toISOString(),
    scopeLabel,
    sa,
    ...(dc.length > 0 ? { dc } : {}),
    ...(cc.length > 0 ? { cc } : {}),
    ...(ta.length > 0 ? { ta } : {}),
    ...(sup.length > 0 ? { sup } : {}),
  };
}

export function parseSyncInput(rawText: string, state?: AppState): SyncPacketV1 | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const codeMatch = trimmed.match(/AB2SYNC1:([A-Za-z0-9_-]+)/);
  if (codeMatch) {
    try {
      const jsonStr = base64UrlToUtf8(codeMatch[1]);
      const parsed = JSON.parse(jsonStr);
      if (isValidSyncPacket(parsed)) return parsed;
    } catch {
      return null;
    }
  }

  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (isValidSyncPacket(parsed)) return parsed;
    } catch {
      // Ignore non-JSON text
    }
  }

  return parseArabicHumanSyncText(trimmed, state);
}

export function previewSyncMerge(state: AppState, packet: SyncPacketV1): SyncMergePreview {
  const rec = state.dailyRecords[packet.date];
  const existingAbsences = rec?.studentAbsences || {};
  const existingChecked = rec?.classChecked || {};

  let newStudentsCount = 0;
  let alreadyAbsentCount = 0;
  let incomingJustifyCount = packet.dc?.length || 0;

  for (const [stuId, , , justifiedFlag] of packet.sa) {
    if (justifiedFlag === 1) {
      incomingJustifyCount += 1;
      continue;
    }
    if (existingAbsences[stuId] && !existingAbsences[stuId].justified) {
      alreadyAbsentCount += 1;
    } else {
      newStudentsCount += 1;
    }
  }

  const newClassesCheckedCount = (packet.cc || []).filter((c) => !existingChecked[c]).length;
  const existingTeacherIds = new Set((rec?.teacherAbsences || []).map((t) => t.teacherId));
  const newTeacherAbsencesCount = (packet.ta || []).filter(
    ([tid]) => !existingTeacherIds.has(tid)
  ).length;
  const existingSupIds = new Set((rec?.supervisorAbsences || []).map((s) => s.supervisorId));
  const newSupervisorAbsencesCount = (packet.sup || []).filter(
    ([sid]) => !existingSupIds.has(sid)
  ).length;

  return {
    date: packet.date,
    sender: packet.sender,
    createdAt: packet.createdAt,
    scopeLabel: packet.scopeLabel,
    newStudentsCount,
    alreadyAbsentCount,
    incomingJustifyCount,
    newClassesCheckedCount,
    newTeacherAbsencesCount,
    newSupervisorAbsencesCount,
  };
}

/**
 * Safe non-destructive additive union merge:
 * - Never deletes any student already marked absent in `state` (unless `applyJustifications` is explicitly true).
 * - Adds all newly collected absent students, teacher periods, supervisor absences, and checked classes.
 */
export function mergeSyncPacketIntoState(
  state: AppState,
  packet: SyncPacketV1,
  options?: { applyJustifications?: boolean }
): { nextState: AppState; summary: SyncMergeResult } {
  const applyJustifications = !!options?.applyJustifications;
  const dateISO = packet.date;
  const isNewRecord = !state.dailyRecords[dateISO];
  const baseRec: DailyRecord =
    state.dailyRecords[dateISO] ||
    createEmptyDailyRecord(
      dateISO,
      Math.max(state.nextReportNumber, Object.keys(state.dailyRecords).length + 1)
    );

  const studentMap = new Map(state.students.map((s) => [s.id, s]));
  const teacherMap = new Map(resolveTeachers(state, true).map((t) => [t.id, t]));
  const supervisorMap = new Map(state.supervisors.map((s) => [s.id, s]));

  const nextAbsences = { ...baseRec.studentAbsences };
  const nextDismissed = { ...(baseRec.dismissedCarryOverIds || {}) };
  const nextChecked = { ...baseRec.classChecked };
  const nextRecords = { ...state.dailyRecords };

  let addedStudents = 0;
  let keptExistingStudents = 0;
  let appliedJustifications = 0;

  for (const [stuId, shiftCode, hours, justifiedFlag, note, mask] of packet.sa) {
    const st = studentMap.get(stuId);
    if (!st) continue;

    if (justifiedFlag === 1) {
      if (applyJustifications && nextAbsences[stuId]) {
        nextAbsences[stuId] = {
          ...nextAbsences[stuId],
          justified: true,
          justifiedBy: packet.sender || nextAbsences[stuId].justifiedBy,
          justifiedAtMs: Date.now(),
          note: note || nextAbsences[stuId].note || 'مبرّر',
        };
        appliedJustifications += 1;
      }
      continue;
    }

    const incomingPeriods = mask ? maskToPeriods(mask) : undefined;
    const existing = nextAbsences[stuId];
    if (existing && !existing.justified) {
      // Never delete existing absent student; safely union periods if provided
      keptExistingStudents += 1;
      if (incomingPeriods) {
        const existingPeriods = resolveAbsencePeriods(existing, dateISO, state);
        const mergedPeriods = existingPeriods.map((v, idx) => v || incomingPeriods[idx]);
        const computed = computeShiftAndHoursFromPeriods(mergedPeriods);
        nextAbsences[stuId] = {
          ...existing,
          periods: mergedPeriods,
          shift: computed.shift,
          hours: Math.max(existing.hours, computed.hours, hours),
          note: existing.note || note,
        };
      } else {
        nextAbsences[stuId] = {
          ...existing,
          hours: Math.max(existing.hours, hours),
          note: existing.note || note,
        };
      }
    } else {
      delete nextDismissed[stuId];
      nextAbsences[stuId] = {
        studentId: stuId,
        classId: st.classId,
        shift: shortToShift(shiftCode),
        hours,
        ...(incomingPeriods ? { periods: incomingPeriods } : {}),
        justified: false,
        note,
      };
      addedStudents += 1;
    }
    nextChecked[st.classId] = true;
  }

  for (const clsId of packet.cc || []) {
    nextChecked[clsId] = true;
  }

  if (applyJustifications && packet.dc && packet.dc.length > 0) {
    for (const stuId of packet.dc) {
      // Only clear if it was auto-carried over or if explicitly confirmed
      if (nextAbsences[stuId]?.carriedFromDate || !nextAbsences[stuId]) {
        delete nextAbsences[stuId];
        nextDismissed[stuId] = true;
        appliedJustifications += 1;

        // Also mark the entire unbroken absence chain justified
        const chainDates = getUnbrokenAbsenceDates(nextRecords, dateISO, stuId);
        const nowMs = Date.now();
        for (const prevDate of chainDates) {
          const prevRec = nextRecords[prevDate];
          const prevEntry = prevRec?.studentAbsences[stuId];
          if (prevEntry && !prevEntry.justified) {
            nextRecords[prevDate] = {
              ...prevRec,
              studentAbsences: {
                ...prevRec.studentAbsences,
                [stuId]: {
                  ...prevEntry,
                  justified: true,
                  justifiedBy: packet.sender || prevEntry.justifiedBy,
                  justifiedAtMs: nowMs,
                  note: prevEntry.note || 'مبرّر (التحق بالقسم)',
                },
              },
            };
          }
        }
      }
    }
  }

  // Merge teacher absences (union of periods)
  const nextTeacherAbsences = [...baseRec.teacherAbsences];
  let addedTeacherAbsences = 0;
  for (const [tid, mask, note] of packet.ta || []) {
    const incomingPeriods = maskToPeriods(mask);
    const existingIdx = nextTeacherAbsences.findIndex((t) => t.teacherId === tid);
    if (existingIdx >= 0) {
      const existing = nextTeacherAbsences[existingIdx];
      const mergedPeriods = existing.periods.map((v, i) => v || incomingPeriods[i]);
      nextTeacherAbsences[existingIdx] = {
        ...existing,
        periods: mergedPeriods,
        note: existing.note || note,
      };
    } else {
      const tMeta = teacherMap.get(tid);
      nextTeacherAbsences.push({
        id: `ta_sync_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        teacherId: tid,
        teacherName: tMeta?.name || tid,
        subject: tMeta?.subject || '',
        periods: incomingPeriods,
        note,
      });
      addedTeacherAbsences += 1;
    }
  }

  // Merge supervisor absences
  const nextSupervisorAbsences = [...baseRec.supervisorAbsences];
  let addedSupervisorAbsences = 0;
  for (const [sid, morningFlag, afternoonFlag, reason] of packet.sup || []) {
    const existingIdx = nextSupervisorAbsences.findIndex((s) => s.supervisorId === sid);
    if (existingIdx >= 0) {
      const existing = nextSupervisorAbsences[existingIdx];
      nextSupervisorAbsences[existingIdx] = {
        ...existing,
        morning: existing.morning || morningFlag === 1,
        afternoon: existing.afternoon || afternoonFlag === 1,
        reason: existing.reason || reason,
      };
    } else {
      const supMeta = supervisorMap.get(sid);
      nextSupervisorAbsences.push({
        id: `sa_sync_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        supervisorId: sid,
        name: supMeta?.name || sid,
        morning: morningFlag === 1,
        afternoon: afternoonFlag === 1,
        reason,
      });
      addedSupervisorAbsences += 1;
    }
  }

  nextRecords[dateISO] = {
    ...baseRec,
    classChecked: nextChecked,
    studentAbsences: nextAbsences,
    dismissedCarryOverIds: nextDismissed,
    teacherAbsences: nextTeacherAbsences,
    supervisorAbsences: nextSupervisorAbsences,
  };

  return {
    nextState: {
      ...state,
      nextReportNumber: isNewRecord
        ? Math.max(state.nextReportNumber, baseRec.reportNumber + 1)
        : state.nextReportNumber,
      dailyRecords: nextRecords,
    },
    summary: {
      addedStudents,
      keptExistingStudents,
      appliedJustifications,
      addedTeacherAbsences,
      addedSupervisorAbsences,
      date: dateISO,
      sender: packet.sender,
    },
  };
}
