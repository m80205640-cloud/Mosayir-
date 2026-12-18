import JSZip from 'jszip';
import type { AppState } from '../types/attendance';
import {
  resolveAssignments,
  resolveTeachers,
} from './attendanceLogic';

export type CorrectionDayId = 'sunday' | 'monday';
export type CorrectionShift = 'morning' | 'afternoon';

export interface CorrectionTimeSlot {
  index: number;
  id: string;
  label: string;
  shortLabel: string;
  shift: CorrectionShift;
  durationMin: number;
}

// 8 one-hour slots: 08:00–12:00 (4h) + Lunch/Break 12:00–13:00 + 13:00–17:00 (4h)
export const CORRECTION_TIME_SLOTS: CorrectionTimeSlot[] = [
  { index: 0, id: 'm1', label: '08:00 – 09:00', shortLabel: '08:00\n09:00', shift: 'morning', durationMin: 60 },
  { index: 1, id: 'm2', label: '09:00 – 10:00', shortLabel: '09:00\n10:00', shift: 'morning', durationMin: 60 },
  { index: 2, id: 'm3', label: '10:00 – 11:00', shortLabel: '10:00\n11:00', shift: 'morning', durationMin: 60 },
  { index: 3, id: 'm4', label: '11:00 – 12:00', shortLabel: '11:00\n12:00', shift: 'morning', durationMin: 60 },
  { index: 4, id: 'a1', label: '13:00 – 14:00', shortLabel: '13:00\n14:00', shift: 'afternoon', durationMin: 60 },
  { index: 5, id: 'a2', label: '14:00 – 15:00', shortLabel: '14:00\n15:00', shift: 'afternoon', durationMin: 60 },
  { index: 6, id: 'a3', label: '15:00 – 16:00', shortLabel: '15:00\n16:00', shift: 'afternoon', durationMin: 60 },
  { index: 7, id: 'a4', label: '16:00 – 17:00', shortLabel: '16:00\n17:00', shift: 'afternoon', durationMin: 60 },
];

export interface CorrectionSubjectSpec {
  id: string;
  label: string;
  shortLabel: string;
  assignmentKey: string;
  isCore: boolean;
}

export const CORRECTION_SUBJECTS: CorrectionSubjectSpec[] = [
  { id: 'ar', label: 'لغة عربية', shortLabel: 'عربية', assignmentKey: 'لغة عربية', isCore: true },
  { id: 'math', label: 'رياضيات', shortLabel: 'رياضيات', assignmentKey: 'رياضيات', isCore: true },
  { id: 'fr', label: 'فرنسية', shortLabel: 'فرنسية', assignmentKey: 'فرنسية', isCore: true },
  { id: 'en', label: 'إنجليزية', shortLabel: 'إنجليزية', assignmentKey: 'إنجليزية', isCore: true },
  {
    id: 'hg_civ',
    label: 'تاريخ وجغرافيا ومدنية',
    shortLabel: 'تا.جغ.مدنية',
    assignmentKey: 'تاريخ وجغرافيا',
    isCore: false,
  },
  { id: 'sci', label: 'علوم طبيعية', shortLabel: 'علوم ط.', assignmentKey: 'علوم طبيعية', isCore: false },
  { id: 'phys', label: 'فيزياء', shortLabel: 'فيزياء', assignmentKey: 'فيزياء', isCore: false },
  { id: 'isl', label: 'تربية إسلامية', shortLabel: 'إسلامية', assignmentKey: 'تربية إسلامية', isCore: false },
];

export interface MergedHalfSession {
  subjectId: string;
  subjectLabel: string;
  shortSubjectLabel: string;
  teacherId: string;
  teacherName: string;
  half: 1 | 2;
  halfTimeLabel: string;
}

export interface CorrectionCell {
  classId: string;
  subjectId: string;
  subjectLabel: string;
  shortSubjectLabel: string;
  isCore: boolean;
  slotIndex: number;
  slotLabel: string;
  shift: CorrectionShift;
  teacherId: string;
  teacherName: string;
  roomNumber: number;
  roomLabel: string;
  isPairedJoint?: boolean;
  primaryHalfTimeLabel?: string;
  mergedSecondary?: MergedHalfSession;
}

export interface CorrectionClassRow {
  classId: string;
  levelPrefix: '1م' | '2م' | '3م' | '4م';
  roomNumber: number;
  roomLabel: string;
  slots: Array<CorrectionCell | null>; // length 8
}

export interface CorrectionTeacherSummary {
  teacherId: string;
  teacherName: string;
  subjectLabel: string;
  sessionCount: number;
  activeSlotCount: number;
  gapCount: number;
  splitShift: boolean;
  startSlot: number;
  endSlot: number;
  timeRangeLabel: string;
  roomSequenceLabel: string;
  totalRoomJump: number;
  slotsDetail: Array<{
    slotIndex: number;
    slotLabel: string;
    classes: string[];
    rooms: number[];
  }>;
}

export interface CorrectionDaySchedule {
  dayId: CorrectionDayId;
  dayTitle: string;
  levelsSubtitle: string;
  rows: CorrectionClassRow[];
  entries: CorrectionCell[];
  teacherSummaries: CorrectionTeacherSummary[];
  teacherConflicts: number;
  totalTeacherGaps: number;
  splitShiftCount: number;
  avgRoomJump: number;
  coreInMorningCount: number;
  coreTotalCount: number;
  otherInAfternoonCount: number;
  otherTotalCount: number;
}

export interface FullCorrectionPlan {
  sunday: CorrectionDaySchedule;
  monday: CorrectionDaySchedule;
  excludedSubjects: string[];
  totalSessions: number;
  totalTeacherConflicts: number;
  totalTeacherGaps: number;
  totalSplitShifts: number;
}

export function formatHalfTimeLabel(slotIndex: number, half: 1 | 2): string {
  const slot = CORRECTION_TIME_SLOTS[slotIndex] || CORRECTION_TIME_SLOTS[0];
  const [startPart, endPart] = slot.label.split('–').map((s) => s.trim());
  const startHour = startPart.split(':')[0];
  const endHour = endPart.split(':')[0];
  return half === 1 ? `${startHour}:00 – ${startHour}:30` : `${startHour}:30 – ${endHour}:00`;
}

export function normalizeMergedHalfSlots(rows: CorrectionClassRow[]): void {
  const bySlot = new Map<number, CorrectionCell[]>();
  for (const row of rows) {
    for (const cell of row.slots) {
      if (!cell) continue;
      if (cell.mergedSecondary) {
        const list = bySlot.get(cell.slotIndex);
        if (list) list.push(cell);
        else bySlot.set(cell.slotIndex, [cell]);
      } else {
        cell.primaryHalfTimeLabel = undefined;
        cell.isPairedJoint = false;
      }
    }
  }

  for (const [slotIndex, cells] of bySlot.entries()) {
    cells.sort((a, b) => a.roomNumber - b.roomNumber);
    cells.forEach((cell, idx) => {
      if (!cell.mergedSecondary) return;
      const bakHalf: 1 | 2 = idx % 2 === 0 ? 1 : 2;
      const primaryHalf: 1 | 2 = bakHalf === 1 ? 2 : 1;
      cell.mergedSecondary.half = bakHalf;
      cell.mergedSecondary.halfTimeLabel = formatHalfTimeLabel(slotIndex, bakHalf);
      cell.primaryHalfTimeLabel = formatHalfTimeLabel(slotIndex, primaryHalf);
      cell.isPairedJoint = cells.length === 2;
    });
  }
}

export interface CorrectionListLine {
  key: string;
  roomLabel: string;
  roomNumber: number;
  classId: string;
  subjectLabel: string;
  timeLabel: string;
  teacherName: string;
  isMergedHalf: boolean;
}

export function expandCorrectionEntriesToListLines(entries: CorrectionCell[]): CorrectionListLine[] {
  const sorted = [...entries].sort((a, b) => {
    if (a.roomNumber !== b.roomNumber) return a.roomNumber - b.roomNumber;
    return a.slotIndex - b.slotIndex;
  });

  const lines: CorrectionListLine[] = [];
  for (const entry of sorted) {
    if (entry.mergedSecondary) {
      const m = entry.mergedSecondary;
      const pHalf: 1 | 2 = m.half === 1 ? 2 : 1;
      const primaryLine: CorrectionListLine = {
        key: `${entry.classId}-${entry.subjectId}-${entry.slotIndex}-p`,
        roomLabel: entry.roomLabel,
        roomNumber: entry.roomNumber,
        classId: entry.classId,
        subjectLabel: `${entry.subjectLabel} (30 د)`,
        timeLabel: entry.primaryHalfTimeLabel || formatHalfTimeLabel(entry.slotIndex, pHalf),
        teacherName: entry.teacherName,
        isMergedHalf: true,
      };
      const secondaryLine: CorrectionListLine = {
        key: `${entry.classId}-${m.subjectId}-${entry.slotIndex}-s`,
        roomLabel: entry.roomLabel,
        roomNumber: entry.roomNumber,
        classId: entry.classId,
        subjectLabel: `${m.subjectLabel} (30 د)`,
        timeLabel: m.halfTimeLabel,
        teacherName: m.teacherName,
        isMergedHalf: true,
      };
      if (m.half === 1) {
        lines.push(secondaryLine, primaryLine);
      } else {
        lines.push(primaryLine, secondaryLine);
      }
    } else {
      lines.push({
        key: `${entry.classId}-${entry.subjectId}-${entry.slotIndex}`,
        roomLabel: entry.roomLabel,
        roomNumber: entry.roomNumber,
        classId: entry.classId,
        subjectLabel: entry.subjectLabel,
        timeLabel: entry.slotLabel,
        teacherName: entry.teacherName,
        isMergedHalf: false,
      });
    }
  }
  return lines;
}

export interface TeacherDaySessionItem {
  slotIndex: number;
  timeLabel: string;
  classId: string;
  roomNumber: number;
  roomLabel: string;
  subjectLabel: string;
  durationLabel: string;
}

export interface TeacherTwoDaySchedule {
  teacherId: string;
  teacherName: string;
  subjectLabel: string;
  subjectOrder: number;
  sundaySessions: TeacherDaySessionItem[];
  mondaySessions: TeacherDaySessionItem[];
  sundayTimeRange: string;
  mondayTimeRange: string;
  sundayGaps: number;
  mondayGaps: number;
  totalSessions: number;
}

export function buildTeacherTwoDaySchedules(
  plan: FullCorrectionPlan
): TeacherTwoDaySchedule[] {
  const map = new Map<string, TeacherTwoDaySchedule>();
  const subjOrderMap = new Map<string, number>([
    ['لغة عربية', 0],
    ['رياضيات', 1],
    ['فرنسية', 2],
    ['إنجليزية', 3],
    ['تاريخ وجغرافيا ومدنية', 4],
    ['علوم طبيعية', 5],
    ['فيزياء', 6],
    ['تربية إسلامية', 7],
  ]);

  const ensureTeacher = (id: string, name: string, subj: string): TeacherTwoDaySchedule => {
    const existing = map.get(id);
    if (existing) return existing;
    const baseSubj = subj.replace(/\s*\(.*?\)\s*/g, '').trim();
    const created: TeacherTwoDaySchedule = {
      teacherId: id,
      teacherName: name,
      subjectLabel: baseSubj,
      subjectOrder: subjOrderMap.get(baseSubj) ?? 99,
      sundaySessions: [],
      mondaySessions: [],
      sundayTimeRange: '—',
      mondayTimeRange: '—',
      sundayGaps: 0,
      mondayGaps: 0,
      totalSessions: 0,
    };
    map.set(id, created);
    return created;
  };

  const ingestDay = (day: CorrectionDaySchedule, isSunday: boolean) => {
    const summaryMap = new Map(day.teacherSummaries.map((ts) => [ts.teacherId, ts]));
    for (const cell of day.entries) {
      const t = ensureTeacher(cell.teacherId, cell.teacherName, cell.subjectLabel);
      const list = isSunday ? t.sundaySessions : t.mondaySessions;
      if (cell.mergedSecondary) {
        const pHalf: 1 | 2 = cell.mergedSecondary.half === 1 ? 2 : 1;
        list.push({
          slotIndex: cell.slotIndex,
          timeLabel: cell.primaryHalfTimeLabel || formatHalfTimeLabel(cell.slotIndex, pHalf),
          classId: cell.classId,
          roomNumber: cell.roomNumber,
          roomLabel: cell.roomLabel,
          subjectLabel: `${cell.shortSubjectLabel} (30 د)`,
          durationLabel: '30 د',
        });

        const m = cell.mergedSecondary;
        const secT = ensureTeacher(m.teacherId, m.teacherName, m.subjectLabel);
        const secList = isSunday ? secT.sundaySessions : secT.mondaySessions;
        secList.push({
          slotIndex: cell.slotIndex,
          timeLabel: m.halfTimeLabel,
          classId: cell.classId,
          roomNumber: cell.roomNumber,
          roomLabel: cell.roomLabel,
          subjectLabel: `${m.shortSubjectLabel} (30 د + ${cell.shortSubjectLabel})`,
          durationLabel: '30 د',
        });
      } else {
        list.push({
          slotIndex: cell.slotIndex,
          timeLabel: cell.slotLabel,
          classId: cell.classId,
          roomNumber: cell.roomNumber,
          roomLabel: cell.roomLabel,
          subjectLabel: cell.shortSubjectLabel,
          durationLabel: '60 د',
        });
      }
    }

    for (const [tid, ts] of summaryMap.entries()) {
      const t = map.get(tid);
      if (!t) continue;
      if (isSunday) {
        t.sundayTimeRange = ts.timeRangeLabel;
        t.sundayGaps = ts.gapCount;
      } else {
        t.mondayTimeRange = ts.timeRangeLabel;
        t.mondayGaps = ts.gapCount;
      }
    }
  };

  ingestDay(plan.sunday, true);
  ingestDay(plan.monday, false);

  const sortSessions = (arr: TeacherDaySessionItem[]) => {
    arr.sort((a, b) => {
      if (a.slotIndex !== b.slotIndex) return a.slotIndex - b.slotIndex;
      if (a.timeLabel !== b.timeLabel) return a.timeLabel.localeCompare(b.timeLabel);
      return a.roomNumber - b.roomNumber;
    });
  };

  const list = [...map.values()];
  for (const t of list) {
    sortSessions(t.sundaySessions);
    sortSessions(t.mondaySessions);
    t.totalSessions = t.sundaySessions.length + t.mondaySessions.length;
  }

  list.sort((a, b) => {
    if (a.subjectOrder !== b.subjectOrder) return a.subjectOrder - b.subjectOrder;
    return a.teacherName.localeCompare(b.teacherName, 'ar');
  });

  return list;
}

export interface TeacherSlipPair {
  left: TeacherTwoDaySchedule;
  right: TeacherTwoDaySchedule | null;
  maxRows: number;
}

export function paginateTeacherSlipPages(
  teachers: TeacherTwoDaySchedule[],
  maxUnitsPerPage = 32
): TeacherSlipPair[][] {
  const pairs: TeacherSlipPair[] = [];
  for (let i = 0; i < teachers.length; i += 2) {
    const left = teachers[i];
    const right = teachers[i + 1] ?? null;
    const leftRows = Math.max(left.sundaySessions.length || 1, left.mondaySessions.length || 1);
    const rightRows = right
      ? Math.max(right.sundaySessions.length || 1, right.mondaySessions.length || 1)
      : 0;
    pairs.push({
      left,
      right,
      maxRows: Math.max(leftRows, rightRows),
    });
  }

  const pages: TeacherSlipPair[][] = [];
  let current: TeacherSlipPair[] = [];
  let currentUnits = 0;

  for (const pair of pairs) {
    const units = pair.maxRows + 3.2;
    if (current.length > 0 && currentUnits + units > maxUnitsPerPage) {
      pages.push(current);
      current = [pair];
      currentUnits = units;
    } else {
      current.push(pair);
      currentUnits += units;
    }
  }
  if (current.length > 0) {
    pages.push(current);
  }
  return pages;
}

export function paginateTeacherTwoDaySchedules(
  teachers: TeacherTwoDaySchedule[],
  maxWeightPerPage = 32
): TeacherTwoDaySchedule[][] {
  const pages: TeacherTwoDaySchedule[][] = [];
  let current: TeacherTwoDaySchedule[] = [];
  let currentWeight = 0;

  for (const t of teachers) {
    const rowCount = Math.max(t.sundaySessions.length || 1, t.mondaySessions.length || 1);
    const weight = rowCount + 2.8;
    if (current.length > 0 && currentWeight + weight > maxWeightPerPage) {
      pages.push(current);
      current = [t];
      currentWeight = weight;
    } else {
      current.push(t);
      currentWeight += weight;
    }
  }
  if (current.length > 0) {
    pages.push(current);
  }
  return pages;
}

function getLevelPrefix(classId: string): '1م' | '2م' | '3م' | '4م' {
  if (classId.startsWith('4م')) return '4م';
  if (classId.startsWith('3م')) return '3م';
  if (classId.startsWith('2م')) return '2م';
  return '1م';
}

function parseClassOrder(classId: string): number {
  const m = classId.match(/^[1-4]م(\d+)$/);
  return m ? Number(m[1]) : 99;
}

interface TeacherOccurrence {
  cell: CorrectionCell;
  isMergedSecondary: boolean;
  half: 1 | 2 | 0;
  timeLabel: string;
  subjectLabel: string;
  teacherName: string;
}

/**
 * Computes live teacher metrics, conflict counts (down to 30-min half-slots for merged Islamic Ed),
 * gap counts, single-shift compliance for <=4h teachers, and nearest-room route summaries.
 */
export function evaluateCorrectionEntries(
  entries: CorrectionCell[],
  _dayId: CorrectionDayId
): {
  teacherSummaries: CorrectionTeacherSummary[];
  teacherConflicts: number;
  totalTeacherGaps: number;
  splitShiftCount: number;
  avgRoomJump: number;
  coreInMorningCount: number;
  coreTotalCount: number;
  otherInAfternoonCount: number;
  otherTotalCount: number;
} {
  const byTeacher = new Map<string, TeacherOccurrence[]>();
  let coreInMorningCount = 0;
  let coreTotalCount = 0;
  let otherInAfternoonCount = 0;
  let otherTotalCount = 0;

  for (const c of entries) {
    const pList = byTeacher.get(c.teacherId);
    const pOcc: TeacherOccurrence = {
      cell: c,
      isMergedSecondary: false,
      half: c.mergedSecondary ? (c.mergedSecondary.half === 1 ? 2 : 1) : 0,
      timeLabel: c.primaryHalfTimeLabel || c.slotLabel,
      subjectLabel: c.subjectLabel,
      teacherName: c.teacherName,
    };
    if (pList) pList.push(pOcc);
    else byTeacher.set(c.teacherId, [pOcc]);

    if (c.isCore) {
      coreTotalCount += 1;
      if (c.shift === 'morning') coreInMorningCount += 1;
    } else {
      otherTotalCount += 1;
      if (c.shift === 'afternoon') otherInAfternoonCount += 1;
    }

    if (c.mergedSecondary) {
      const m = c.mergedSecondary;
      const mList = byTeacher.get(m.teacherId);
      const mOcc: TeacherOccurrence = {
        cell: c,
        isMergedSecondary: true,
        half: m.half,
        timeLabel: m.halfTimeLabel,
        subjectLabel: `${m.subjectLabel} (مدمج 30د)`,
        teacherName: m.teacherName,
      };
      if (mList) mList.push(mOcc);
      else byTeacher.set(m.teacherId, [mOcc]);

      otherTotalCount += 1;
      if (c.shift === 'afternoon') otherInAfternoonCount += 1;
    }
  }

  let teacherConflicts = 0;
  let totalTeacherGaps = 0;
  let splitShiftCount = 0;
  let totalDist = 0;
  let totalHops = 0;
  const teacherSummaries: CorrectionTeacherSummary[] = [];

  for (const [teacherId, occs] of byTeacher.entries()) {
    const bySlot = new Map<number, TeacherOccurrence[]>();
    let morningSlots = 0;
    let afternoonSlots = 0;

    for (const o of occs) {
      const sl = bySlot.get(o.cell.slotIndex);
      if (sl) sl.push(o);
      else {
        bySlot.set(o.cell.slotIndex, [o]);
        if (o.cell.shift === 'morning') morningSlots += 1;
        else afternoonSlots += 1;
      }
    }

    const sortedSlots = [...bySlot.keys()].sort((a, b) => a - b);
    const first = sortedSlots[0] ?? 0;
    const last = sortedSlots[sortedSlots.length - 1] ?? 0;
    const gapCount = sortedSlots.length === 0 ? 0 : last - first + 1 - sortedSlots.length;
    totalTeacherGaps += gapCount;

    const fullEquivalentCount = occs.reduce(
      (sum, o) => sum + (o.half === 0 ? 1 : 0.5),
      0
    );
    const splitShift =
      fullEquivalentCount <= 4 && sortedSlots.length <= 4 && morningSlots > 0 && afternoonSlots > 0;
    if (splitShift) splitShiftCount += 1;

    const slotsDetail: CorrectionTeacherSummary['slotsDetail'] = [];
    let teacherJump = 0;
    let prevRoom = -1;
    const routeParts: string[] = [];

    for (const sl of sortedSlots) {
      const items = bySlot.get(sl)!;
      const hasHalf = items.some((it) => it.half !== 0);
      if (hasHalf) {
        items.sort((a, b) => a.half - b.half || a.cell.roomNumber - b.cell.roomNumber);
        let h1 = 0;
        let h2 = 0;
        for (const it of items) {
          if (it.half === 0) {
            h1 += 1;
            h2 += 1;
          } else if (it.half === 1) {
            h1 += 1;
          } else {
            h2 += 1;
          }
        }
        teacherConflicts += Math.max(0, h1 - 1) + Math.max(0, h2 - 1);
        for (const it of items) {
          if (prevRoom !== -1) {
            const jump = Math.abs(it.cell.roomNumber - prevRoom);
            teacherJump += jump;
            totalDist += jump;
            totalHops += 1;
          }
          prevRoom = it.cell.roomNumber;
        }
        routeParts.push(
          items
            .map((it) => `ق${it.cell.roomNumber} (${it.timeLabel.split('–')[0].trim()})`)
            .join(' ← ')
        );
      } else {
        items.sort((a, b) => a.cell.roomNumber - b.cell.roomNumber);
        if (items.length > 1) {
          teacherConflicts += items.length - 1;
        }
        const avgR = items.reduce((s, o) => s + o.cell.roomNumber, 0) / items.length;
        if (prevRoom !== -1) {
          const jump = Math.abs(avgR - prevRoom);
          teacherJump += jump;
          totalDist += jump;
          totalHops += 1;
        }
        prevRoom = avgR;
        routeParts.push(
          items.length > 1
            ? `ق${items.map((o) => o.cell.roomNumber).join('+ق')}`
            : `ق${items[0].cell.roomNumber}`
        );
      }

      slotsDetail.push({
        slotIndex: sl,
        slotLabel: CORRECTION_TIME_SLOTS[sl].label,
        classes: items.map((o) => o.cell.classId),
        rooms: items.map((o) => o.cell.roomNumber),
      });
    }

    const firstItems = [...(bySlot.get(first) || [])].sort((a, b) => a.half - b.half);
    const lastItems = [...(bySlot.get(last) || [])].sort((a, b) => a.half - b.half);
    const startTime =
      firstItems[0]?.half
        ? firstItems[0].timeLabel.split('–')[0].trim()
        : CORRECTION_TIME_SLOTS[first]?.label.split('–')[0].trim() || '08:00';
    const lastIt = lastItems[lastItems.length - 1];
    const endTime =
      lastIt?.half
        ? lastIt.timeLabel.split('–')[1].trim()
        : CORRECTION_TIME_SLOTS[last]?.label.split('–')[1].trim() || '17:00';

    const cleanSubject = occs[0].subjectLabel.replace(/\s*\(مدمج 30د\)/, '').trim();
    teacherSummaries.push({
      teacherId,
      teacherName: occs[0].teacherName,
      subjectLabel: cleanSubject,
      sessionCount: occs.length,
      activeSlotCount: sortedSlots.length,
      gapCount,
      splitShift,
      startSlot: first,
      endSlot: last,
      timeRangeLabel: `${startTime} – ${endTime}`,
      roomSequenceLabel: routeParts.join(' ← '),
      totalRoomJump: Math.round(teacherJump * 10) / 10,
      slotsDetail,
    });
  }

  // Sort teachers: highest session count first (finishing early), then earliest start, then Arabic name
  teacherSummaries.sort((a, b) => {
    if (b.sessionCount !== a.sessionCount) return b.sessionCount - a.sessionCount;
    if (a.startSlot !== b.startSlot) return a.startSlot - b.startSlot;
    return a.teacherName.localeCompare(b.teacherName, 'ar');
  });

  const avgRoomJump = totalHops > 0 ? Math.round((totalDist / totalHops) * 100) / 100 : 0;
  return {
    teacherSummaries,
    teacherConflicts,
    totalTeacherGaps,
    splitShiftCount,
    avgRoomJump,
    coreInMorningCount,
    coreTotalCount,
    otherInAfternoonCount,
    otherTotalCount,
  };
}

interface InternalTask {
  ci: number;
  si: number;
  tx: number;
  isCore: boolean;
  room: number;
  classId: string;
  hasMergedBak: boolean;
  pinnedSlot?: number;
}

function solveDaySchedule(params: {
  dayId: CorrectionDayId;
  dayTitle: string;
  levelsSubtitle: string;
  orderedClassRooms: Array<{ classId: string; roomNumber: number }>;
  state: AppState;
}): CorrectionDaySchedule {
  const { dayId, dayTitle, levelsSubtitle, orderedClassRooms, state } = params;
  const SLOTS = CORRECTION_TIME_SLOTS.length; // 8
  const teachers = resolveTeachers(state);
  const assignments = resolveAssignments(state);
  const teacherMap = new Map(teachers.map((t) => [t.id, t]));

  const classIds = orderedClassRooms.map((x) => x.classId);
  const roomByClass = new Map(orderedClassRooms.map((x) => [x.classId, x.roomNumber]));
  const N = classIds.length;

  const teacherIds: string[] = [];
  const tidToIdx = new Map<string, number>();
  const teacherLoad: number[] = [];

  let bakTx = -1;
  let bakTid = '';
  let bakName = 'أستاذ(ة) التربية الإسلامية';

  const getTeacherIdx = (tid: string): number => {
    let tx = tidToIdx.get(tid);
    if (tx === undefined) {
      tx = teacherIds.length;
      tidToIdx.set(tid, tx);
      teacherIds.push(tid);
      teacherLoad.push(0);
    }
    teacherLoad[tx] += 1;
    return tx;
  };

  interface RawTaskSpec {
    ci: number;
    si: number;
    tx: number;
    isCore: boolean;
    room: number;
    classId: string;
    isBakSlot: boolean;
  }

  const resolvedSlotTids: string[][] = Array.from({ length: N }, () => []);
  const islCounts = new Map<string, number>();

  for (let ci = 0; ci < N; ci++) {
    const classId = classIds[ci];
    for (let si = 0; si < CORRECTION_SUBJECTS.length; si++) {
      const subj = CORRECTION_SUBJECTS[si];
      let tid = assignments[`${classId}::${subj.assignmentKey}`];

      if (!tid || !teacherMap.has(tid)) {
        const dayCounts = new Map<string, number>();
        for (const c of classIds) {
          const existing = assignments[`${c}::${subj.assignmentKey}`];
          if (existing && teacherMap.has(existing)) {
            dayCounts.set(existing, (dayCounts.get(existing) || 0) + 1);
          }
        }
        const dayCandidates = [...dayCounts.entries()].sort((a, b) => a[1] - b[1]);
        if (dayCandidates.length > 0) {
          tid = dayCandidates[0][0];
        } else {
          const anySubjTeacher = teachers.find((t) => t.subject === subj.assignmentKey);
          tid = anySubjTeacher ? anySubjTeacher.id : `unassigned_${classId}_${subj.id}`;
        }
      }

      resolvedSlotTids[ci][si] = tid;
      if (subj.id === 'isl' && teacherMap.has(tid)) {
        islCounts.set(tid, (islCounts.get(tid) || 0) + 1);
      }
    }
  }

  const overloadedIsl = [...islCounts.entries()].sort((a, b) => b[1] - a[1])[0];
  const targetIslTid = overloadedIsl && overloadedIsl[1] > SLOTS ? overloadedIsl[0] : '';

  const rawByClass: RawTaskSpec[][] = [];
  const bakClassIndices: number[] = [];

  for (let ci = 0; ci < N; ci++) {
    const classId = classIds[ci];
    const room = roomByClass.get(classId) || ci + 1;
    rawByClass[ci] = [];

    for (let si = 0; si < CORRECTION_SUBJECTS.length; si++) {
      const subj = CORRECTION_SUBJECTS[si];
      const tid = resolvedSlotTids[ci][si];
      const teacherName = teacherMap.get(tid)?.name || 'أستاذ المادة';
      const isBakSlot = subj.id === 'isl' && !!targetIslTid && tid === targetIslTid;
      if (isBakSlot) {
        bakTid = tid;
        bakName = teacherName;
        bakTx = getTeacherIdx(tid);
        bakClassIndices.push(ci);
      }

      const tx = isBakSlot ? bakTx : getTeacherIdx(tid);
      rawByClass[ci].push({
        ci,
        si,
        tx,
        isCore: subj.isCore,
        room,
        classId,
        isBakSlot,
      });
    }
  }

  // When an Islamic Education teacher covers <= SLOTS classes, every class gets 1 FULL HOUR (0 merges).
  // When covering > SLOTS classes (e.g. 10 classes in 8 slots), 6 classes get 1 FULL HOUR and 2 adjacent pairs (4 classes)
  // perform synchronized same-slot room swapping (30+30) with zero waiting for either teacher.
  interface MergeConfig {
    mergedSet: Set<number>;
    pairs: Array<[number, number]>;
  }
  const candidateMergeConfigs: MergeConfig[] = [];
  if (bakClassIndices.length <= SLOTS) {
    candidateMergeConfigs.push({ mergedSet: new Set<number>(), pairs: [] });
  } else {
    // Build adjacent 1م pairs: [1م1,1م2], [1م3,1م4], [1م5,1م6], [1م7,1م8], [1م9,1م10]
    const pairs: Array<[number, number]> = [];
    for (let i = 0; i + 1 < bakClassIndices.length; i += 2) {
      pairs.push([bakClassIndices[i], bakClassIndices[i + 1]]);
    }
    const extraPairsNeeded = Math.ceil((bakClassIndices.length - SLOTS) / 1);
    if (extraPairsNeeded >= 2 && pairs.length >= 2) {
      for (let i = 0; i < pairs.length; i++) {
        for (let j = i + 1; j < pairs.length; j++) {
          candidateMergeConfigs.push({
            mergedSet: new Set<number>([pairs[i][0], pairs[i][1], pairs[j][0], pairs[j][1]]),
            pairs: [pairs[i], pairs[j]],
          });
        }
      }
    } else {
      candidateMergeConfigs.push({ mergedSet: new Set<number>(), pairs: [] });
    }
  }

  const T = teacherIds.length;
  // Empty slot (only in the 4 Monday merged classes) is strictly 16:00–17:00 (end of day, no midday student gap)
  const isAllowedEmptySlot = (s: number) => s === 7;
  // Capacity tracking:
  // tSlotItems[tx][s]: number of classes (rooms) teacher tx visits in slot s.
  // tMergedItems[tx][s]: number of 30-min merged classes teacher tx visits in slot s (paired = 2 at same slot!).
  // bakHalfUnits[s]: 30-min half units for the overloaded Islamic Education teacher (full 1h = 2, merged 30m = 1, max 2 per slot).
  const tSlotItems = Array.from({ length: T }, () => new Int32Array(SLOTS));
  const tMergedItems = Array.from({ length: T }, () => new Int32Array(SLOTS));
  const bakHalfUnits = new Int32Array(SLOTS);
  const tRoomSum = Array.from({ length: T }, () => new Int32Array(SLOTS));
  const effectiveHalfLoad = new Int32Array(T);
  const target2hMask = new Uint8Array(T);
  const twinOfClass = new Int32Array(N).fill(-1);

  const taskTeachers = (tk: InternalTask): number[] =>
    tk.hasMergedBak && bakTx >= 0 ? [tk.tx, bakTx] : [tk.tx];

  const evalTeacherPhase1 = (tx: number) => {
    const c = tSlotItems[tx];
    const mArr = tMergedItems[tx];
    const isBak = tx === bakTx;
    let conf = 0;
    let orphanHalves = 0;
    let first = -1;
    let last = -1;
    let active = 0;
    let ma = 0;
    let aa = 0;

    for (let s = 0; s < SLOTS; s++) {
      const k = c[s];
      if (k > 0) {
        active += 1;
        if (first === -1) first = s;
        last = s;
        if (s < 4) ma += 1;
        else aa += 1;
        if (isBak) {
          const u = bakHalfUnits[s];
          if (u > 2) conf += u - 2;
          if (u === 1) orphanHalves += 1;
        } else {
          const m = mArr[s];
          const f = k - m;
          const u = f * 2 + m;
          if (u > 2) conf += u - 2;
          if (m === 1) orphanHalves += 1;
        }
      }
    }

    const gaps = first === -1 ? 0 : last - first + 1 - active;
    const effHalf = effectiveHalfLoad[tx] > 0 ? effectiveHalfLoad[tx] : teacherLoad[tx] * 2;
    const splits = !isBak && effHalf <= 8 && ma > 0 && aa > 0 ? 1 : 0;
    const target2hMiss =
      !isBak && target2hMask[tx]
        ? (c[2] === 0 ? 1 : 0) + (c[3] === 0 ? 1 : 0)
        : 0;
    const twoHourFrac =
      !isBak && effHalf === 4
        ? gaps > 0 || splits > 0
          ? 5
          : first === 2
            ? 0
            : first === 6 || first === 0
              ? 1
              : 3
        : 0;
    const score =
      conf * 28 +
      orphanHalves * 22 +
      splits * 16 +
      gaps * 12 +
      target2hMiss * 7 +
      twoHourFrac * 1.5;
    return { conf, orphanHalves, splits, target2hMiss, gaps, twoHourFrac, score };
  };

  let bestPhase1Grid: Array<Array<InternalTask | null>> = [];
  let bestClassTasks: Array<Array<InternalTask | null>> = [];
  let bestMergePairByClass: Array<{ frTask: InternalTask; enTask: InternalTask } | null> = [];
  let bestMergeIsFr: boolean[] = [];
  let bestMergePairs: Array<[number, number]> = [];
  let bestEffectiveHalfLoad = new Int32Array(T);
  let bestTarget2hMask = new Uint8Array(T);
  let bestConf = 9999;
  let bestOrphans = 9999;
  let bestSplits = 9999;
  let bestTarget2hMiss = 9999;
  let bestGaps = 9999;
  let bestTwoHourFrac = 9999;

  const ITERS = 55000;
  const reheatPeriod = 18333;
  const startTemp = 24;
  const tempDecay = 0.002;
  const targetMinGaps = dayId === 'sunday' ? 1 : 0;
  const seedsPerConfig =
    dayId === 'sunday'
      ? [285097, 15851, 99123, 44317]
      : [340530, 77119, 912341, 128903];

  // Use the confirmed optimal English twin-swap configuration:
  // #1: (pair 2) + (pair 1) -> reduces 5h loads to 4h single-shift when applicable
  // #2: fallback pair combination if #1 has conflicts/splits
  if (dayId === 'monday' && candidateMergeConfigs.length >= 10) {
    const curated = [candidateMergeConfigs[1], candidateMergeConfigs[0]].filter(Boolean);
    if (curated.length > 0) {
      candidateMergeConfigs.splice(0, candidateMergeConfigs.length, ...curated);
    }
  }

  // Reusable zero-allocation scratch buffers for Phase 1 hot loops
  const chainMask = new Uint8Array(N);
  const queueArr = new Int32Array(N);
  const uniqBuf = new Int32Array(T);
  const seenTeacherStamp = new Int32Array(T);
  let stamp = 1;

  outerLoop: for (let cfgIdx = 0; cfgIdx < candidateMergeConfigs.length; cfgIdx++) {
    const mergedClassSet = candidateMergeConfigs[cfgIdx].mergedSet;
    const cfgPairs = candidateMergeConfigs[cfgIdx].pairs;
    twinOfClass.fill(-1);
    for (const [cA, cB] of cfgPairs) {
      twinOfClass[cA] = cB;
      twinOfClass[cB] = cA;
    }

    for (let sIdx = 0; sIdx < seedsPerConfig.length; sIdx++) {
      let seed = seedsPerConfig[sIdx] + cfgIdx * 9973;
      const rand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };

      const classTasks: Array<Array<InternalTask | null>> = new Array(N);
      const mergePairByClass: Array<{ frTask: InternalTask; enTask: InternalTask } | null> =
        new Array(N).fill(null);

      // Build tasks & compute exact active teacher load for 1-hour pinning
      const activeClassCounts = new Int32Array(T);
      for (let ci = 0; ci < N; ci++) {
        const isMergedClass = mergedClassSet.has(ci);
        for (const r of rawByClass[ci]) {
          if (r.isBakSlot && isMergedClass) continue;
          activeClassCounts[r.tx] += 1;
        }
      }

      effectiveHalfLoad.fill(0);
      for (let ci = 0; ci < N; ci++) {
        const isMergedClass = mergedClassSet.has(ci);
        classTasks[ci] = [];
        let frTask: InternalTask | null = null;
        let enTask: InternalTask | null = null;

        for (const r of rawByClass[ci]) {
          if (r.isBakSlot && isMergedClass) continue;
          const isSingleHourTeacher = !r.isBakSlot && activeClassCounts[r.tx] === 1;
          const tk: InternalTask = {
            ci: r.ci,
            si: r.si,
            tx: r.tx,
            isCore: r.isCore,
            room: r.room,
            classId: r.classId,
            hasMergedBak: false,
            pinnedSlot: isSingleHourTeacher ? 3 : undefined, // 11:00–12:00 strictly
          };
          const subjId = CORRECTION_SUBJECTS[r.si].id;
          if (subjId === 'fr') frTask = tk;
          if (subjId === 'en') enTask = tk;
          classTasks[ci].push(tk);
        }

        if (isMergedClass && frTask && enTask) {
          // Prefer merging with non-pinned language teacher (never steal 11:00–12:00 pinned French slot)
          if (frTask.pinnedSlot !== undefined && enTask.pinnedSlot === undefined) {
            enTask.hasMergedBak = true;
          } else if (enTask.pinnedSlot !== undefined && frTask.pinnedSlot === undefined) {
            frTask.hasMergedBak = true;
          } else {
            // English on pure-English pairs (1م1↔1م2, 1م3↔1م4, 1م5↔1م6, 1م9↔1م10), French on 1م7↔1م8
            const cid = classIds[ci];
            const useFr = cid === '1م7' || cid === '1م8';
            frTask.hasMergedBak = useFr;
            enTask.hasMergedBak = !useFr;
          }
          mergePairByClass[ci] = { frTask, enTask };
        }

        for (const tk of classTasks[ci]) {
          if (!tk) continue;
          if (tk.hasMergedBak) {
            effectiveHalfLoad[tk.tx] += 1;
            if (bakTx >= 0) effectiveHalfLoad[bakTx] += 1;
          } else {
            effectiveHalfLoad[tk.tx] += 2;
          }
        }

        while (classTasks[ci].length < SLOTS) {
          classTasks[ci].push(null);
        }
      }

      // Determine via exact Hall bipartite matching on slot 3 (11:00–12:00) which 2-hour teachers
      // can take 10:00–12:00 without starving any >=5h teacher of a free class at 11:00–12:00.
      target2hMask.fill(0);
      {
        const s3ClassOptions: number[][] = Array.from({ length: T }, () => []);
        const pinned3Class = new Int32Array(T).fill(-1);
        for (let ci = 0; ci < N; ci++) {
          for (const tk of classTasks[ci]) {
            if (!tk) continue;
            if (tk.pinnedSlot === 3) {
              pinned3Class[tk.tx] = ci;
            }
            if (!tk.hasMergedBak) {
              s3ClassOptions[tk.tx].push(ci);
            }
          }
        }
        const maxMatchedTeachers: number[] = [];
        for (let tx = 0; tx < T; tx++) {
          if (pinned3Class[tx] >= 0) maxMatchedTeachers.push(tx);
        }
        if (bakTx >= 0 && bakClassIndices.length >= SLOTS) {
          maxMatchedTeachers.push(bakTx);
        }
        for (let tx = 0; tx < T; tx++) {
          if (pinned3Class[tx] < 0 && tx !== bakTx && effectiveHalfLoad[tx] >= 10) {
            maxMatchedTeachers.push(tx);
          }
        }

        const canMatchAllS3 = (teachersToMatch: number[]): boolean => {
          const roomOwner = new Int32Array(N).fill(-1);
          const aug = (u: number, seen: Uint8Array): boolean => {
            const opts = pinned3Class[u] >= 0 ? [pinned3Class[u]] : s3ClassOptions[u];
            for (const c of opts) {
              if (seen[c]) continue;
              seen[c] = 1;
              if (roomOwner[c] === -1 || aug(roomOwner[c], seen)) {
                roomOwner[c] = u;
                return true;
              }
            }
            return false;
          };
          for (const u of teachersToMatch) {
            if (!aug(u, new Uint8Array(N))) return false;
          }
          return true;
        };

        // Keep maximum feasible subset of big/pinned teachers (e.g., Sunday leaves 1 unavoidable gap in 4م6/7)
        const baseMatched: number[] = [];
        for (const u of maxMatchedTeachers) {
          const trial = [...baseMatched, u];
          if (canMatchAllS3(trial)) {
            baseMatched.push(u);
          }
        }

        for (let tx = 0; tx < T; tx++) {
          if (tx === bakTx || effectiveHalfLoad[tx] !== 4) continue;
          if (s3ClassOptions[tx].length !== 2) continue;
          const nextList = [...baseMatched, tx];
          if (canMatchAllS3(nextList)) {
            baseMatched.push(tx);
            target2hMask[tx] = 1;
          }
        }
      }

      // Initialize grid respecting pinnedSlot === 3 (11:00–12:00), feasible target2hMask teachers at [2, 3] (10:00–12:00),
      // synchronized twin pairs placed in the SAME slot, and allowed empty slot 7 (16:00–17:00).
      const grid: Array<Array<InternalTask | null>> = new Array(N);
      const placedMerged = new Uint8Array(N);
      for (let ci = 0; ci < N; ci++) {
        grid[ci] = new Array(SLOTS).fill(null);
        for (const tk of classTasks[ci]) {
          if (tk && tk.pinnedSlot !== undefined) {
            grid[ci][tk.pinnedSlot] = tk;
          }
        }
      }

      const prePlaced2h = new Set<InternalTask>();
      const pinTarget2h = sIdx < 2;
      const tasksByTeacher: InternalTask[][] = Array.from({ length: T }, () => []);
      for (let ci = 0; ci < N; ci++) {
        for (const tk of classTasks[ci]) {
          if (tk && !tk.hasMergedBak && tk.pinnedSlot === undefined) {
            tasksByTeacher[tk.tx].push(tk);
          }
        }
      }
      for (let tx = 0; tx < T; tx++) {
        if (!target2hMask[tx] || tasksByTeacher[tx].length !== 2) continue;
        const [tA, tB] = tasksByTeacher[tx];
        const canAB = grid[tA.ci][2] === null && grid[tB.ci][3] === null;
        const canBA = grid[tB.ci][2] === null && grid[tA.ci][3] === null;
        let pickFirst2: InternalTask | null = null;
        let pickSecond3: InternalTask | null = null;
        if (canAB && canBA) {
          if (rand() < 0.5) {
            pickFirst2 = tA;
            pickSecond3 = tB;
          } else {
            pickFirst2 = tB;
            pickSecond3 = tA;
          }
        } else if (canAB) {
          pickFirst2 = tA;
          pickSecond3 = tB;
        } else if (canBA) {
          pickFirst2 = tB;
          pickSecond3 = tA;
        }
        if (pickFirst2 && pickSecond3) {
          grid[pickFirst2.ci][2] = pickFirst2;
          grid[pickSecond3.ci][3] = pickSecond3;
          if (pinTarget2h) {
            pickFirst2.pinnedSlot = 2;
            pickSecond3.pinnedSlot = 3;
          }
          prePlaced2h.add(pickFirst2);
          prePlaced2h.add(pickSecond3);
        }
      }

      for (const [cA, cB] of cfgPairs) {
        const mA = classTasks[cA].find((tk) => tk && tk.hasMergedBak);
        const mB = classTasks[cB].find((tk) => tk && tk.hasMergedBak);
        if (mA && mB && mA.pinnedSlot === undefined && mB.pinnedSlot === undefined) {
          const sharedCandidates: number[] = [];
          for (let sl = 0; sl < SLOTS - 1; sl++) {
            if (grid[cA][sl] === null && grid[cB][sl] === null) {
              sharedCandidates.push(sl);
            }
          }
          if (sharedCandidates.length > 0) {
            const pickSlot = sharedCandidates[Math.floor(rand() * sharedCandidates.length)];
            grid[cA][pickSlot] = mA;
            grid[cB][pickSlot] = mB;
            placedMerged[cA] = 1;
            placedMerged[cB] = 1;
          }
        }
      }

      for (let ci = 0; ci < N; ci++) {
        const row = grid[ci];
        const freeSlots: number[] = [];
        const unpinned: InternalTask[] = [];
        let nullCount = 0;

        for (const tk of classTasks[ci]) {
          if (!tk) nullCount += 1;
          else if (tk.pinnedSlot !== undefined) continue;
          else if (tk.hasMergedBak && placedMerged[ci]) continue;
          else if (prePlaced2h.has(tk)) continue;
          else unpinned.push(tk);
        }

        for (let sl = 0; sl < SLOTS; sl++) {
          if (row[sl] === null) freeSlots.push(sl);
        }

        // Put nulls at slot 7 (16:00–17:00) strictly so students never have mid-day gaps
        if (nullCount > 0 && row[7] === null) {
          const idx7 = freeSlots.indexOf(7);
          if (idx7 >= 0) {
            freeSlots.splice(idx7, 1);
          }
        }

        for (let i = unpinned.length - 1; i > 0; i--) {
          const j = Math.floor(rand() * (i + 1));
          const tmp = unpinned[i];
          unpinned[i] = unpinned[j];
          unpinned[j] = tmp;
        }
        for (let i = 0; i < unpinned.length && i < freeSlots.length; i++) {
          row[freeSlots[i]] = unpinned[i];
        }
      }

      for (let tx = 0; tx < T; tx++) {
        tSlotItems[tx].fill(0);
        tMergedItems[tx].fill(0);
      }
      bakHalfUnits.fill(0);
      for (let ci = 0; ci < N; ci++) {
        for (let sl = 0; sl < SLOTS; sl++) {
          const tk = grid[ci][sl];
          if (!tk) continue;
          tSlotItems[tk.tx][sl] += 1;
          if (tk.hasMergedBak) tMergedItems[tk.tx][sl] += 1;
          if (tk.tx === bakTx) bakHalfUnits[sl] += 2;
          else if (tk.hasMergedBak && bakTx >= 0) {
            tSlotItems[bakTx][sl] += 1;
            tMergedItems[bakTx][sl] += 1;
            bakHalfUnits[sl] += 1;
          }
        }
      }

      const tcArr = new Float64Array(T);
      const tConfArr = new Int32Array(T);
      const tOrphArr = new Int32Array(T);
      const tSplitArr = new Int32Array(T);
      const tTarget2hArr = new Int32Array(T);
      const tGapArr = new Int32Array(T);
      const tTwoHArr = new Float64Array(T);
      let totalScore = 0;
      let totalConf = 0;
      let totalOrphans = 0;
      let totalSplits = 0;
      let totalTarget2hMiss = 0;
      let totalGaps = 0;
      let totalTwoH = 0;

      for (let tx = 0; tx < T; tx++) {
        const res = evalTeacherPhase1(tx);
        tConfArr[tx] = res.conf;
        tOrphArr[tx] = res.orphanHalves;
        tSplitArr[tx] = res.splits;
        tTarget2hArr[tx] = res.target2hMiss;
        tGapArr[tx] = res.gaps;
        tTwoHArr[tx] = res.twoHourFrac;
        tcArr[tx] = res.score;
        totalConf += res.conf;
        totalOrphans += res.orphanHalves;
        totalSplits += res.splits;
        totalTarget2hMiss += res.target2hMiss;
        totalGaps += res.gaps;
        totalTwoH += res.twoHourFrac;
        totalScore += res.score;
      }

      const isBetterPhase1 = () =>
        totalConf < bestConf ||
        (totalConf === bestConf &&
          (totalOrphans < bestOrphans ||
            (totalOrphans === bestOrphans &&
              (totalSplits < bestSplits ||
                (totalSplits === bestSplits &&
                  (totalTarget2hMiss < bestTarget2hMiss ||
                    (totalTarget2hMiss === bestTarget2hMiss &&
                      (totalGaps < bestGaps ||
                        (totalGaps === bestGaps && totalTwoH < bestTwoHourFrac)))))))));

      if (bestPhase1Grid.length === 0 || isBetterPhase1()) {
        bestConf = totalConf;
        bestOrphans = totalOrphans;
        bestSplits = totalSplits;
        bestTarget2hMiss = totalTarget2hMiss;
        bestGaps = totalGaps;
        bestTwoHourFrac = totalTwoH;
        bestPhase1Grid = grid.map((rw) => [...rw]);
        bestClassTasks = classTasks;
        bestMergePairByClass = mergePairByClass;
        bestMergeIsFr = mergePairByClass.map((mp) => (mp ? mp.frTask.hasMergedBak : true));
        bestMergePairs = cfgPairs;
        bestEffectiveHalfLoad = new Int32Array(effectiveHalfLoad);
        bestTarget2hMask = new Uint8Array(target2hMask);
      }

      const addTaskP1 = (tk: InternalTask | null, sl: number, sign: 1 | -1) => {
        if (!tk) return;
        tSlotItems[tk.tx][sl] += sign;
        if (tk.hasMergedBak) tMergedItems[tk.tx][sl] += sign;
        if (tk.tx === bakTx) bakHalfUnits[sl] += sign * 2;
        else if (tk.hasMergedBak && bakTx >= 0) {
          tSlotItems[bakTx][sl] += sign;
          tMergedItems[bakTx][sl] += sign;
          bakHalfUnits[sl] += sign;
        }
      };

      for (let it = 0; it < ITERS && totalScore > 0; it++) {
        const cycle = (it % reheatPeriod) / reheatPeriod;
        const temp = startTemp * Math.pow(tempDecay, cycle);
        const mv = rand();

        if (mv < 0.44) {
          // Kempe-chain swap across s1 and s2 (zero-allocation, 50% guided toward penalized teachers)
          let startCi = Math.floor(rand() * N);
          if (rand() < 0.5) {
            let badCount = 0;
            for (let t = 0; t < T; t++) if (tcArr[t] > 0) badCount++;
            if (badCount > 0) {
              let pick = Math.floor(rand() * badCount);
              let targetT = -1;
              for (let t = 0; t < T; t++) {
                if (tcArr[t] > 0) {
                  if (pick === 0) {
                    targetT = t;
                    break;
                  }
                  pick--;
                }
              }
              if (targetT !== -1) {
                for (let c = 0; c < N; c++) {
                  let found = false;
                  for (let s = 0; s < SLOTS; s++) {
                    const tk = grid[c][s];
                    if (tk && (tk.tx === targetT || (tk.hasMergedBak && targetT === bakTx))) {
                      startCi = c;
                      found = true;
                      break;
                    }
                  }
                  if (found && rand() < 0.4) break;
                }
              }
            }
          }
          const s1 = Math.floor(rand() * SLOTS);
          let s2 = Math.floor(rand() * (SLOTS - 1));
          if (s2 >= s1) s2 += 1;

          chainMask.fill(0);
          chainMask[startCi] = 1;
          queueArr[0] = startCi;
          let qLen = 1;
          let qi = 0;
          stamp = (stamp + 1) | 0;
          if (stamp === 0) {
            seenTeacherStamp.fill(0);
            stamp = 1;
          }
          let uniqLen = 0;

          while (qi < qLen && qLen < N) {
            const c = queueArr[qi++];
            const k1 = grid[c][s1];
            const k2 = grid[c][s2];
            const k1tx = k1 ? k1.tx : -1;
            const k1b = k1 && k1.hasMergedBak ? bakTx : -1;
            const k2tx = k2 ? k2.tx : -1;
            const k2b = k2 && k2.hasMergedBak ? bakTx : -1;
            if (k1tx >= 0 && seenTeacherStamp[k1tx] !== stamp) {
              seenTeacherStamp[k1tx] = stamp;
              uniqBuf[uniqLen++] = k1tx;
            }
            if (k1b >= 0 && seenTeacherStamp[k1b] !== stamp) {
              seenTeacherStamp[k1b] = stamp;
              uniqBuf[uniqLen++] = k1b;
            }
            if (k2tx >= 0 && seenTeacherStamp[k2tx] !== stamp) {
              seenTeacherStamp[k2tx] = stamp;
              uniqBuf[uniqLen++] = k2tx;
            }
            if (k2b >= 0 && seenTeacherStamp[k2b] !== stamp) {
              seenTeacherStamp[k2b] = stamp;
              uniqBuf[uniqLen++] = k2b;
            }

            if (k1?.hasMergedBak || k2?.hasMergedBak) {
              const tw = twinOfClass[c];
              if (tw >= 0 && !chainMask[tw]) {
                chainMask[tw] = 1;
                queueArr[qLen++] = tw;
              }
            }

            for (let other = 0; other < N; other++) {
              if (chainMask[other]) continue;
              const o1 = grid[other][s1];
              const o2 = grid[other][s2];
              const o1tx = o1 ? o1.tx : -1;
              const o1b = o1 && o1.hasMergedBak ? bakTx : -1;
              const o2tx = o2 ? o2.tx : -1;
              const o2b = o2 && o2.hasMergedBak ? bakTx : -1;
              const hit1 =
                (o1tx >= 0 && (o1tx === k2tx || o1tx === k2b)) ||
                (o1b >= 0 && (o1b === k2tx || o1b === k2b));
              const hit2 =
                (o2tx >= 0 && (o2tx === k1tx || o2tx === k1b)) ||
                (o2b >= 0 && (o2b === k1tx || o2b === k1b));
              if (hit1 || hit2) {
                chainMask[other] = 1;
                queueArr[qLen++] = other;
              }
            }
          }

          if (qLen === N || uniqLen === 0) continue;
          let touchesBlocked = false;
          for (let i = 0; i < qLen; i++) {
            const c = queueArr[i];
            const a = grid[c][s1];
            const b = grid[c][s2];
            if (a?.pinnedSlot !== undefined || b?.pinnedSlot !== undefined) {
              touchesBlocked = true;
              break;
            }
            if ((!a || !b) && !(isAllowedEmptySlot(s1) && isAllowedEmptySlot(s2))) {
              touchesBlocked = true;
              break;
            }
          }
          if (touchesBlocked) continue;

          let oldS = 0;
          for (let i = 0; i < uniqLen; i++) oldS += tcArr[uniqBuf[i]];

          for (let i = 0; i < qLen; i++) {
            const c = queueArr[i];
            const a = grid[c][s1];
            const b = grid[c][s2];
            grid[c][s1] = b;
            grid[c][s2] = a;
            addTaskP1(a, s1, -1);
            addTaskP1(a, s2, 1);
            addTaskP1(b, s2, -1);
            addTaskP1(b, s1, 1);
          }

          let newS = 0;
          for (let i = 0; i < uniqLen; i++) {
            newS += evalTeacherPhase1(uniqBuf[i]).score;
          }
          const delta = newS - oldS;

          if (delta <= 0 || rand() < Math.exp(-delta / temp)) {
            for (let i = 0; i < uniqLen; i++) {
              const u = uniqBuf[i];
              const rx = evalTeacherPhase1(u);
              totalConf += rx.conf - tConfArr[u];
              totalOrphans += rx.orphanHalves - tOrphArr[u];
              totalSplits += rx.splits - tSplitArr[u];
              totalTarget2hMiss += rx.target2hMiss - tTarget2hArr[u];
              totalGaps += rx.gaps - tGapArr[u];
              totalTwoH += rx.twoHourFrac - tTwoHArr[u];
              tConfArr[u] = rx.conf;
              tOrphArr[u] = rx.orphanHalves;
              tSplitArr[u] = rx.splits;
              tTarget2hArr[u] = rx.target2hMiss;
              tGapArr[u] = rx.gaps;
              tTwoHArr[u] = rx.twoHourFrac;
              tcArr[u] = rx.score;
            }
            totalScore += delta;
          } else {
            for (let i = 0; i < qLen; i++) {
              const c = queueArr[i];
              const b = grid[c][s1];
              const a = grid[c][s2];
              grid[c][s1] = a;
              grid[c][s2] = b;
              addTaskP1(a, s1, 1);
              addTaskP1(a, s2, -1);
              addTaskP1(b, s2, 1);
              addTaskP1(b, s1, -1);
            }
          }
        } else if (mv < 0.74) {
          const ci = Math.floor(rand() * N);
          const s1 = Math.floor(rand() * SLOTS);
          let s2 = Math.floor(rand() * (SLOTS - 1));
          if (s2 >= s1) s2 += 1;

          const a = grid[ci][s1];
          const b = grid[ci][s2];
          if (!a && !b) continue;
          if (a?.pinnedSlot !== undefined || b?.pinnedSlot !== undefined) continue;
          if ((!a || !b) && !(isAllowedEmptySlot(s1) && isAllowedEmptySlot(s2))) continue;

          const tw = twinOfClass[ci];
          const needsCoupled = Boolean((a?.hasMergedBak || b?.hasMergedBak) && tw >= 0);
          const aTw = needsCoupled ? grid[tw][s1] : null;
          const bTw = needsCoupled ? grid[tw][s2] : null;
          if (needsCoupled) {
            if (Boolean(a?.hasMergedBak) !== Boolean(aTw?.hasMergedBak)) continue;
            if (Boolean(b?.hasMergedBak) !== Boolean(bTw?.hasMergedBak)) continue;
            if (aTw?.pinnedSlot !== undefined || bTw?.pinnedSlot !== undefined) continue;
            if ((!aTw || !bTw) && !(isAllowedEmptySlot(s1) && isAllowedEmptySlot(s2))) continue;
          }

          stamp = (stamp + 1) | 0;
          if (stamp === 0) {
            seenTeacherStamp.fill(0);
            stamp = 1;
          }
          let uniqLen = 0;
          const markP1 = (tk: InternalTask | null) => {
            if (!tk) return;
            if (seenTeacherStamp[tk.tx] !== stamp) {
              seenTeacherStamp[tk.tx] = stamp;
              uniqBuf[uniqLen++] = tk.tx;
            }
            if (tk.hasMergedBak && bakTx >= 0 && seenTeacherStamp[bakTx] !== stamp) {
              seenTeacherStamp[bakTx] = stamp;
              uniqBuf[uniqLen++] = bakTx;
            }
          };
          markP1(a);
          markP1(b);
          if (needsCoupled) {
            markP1(aTw);
            markP1(bTw);
          }
          if (uniqLen === 0) continue;

          let oldS = 0;
          for (let i = 0; i < uniqLen; i++) oldS += tcArr[uniqBuf[i]];
          addTaskP1(a, s1, -1);
          addTaskP1(a, s2, 1);
          addTaskP1(b, s2, -1);
          addTaskP1(b, s1, 1);
          if (needsCoupled) {
            addTaskP1(aTw, s1, -1);
            addTaskP1(aTw, s2, 1);
            addTaskP1(bTw, s2, -1);
            addTaskP1(bTw, s1, 1);
          }

          let newS = 0;
          for (let i = 0; i < uniqLen; i++) newS += evalTeacherPhase1(uniqBuf[i]).score;
          const delta = newS - oldS;

          if (delta <= 0 || rand() < Math.exp(-delta / temp)) {
            grid[ci][s1] = b;
            grid[ci][s2] = a;
            if (needsCoupled) {
              grid[tw][s1] = bTw;
              grid[tw][s2] = aTw;
            }
            for (let i = 0; i < uniqLen; i++) {
              const u = uniqBuf[i];
              const rx = evalTeacherPhase1(u);
              totalConf += rx.conf - tConfArr[u];
              totalOrphans += rx.orphanHalves - tOrphArr[u];
              totalSplits += rx.splits - tSplitArr[u];
              totalTarget2hMiss += rx.target2hMiss - tTarget2hArr[u];
              totalGaps += rx.gaps - tGapArr[u];
              totalTwoH += rx.twoHourFrac - tTwoHArr[u];
              tConfArr[u] = rx.conf;
              tOrphArr[u] = rx.orphanHalves;
              tSplitArr[u] = rx.splits;
              tTarget2hArr[u] = rx.target2hMiss;
              tGapArr[u] = rx.gaps;
              tTwoHArr[u] = rx.twoHourFrac;
              tcArr[u] = rx.score;
            }
            totalScore += delta;
          } else {
            addTaskP1(a, s1, 1);
            addTaskP1(a, s2, -1);
            addTaskP1(b, s2, 1);
            addTaskP1(b, s1, -1);
            if (needsCoupled) {
              addTaskP1(aTw, s1, 1);
              addTaskP1(aTw, s2, -1);
              addTaskP1(bTw, s2, 1);
              addTaskP1(bTw, s1, -1);
            }
          }
        } else if (mv < 0.86) {
          // 3-slot cyclic rotation within one class: s1 -> s2 -> s3 -> s1
          const ci = Math.floor(rand() * N);
          const s1 = Math.floor(rand() * SLOTS);
          let s2 = Math.floor(rand() * (SLOTS - 1));
          if (s2 >= s1) s2 += 1;
          let s3 = Math.floor(rand() * (SLOTS - 2));
          if (s3 >= Math.min(s1, s2)) s3 += 1;
          if (s3 >= Math.max(s1, s2)) s3 += 1;

          const t1 = grid[ci][s1];
          const t2 = grid[ci][s2];
          const t3 = grid[ci][s3];
          if (!t1 || !t2 || !t3) continue;
          if (t1.pinnedSlot !== undefined || t2.pinnedSlot !== undefined || t3.pinnedSlot !== undefined) continue;
          if ((t1.hasMergedBak || t2.hasMergedBak || t3.hasMergedBak) && twinOfClass[ci] >= 0) continue;

          stamp = (stamp + 1) | 0;
          if (stamp === 0) { seenTeacherStamp.fill(0); stamp = 1; }
          let uniqLen = 0;
          const markCyc = (tk: InternalTask) => {
            if (seenTeacherStamp[tk.tx] !== stamp) { seenTeacherStamp[tk.tx] = stamp; uniqBuf[uniqLen++] = tk.tx; }
            if (tk.hasMergedBak && bakTx >= 0 && seenTeacherStamp[bakTx] !== stamp) { seenTeacherStamp[bakTx] = stamp; uniqBuf[uniqLen++] = bakTx; }
          };
          markCyc(t1); markCyc(t2); markCyc(t3);

          let oldS = 0;
          for (let i = 0; i < uniqLen; i++) oldS += tcArr[uniqBuf[i]];
          addTaskP1(t1, s1, -1); addTaskP1(t1, s2, 1);
          addTaskP1(t2, s2, -1); addTaskP1(t2, s3, 1);
          addTaskP1(t3, s3, -1); addTaskP1(t3, s1, 1);

          let newS = 0;
          for (let i = 0; i < uniqLen; i++) newS += evalTeacherPhase1(uniqBuf[i]).score;
          const delta = newS - oldS;
          if (delta <= 0 || rand() < Math.exp(-delta / temp)) {
            grid[ci][s2] = t1;
            grid[ci][s3] = t2;
            grid[ci][s1] = t3;
            for (let i = 0; i < uniqLen; i++) {
              const u = uniqBuf[i];
              const rx = evalTeacherPhase1(u);
              totalConf += rx.conf - tConfArr[u];
              totalOrphans += rx.orphanHalves - tOrphArr[u];
              totalSplits += rx.splits - tSplitArr[u];
              totalTarget2hMiss += rx.target2hMiss - tTarget2hArr[u];
              totalGaps += rx.gaps - tGapArr[u];
              totalTwoH += rx.twoHourFrac - tTwoHArr[u];
              tConfArr[u] = rx.conf;
              tOrphArr[u] = rx.orphanHalves;
              tSplitArr[u] = rx.splits;
              tTarget2hArr[u] = rx.target2hMiss;
              tGapArr[u] = rx.gaps;
              tTwoHArr[u] = rx.twoHourFrac;
              tcArr[u] = rx.score;
            }
            totalScore += delta;
          } else {
            addTaskP1(t1, s1, 1); addTaskP1(t1, s2, -1);
            addTaskP1(t2, s2, 1); addTaskP1(t2, s3, -1);
            addTaskP1(t3, s3, 1); addTaskP1(t3, s1, -1);
          }
        } else {
          const c1 = Math.floor(rand() * N);
          let c2 = Math.floor(rand() * (N - 1));
          if (c2 >= c1) c2 += 1;
          const s1 = Math.floor(rand() * SLOTS);
          let s2 = Math.floor(rand() * (SLOTS - 1));
          if (s2 >= s1) s2 += 1;

          const a1 = grid[c1][s1];
          const b1 = grid[c1][s2];
          const a2 = grid[c2][s1];
          const b2 = grid[c2][s2];
          if (
            a1?.pinnedSlot !== undefined ||
            b1?.pinnedSlot !== undefined ||
            a2?.pinnedSlot !== undefined ||
            b2?.pinnedSlot !== undefined
          ) {
            continue;
          }
          if ((!a1 || !b1 || !a2 || !b2) && !(isAllowedEmptySlot(s1) && isAllowedEmptySlot(s2))) {
            continue;
          }
          if (a1?.hasMergedBak || b1?.hasMergedBak || a2?.hasMergedBak || b2?.hasMergedBak) {
            continue;
          }

          stamp = (stamp + 1) | 0;
          if (stamp === 0) {
            seenTeacherStamp.fill(0);
            stamp = 1;
          }
          let uniqLen = 0;
          const markT = (tk: InternalTask | null) => {
            if (!tk) return;
            if (seenTeacherStamp[tk.tx] !== stamp) {
              seenTeacherStamp[tk.tx] = stamp;
              uniqBuf[uniqLen++] = tk.tx;
            }
            if (tk.hasMergedBak && bakTx >= 0 && seenTeacherStamp[bakTx] !== stamp) {
              seenTeacherStamp[bakTx] = stamp;
              uniqBuf[uniqLen++] = bakTx;
            }
          };
          markT(a1);
          markT(b1);
          markT(a2);
          markT(b2);
          if (uniqLen === 0) continue;

          let oldS = 0;
          for (let i = 0; i < uniqLen; i++) oldS += tcArr[uniqBuf[i]];

          addTaskP1(a1, s1, -1);
          addTaskP1(a1, s2, 1);
          addTaskP1(b1, s2, -1);
          addTaskP1(b1, s1, 1);
          addTaskP1(a2, s1, -1);
          addTaskP1(a2, s2, 1);
          addTaskP1(b2, s2, -1);
          addTaskP1(b2, s1, 1);

          let newS = 0;
          for (let i = 0; i < uniqLen; i++) newS += evalTeacherPhase1(uniqBuf[i]).score;
          const delta = newS - oldS;

          if (delta <= 0 || rand() < Math.exp(-delta / temp)) {
            grid[c1][s1] = b1;
            grid[c1][s2] = a1;
            grid[c2][s1] = b2;
            grid[c2][s2] = a2;
            for (let i = 0; i < uniqLen; i++) {
              const u = uniqBuf[i];
              const rx = evalTeacherPhase1(u);
              totalConf += rx.conf - tConfArr[u];
              totalOrphans += rx.orphanHalves - tOrphArr[u];
              totalSplits += rx.splits - tSplitArr[u];
              totalTarget2hMiss += rx.target2hMiss - tTarget2hArr[u];
              totalGaps += rx.gaps - tGapArr[u];
              totalTwoH += rx.twoHourFrac - tTwoHArr[u];
              tConfArr[u] = rx.conf;
              tOrphArr[u] = rx.orphanHalves;
              tSplitArr[u] = rx.splits;
              tTarget2hArr[u] = rx.target2hMiss;
              tGapArr[u] = rx.gaps;
              tTwoHArr[u] = rx.twoHourFrac;
              tcArr[u] = rx.score;
            }
            totalScore += delta;
          } else {
            addTaskP1(a1, s1, 1);
            addTaskP1(a1, s2, -1);
            addTaskP1(b1, s2, 1);
            addTaskP1(b1, s1, -1);
            addTaskP1(a2, s1, 1);
            addTaskP1(a2, s2, -1);
            addTaskP1(b2, s2, 1);
            addTaskP1(b2, s1, -1);
          }
        }

        if (isBetterPhase1()) {
          bestConf = totalConf;
          bestOrphans = totalOrphans;
          bestSplits = totalSplits;
          bestTarget2hMiss = totalTarget2hMiss;
          bestGaps = totalGaps;
          bestTwoHourFrac = totalTwoH;
          bestPhase1Grid = grid.map((rw) => [...rw]);
          bestClassTasks = classTasks;
          bestMergePairByClass = mergePairByClass;
          bestMergeIsFr = mergePairByClass.map((mp) => (mp ? mp.frTask.hasMergedBak : true));
          bestMergePairs = cfgPairs;
          bestEffectiveHalfLoad = new Int32Array(effectiveHalfLoad);
          bestTarget2hMask = new Uint8Array(target2hMask);
        }
      }

      if (
        bestConf === 0 &&
        bestOrphans === 0 &&
        bestSplits === 0 &&
        bestGaps <= targetMinGaps &&
        bestTarget2hMiss === 0
      ) {
        break outerLoop;
      }
    }
    // Keep primary Monday twin configuration (1م1↔1م2 + 1م5↔1م6) whenever all hard constraints hold
    if (dayId === 'monday' && cfgIdx === 0 && bestConf === 0 && bestOrphans === 0 && bestSplits === 0) {
      break outerLoop;
    }
  }

  // Restore winning merge flags, twin map, effectiveHalfLoad & grid for Focus / Phase 2
  const mergePairByClass = bestMergePairByClass;
  for (let ci = 0; ci < N; ci++) {
    const mp = mergePairByClass[ci];
    if (mp) {
      mp.frTask.hasMergedBak = bestMergeIsFr[ci];
      mp.enTask.hasMergedBak = !bestMergeIsFr[ci];
    }
  }
  twinOfClass.fill(-1);
  for (const [cA, cB] of bestMergePairs) {
    twinOfClass[cA] = cB;
    twinOfClass[cB] = cA;
  }
  effectiveHalfLoad.set(bestEffectiveHalfLoad);
  target2hMask.set(bestTarget2hMask);
  void bestClassTasks;

  const grid: Array<Array<InternalTask | null>> = bestPhase1Grid.map((rw) => [...rw]);
  // Release temporary 2h initialization locks so Focus / Phase 1.5 / Phase 2 Kempe chains can flip
  // room pairs (keeping 1-hour teachers strictly pinned at slot 3 = 11:00–12:00).
  for (let ci = 0; ci < N; ci++) {
    for (let sl = 0; sl < SLOTS; sl++) {
      const tk = grid[ci][sl];
      if (tk && effectiveHalfLoad[tk.tx] > 2) {
        tk.pinnedSlot = undefined;
      }
    }
  }

  // Helper for updating Phase 1 / Focus / Repair counts on `grid`
  const addGridCounts = (tk: InternalTask | null, sl: number, sign: 1 | -1) => {
    if (!tk) return;
    tSlotItems[tk.tx][sl] += sign;
    if (tk.hasMergedBak) tMergedItems[tk.tx][sl] += sign;
    if (tk.tx === bakTx) bakHalfUnits[sl] += sign * 2;
    else if (tk.hasMergedBak && bakTx >= 0) {
      tSlotItems[bakTx][sl] += sign;
      tMergedItems[bakTx][sl] += sign;
      bakHalfUnits[sl] += sign;
    }
  };

  // Focused Gap-Closing Kempe Pass: hard-lock conf=0, orphans=0, splits=0, target2hMiss while annealing
  // edge-to-gap Kempe swaps to reach theoretical minimum gaps (Sunday <= 1, Monday = 0).
  if (
    grid.length > 0 &&
    bestConf === 0 &&
    bestOrphans === 0 &&
    bestGaps > targetMinGaps
  ) {
    let seedF = 551209;
    const randF = () => {
      seedF = (seedF * 1664525 + 1013904223) >>> 0;
      return seedF / 4294967296;
    };
    const evalFocus = (tx: number) => {
      const r = evalTeacherPhase1(tx);
      return {
        ...r,
        fscore:
          r.conf * 300 +
          r.orphanHalves * 200 +
          r.splits * 48 +
          r.target2hMiss * 36 +
          r.gaps * 12,
      };
    };
    for (let tx = 0; tx < T; tx++) {
      tSlotItems[tx].fill(0);
      tMergedItems[tx].fill(0);
    }
    bakHalfUnits.fill(0);
    for (let ci = 0; ci < N; ci++) {
      for (let sl = 0; sl < SLOTS; sl++) addGridCounts(grid[ci][sl], sl, 1);
    }
    const fConfArr = new Int32Array(T);
    const fOrphArr = new Int32Array(T);
    const fSplitArr = new Int32Array(T);
    const fTarget2hArr = new Int32Array(T);
    const fGapArr = new Int32Array(T);
    const fTwoHArr = new Float64Array(T);
    const fScoreArr = new Float64Array(T);
    let gConf = 0;
    let gOrph = 0;
    let gSplits = 0;
    let gTarget2h = 0;
    let gGaps = 0;
    let gTwoH = 0;
    for (let tx = 0; tx < T; tx++) {
      const rx = evalFocus(tx);
      fConfArr[tx] = rx.conf;
      fOrphArr[tx] = rx.orphanHalves;
      fSplitArr[tx] = rx.splits;
      fTarget2hArr[tx] = rx.target2hMiss;
      fGapArr[tx] = rx.gaps;
      fTwoHArr[tx] = rx.twoHourFrac;
      fScoreArr[tx] = rx.fscore;
      gConf += rx.conf;
      gOrph += rx.orphanHalves;
      gSplits += rx.splits;
      gTarget2h += rx.target2hMiss;
      gGaps += rx.gaps;
      gTwoH += rx.twoHourFrac;
    }

    const FOCUS_ITERS = 65000;
    for (
      let it = 0;
      it < FOCUS_ITERS && (bestSplits > 0 || bestGaps > targetMinGaps || bestTarget2hMiss > 0);
      it++
    ) {
      const temp = 24 * Math.pow(0.004, (it % 30000) / 30000);
      if (randF() < 0.8) {
        let startCi = Math.floor(randF() * N);
        let s1 = Math.floor(randF() * SLOTS);
        let s2 = Math.floor(randF() * (SLOTS - 1));
        if (s2 >= s1) s2 += 1;

        if (randF() < 0.72) {
          const gapped: number[] = [];
          for (let t = 0; t < T; t++) if (fGapArr[t] > 0 || fSplitArr[t] > 0) gapped.push(t);
          if (gapped.length > 0) {
            const targetT = gapped[Math.floor(randF() * gapped.length)];
            const cnt = tSlotItems[targetT];
            let first = -1;
            let last = -1;
            for (let s = 0; s < SLOTS; s++) {
              if (cnt[s] > 0) {
                if (first === -1) first = s;
                last = s;
              }
            }
            if (first !== -1 && first < last) {
              const holes: number[] = [];
              for (let s = first + 1; s < last; s++) {
                if (cnt[s] === 0) holes.push(s);
              }
              if (first - 1 >= 0 && cnt[first - 1] === 0) holes.push(first - 1);
              if (last + 1 < SLOTS && cnt[last + 1] === 0) holes.push(last + 1);
              if (holes.length > 0) {
                s1 = randF() < 0.5 ? first : last;
                s2 = holes[Math.floor(randF() * holes.length)];
                const cands: number[] = [];
                for (let c = 0; c < N; c++) {
                  const tk = grid[c][s1];
                  if (tk && (tk.tx === targetT || (tk.hasMergedBak && targetT === bakTx))) {
                    cands.push(c);
                  }
                }
                if (cands.length > 0) {
                  startCi = cands[Math.floor(randF() * cands.length)];
                }
              }
            }
          }
        }

        chainMask.fill(0);
        chainMask[startCi] = 1;
        queueArr[0] = startCi;
        let qLen = 1;
        let qi = 0;
        stamp = (stamp + 1) | 0;
        if (stamp === 0) {
          seenTeacherStamp.fill(0);
          stamp = 1;
        }
        let uniqLen = 0;
        while (qi < qLen && qLen < N) {
          const c = queueArr[qi++];
          const k1 = grid[c][s1];
          const k2 = grid[c][s2];
          const k1tx = k1 ? k1.tx : -1;
          const k1b = k1 && k1.hasMergedBak ? bakTx : -1;
          const k2tx = k2 ? k2.tx : -1;
          const k2b = k2 && k2.hasMergedBak ? bakTx : -1;
          if (k1tx >= 0 && seenTeacherStamp[k1tx] !== stamp) { seenTeacherStamp[k1tx] = stamp; uniqBuf[uniqLen++] = k1tx; }
          if (k1b >= 0 && seenTeacherStamp[k1b] !== stamp) { seenTeacherStamp[k1b] = stamp; uniqBuf[uniqLen++] = k1b; }
          if (k2tx >= 0 && seenTeacherStamp[k2tx] !== stamp) { seenTeacherStamp[k2tx] = stamp; uniqBuf[uniqLen++] = k2tx; }
          if (k2b >= 0 && seenTeacherStamp[k2b] !== stamp) { seenTeacherStamp[k2b] = stamp; uniqBuf[uniqLen++] = k2b; }
          if (k1?.hasMergedBak || k2?.hasMergedBak) {
            const tw = twinOfClass[c];
            if (tw >= 0 && !chainMask[tw]) {
              chainMask[tw] = 1;
              queueArr[qLen++] = tw;
            }
          }
          for (let other = 0; other < N; other++) {
            if (chainMask[other]) continue;
            const o1 = grid[other][s1];
            const o2 = grid[other][s2];
            const o1tx = o1 ? o1.tx : -1;
            const o1b = o1 && o1.hasMergedBak ? bakTx : -1;
            const o2tx = o2 ? o2.tx : -1;
            const o2b = o2 && o2.hasMergedBak ? bakTx : -1;
            if (
              (o1tx >= 0 && (o1tx === k2tx || o1tx === k2b)) ||
              (o1b >= 0 && (o1b === k2tx || o1b === k2b)) ||
              (o2tx >= 0 && (o2tx === k1tx || o2tx === k1b)) ||
              (o2b >= 0 && (o2b === k1tx || o2b === k1b))
            ) {
              chainMask[other] = 1;
              queueArr[qLen++] = other;
            }
          }
        }
        if (qLen === N || uniqLen === 0) continue;
        let touchesBlocked = false;
        for (let i = 0; i < qLen; i++) {
          const c = queueArr[i];
          const a = grid[c][s1];
          const b = grid[c][s2];
          if (a?.pinnedSlot !== undefined || b?.pinnedSlot !== undefined) { touchesBlocked = true; break; }
          if ((!a || !b) && !(isAllowedEmptySlot(s1) && isAllowedEmptySlot(s2))) { touchesBlocked = true; break; }
        }
        if (touchesBlocked) continue;

        let oldS = 0;
        for (let i = 0; i < uniqLen; i++) oldS += fScoreArr[uniqBuf[i]];
        for (let i = 0; i < qLen; i++) {
          const c = queueArr[i];
          const a = grid[c][s1];
          const b = grid[c][s2];
          grid[c][s1] = b;
          grid[c][s2] = a;
          addGridCounts(a, s1, -1); addGridCounts(a, s2, 1);
          addGridCounts(b, s2, -1); addGridCounts(b, s1, 1);
        }
        let nextConf = gConf;
        let nextOrph = gOrph;
        let nextSplits = gSplits;
        let newS = 0;
        for (let i = 0; i < uniqLen; i++) {
          const u = uniqBuf[i];
          const rx = evalFocus(u);
          nextConf += rx.conf - fConfArr[u];
          nextOrph += rx.orphanHalves - fOrphArr[u];
          nextSplits += rx.splits - fSplitArr[u];
          newS += rx.fscore;
        }
        const delta = newS - oldS;
        const hardOk = nextConf === 0 && nextOrph === 0;
        if (hardOk && (delta <= 0 || randF() < Math.exp(-delta / temp))) {
          for (let i = 0; i < uniqLen; i++) {
            const u = uniqBuf[i];
            const rx = evalFocus(u);
            gConf += rx.conf - fConfArr[u];
            gOrph += rx.orphanHalves - fOrphArr[u];
            gSplits += rx.splits - fSplitArr[u];
            gTarget2h += rx.target2hMiss - fTarget2hArr[u];
            gGaps += rx.gaps - fGapArr[u];
            gTwoH += rx.twoHourFrac - fTwoHArr[u];
            fConfArr[u] = rx.conf;
            fOrphArr[u] = rx.orphanHalves;
            fSplitArr[u] = rx.splits;
            fTarget2hArr[u] = rx.target2hMiss;
            fGapArr[u] = rx.gaps;
            fTwoHArr[u] = rx.twoHourFrac;
            fScoreArr[u] = rx.fscore;
          }
        } else {
          for (let i = 0; i < qLen; i++) {
            const c = queueArr[i];
            const b = grid[c][s1];
            const a = grid[c][s2];
            grid[c][s1] = a;
            grid[c][s2] = b;
            addGridCounts(a, s1, 1); addGridCounts(a, s2, -1);
            addGridCounts(b, s2, 1); addGridCounts(b, s1, -1);
          }
        }
      } else {
        const ci = Math.floor(randF() * N);
        const s1 = Math.floor(randF() * SLOTS);
        let s2 = Math.floor(randF() * (SLOTS - 1));
        if (s2 >= s1) s2 += 1;
        const a = grid[ci][s1];
        const b = grid[ci][s2];
        if (!a || !b || a.pinnedSlot !== undefined || b.pinnedSlot !== undefined) continue;
        const tw = twinOfClass[ci];
        const needsCoupled = Boolean((a.hasMergedBak || b.hasMergedBak) && tw >= 0);
        const aTw = needsCoupled ? grid[tw][s1] : null;
        const bTw = needsCoupled ? grid[tw][s2] : null;
        if (needsCoupled) {
          if (!aTw || !bTw) continue;
          if (Boolean(a.hasMergedBak) !== Boolean(aTw.hasMergedBak)) continue;
          if (Boolean(b.hasMergedBak) !== Boolean(bTw.hasMergedBak)) continue;
          if (aTw.pinnedSlot !== undefined || bTw.pinnedSlot !== undefined) continue;
        }
        stamp = (stamp + 1) | 0;
        if (stamp === 0) { seenTeacherStamp.fill(0); stamp = 1; }
        let uniqLen = 0;
        const markF = (tk: InternalTask | null) => {
          if (!tk) return;
          if (seenTeacherStamp[tk.tx] !== stamp) { seenTeacherStamp[tk.tx] = stamp; uniqBuf[uniqLen++] = tk.tx; }
          if (tk.hasMergedBak && bakTx >= 0 && seenTeacherStamp[bakTx] !== stamp) { seenTeacherStamp[bakTx] = stamp; uniqBuf[uniqLen++] = bakTx; }
        };
        markF(a); markF(b);
        if (needsCoupled) { markF(aTw); markF(bTw); }

        let oldS = 0;
        for (let i = 0; i < uniqLen; i++) oldS += fScoreArr[uniqBuf[i]];
        addGridCounts(a, s1, -1); addGridCounts(a, s2, 1);
        addGridCounts(b, s2, -1); addGridCounts(b, s1, 1);
        if (needsCoupled) {
          addGridCounts(aTw, s1, -1); addGridCounts(aTw, s2, 1);
          addGridCounts(bTw, s2, -1); addGridCounts(bTw, s1, 1);
        }
        let nextConf = gConf;
        let nextOrph = gOrph;
        let newS = 0;
        for (let i = 0; i < uniqLen; i++) {
          const u = uniqBuf[i];
          const rx = evalFocus(u);
          nextConf += rx.conf - fConfArr[u];
          nextOrph += rx.orphanHalves - fOrphArr[u];
          newS += rx.fscore;
        }
        const delta = newS - oldS;
        const hardOk = nextConf === 0 && nextOrph === 0;
        if (hardOk && (delta <= 0 || randF() < Math.exp(-delta / temp))) {
          grid[ci][s1] = b;
          grid[ci][s2] = a;
          if (needsCoupled) {
            grid[tw][s1] = bTw;
            grid[tw][s2] = aTw;
          }
          for (let i = 0; i < uniqLen; i++) {
            const u = uniqBuf[i];
            const rx = evalFocus(u);
            gConf += rx.conf - fConfArr[u];
            gOrph += rx.orphanHalves - fOrphArr[u];
            gSplits += rx.splits - fSplitArr[u];
            gTarget2h += rx.target2hMiss - fTarget2hArr[u];
            gGaps += rx.gaps - fGapArr[u];
            gTwoH += rx.twoHourFrac - fTwoHArr[u];
            fConfArr[u] = rx.conf;
            fOrphArr[u] = rx.orphanHalves;
            fSplitArr[u] = rx.splits;
            fTarget2hArr[u] = rx.target2hMiss;
            fGapArr[u] = rx.gaps;
            fTwoHArr[u] = rx.twoHourFrac;
            fScoreArr[u] = rx.fscore;
          }
        } else {
          addGridCounts(a, s1, 1); addGridCounts(a, s2, -1);
          addGridCounts(b, s2, 1); addGridCounts(b, s1, -1);
          if (needsCoupled) {
            addGridCounts(aTw, s1, 1); addGridCounts(aTw, s2, -1);
            addGridCounts(bTw, s2, 1); addGridCounts(bTw, s1, -1);
          }
        }
      }
      if (
        gConf < bestConf ||
        (gConf === bestConf &&
          (gOrph < bestOrphans ||
            (gOrph === bestOrphans &&
              (gSplits < bestSplits ||
                (gSplits === bestSplits &&
                  (gTarget2h < bestTarget2hMiss ||
                    (gTarget2h === bestTarget2hMiss &&
                      (gGaps < bestGaps ||
                        (gGaps === bestGaps && gTwoH < bestTwoHourFrac)))))))))
      ) {
        bestConf = gConf;
        bestOrphans = gOrph;
        bestSplits = gSplits;
        bestTarget2hMiss = gTarget2h;
        bestGaps = gGaps;
        bestTwoHourFrac = gTwoH;
        for (let ci = 0; ci < N; ci++) bestPhase1Grid[ci] = [...grid[ci]];
      }
    }

    for (let ci = 0; ci < N; ci++) grid[ci] = [...bestPhase1Grid[ci]];
  }

  // Targeted Depth-5 Ejection-Chain Repair (once on winning grid): closes residual gaps via augmenting swaps
  if (grid.length > 0 && bestConf === 0 && bestOrphans === 0 && bestGaps > targetMinGaps) {
    for (let tx = 0; tx < T; tx++) {
      tSlotItems[tx].fill(0);
      tMergedItems[tx].fill(0);
    }
    bakHalfUnits.fill(0);
    for (let ci = 0; ci < N; ci++) {
      for (let sl = 0; sl < SLOTS; sl++) addGridCounts(grid[ci][sl], sl, 1);
    }
    const rConfArr = new Int32Array(T);
    const rOrphArr = new Int32Array(T);
    const rSplitArr = new Int32Array(T);
    const rGapArr = new Int32Array(T);
    let rConf = 0;
    let rOrph = 0;
    let rSplits = 0;
    let rGaps = 0;
    for (let tx = 0; tx < T; tx++) {
      const rx = evalTeacherPhase1(tx);
      rConfArr[tx] = rx.conf;
      rOrphArr[tx] = rx.orphanHalves;
      rSplitArr[tx] = rx.splits;
      rGapArr[tx] = rx.gaps;
      rConf += rx.conf;
      rOrph += rx.orphanHalves;
      rSplits += rx.splits;
      rGaps += rx.gaps;
    }

    const isImprovedTuple = () =>
      rConf < bestConf ||
      (rConf === bestConf &&
        (rOrph < bestOrphans ||
          (rOrph === bestOrphans &&
            (rSplits < bestSplits || (rSplits === bestSplits && rGaps < bestGaps)))));

    const tryEject = (
      focusTx: number,
      depth: number,
      maxDepth: number,
      visited: Set<string>,
      budget: { n: number }
    ): boolean => {
      if (budget.n++ > 4500) return false;
      const cnt = tSlotItems[focusTx];
      let first = -1;
      let last = -1;
      for (let s = 0; s < SLOTS; s++) {
        if (cnt[s] > 0) {
          if (first === -1) first = s;
          last = s;
        }
      }
      if (first === -1) return false;

      const fromSlots: number[] = [];
      const toSlots: number[] = [];
      if (rConfArr[focusTx] > 0) {
        for (let s = 0; s < SLOTS; s++) {
          const over = focusTx === bakTx ? bakHalfUnits[s] > 2 : cnt[s] > 1;
          if (over) fromSlots.push(s);
        }
        for (let s = 0; s < SLOTS; s++) {
          const empty = focusTx === bakTx ? bakHalfUnits[s] === 0 : cnt[s] === 0;
          if (empty) toSlots.push(s);
        }
      } else {
        fromSlots.push(last);
        if (first !== last) fromSlots.push(first);
        for (let s = first + 1; s < last; s++) {
          if (cnt[s] === 0) toSlots.push(s);
        }
        if (first - 1 >= 0 && cnt[first - 1] === 0) toSlots.push(first - 1);
        if (last + 1 < SLOTS && cnt[last + 1] === 0) toSlots.push(last + 1);
        if (depth > 0 && toSlots.length === 0) {
          for (let s = 0; s < SLOTS; s++) {
            if (cnt[s] === 0) toSlots.push(s);
          }
        }
      }

      for (const s1 of fromSlots) {
        const branchBudget = depth === 0 ? { n: 0 } : budget;
        for (let ci = 0; ci < N; ci++) {
          const a = grid[ci][s1];
          if (!a || a.pinnedSlot !== undefined) continue;
          if (a.hasMergedBak && twinOfClass[ci] >= 0) continue;
          if (!taskTeachers(a).includes(focusTx)) continue;
          for (const s2 of toSlots) {
            if (s2 === s1) continue;
            const b = grid[ci][s2];
            if (!b || b.pinnedSlot !== undefined) continue;
            if (b.hasMergedBak && twinOfClass[ci] >= 0) continue;
            const edgeKey = `${ci}:${Math.min(s1, s2)}:${Math.max(s1, s2)}`;
            if (visited.has(edgeKey)) continue;

            const aff = new Set<number>([...taskTeachers(a), ...taskTeachers(b)]);
            const uniq = [...aff];
            visited.add(edgeKey);
            grid[ci][s1] = b;
            grid[ci][s2] = a;
            addGridCounts(a, s1, -1);
            addGridCounts(a, s2, 1);
            addGridCounts(b, s2, -1);
            addGridCounts(b, s1, 1);

            const prevVals = uniq.map((u) => ({
              u,
              conf: rConfArr[u],
              orph: rOrphArr[u],
              splits: rSplitArr[u],
              gaps: rGapArr[u],
            }));
            let worsenedTx = -1;
            for (const u of uniq) {
              const rx = evalTeacherPhase1(u);
              rConf += rx.conf - rConfArr[u];
              rOrph += rx.orphanHalves - rOrphArr[u];
              rSplits += rx.splits - rSplitArr[u];
              rGaps += rx.gaps - rGapArr[u];
              rConfArr[u] = rx.conf;
              rOrphArr[u] = rx.orphanHalves;
              rSplitArr[u] = rx.splits;
              rGapArr[u] = rx.gaps;
              if (u !== focusTx && (rx.conf > 0 || rx.gaps > 0 || rx.splits > 0)) {
                worsenedTx = u;
              }
            }

            if (rConf === 0 && rOrph === 0 && isImprovedTuple()) {
              return true;
            }

            if (
              depth + 1 < maxDepth &&
              rConfArr[focusTx] === 0 &&
              rOrphArr[focusTx] === 0 &&
              (depth > 0 || rGapArr[focusTx] === 0)
            ) {
              const nextTx = worsenedTx !== -1 ? worsenedTx : taskTeachers(b)[0];
              if (nextTx !== undefined && tryEject(nextTx, depth + 1, maxDepth, visited, branchBudget)) {
                return true;
              }
            }

            grid[ci][s1] = a;
            grid[ci][s2] = b;
            addGridCounts(a, s1, 1);
            addGridCounts(a, s2, -1);
            addGridCounts(b, s2, 1);
            addGridCounts(b, s1, -1);
            for (const pv of prevVals) {
              rConf += pv.conf - rConfArr[pv.u];
              rOrph += pv.orph - rOrphArr[pv.u];
              rSplits += pv.splits - rSplitArr[pv.u];
              rGaps += pv.gaps - rGapArr[pv.u];
              rConfArr[pv.u] = pv.conf;
              rOrphArr[pv.u] = pv.orph;
              rSplitArr[pv.u] = pv.splits;
              rGapArr[pv.u] = pv.gaps;
            }
            visited.delete(edgeKey);
          }
        }
      }
      return false;
    };

    let progressed = true;
    while (progressed && bestGaps > targetMinGaps) {
      progressed = false;
      for (let tx = 0; tx < T; tx++) {
        if (rGapArr[tx] > 0) {
          if (tryEject(tx, 0, 5, new Set(), { n: 0 })) {
            bestConf = rConf;
            bestOrphans = rOrph;
            bestSplits = rSplits;
            bestGaps = rGaps;
            for (let ci = 0; ci < N; ci++) bestPhase1Grid[ci] = [...grid[ci]];
            progressed = true;
            break;
          }
        }
      }
    }
    for (let ci = 0; ci < N; ci++) grid[ci] = [...bestPhase1Grid[ci]];
  }

  // Phase 1.5: Dedicated 2-Hour Window Optimization (10:00–12:00 = slots 2 & 3 for feasible 2h teachers,
  // clean 15:00–17:00 or 08:00–10:00 for remaining 2h teachers) while preserving conf=0, orphans=0, splits, gaps.
  if (grid.length > 0 && bestConf === 0 && bestOrphans === 0) {
    let seedW = 902107;
    const randW = () => {
      seedW = (seedW * 1664525 + 1013904223) >>> 0;
      return seedW / 4294967296;
    };
    const evalWin = (tx: number) => {
      const r = evalTeacherPhase1(tx);
      const isBak = tx === bakTx;
      const effHalf = effectiveHalfLoad[tx] > 0 ? effectiveHalfLoad[tx] : teacherLoad[tx] * 2;
      let winPen = 0;
      if (!isBak && effHalf === 4) {
        const c = tSlotItems[tx];
        let f = -1;
        for (let s = 0; s < SLOTS; s++) {
          if (c[s] > 0) {
            f = s;
            break;
          }
        }
        if (target2hMask[tx]) {
          winPen = r.target2hMiss * 550 + (r.gaps === 0 && r.splits === 0 ? 0 : 280);
        } else if (r.gaps === 0 && r.splits === 0) {
          if (f === 6 || f === 0) winPen = 0;
          else if (f === 1 || f === 5) winPen = 60;
          else if (f === 2 || f === 4) winPen = 120;
          else winPen = 180;
        } else {
          winPen = 240;
        }
      }
      const gapWeight = !isBak && effHalf === 4 ? 750 : 1200;
      const splitWeight = !isBak && effHalf === 4 ? 1100 : 1600;
      const total = r.splits * splitWeight + r.gaps * gapWeight + winPen;
      return { ...r, winPen: total };
    };

    for (let tx = 0; tx < T; tx++) {
      tSlotItems[tx].fill(0);
      tMergedItems[tx].fill(0);
    }
    bakHalfUnits.fill(0);
    for (let ci = 0; ci < N; ci++) {
      for (let sl = 0; sl < SLOTS; sl++) addGridCounts(grid[ci][sl], sl, 1);
    }

    const wConfArr = new Int32Array(T);
    const wOrphArr = new Int32Array(T);
    const wSplitArr = new Int32Array(T);
    const wTarget2hArr = new Int32Array(T);
    const wGapArr = new Int32Array(T);
    const wPenArr = new Float64Array(T);
    let wConf = 0;
    let wOrph = 0;
    let wSplits = 0;
    let wTarget2hMiss = 0;
    let wGaps = 0;
    let wPen = 0;
    for (let tx = 0; tx < T; tx++) {
      const rx = evalWin(tx);
      wConfArr[tx] = rx.conf;
      wOrphArr[tx] = rx.orphanHalves;
      wSplitArr[tx] = rx.splits;
      wTarget2hArr[tx] = rx.target2hMiss;
      wGapArr[tx] = rx.gaps;
      wPenArr[tx] = rx.winPen;
      wConf += rx.conf;
      wOrph += rx.orphanHalves;
      wSplits += rx.splits;
      wTarget2hMiss += rx.target2hMiss;
      wGaps += rx.gaps;
      wPen += rx.winPen;
    }
    bestTarget2hMiss = wTarget2hMiss;
    let bestWinPen = wPen;

    const WIN_ITERS = 35000;
    for (let it = 0; it < WIN_ITERS; it++) {
      const temp = 280 * Math.pow(0.002, (it % 17500) / 17500);
      const mv = randW();
      if (mv < 0.35) {
        // Atomic 2-slot Kempe relocation targeting [2, 3] (10:00–12:00) for target2hMask teachers first
        const cand2h: number[] = [];
        for (let t = 0; t < T; t++) {
          if (t !== bakTx && target2hMask[t] && (tSlotItems[t][2] === 0 || tSlotItems[t][3] === 0)) {
            cand2h.push(t);
          }
        }
        if (cand2h.length === 0) {
          for (let t = 0; t < T; t++) {
            if (
              t !== bakTx &&
              effectiveHalfLoad[t] === 4 &&
              !target2hMask[t] &&
              (tSlotItems[t][0] === 0 || tSlotItems[t][1] === 0) &&
              (tSlotItems[t][6] === 0 || tSlotItems[t][7] === 0)
            ) {
              cand2h.push(t);
            }
          }
        }
        if (cand2h.length > 0) {
          const targetT = cand2h[Math.floor(randW() * cand2h.length)];
          const isTgt = target2hMask[targetT] === 1;
          const [g1, g2] = isTgt ? [2, 3] : randW() < 0.5 ? [6, 7] : [0, 1];
          const goalA = randW() < 0.5 ? g1 : g2;
          const goalB = goalA === g1 ? g2 : g1;
          const snap = grid.map((rw) => [...rw]);

          const tryWinKempe = (s1: number, s2: number, ciHint: number): number[] | null => {
            if (s1 === s2) return [];
            chainMask.fill(0);
            chainMask[ciHint] = 1;
            queueArr[0] = ciHint;
            let qLen = 1;
            let qi = 0;
            stamp = (stamp + 1) | 0;
            if (stamp === 0) { seenTeacherStamp.fill(0); stamp = 1; }
            const affected: number[] = [];
            while (qi < qLen && qLen < N) {
              const c = queueArr[qi++];
              const k1 = grid[c][s1];
              const k2 = grid[c][s2];
              const k1tx = k1 ? k1.tx : -1;
              const k1b = k1 && k1.hasMergedBak ? bakTx : -1;
              const k2tx = k2 ? k2.tx : -1;
              const k2b = k2 && k2.hasMergedBak ? bakTx : -1;
              if (k1tx >= 0 && seenTeacherStamp[k1tx] !== stamp) { seenTeacherStamp[k1tx] = stamp; affected.push(k1tx); }
              if (k1b >= 0 && seenTeacherStamp[k1b] !== stamp) { seenTeacherStamp[k1b] = stamp; affected.push(k1b); }
              if (k2tx >= 0 && seenTeacherStamp[k2tx] !== stamp) { seenTeacherStamp[k2tx] = stamp; affected.push(k2tx); }
              if (k2b >= 0 && seenTeacherStamp[k2b] !== stamp) { seenTeacherStamp[k2b] = stamp; affected.push(k2b); }
              if (k1?.hasMergedBak || k2?.hasMergedBak) {
                const tw = twinOfClass[c];
                if (tw >= 0 && !chainMask[tw]) { chainMask[tw] = 1; queueArr[qLen++] = tw; }
              }
              for (let other = 0; other < N; other++) {
                if (chainMask[other]) continue;
                const o1 = grid[other][s1];
                const o2 = grid[other][s2];
                const o1tx = o1 ? o1.tx : -1;
                const o1b = o1 && o1.hasMergedBak ? bakTx : -1;
                const o2tx = o2 ? o2.tx : -1;
                const o2b = o2 && o2.hasMergedBak ? bakTx : -1;
                if (
                  (o1tx >= 0 && (o1tx === k2tx || o1tx === k2b)) ||
                  (o1b >= 0 && (o1b === k2tx || o1b === k2b)) ||
                  (o2tx >= 0 && (o2tx === k1tx || o2tx === k1b)) ||
                  (o2b >= 0 && (o2b === k1tx || o2b === k1b))
                ) {
                  chainMask[other] = 1;
                  queueArr[qLen++] = other;
                }
              }
            }
            if (qLen === N || affected.length === 0) return null;
            for (let i = 0; i < qLen; i++) {
              const c = queueArr[i];
              const a = grid[c][s1];
              const b = grid[c][s2];
              if (a?.pinnedSlot !== undefined || b?.pinnedSlot !== undefined) return null;
              if ((!a || !b) && !(isAllowedEmptySlot(s1) && isAllowedEmptySlot(s2))) return null;
            }
            for (let i = 0; i < qLen; i++) {
              const c = queueArr[i];
              const a = grid[c][s1];
              const b = grid[c][s2];
              grid[c][s1] = b;
              grid[c][s2] = a;
              addGridCounts(a, s1, -1); addGridCounts(a, s2, 1);
              addGridCounts(b, s2, -1); addGridCounts(b, s1, 1);
            }
            return affected;
          };

          let okAtomic = true;
          const allAff = new Set<number>();
          let firstCi = -1;
          let firstSlot = -1;
          if (tSlotItems[targetT][goalA] === 0) {
            for (let c = 0; c < N && firstCi === -1; c++) {
              for (let s = 0; s < SLOTS; s++) {
                if (s !== goalB && grid[c][s]?.tx === targetT) {
                  firstCi = c;
                  firstSlot = s;
                  break;
                }
              }
            }
            if (firstCi !== -1) {
              const aff1 = tryWinKempe(firstSlot, goalA, firstCi);
              if (!aff1) okAtomic = false;
              else aff1.forEach((u) => allAff.add(u));
            } else {
              okAtomic = false;
            }
          }
          if (okAtomic && tSlotItems[targetT][goalB] === 0) {
            let secCi = -1;
            let secSlot = -1;
            for (let c = 0; c < N && secCi === -1; c++) {
              for (let s = 0; s < SLOTS; s++) {
                if (s !== goalA && grid[c][s]?.tx === targetT) {
                  secCi = c;
                  secSlot = s;
                  break;
                }
              }
            }
            if (secCi !== -1) {
              const aff2 = tryWinKempe(secSlot, goalB, secCi);
              if (!aff2) okAtomic = false;
              else aff2.forEach((u) => allAff.add(u));
            } else {
              okAtomic = false;
            }
          }

          let committed = false;
          if (okAtomic && allAff.size > 0) {
            let nextConf = wConf;
            let nextOrph = wOrph;
            let nextSplits = wSplits;
            let nextGaps = wGaps;
            let delta = 0;
            for (const u of allAff) {
              const rx = evalWin(u);
              nextConf += rx.conf - wConfArr[u];
              nextOrph += rx.orphanHalves - wOrphArr[u];
              nextSplits += rx.splits - wSplitArr[u];
              nextGaps += rx.gaps - wGapArr[u];
              delta += rx.winPen - wPenArr[u];
            }
            const allowed =
              nextConf === 0 &&
              nextOrph === 0 &&
              nextSplits <= bestSplits &&
              nextGaps <= bestGaps + 1;
            if (allowed && (delta <= 0 || randW() < Math.exp(-delta / temp))) {
              for (const u of allAff) {
                const rx = evalWin(u);
                wConf += rx.conf - wConfArr[u];
                wOrph += rx.orphanHalves - wOrphArr[u];
                wSplits += rx.splits - wSplitArr[u];
                wTarget2hMiss += rx.target2hMiss - wTarget2hArr[u];
                wGaps += rx.gaps - wGapArr[u];
                wPen += rx.winPen - wPenArr[u];
                wConfArr[u] = rx.conf;
                wOrphArr[u] = rx.orphanHalves;
                wSplitArr[u] = rx.splits;
                wTarget2hArr[u] = rx.target2hMiss;
                wGapArr[u] = rx.gaps;
                wPenArr[u] = rx.winPen;
              }
              committed = true;
            }
          }
          if (!committed) {
            for (let c = 0; c < N; c++) grid[c] = snap[c];
            for (let tx = 0; tx < T; tx++) {
              tSlotItems[tx].fill(0);
              tMergedItems[tx].fill(0);
            }
            bakHalfUnits.fill(0);
            for (let c = 0; c < N; c++) {
              for (let sl = 0; sl < SLOTS; sl++) addGridCounts(grid[c][sl], sl, 1);
            }
          } else {
            if (
              wSplits < bestSplits ||
              (wSplits === bestSplits &&
                (wGaps < bestGaps ||
                  (wGaps === bestGaps &&
                    (wTarget2hMiss < bestTarget2hMiss ||
                      (wTarget2hMiss === bestTarget2hMiss && wPen < bestWinPen)))))
            ) {
              bestSplits = wSplits;
              bestGaps = wGaps;
              bestTarget2hMiss = wTarget2hMiss;
              bestWinPen = wPen;
              for (let ci = 0; ci < N; ci++) bestPhase1Grid[ci] = [...grid[ci]];
            }
            continue;
          }
        }
        continue;
      }

      if (mv < 0.82) {
        let startCi = Math.floor(randW() * N);
        let s1 = Math.floor(randW() * SLOTS);
        let s2 = Math.floor(randW() * (SLOTS - 1));
        if (s2 >= s1) s2 += 1;

        // Bias 55% toward moving a target2hMask teacher missing [2,3] into slot 2 or 3
        if (randW() < 0.55) {
          const cand2h: number[] = [];
          for (let t = 0; t < T; t++) {
            if (t !== bakTx && target2hMask[t] && (tSlotItems[t][2] === 0 || tSlotItems[t][3] === 0)) {
              cand2h.push(t);
            }
          }
          if (cand2h.length > 0) {
            const targetT = cand2h[Math.floor(randW() * cand2h.length)];
            const actSlots: number[] = [];
            for (let s = 0; s < SLOTS; s++) if (tSlotItems[targetT][s] > 0 && s !== 2 && s !== 3) actSlots.push(s);
            if (actSlots.length > 0) {
              s1 = actSlots[Math.floor(randW() * actSlots.length)];
              s2 = tSlotItems[targetT][2] === 0 && (tSlotItems[targetT][3] > 0 || randW() < 0.5) ? 2 : 3;
              for (let c = 0; c < N; c++) {
                if (grid[c][s1]?.tx === targetT) {
                  startCi = c;
                  break;
                }
              }
            }
          }
        }

        chainMask.fill(0);
        chainMask[startCi] = 1;
        queueArr[0] = startCi;
        let qLen = 1;
        let qi = 0;
        stamp = (stamp + 1) | 0;
        if (stamp === 0) { seenTeacherStamp.fill(0); stamp = 1; }
        let uniqLen = 0;
        while (qi < qLen && qLen < N) {
          const c = queueArr[qi++];
          const k1 = grid[c][s1];
          const k2 = grid[c][s2];
          const k1tx = k1 ? k1.tx : -1;
          const k1b = k1 && k1.hasMergedBak ? bakTx : -1;
          const k2tx = k2 ? k2.tx : -1;
          const k2b = k2 && k2.hasMergedBak ? bakTx : -1;
          if (k1tx >= 0 && seenTeacherStamp[k1tx] !== stamp) { seenTeacherStamp[k1tx] = stamp; uniqBuf[uniqLen++] = k1tx; }
          if (k1b >= 0 && seenTeacherStamp[k1b] !== stamp) { seenTeacherStamp[k1b] = stamp; uniqBuf[uniqLen++] = k1b; }
          if (k2tx >= 0 && seenTeacherStamp[k2tx] !== stamp) { seenTeacherStamp[k2tx] = stamp; uniqBuf[uniqLen++] = k2tx; }
          if (k2b >= 0 && seenTeacherStamp[k2b] !== stamp) { seenTeacherStamp[k2b] = stamp; uniqBuf[uniqLen++] = k2b; }
          if (k1?.hasMergedBak || k2?.hasMergedBak) {
            const tw = twinOfClass[c];
            if (tw >= 0 && !chainMask[tw]) { chainMask[tw] = 1; queueArr[qLen++] = tw; }
          }
          for (let other = 0; other < N; other++) {
            if (chainMask[other]) continue;
            const o1 = grid[other][s1];
            const o2 = grid[other][s2];
            const o1tx = o1 ? o1.tx : -1;
            const o1b = o1 && o1.hasMergedBak ? bakTx : -1;
            const o2tx = o2 ? o2.tx : -1;
            const o2b = o2 && o2.hasMergedBak ? bakTx : -1;
            if (
              (o1tx >= 0 && (o1tx === k2tx || o1tx === k2b)) ||
              (o1b >= 0 && (o1b === k2tx || o1b === k2b)) ||
              (o2tx >= 0 && (o2tx === k1tx || o2tx === k1b)) ||
              (o2b >= 0 && (o2b === k1tx || o2b === k1b))
            ) {
              chainMask[other] = 1;
              queueArr[qLen++] = other;
            }
          }
        }
        if (qLen === N || uniqLen === 0) continue;
        let touchesBlocked = false;
        for (let i = 0; i < qLen; i++) {
          const c = queueArr[i];
          const a = grid[c][s1];
          const b = grid[c][s2];
          if (a?.pinnedSlot !== undefined || b?.pinnedSlot !== undefined) { touchesBlocked = true; break; }
          if ((!a || !b) && !(isAllowedEmptySlot(s1) && isAllowedEmptySlot(s2))) { touchesBlocked = true; break; }
        }
        if (touchesBlocked) continue;

        let oldWin = 0;
        for (let i = 0; i < uniqLen; i++) oldWin += wPenArr[uniqBuf[i]];
        for (let i = 0; i < qLen; i++) {
          const c = queueArr[i];
          const a = grid[c][s1];
          const b = grid[c][s2];
          grid[c][s1] = b;
          grid[c][s2] = a;
          addGridCounts(a, s1, -1); addGridCounts(a, s2, 1);
          addGridCounts(b, s2, -1); addGridCounts(b, s1, 1);
        }
        let nextConf = wConf;
        let nextOrph = wOrph;
        let newWin = 0;
        for (let i = 0; i < uniqLen; i++) {
          const u = uniqBuf[i];
          const rx = evalWin(u);
          nextConf += rx.conf - wConfArr[u];
          nextOrph += rx.orphanHalves - wOrphArr[u];
          newWin += rx.winPen;
        }
        const delta = newWin - oldWin;
        const ok = nextConf === 0 && nextOrph === 0;
        if (ok && (delta <= 0 || randW() < Math.exp(-delta / temp))) {
          for (let i = 0; i < uniqLen; i++) {
            const u = uniqBuf[i];
            const rx = evalWin(u);
            wConf += rx.conf - wConfArr[u];
            wOrph += rx.orphanHalves - wOrphArr[u];
            wSplits += rx.splits - wSplitArr[u];
            wTarget2hMiss += rx.target2hMiss - wTarget2hArr[u];
            wGaps += rx.gaps - wGapArr[u];
            wPen += rx.winPen - wPenArr[u];
            wConfArr[u] = rx.conf;
            wOrphArr[u] = rx.orphanHalves;
            wSplitArr[u] = rx.splits;
            wTarget2hArr[u] = rx.target2hMiss;
            wGapArr[u] = rx.gaps;
            wPenArr[u] = rx.winPen;
          }
        } else {
          for (let i = 0; i < qLen; i++) {
            const c = queueArr[i];
            const b = grid[c][s1];
            const a = grid[c][s2];
            grid[c][s1] = a;
            grid[c][s2] = b;
            addGridCounts(a, s1, 1); addGridCounts(a, s2, -1);
            addGridCounts(b, s2, 1); addGridCounts(b, s1, -1);
          }
        }
      } else {
        const ci = Math.floor(randW() * N);
        const s1 = Math.floor(randW() * SLOTS);
        let s2 = Math.floor(randW() * (SLOTS - 1));
        if (s2 >= s1) s2 += 1;
        const a = grid[ci][s1];
        const b = grid[ci][s2];
        if (!a || !b || a.pinnedSlot !== undefined || b.pinnedSlot !== undefined) continue;
        const tw = twinOfClass[ci];
        const needsCoupled = Boolean((a.hasMergedBak || b.hasMergedBak) && tw >= 0);
        const aTw = needsCoupled ? grid[tw][s1] : null;
        const bTw = needsCoupled ? grid[tw][s2] : null;
        if (needsCoupled) {
          if (!aTw || !bTw) continue;
          if (Boolean(a.hasMergedBak) !== Boolean(aTw.hasMergedBak)) continue;
          if (Boolean(b.hasMergedBak) !== Boolean(bTw.hasMergedBak)) continue;
          if (aTw.pinnedSlot !== undefined || bTw.pinnedSlot !== undefined) continue;
        }
        stamp = (stamp + 1) | 0;
        if (stamp === 0) { seenTeacherStamp.fill(0); stamp = 1; }
        let uniqLen = 0;
        const markW = (tk: InternalTask | null) => {
          if (!tk) return;
          if (seenTeacherStamp[tk.tx] !== stamp) { seenTeacherStamp[tk.tx] = stamp; uniqBuf[uniqLen++] = tk.tx; }
          if (tk.hasMergedBak && bakTx >= 0 && seenTeacherStamp[bakTx] !== stamp) { seenTeacherStamp[bakTx] = stamp; uniqBuf[uniqLen++] = bakTx; }
        };
        markW(a); markW(b);
        if (needsCoupled) { markW(aTw); markW(bTw); }
        let oldWin = 0;
        for (let i = 0; i < uniqLen; i++) oldWin += wPenArr[uniqBuf[i]];
        addGridCounts(a, s1, -1); addGridCounts(a, s2, 1);
        addGridCounts(b, s2, -1); addGridCounts(b, s1, 1);
        if (needsCoupled) {
          addGridCounts(aTw, s1, -1); addGridCounts(aTw, s2, 1);
          addGridCounts(bTw, s2, -1); addGridCounts(bTw, s1, 1);
        }
        let nextConf = wConf;
        let nextOrph = wOrph;
        let newWin = 0;
        for (let i = 0; i < uniqLen; i++) {
          const u = uniqBuf[i];
          const rx = evalWin(u);
          nextConf += rx.conf - wConfArr[u];
          nextOrph += rx.orphanHalves - wOrphArr[u];
          newWin += rx.winPen;
        }
        const delta = newWin - oldWin;
        const ok = nextConf === 0 && nextOrph === 0;
        if (ok && (delta <= 0 || randW() < Math.exp(-delta / temp))) {
          grid[ci][s1] = b;
          grid[ci][s2] = a;
          if (needsCoupled) {
            grid[tw][s1] = bTw;
            grid[tw][s2] = aTw;
          }
          for (let i = 0; i < uniqLen; i++) {
            const u = uniqBuf[i];
            const rx = evalWin(u);
            wConf += rx.conf - wConfArr[u];
            wOrph += rx.orphanHalves - wOrphArr[u];
            wSplits += rx.splits - wSplitArr[u];
            wTarget2hMiss += rx.target2hMiss - wTarget2hArr[u];
            wGaps += rx.gaps - wGapArr[u];
            wPen += rx.winPen - wPenArr[u];
            wConfArr[u] = rx.conf;
            wOrphArr[u] = rx.orphanHalves;
            wSplitArr[u] = rx.splits;
            wTarget2hArr[u] = rx.target2hMiss;
            wGapArr[u] = rx.gaps;
            wPenArr[u] = rx.winPen;
          }
        } else {
          addGridCounts(a, s1, 1); addGridCounts(a, s2, -1);
          addGridCounts(b, s2, 1); addGridCounts(b, s1, -1);
          if (needsCoupled) {
            addGridCounts(aTw, s1, 1); addGridCounts(aTw, s2, -1);
            addGridCounts(bTw, s2, 1); addGridCounts(bTw, s1, -1);
          }
        }
      }
      if (
        wSplits < bestSplits ||
        (wSplits === bestSplits &&
          (wGaps < bestGaps ||
            (wGaps === bestGaps &&
              (wTarget2hMiss < bestTarget2hMiss ||
                (wTarget2hMiss === bestTarget2hMiss && wPen < bestWinPen)))))
      ) {
        bestSplits = wSplits;
        bestGaps = wGaps;
        bestTarget2hMiss = wTarget2hMiss;
        bestWinPen = wPen;
        for (let ci = 0; ci < N; ci++) bestPhase1Grid[ci] = [...grid[ci]];
      }
    }
    for (let ci = 0; ci < N; ci++) grid[ci] = [...bestPhase1Grid[ci]];
  }
  for (let tx = 0; tx < T; tx++) {
    tSlotItems[tx].fill(0);
    tMergedItems[tx].fill(0);
    tRoomSum[tx].fill(0);
  }
  bakHalfUnits.fill(0);

  for (let ci = 0; ci < N; ci++) {
    for (let sl = 0; sl < SLOTS; sl++) {
      const tk = grid[ci][sl];
      if (!tk) continue;
      tSlotItems[tk.tx][sl] += 1;
      if (tk.hasMergedBak) tMergedItems[tk.tx][sl] += 1;
      tRoomSum[tk.tx][sl] += tk.room;
      if (tk.tx === bakTx) {
        bakHalfUnits[sl] += 2;
      } else if (tk.hasMergedBak && bakTx >= 0) {
        tSlotItems[bakTx][sl] += 1;
        tMergedItems[bakTx][sl] += 1;
        tRoomSum[bakTx][sl] += tk.room;
        bakHalfUnits[sl] += 1;
      }
    }
  }

  const evalTeacherSoft = (tx: number) => {
    const c = tSlotItems[tx];
    const mArr = tMergedItems[tx];
    const rs = tRoomSum[tx];
    let conf = 0;
    let orphanHalves = 0;
    let first = -1;
    let last = -1;
    let active = 0;
    let ma = 0;
    let aa = 0;
    let dist = 0;
    let prevR = -1;
    let pairPenalty = 0;
    const isBak = tx === bakTx;

    for (let s = 0; s < SLOTS; s++) {
      const k = c[s];
      if (k > 0) {
        active += 1;
        if (first === -1) first = s;
        last = s;
        if (s < 4) ma += 1;
        else aa += 1;

        const avgR = rs[s] / k;
        if (prevR !== -1) dist += Math.abs(avgR - prevR);
        prevR = avgR;

        if (isBak) {
          const u = bakHalfUnits[s];
          if (u > 2) conf += u - 2;
          if (u === 1) orphanHalves += 1;
          if (k === 2 && u === 2) {
            const pr: number[] = [];
            for (let ci = 0; ci < N; ci++) {
              const cell = grid[ci][s];
              if (cell && cell.hasMergedBak) pr.push(cell.room);
            }
            if (pr.length === 2) {
              pairPenalty += Math.abs(Math.abs(pr[0] - pr[1]) - 1) * 180;
            }
          }
        } else {
          const m = mArr[s];
          const f = k - m;
          const u = f * 2 + m;
          if (u > 2) conf += u - 2;
          if (m === 1) orphanHalves += 1;
        }
      }
    }

    const gaps = first === -1 ? 0 : last - first + 1 - active;
    const effHalf = effectiveHalfLoad[tx] > 0 ? effectiveHalfLoad[tx] : teacherLoad[tx] * 2;
    const splits = !isBak && effHalf <= 8 && ma > 0 && aa > 0 ? 1 : 0;

    // Two-hour teachers (4 half-units): prioritize 10:00–12:00 (slots 2..3) for target2hMask teachers,
    // and clean 15:00–17:00 (slots 6..7) or 08:00–10:00 (slots 0..1) for remaining 2h teachers.
    const target2hMiss =
      !isBak && target2hMask[tx]
        ? (c[2] === 0 ? 1 : 0) + (c[3] === 0 ? 1 : 0)
        : 0;
    let twoHourWindowPen = 0;
    if (!isBak && effHalf === 4) {
      if (target2hMask[tx]) {
        if (gaps === 0 && splits === 0 && first === 2) twoHourWindowPen = 0;
        else twoHourWindowPen = 5000 + target2hMiss * 2500;
      } else if (gaps === 0 && splits === 0) {
        if (first === 6 || first === 0) twoHourWindowPen = 0;
        else if (first === 1 || first === 5) twoHourWindowPen = 1200;
        else if (first === 2 || first === 4) twoHourWindowPen = 2400;
        else twoHourWindowPen = 3600;
      } else {
        twoHourWindowPen = 5000;
      }
    }

    const earlyPen =
      !isBak && effHalf >= 10
        ? first * (effHalf / 2) * 5
        : !isBak && effHalf >= 6
          ? first * 2.5
          : 0;

    return {
      conf,
      orphanHalves,
      splits,
      target2hMiss,
      gaps,
      soft: dist * 160 + earlyPen * 16 + pairPenalty + twoHourWindowPen,
    };
  };

  const shiftPen = (task: InternalTask | null, s: number) => {
    if (!task) return s === 7 ? 0 : 9999;
    if (task.isCore && s >= 4) return 44;
    if (!task.isCore && s < 4) return 14;
    return 0;
  };

  const p2Conf = new Int32Array(T);
  const p2Orph = new Int32Array(T);
  const p2Splits = new Int32Array(T);
  const p2Target2h = new Int32Array(T);
  const p2Gaps = new Int32Array(T);
  const p2Soft = new Float64Array(T);
  let curConf = 0;
  let curOrphans = 0;
  let curSplits = 0;
  let curTarget2hMiss = 0;
  let curGaps = 0;
  let curSoft = 0;

  for (let tx = 0; tx < T; tx++) {
    const r = evalTeacherSoft(tx);
    p2Conf[tx] = r.conf;
    p2Orph[tx] = r.orphanHalves;
    p2Splits[tx] = r.splits;
    p2Target2h[tx] = r.target2hMiss;
    p2Gaps[tx] = r.gaps;
    p2Soft[tx] = r.soft;
    curConf += r.conf;
    curOrphans += r.orphanHalves;
    curSplits += r.splits;
    curTarget2hMiss += r.target2hMiss;
    curGaps += r.gaps;
    curSoft += r.soft;
  }
  for (let ci = 0; ci < N; ci++) {
    for (let s = 0; s < SLOTS; s++) curSoft += shiftPen(grid[ci][s], s);
  }

  let polishedGrid = grid.map((rw) => [...rw]);
  let polishedMergeIsFr = mergePairByClass.map((mp) => (mp ? mp.frTask.hasMergedBak : true));
  let bestSoft = curSoft;
  let p2Seed = 777123;
  const randP2 = () => {
    p2Seed = (p2Seed * 1664525 + 1013904223) >>> 0;
    return p2Seed / 4294967296;
  };

  const applyTaskCounts = (tk: InternalTask | null, sl: number, sign: 1 | -1) => {
    if (!tk) return;
    tSlotItems[tk.tx][sl] += sign;
    if (tk.hasMergedBak) tMergedItems[tk.tx][sl] += sign;
    tRoomSum[tk.tx][sl] += sign * tk.room;
    if (tk.tx === bakTx) {
      bakHalfUnits[sl] += sign * 2;
    } else if (tk.hasMergedBak && bakTx >= 0) {
      tSlotItems[bakTx][sl] += sign;
      tMergedItems[bakTx][sl] += sign;
      tRoomSum[bakTx][sl] += sign * tk.room;
      bakHalfUnits[sl] += sign;
    }
  };

  const P2_ITERS = 45000;
  for (let it = 0; it < P2_ITERS; it++) {
    const temp = 140 * Math.pow(0.003, it / P2_ITERS);
    const mv = randP2();

    // Atomic 2-slot Kempe relocation for target2hMask teachers still missing [2, 3]
    if (curTarget2hMiss > 0 && mv < 0.24) {
      const cand2h: number[] = [];
      for (let t = 0; t < T; t++) {
        if (t !== bakTx && target2hMask[t] && (tSlotItems[t][2] === 0 || tSlotItems[t][3] === 0)) {
          cand2h.push(t);
        }
      }
      if (cand2h.length > 0) {
        const targetT = cand2h[Math.floor(randP2() * cand2h.length)];
        const goalA = randP2() < 0.5 ? 2 : 3;
        const goalB = goalA === 2 ? 3 : 2;
        const snap = grid.map((rw) => [...rw]);

        const trySingleKempe = (s1: number, s2: number, ciHint: number): number[] | null => {
          if (s1 === s2) return [];
          chainMask.fill(0);
          chainMask[ciHint] = 1;
          queueArr[0] = ciHint;
          let qLen = 1;
          let qi = 0;
          stamp = (stamp + 1) | 0;
          if (stamp === 0) { seenTeacherStamp.fill(0); stamp = 1; }
          const affected: number[] = [];
          while (qi < qLen && qLen < N) {
            const c = queueArr[qi++];
            const k1 = grid[c][s1];
            const k2 = grid[c][s2];
            const k1tx = k1 ? k1.tx : -1;
            const k1b = k1 && k1.hasMergedBak ? bakTx : -1;
            const k2tx = k2 ? k2.tx : -1;
            const k2b = k2 && k2.hasMergedBak ? bakTx : -1;
            if (k1tx >= 0 && seenTeacherStamp[k1tx] !== stamp) { seenTeacherStamp[k1tx] = stamp; affected.push(k1tx); }
            if (k1b >= 0 && seenTeacherStamp[k1b] !== stamp) { seenTeacherStamp[k1b] = stamp; affected.push(k1b); }
            if (k2tx >= 0 && seenTeacherStamp[k2tx] !== stamp) { seenTeacherStamp[k2tx] = stamp; affected.push(k2tx); }
            if (k2b >= 0 && seenTeacherStamp[k2b] !== stamp) { seenTeacherStamp[k2b] = stamp; affected.push(k2b); }
            if (k1?.hasMergedBak || k2?.hasMergedBak) {
              const tw = twinOfClass[c];
              if (tw >= 0 && !chainMask[tw]) { chainMask[tw] = 1; queueArr[qLen++] = tw; }
            }
            for (let other = 0; other < N; other++) {
              if (chainMask[other]) continue;
              const o1 = grid[other][s1];
              const o2 = grid[other][s2];
              const o1tx = o1 ? o1.tx : -1;
              const o1b = o1 && o1.hasMergedBak ? bakTx : -1;
              const o2tx = o2 ? o2.tx : -1;
              const o2b = o2 && o2.hasMergedBak ? bakTx : -1;
              if (
                (o1tx >= 0 && (o1tx === k2tx || o1tx === k2b)) ||
                (o1b >= 0 && (o1b === k2tx || o1b === k2b)) ||
                (o2tx >= 0 && (o2tx === k1tx || o2tx === k1b)) ||
                (o2b >= 0 && (o2b === k1tx || o2b === k1b))
              ) {
                chainMask[other] = 1;
                queueArr[qLen++] = other;
              }
            }
          }
          if (qLen === N || affected.length === 0) return null;
          for (let i = 0; i < qLen; i++) {
            const c = queueArr[i];
            const a = grid[c][s1];
            const b = grid[c][s2];
            if (a?.pinnedSlot !== undefined || b?.pinnedSlot !== undefined) return null;
            if ((!a || !b) && !(isAllowedEmptySlot(s1) && isAllowedEmptySlot(s2))) return null;
          }
          for (let i = 0; i < qLen; i++) {
            const c = queueArr[i];
            const a = grid[c][s1];
            const b = grid[c][s2];
            grid[c][s1] = b;
            grid[c][s2] = a;
            applyTaskCounts(a, s1, -1); applyTaskCounts(a, s2, 1);
            applyTaskCounts(b, s2, -1); applyTaskCounts(b, s1, 1);
          }
          return affected;
        };

        let ok = true;
        const allAffected = new Set<number>();
        // Step 1: move one class of targetT into goalA (if not already there)
        let firstCi = -1;
        let firstSlot = -1;
        if (tSlotItems[targetT][goalA] === 0) {
          for (let c = 0; c < N && firstCi === -1; c++) {
            for (let s = 0; s < SLOTS; s++) {
              if (s !== goalB && grid[c][s]?.tx === targetT) {
                firstCi = c;
                firstSlot = s;
                break;
              }
            }
          }
          if (firstCi !== -1) {
            const aff1 = trySingleKempe(firstSlot, goalA, firstCi);
            if (!aff1) ok = false;
            else aff1.forEach((u) => allAffected.add(u));
          } else {
            ok = false;
          }
        }
        // Step 2: move the other class of targetT into goalB (if not already there)
        if (ok && tSlotItems[targetT][goalB] === 0) {
          let secCi = -1;
          let secSlot = -1;
          for (let c = 0; c < N && secCi === -1; c++) {
            for (let s = 0; s < SLOTS; s++) {
              if (s !== goalA && grid[c][s]?.tx === targetT) {
                secCi = c;
                secSlot = s;
                break;
              }
            }
          }
          if (secCi !== -1) {
            const aff2 = trySingleKempe(secSlot, goalB, secCi);
            if (!aff2) ok = false;
            else aff2.forEach((u) => allAffected.add(u));
          } else {
            ok = false;
          }
        }

        let committed = false;
        if (ok && allAffected.size > 0) {
          let nextConf = curConf;
          let nextOrphans = curOrphans;
          let nextSplits = curSplits;
          let nextTarget2hMiss = curTarget2hMiss;
          let nextGaps = curGaps;
          let newShift = 0;
          let oldShift = 0;
          for (let c = 0; c < N; c++) {
            for (let s = 0; s < SLOTS; s++) {
              if (grid[c][s] !== snap[c][s]) {
                oldShift += shiftPen(snap[c][s], s);
                newShift += shiftPen(grid[c][s], s);
              }
            }
          }
          let deltaSoft = newShift - oldShift;
          for (const u of allAffected) {
            const r = evalTeacherSoft(u);
            nextConf += r.conf - p2Conf[u];
            nextOrphans += r.orphanHalves - p2Orph[u];
            nextSplits += r.splits - p2Splits[u];
            nextTarget2hMiss += r.target2hMiss - p2Target2h[u];
            nextGaps += r.gaps - p2Gaps[u];
            deltaSoft += r.soft - p2Soft[u];
          }
          const allowed =
            nextConf <= bestConf &&
            nextOrphans <= bestOrphans &&
            nextSplits <= bestSplits &&
            nextGaps <= bestGaps &&
            nextTarget2hMiss <= curTarget2hMiss;
          if (allowed && (deltaSoft <= 0 || randP2() < Math.exp(-deltaSoft / temp))) {
            for (const u of allAffected) {
              const r = evalTeacherSoft(u);
              p2Conf[u] = r.conf;
              p2Orph[u] = r.orphanHalves;
              p2Splits[u] = r.splits;
              p2Target2h[u] = r.target2hMiss;
              p2Gaps[u] = r.gaps;
              p2Soft[u] = r.soft;
            }
            curConf = nextConf;
            curOrphans = nextOrphans;
            curSplits = nextSplits;
            curTarget2hMiss = nextTarget2hMiss;
            curGaps = nextGaps;
            curSoft += deltaSoft;
            if (curSoft < bestSoft) {
              bestSoft = curSoft;
              for (let i = 0; i < N; i++) {
                polishedGrid[i] = [...grid[i]];
                const m = mergePairByClass[i];
                polishedMergeIsFr[i] = m ? m.frTask.hasMergedBak : true;
              }
            }
            committed = true;
          }
        }
        if (!committed) {
          for (let c = 0; c < N; c++) grid[c] = snap[c];
          for (let tx = 0; tx < T; tx++) {
            tSlotItems[tx].fill(0);
            tMergedItems[tx].fill(0);
            tRoomSum[tx].fill(0);
          }
          bakHalfUnits.fill(0);
          for (let c = 0; c < N; c++) {
            for (let sl = 0; sl < SLOTS; sl++) applyTaskCounts(grid[c][sl], sl, 1);
          }
        }
      }
      continue;
    }

    if (mv < 0.62) {
      // Zero-allocation Kempe-chain swap between s1 and s2 (with coupled twin classes preserved!)
      let startCi = Math.floor(randP2() * N);
      let s1 = Math.floor(randP2() * SLOTS);
      let s2 = Math.floor(randP2() * (SLOTS - 1));
      if (s2 >= s1) s2 += 1;

      chainMask.fill(0);
      chainMask[startCi] = 1;
      queueArr[0] = startCi;
      let qLen = 1;
      let qi = 0;
      stamp = (stamp + 1) | 0;
      if (stamp === 0) {
        seenTeacherStamp.fill(0);
        stamp = 1;
      }
      let uniqLen = 0;

      while (qi < qLen && qLen < N) {
        const c = queueArr[qi++];
        const k1 = grid[c][s1];
        const k2 = grid[c][s2];
        const k1tx = k1 ? k1.tx : -1;
        const k1b = k1 && k1.hasMergedBak ? bakTx : -1;
        const k2tx = k2 ? k2.tx : -1;
        const k2b = k2 && k2.hasMergedBak ? bakTx : -1;
        if (k1tx >= 0 && seenTeacherStamp[k1tx] !== stamp) { seenTeacherStamp[k1tx] = stamp; uniqBuf[uniqLen++] = k1tx; }
        if (k1b >= 0 && seenTeacherStamp[k1b] !== stamp) { seenTeacherStamp[k1b] = stamp; uniqBuf[uniqLen++] = k1b; }
        if (k2tx >= 0 && seenTeacherStamp[k2tx] !== stamp) { seenTeacherStamp[k2tx] = stamp; uniqBuf[uniqLen++] = k2tx; }
        if (k2b >= 0 && seenTeacherStamp[k2b] !== stamp) { seenTeacherStamp[k2b] = stamp; uniqBuf[uniqLen++] = k2b; }
        if (k1?.hasMergedBak || k2?.hasMergedBak) {
          const tw = twinOfClass[c];
          if (tw >= 0 && !chainMask[tw]) {
            chainMask[tw] = 1;
            queueArr[qLen++] = tw;
          }
        }

        for (let other = 0; other < N; other++) {
          if (chainMask[other]) continue;
          const o1 = grid[other][s1];
          const o2 = grid[other][s2];
          const o1tx = o1 ? o1.tx : -1;
          const o1b = o1 && o1.hasMergedBak ? bakTx : -1;
          const o2tx = o2 ? o2.tx : -1;
          const o2b = o2 && o2.hasMergedBak ? bakTx : -1;
          if (
            (o1tx >= 0 && (o1tx === k2tx || o1tx === k2b)) ||
            (o1b >= 0 && (o1b === k2tx || o1b === k2b)) ||
            (o2tx >= 0 && (o2tx === k1tx || o2tx === k1b)) ||
            (o2b >= 0 && (o2b === k1tx || o2b === k1b))
          ) {
            chainMask[other] = 1;
            queueArr[qLen++] = other;
          }
        }
      }

      if (qLen === N || uniqLen === 0) continue;
      let touchesBlocked = false;
      for (let i = 0; i < qLen; i++) {
        const c = queueArr[i];
        const a = grid[c][s1];
        const b = grid[c][s2];
        if (a?.pinnedSlot !== undefined || b?.pinnedSlot !== undefined) { touchesBlocked = true; break; }
        if ((!a || !b) && !(isAllowedEmptySlot(s1) && isAllowedEmptySlot(s2))) { touchesBlocked = true; break; }
      }
      if (touchesBlocked) continue;

      let oldShift = 0;
      let newShift = 0;
      for (let i = 0; i < qLen; i++) {
        const c = queueArr[i];
        const a = grid[c][s1];
        const b = grid[c][s2];
        oldShift += shiftPen(a, s1) + shiftPen(b, s2);
        newShift += shiftPen(a, s2) + shiftPen(b, s1);
        grid[c][s1] = b;
        grid[c][s2] = a;
        applyTaskCounts(a, s1, -1); applyTaskCounts(a, s2, 1);
        applyTaskCounts(b, s2, -1); applyTaskCounts(b, s1, 1);
      }

      let nextConf = curConf;
      let nextOrphans = curOrphans;
      let nextSplits = curSplits;
      let nextTarget2hMiss = curTarget2hMiss;
      let nextGaps = curGaps;
      let deltaSoft = newShift - oldShift;
      for (let i = 0; i < uniqLen; i++) {
        const u = uniqBuf[i];
        const r = evalTeacherSoft(u);
        nextConf += r.conf - p2Conf[u];
        nextOrphans += r.orphanHalves - p2Orph[u];
        nextSplits += r.splits - p2Splits[u];
        nextTarget2hMiss += r.target2hMiss - p2Target2h[u];
        nextGaps += r.gaps - p2Gaps[u];
        deltaSoft += r.soft - p2Soft[u];
      }

      const allowed =
        nextConf <= bestConf &&
        nextOrphans <= bestOrphans &&
        nextSplits <= bestSplits &&
        nextGaps <= bestGaps &&
        nextTarget2hMiss <= curTarget2hMiss;
      if (allowed && (deltaSoft <= 0 || randP2() < Math.exp(-deltaSoft / temp))) {
        for (let i = 0; i < uniqLen; i++) {
          const u = uniqBuf[i];
          const r = evalTeacherSoft(u);
          p2Conf[u] = r.conf;
          p2Orph[u] = r.orphanHalves;
          p2Splits[u] = r.splits;
          p2Target2h[u] = r.target2hMiss;
          p2Gaps[u] = r.gaps;
          p2Soft[u] = r.soft;
        }
        curConf = nextConf;
        curOrphans = nextOrphans;
        curSplits = nextSplits;
        curTarget2hMiss = nextTarget2hMiss;
        curGaps = nextGaps;
        curSoft += deltaSoft;
        if (curSoft < bestSoft) {
          bestSoft = curSoft;
          for (let i = 0; i < N; i++) {
            polishedGrid[i] = [...grid[i]];
            const m = mergePairByClass[i];
            polishedMergeIsFr[i] = m ? m.frTask.hasMergedBak : true;
          }
        }
      } else {
        for (let i = 0; i < qLen; i++) {
          const c = queueArr[i];
          const b = grid[c][s1];
          const a = grid[c][s2];
          grid[c][s1] = a;
          grid[c][s2] = b;
          applyTaskCounts(a, s1, 1); applyTaskCounts(a, s2, -1);
          applyTaskCounts(b, s2, 1); applyTaskCounts(b, s1, -1);
        }
      }
    } else if (mv < 0.78) {
      const ci = Math.floor(randP2() * N);
      const s1 = Math.floor(randP2() * SLOTS);
      let s2 = Math.floor(randP2() * (SLOTS - 1));
      if (s2 >= s1) s2 += 1;
      const a = grid[ci][s1];
      const b = grid[ci][s2];
      if (!a && !b) continue;
      if (a?.pinnedSlot !== undefined || b?.pinnedSlot !== undefined) continue;
      if ((!a || !b) && !(isAllowedEmptySlot(s1) && isAllowedEmptySlot(s2))) continue;

      const tw = twinOfClass[ci];
      const needsCoupled = Boolean((a?.hasMergedBak || b?.hasMergedBak) && tw >= 0);
      const aTw = needsCoupled ? grid[tw][s1] : null;
      const bTw = needsCoupled ? grid[tw][s2] : null;
      if (needsCoupled) {
        if (Boolean(a?.hasMergedBak) !== Boolean(aTw?.hasMergedBak)) continue;
        if (Boolean(b?.hasMergedBak) !== Boolean(bTw?.hasMergedBak)) continue;
        if (aTw?.pinnedSlot !== undefined || bTw?.pinnedSlot !== undefined) continue;
        if ((!aTw || !bTw) && !(isAllowedEmptySlot(s1) && isAllowedEmptySlot(s2))) continue;
      }

      stamp = (stamp + 1) | 0;
      if (stamp === 0) { seenTeacherStamp.fill(0); stamp = 1; }
      let uniqLen = 0;
      const markS2 = (tk: InternalTask | null) => {
        if (!tk) return;
        if (seenTeacherStamp[tk.tx] !== stamp) { seenTeacherStamp[tk.tx] = stamp; uniqBuf[uniqLen++] = tk.tx; }
        if (tk.hasMergedBak && bakTx >= 0 && seenTeacherStamp[bakTx] !== stamp) { seenTeacherStamp[bakTx] = stamp; uniqBuf[uniqLen++] = bakTx; }
      };
      markS2(a); markS2(b);
      if (needsCoupled) { markS2(aTw); markS2(bTw); }
      if (uniqLen === 0) continue;

      const oldShift =
        shiftPen(a, s1) +
        shiftPen(b, s2) +
        (needsCoupled ? shiftPen(aTw, s1) + shiftPen(bTw, s2) : 0);
      const newShift =
        shiftPen(a, s2) +
        shiftPen(b, s1) +
        (needsCoupled ? shiftPen(aTw, s2) + shiftPen(bTw, s1) : 0);

      grid[ci][s1] = b;
      grid[ci][s2] = a;
      applyTaskCounts(a, s1, -1); applyTaskCounts(a, s2, 1);
      applyTaskCounts(b, s2, -1); applyTaskCounts(b, s1, 1);
      if (needsCoupled) {
        grid[tw][s1] = bTw;
        grid[tw][s2] = aTw;
        applyTaskCounts(aTw, s1, -1); applyTaskCounts(aTw, s2, 1);
        applyTaskCounts(bTw, s2, -1); applyTaskCounts(bTw, s1, 1);
      }

      let nextConf = curConf;
      let nextOrphans = curOrphans;
      let nextSplits = curSplits;
      let nextTarget2hMiss = curTarget2hMiss;
      let nextGaps = curGaps;
      let deltaSoft = newShift - oldShift;
      for (let i = 0; i < uniqLen; i++) {
        const u = uniqBuf[i];
        const r = evalTeacherSoft(u);
        nextConf += r.conf - p2Conf[u];
        nextOrphans += r.orphanHalves - p2Orph[u];
        nextSplits += r.splits - p2Splits[u];
        nextTarget2hMiss += r.target2hMiss - p2Target2h[u];
        nextGaps += r.gaps - p2Gaps[u];
        deltaSoft += r.soft - p2Soft[u];
      }

      const allowed =
        nextConf <= bestConf &&
        nextOrphans <= bestOrphans &&
        nextSplits <= bestSplits &&
        nextGaps <= bestGaps &&
        nextTarget2hMiss <= curTarget2hMiss;
      if (allowed && (deltaSoft <= 0 || randP2() < Math.exp(-deltaSoft / temp))) {
        for (let i = 0; i < uniqLen; i++) {
          const u = uniqBuf[i];
          const r = evalTeacherSoft(u);
          p2Conf[u] = r.conf;
          p2Orph[u] = r.orphanHalves;
          p2Splits[u] = r.splits;
          p2Target2h[u] = r.target2hMiss;
          p2Gaps[u] = r.gaps;
          p2Soft[u] = r.soft;
        }
        curConf = nextConf;
        curOrphans = nextOrphans;
        curSplits = nextSplits;
        curTarget2hMiss = nextTarget2hMiss;
        curGaps = nextGaps;
        curSoft += deltaSoft;
        if (curSoft < bestSoft) {
          bestSoft = curSoft;
          for (let i = 0; i < N; i++) {
            polishedGrid[i] = [...grid[i]];
            const m = mergePairByClass[i];
            polishedMergeIsFr[i] = m ? m.frTask.hasMergedBak : true;
          }
        }
      } else {
        grid[ci][s1] = a;
        grid[ci][s2] = b;
        applyTaskCounts(a, s1, 1); applyTaskCounts(a, s2, -1);
        applyTaskCounts(b, s2, 1); applyTaskCounts(b, s1, -1);
        if (needsCoupled) {
          grid[tw][s1] = aTw;
          grid[tw][s2] = bTw;
          applyTaskCounts(aTw, s1, 1); applyTaskCounts(aTw, s2, -1);
          applyTaskCounts(bTw, s2, 1); applyTaskCounts(bTw, s1, -1);
        }
      }
    } else {
      const c1 = Math.floor(randP2() * N);
      let c2 = Math.floor(randP2() * (N - 1));
      if (c2 >= c1) c2 += 1;
      const s1 = Math.floor(randP2() * SLOTS);
      let s2 = Math.floor(randP2() * (SLOTS - 1));
      if (s2 >= s1) s2 += 1;

      const a1 = grid[c1][s1];
      const b1 = grid[c1][s2];
      const a2 = grid[c2][s1];
      const b2 = grid[c2][s2];
      if (
        a1?.pinnedSlot !== undefined ||
        b1?.pinnedSlot !== undefined ||
        a2?.pinnedSlot !== undefined ||
        b2?.pinnedSlot !== undefined
      ) {
        continue;
      }
      if ((!a1 || !b1 || !a2 || !b2) && !(isAllowedEmptySlot(s1) && isAllowedEmptySlot(s2))) {
        continue;
      }
      if (a1?.hasMergedBak || b1?.hasMergedBak || a2?.hasMergedBak || b2?.hasMergedBak) {
        continue;
      }

      stamp = (stamp + 1) | 0;
      if (stamp === 0) { seenTeacherStamp.fill(0); stamp = 1; }
      let uniqLen = 0;
      const markT2 = (tk: InternalTask | null) => {
        if (!tk) return;
        if (seenTeacherStamp[tk.tx] !== stamp) { seenTeacherStamp[tk.tx] = stamp; uniqBuf[uniqLen++] = tk.tx; }
        if (tk.hasMergedBak && bakTx >= 0 && seenTeacherStamp[bakTx] !== stamp) { seenTeacherStamp[bakTx] = stamp; uniqBuf[uniqLen++] = bakTx; }
      };
      markT2(a1); markT2(b1); markT2(a2); markT2(b2);
      if (uniqLen === 0) continue;

      const oldShift =
        shiftPen(a1, s1) + shiftPen(b1, s2) + shiftPen(a2, s1) + shiftPen(b2, s2);
      const newShift =
        shiftPen(a1, s2) + shiftPen(b1, s1) + shiftPen(a2, s2) + shiftPen(b2, s1);

      grid[c1][s1] = b1;
      grid[c1][s2] = a1;
      grid[c2][s1] = b2;
      grid[c2][s2] = a2;
      applyTaskCounts(a1, s1, -1); applyTaskCounts(a1, s2, 1);
      applyTaskCounts(b1, s2, -1); applyTaskCounts(b1, s1, 1);
      applyTaskCounts(a2, s1, -1); applyTaskCounts(a2, s2, 1);
      applyTaskCounts(b2, s2, -1); applyTaskCounts(b2, s1, 1);

      let nextConf = curConf;
      let nextOrphans = curOrphans;
      let nextSplits = curSplits;
      let nextTarget2hMiss = curTarget2hMiss;
      let nextGaps = curGaps;
      let deltaSoft = newShift - oldShift;
      for (let i = 0; i < uniqLen; i++) {
        const u = uniqBuf[i];
        const r = evalTeacherSoft(u);
        nextConf += r.conf - p2Conf[u];
        nextOrphans += r.orphanHalves - p2Orph[u];
        nextSplits += r.splits - p2Splits[u];
        nextTarget2hMiss += r.target2hMiss - p2Target2h[u];
        nextGaps += r.gaps - p2Gaps[u];
        deltaSoft += r.soft - p2Soft[u];
      }

      const allowed =
        nextConf <= bestConf &&
        nextOrphans <= bestOrphans &&
        nextSplits <= bestSplits &&
        nextGaps <= bestGaps &&
        nextTarget2hMiss <= curTarget2hMiss;
      if (allowed && (deltaSoft <= 0 || randP2() < Math.exp(-deltaSoft / temp))) {
        for (let i = 0; i < uniqLen; i++) {
          const u = uniqBuf[i];
          const r = evalTeacherSoft(u);
          p2Conf[u] = r.conf;
          p2Orph[u] = r.orphanHalves;
          p2Splits[u] = r.splits;
          p2Target2h[u] = r.target2hMiss;
          p2Gaps[u] = r.gaps;
          p2Soft[u] = r.soft;
        }
        curConf = nextConf;
        curOrphans = nextOrphans;
        curSplits = nextSplits;
        curTarget2hMiss = nextTarget2hMiss;
        curGaps = nextGaps;
        curSoft += deltaSoft;
        if (curSoft < bestSoft) {
          bestSoft = curSoft;
          for (let i = 0; i < N; i++) {
            polishedGrid[i] = [...grid[i]];
            const m = mergePairByClass[i];
            polishedMergeIsFr[i] = m ? m.frTask.hasMergedBak : true;
          }
        }
      } else {
        grid[c1][s1] = a1;
        grid[c1][s2] = b1;
        grid[c2][s1] = a2;
        grid[c2][s2] = b2;
        applyTaskCounts(a1, s1, 1); applyTaskCounts(a1, s2, -1);
        applyTaskCounts(b1, s2, 1); applyTaskCounts(b1, s1, -1);
        applyTaskCounts(a2, s1, 1); applyTaskCounts(a2, s2, -1);
        applyTaskCounts(b2, s2, 1); applyTaskCounts(b2, s1, -1);
      }
    }
  }

  for (let ci = 0; ci < N; ci++) {
    const mp = mergePairByClass[ci];
    if (mp) {
      mp.frTask.hasMergedBak = polishedMergeIsFr[ci];
      mp.enTask.hasMergedBak = !polishedMergeIsFr[ci];
    }
  }

  const rows: CorrectionClassRow[] = [];
  const entries: CorrectionCell[] = [];

  for (let ci = 0; ci < N; ci++) {
    const classId = classIds[ci];
    const roomNumber = roomByClass.get(classId) || ci + 1;
    const roomLabel = `قاعة ${roomNumber}`;
    const slots: Array<CorrectionCell | null> = new Array(SLOTS).fill(null);

    for (let sl = 0; sl < SLOTS; sl++) {
      const tk = polishedGrid[ci][sl];
      if (!tk) continue;
      const subj = CORRECTION_SUBJECTS[tk.si];
      const tid = teacherIds[tk.tx];
      const tName = teacherMap.get(tid)?.name || 'أستاذ المادة';
      const timeSlot = CORRECTION_TIME_SLOTS[sl];

      const cell: CorrectionCell = {
        classId,
        subjectId: subj.id,
        subjectLabel: subj.label,
        shortSubjectLabel: subj.shortLabel,
        isCore: subj.isCore,
        slotIndex: sl,
        slotLabel: timeSlot.label,
        shift: timeSlot.shift,
        teacherId: tid,
        teacherName: tName,
        roomNumber,
        roomLabel,
        mergedSecondary:
          tk.hasMergedBak && bakTx >= 0
            ? {
                subjectId: 'isl',
                subjectLabel: 'تربية إسلامية',
                shortSubjectLabel: 'إسلامية',
                teacherId: bakTid,
                teacherName: bakName,
                half: 1,
                halfTimeLabel: formatHalfTimeLabel(sl, 1),
              }
            : undefined,
      };
      slots[sl] = cell;
      entries.push(cell);
    }

    rows.push({
      classId,
      levelPrefix: getLevelPrefix(classId),
      roomNumber,
      roomLabel,
      slots,
    });
  }

  normalizeMergedHalfSlots(rows);
  const metrics = evaluateCorrectionEntries(entries, dayId);

  return {
    dayId,
    dayTitle,
    levelsSubtitle,
    rows,
    entries,
    ...metrics,
  };
}

export function buildCorrectionSchedulePlan(state: AppState): FullCorrectionPlan {
  const sortNumeric = (a: string, b: string) => parseClassOrder(a) - parseClassOrder(b);

  const y4 = state.classes.filter((c) => c.startsWith('4م')).sort(sortNumeric);
  const y2 = state.classes.filter((c) => c.startsWith('2م')).sort(sortNumeric);
  const y3 = state.classes.filter((c) => c.startsWith('3م')).sort(sortNumeric);
  const y1 = state.classes.filter((c) => c.startsWith('1م')).sort(sortNumeric);

  // Sunday: 4م1..4م7 in Rooms 1..7, then 2م1..2م8 in Rooms 8..15
  const sundayOrdered = [
    ...y4.map((classId, idx) => ({ classId, roomNumber: idx + 1 })),
    ...y2.map((classId, idx) => ({ classId, roomNumber: y4.length + idx + 1 })),
  ];

  // Monday: Rooms start from 1, 2, 3... up to 18 (3م1..3م8 in 1..8, then 1م1..1م10 in 9..18)
  const mondayOrdered = [
    ...y3.map((classId, idx) => ({ classId, roomNumber: idx + 1 })),
    ...y1.map((classId, idx) => ({ classId, roomNumber: y3.length + idx + 1 })),
  ];

  const sunday = solveDaySchedule({
    dayId: 'sunday',
    dayTitle: 'اليوم الأول: الأحد',
    levelsSubtitle: 'السنة الرابعة (قاعات 1–7) + السنة الثانية (قاعات 8–15)',
    orderedClassRooms: sundayOrdered,
    state,
  });

  const monday = solveDaySchedule({
    dayId: 'monday',
    dayTitle: 'اليوم الثاني: الإثنين',
    levelsSubtitle: 'السنة الثالثة (قاعات 1–8) + السنة الأولى (قاعات 9–18)',
    orderedClassRooms: mondayOrdered,
    state,
  });

  return {
    sunday,
    monday,
    excludedSubjects: [
      'الإعلام الآلي',
      'التربية التشكيلية (الرسم)',
      'التربية البدنية والرياضية',
    ],
    totalSessions: sunday.entries.length + monday.entries.length,
    totalTeacherConflicts: sunday.teacherConflicts + monday.teacherConflicts,
    totalTeacherGaps: sunday.totalTeacherGaps + monday.totalTeacherGaps,
    totalSplitShifts: sunday.splitShiftCount + monday.splitShiftCount,
  };
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function xmlParagraph(
  text: string,
  options?: {
    bold?: boolean;
    sizeHalfPt?: number;
    align?: 'center' | 'right' | 'left';
    colorHex?: string;
    spaceBefore?: number;
    spaceAfter?: number;
  }
): string {
  const jc =
    options?.align === 'left' ? 'left' : options?.align === 'right' ? 'right' : 'center';
  const sz = options?.sizeHalfPt ?? 20;
  const color = options?.colorHex ? `<w:color w:val="${options.colorHex}"/>` : '';
  const bold = options?.bold ? '<w:b/><w:bCs/>' : '';
  const before = options?.spaceBefore ?? 0;
  const after = options?.spaceAfter ?? 20;

  const lines = text.split('\n');
  const runs = lines
    .map((line, idx) => {
      const br = idx > 0 ? '<w:br/>' : '';
      return `${br}<w:r><w:rPr><w:rtl/><w:rFonts w:ascii="Cairo" w:hAnsi="Cairo" w:cs="Cairo"/>${bold}${color}<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr><w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r>`;
    })
    .join('');

  return `<w:p><w:pPr><w:bidi/><w:jc w:val="${jc}"/><w:spacing w:before="${before}" w:after="${after}"/></w:pPr>${runs}</w:p>`;
}

function xmlCell(
  paragraphsXml: string,
  options?: {
    widthDxa?: number;
    fillHex?: string;
    gridSpan?: number;
    borders?: boolean;
    pad?: number;
  }
): string {
  const span = options?.gridSpan && options.gridSpan > 1 ? `<w:gridSpan w:val="${options.gridSpan}"/>` : '';
  const width = options?.widthDxa
    ? `<w:tcW w:w="${options.widthDxa}" w:type="dxa"/>`
    : '<w:tcW w:w="0" w:type="auto"/>';
  const shd = options?.fillHex
    ? `<w:shd w:val="clear" w:color="auto" w:fill="${options.fillHex}"/>`
    : '';
  const borders =
    options?.borders === false
      ? `<w:tcBorders>
          <w:top w:val="none"/><w:left w:val="none"/>
          <w:bottom w:val="none"/><w:right w:val="none"/>
        </w:tcBorders>`
      : `<w:tcBorders>
          <w:top w:val="single" w:sz="6" w:space="0" w:color="1E293B"/>
          <w:left w:val="single" w:sz="6" w:space="0" w:color="1E293B"/>
          <w:bottom w:val="single" w:sz="6" w:space="0" w:color="1E293B"/>
          <w:right w:val="single" w:sz="6" w:space="0" w:color="1E293B"/>
        </w:tcBorders>`;
  const pad = options?.pad ?? 42;
  return `<w:tc><w:tcPr>${width}${span}${borders}${shd}<w:tcMar><w:top w:w="${pad}" w:type="dxa"/><w:left w:w="${pad}" w:type="dxa"/><w:bottom w:w="${pad}" w:type="dxa"/><w:right w:w="${pad}" w:type="dxa"/></w:tcMar><w:vAlign w:val="center"/></w:tcPr>${paragraphsXml || '<w:p/>'}</w:tc>`;
}

export interface CorrectionDocMeta {
  schoolName: string;
  directorateName: string;
  academicYear: string;
  termTitle: string;
  sundayDateLabel: string;
  mondayDateLabel: string;
  viewMode: 'grid' | 'list' | 'teachers' | 'perTeacher';
  dayFilter?: 'both' | 'sunday' | 'monday';
  teacherFilterId?: string;
}

function buildDocxHeaderAndTitleXml(
  day: CorrectionDaySchedule,
  meta: CorrectionDocMeta,
  dayDateLabel: string,
  usableWidthDxa: number
): string {
  const halfW = Math.floor(usableWidthDxa / 2);
  const headerTable = `
    <w:tbl>
      <w:tblPr>
        <w:bidiVisual/>
        <w:tblW w:w="${usableWidthDxa}" w:type="dxa"/>
        <w:tblBorders>
          <w:top w:val="none"/><w:left w:val="none"/><w:bottom w:val="single" w:sz="8" w:color="0F172A"/>
          <w:right w:val="none"/><w:insideH w:val="none"/><w:insideV w:val="none"/>
        </w:tblBorders>
      </w:tblPr>
      <w:tr>
        ${xmlCell(
          xmlParagraph(`${meta.directorateName}\nوزارة التربية الوطنية`, {
            bold: true,
            sizeHalfPt: 18,
            align: 'right',
          }),
          { widthDxa: halfW, borders: false, pad: 25 }
        )}
        ${xmlCell(
          xmlParagraph(`${meta.schoolName}\nالسنة الدراسية: ${meta.academicYear}`, {
            bold: true,
            sizeHalfPt: 18,
            align: 'left',
          }),
          { widthDxa: halfW, borders: false, pad: 25 }
        )}
      </w:tr>
    </w:tbl>
  `;

  return `
    ${xmlParagraph('الجمهورية الجزائرية الديمقراطية الشعبية', { bold: true, sizeHalfPt: 22, align: 'center', spaceAfter: 30 })}
    ${headerTable}
    ${xmlParagraph(`جدول التصحيح الجماعي — ${meta.termTitle}`, { bold: true, sizeHalfPt: 26, align: 'center', spaceBefore: 80, spaceAfter: 25 })}
    ${xmlParagraph(`${day.dayTitle}${dayDateLabel ? ` (${dayDateLabel})` : ''}  |  ${day.levelsSubtitle}`, { bold: true, sizeHalfPt: 20, align: 'center', colorHex: '0F766E', spaceAfter: 70 })}
  `;
}

function buildDocxFooterStampXml(meta: CorrectionDocMeta, usableWidthDxa: number): string {
  const thirdW = Math.floor(usableWidthDxa / 3);
  return `
    <w:p><w:pPr><w:spacing w:before="80" w:after="30"/></w:pPr></w:p>
    <w:tbl>
      <w:tblPr>
        <w:bidiVisual/>
        <w:tblW w:w="${usableWidthDxa}" w:type="dxa"/>
        <w:tblBorders>
          <w:top w:val="none"/><w:left w:val="none"/><w:bottom w:val="none"/>
          <w:right w:val="none"/><w:insideH w:val="none"/><w:insideV w:val="none"/>
        </w:tblBorders>
      </w:tblPr>
      <w:tr>
        ${xmlCell(
          xmlParagraph('مستشار(ة) التربية:\n\nالختم والإمضاء:', { bold: true, sizeHalfPt: 18, align: 'center' }),
          { widthDxa: thirdW, borders: false, pad: 25 }
        )}
        ${xmlCell(
          xmlParagraph('التوقيت: 08:00–12:00 و 13:00–17:00 (استراحة الغداء 12:00–13:00)\nالأحد: 2م ساعة كاملة في التربية الإسلامية (0 دمج) · الإثنين: 6 أقسام 1م ساعة كاملة + قسمان مدمجان 30د+30د · الساعة الواحدة 11:00–12:00', {
            bold: false,
            sizeHalfPt: 14,
            align: 'center',
            colorHex: '475569',
          }),
          { widthDxa: thirdW, borders: false, pad: 25 }
        )}
        ${xmlCell(
          xmlParagraph(`المدير(ة) — ${meta.schoolName}\n\nالدمغة والختم الرسمي:`, {
            bold: true,
            sizeHalfPt: 18,
            align: 'center',
          }),
          { widthDxa: thirdW, borders: false, pad: 25 }
        )}
      </w:tr>
    </w:tbl>
  `;
}

function buildDayGridTableXml(day: CorrectionDaySchedule, usableWidthDxa: number): string {
  const roomColW = 900;
  const classColW = 860;
  const slotColW = Math.floor((usableWidthDxa - roomColW - classColW) / CORRECTION_TIME_SLOTS.length);

  const shiftRow = `<w:tr>
    ${xmlCell(xmlParagraph('الترتيب', { bold: true, sizeHalfPt: 16 }), {
      widthDxa: roomColW + classColW,
      gridSpan: 2,
      fillHex: 'E2E8F0',
      pad: 28,
    })}
    ${xmlCell(xmlParagraph('الفترة الصباحية (08:00 – 12:00) — 4 حصص × 1 سا', { bold: true, sizeHalfPt: 17, colorHex: '065F46' }), {
      widthDxa: slotColW * 4,
      gridSpan: 4,
      fillHex: 'D1FAE5',
      pad: 32,
    })}
    ${xmlCell(xmlParagraph('الفترة المسائية (13:00 – 17:00 بعد الإفطار) — 4 حصص × 1 سا', { bold: true, sizeHalfPt: 17, colorHex: '1E3A8A' }), {
      widthDxa: slotColW * 4,
      gridSpan: 4,
      fillHex: 'DBEAFE',
      pad: 32,
    })}
  </w:tr>`;

  const timeRow = `<w:tr>
    ${xmlCell(xmlParagraph('القاعة', { bold: true, sizeHalfPt: 17 }), { widthDxa: roomColW, fillHex: 'F1F5F9', pad: 28 })}
    ${xmlCell(xmlParagraph('القسم', { bold: true, sizeHalfPt: 17 }), { widthDxa: classColW, fillHex: 'F1F5F9', pad: 28 })}
    ${CORRECTION_TIME_SLOTS.map((slot) =>
      xmlCell(xmlParagraph(slot.shortLabel, { bold: true, sizeHalfPt: 16 }), {
        widthDxa: slotColW,
        fillHex: slot.shift === 'morning' ? 'ECFDF5' : 'EFF6FF',
        pad: 26,
      })
    ).join('')}
  </w:tr>`;

  const bodyRows = day.rows
    .map((row, rIdx) => {
      const altFill = rIdx % 2 === 1 ? 'F8FAFC' : undefined;
      return `<w:tr>
        ${xmlCell(xmlParagraph(row.roomLabel, { bold: true, sizeHalfPt: 16 }), {
          widthDxa: roomColW,
          fillHex: 'E2E8F0',
          pad: 26,
        })}
        ${xmlCell(xmlParagraph(row.classId, { bold: true, sizeHalfPt: 17 }), {
          widthDxa: classColW,
          fillHex: 'F1F5F9',
          pad: 26,
        })}
        ${row.slots
          .map((cell) => {
            if (!cell) {
              return xmlCell(xmlParagraph('خروج مبكر', { bold: true, sizeHalfPt: 13, colorHex: '64748B' }), {
                widthDxa: slotColW,
                fillHex: 'F8FAFC',
                pad: 22,
              });
            }
            if (cell.mergedSecondary) {
              const m = cell.mergedSecondary;
              const pStart = (cell.primaryHalfTimeLabel || '').split('–')[0].trim();
              const mStart = m.halfTimeLabel.split('–')[0].trim();
              const line1 =
                m.half === 1
                  ? `${mStart} ${m.shortSubjectLabel}30د: ${m.teacherName}`
                  : `${pStart} ${cell.shortSubjectLabel}30د: ${cell.teacherName}`;
              const line2 =
                m.half === 1
                  ? `${pStart} ${cell.shortSubjectLabel}30د: ${cell.teacherName}`
                  : `${mStart} ${m.shortSubjectLabel}30د: ${m.teacherName}`;
              return xmlCell(
                `${xmlParagraph(line1, { bold: true, sizeHalfPt: 12, spaceAfter: 4 })}${xmlParagraph(line2, {
                  bold: true,
                  sizeHalfPt: 12,
                  colorHex: '0F766E',
                  spaceAfter: 0,
                })}`,
                {
                  widthDxa: slotColW,
                  fillHex: 'FEF3C7',
                  pad: 18,
                }
              );
            }
            const subShort = cell.shortSubjectLabel;
            return xmlCell(
              `${xmlParagraph(subShort, { bold: true, sizeHalfPt: 16, spaceAfter: 6 })}${xmlParagraph(cell.teacherName, {
                sizeHalfPt: 13,
                colorHex: '334155',
                spaceAfter: 0,
              })}`,
              {
                widthDxa: slotColW,
                fillHex: cell.isCore ? 'F0FDF4' : altFill,
                pad: 22,
              }
            );
          })
          .join('')}
      </w:tr>`;
    })
    .join('');

  return `<w:tbl>
    <w:tblPr>
      <w:bidiVisual/>
      <w:tblW w:w="${usableWidthDxa}" w:type="dxa"/>
      <w:tblLayout w:type="fixed"/>
    </w:tblPr>
    ${shiftRow}
    ${timeRow}
    ${bodyRows}
  </w:tbl>`;
}

function buildDayListTableXml(day: CorrectionDaySchedule, usableWidthDxa: number): string {
  const colW = {
    room: 1100,
    cls: 1000,
    sub: 3000,
    time: 2100,
    teacher: usableWidthDxa - (1100 + 1000 + 3000 + 2100),
  };

  const header = `<w:tr>
    ${xmlCell(xmlParagraph('القاعة', { bold: true, sizeHalfPt: 18 }), { widthDxa: colW.room, fillHex: 'E2E8F0' })}
    ${xmlCell(xmlParagraph('القسم', { bold: true, sizeHalfPt: 18 }), { widthDxa: colW.cls, fillHex: 'E2E8F0' })}
    ${xmlCell(xmlParagraph('المادة', { bold: true, sizeHalfPt: 18 }), { widthDxa: colW.sub, fillHex: 'E2E8F0' })}
    ${xmlCell(xmlParagraph('الساعة', { bold: true, sizeHalfPt: 18 }), { widthDxa: colW.time, fillHex: 'E2E8F0' })}
    ${xmlCell(xmlParagraph('الأستاذ(ة)', { bold: true, sizeHalfPt: 18 }), { widthDxa: colW.teacher, fillHex: 'E2E8F0' })}
  </w:tr>`;

  const lines = expandCorrectionEntriesToListLines(day.entries);

  const rowsXml = lines
    .map((line, i) => {
      const fill = line.isMergedHalf ? 'FEF9C3' : i % 2 === 1 ? 'F8FAFC' : undefined;
      return `<w:tr>
        ${xmlCell(xmlParagraph(line.roomLabel, { bold: true, sizeHalfPt: 16 }), { widthDxa: colW.room, fillHex: 'E2E8F0', pad: 24 })}
        ${xmlCell(xmlParagraph(line.classId, { bold: true, sizeHalfPt: 16 }), { widthDxa: colW.cls, fillHex: 'F1F5F9', pad: 24 })}
        ${xmlCell(xmlParagraph(line.subjectLabel, { bold: true, sizeHalfPt: 16 }), { widthDxa: colW.sub, fillHex: fill, pad: 24 })}
        ${xmlCell(xmlParagraph(line.timeLabel, { bold: true, sizeHalfPt: 16 }), { widthDxa: colW.time, fillHex: fill, pad: 24 })}
        ${xmlCell(xmlParagraph(line.teacherName, { sizeHalfPt: 16 }), { widthDxa: colW.teacher, fillHex: fill, pad: 24 })}
      </w:tr>`;
    })
    .join('');

  return `<w:tbl>
    <w:tblPr>
      <w:bidiVisual/>
      <w:tblW w:w="${usableWidthDxa}" w:type="dxa"/>
    </w:tblPr>
    ${header}
    ${rowsXml}
  </w:tbl>`;
}

function buildDayTeachersTableXml(day: CorrectionDaySchedule, usableWidthDxa: number): string {
  const colW = {
    teacher: 2200,
    subj: 1900,
    hours: 900,
    range: 1900,
    gaps: 800,
    route: usableWidthDxa - (2200 + 1900 + 900 + 1900 + 800),
  };

  const header = `<w:tr>
    ${xmlCell(xmlParagraph('الأستاذ(ة)', { bold: true, sizeHalfPt: 17 }), { widthDxa: colW.teacher, fillHex: 'E2E8F0' })}
    ${xmlCell(xmlParagraph('المادة', { bold: true, sizeHalfPt: 17 }), { widthDxa: colW.subj, fillHex: 'E2E8F0' })}
    ${xmlCell(xmlParagraph('الحصص', { bold: true, sizeHalfPt: 17 }), { widthDxa: colW.hours, fillHex: 'E2E8F0' })}
    ${xmlCell(xmlParagraph('من – إلى', { bold: true, sizeHalfPt: 17 }), { widthDxa: colW.range, fillHex: 'E2E8F0' })}
    ${xmlCell(xmlParagraph('فراغات', { bold: true, sizeHalfPt: 17 }), { widthDxa: colW.gaps, fillHex: 'E2E8F0' })}
    ${xmlCell(xmlParagraph('مسار القاعات بالتسلسل', { bold: true, sizeHalfPt: 17 }), { widthDxa: colW.route, fillHex: 'E2E8F0' })}
  </w:tr>`;

  const rowsXml = day.teacherSummaries
    .map((ts, i) => {
      const fill = i % 2 === 1 ? 'F8FAFC' : undefined;
      return `<w:tr>
        ${xmlCell(xmlParagraph(ts.teacherName, { bold: true, sizeHalfPt: 16 }), { widthDxa: colW.teacher, fillHex: 'F1F5F9', pad: 24 })}
        ${xmlCell(xmlParagraph(ts.subjectLabel, { sizeHalfPt: 15 }), { widthDxa: colW.subj, fillHex: fill, pad: 24 })}
        ${xmlCell(xmlParagraph(`${ts.sessionCount}`, { bold: true, sizeHalfPt: 16 }), { widthDxa: colW.hours, fillHex: fill, pad: 24 })}
        ${xmlCell(xmlParagraph(ts.timeRangeLabel, { bold: true, sizeHalfPt: 15 }), { widthDxa: colW.range, fillHex: fill, pad: 24 })}
        ${xmlCell(xmlParagraph(`${ts.gapCount}`, { bold: true, sizeHalfPt: 16, colorHex: ts.gapCount === 0 ? '065F46' : 'B45309' }), { widthDxa: colW.gaps, fillHex: fill, pad: 24 })}
        ${xmlCell(xmlParagraph(ts.roomSequenceLabel, { sizeHalfPt: 15, align: 'right' }), { widthDxa: colW.route, fillHex: fill, pad: 24 })}
      </w:tr>`;
    })
    .join('');

  return `<w:tbl>
    <w:tblPr>
      <w:bidiVisual/>
      <w:tblW w:w="${usableWidthDxa}" w:type="dxa"/>
    </w:tblPr>
    ${header}
    ${rowsXml}
  </w:tbl>`;
}

function formatSlipSessionLine(s: TeacherDaySessionItem, multiSubj: boolean): string {
  const roomShort = `ق${s.roomNumber}`;
  if (s.durationLabel === '30 د' || multiSubj) {
    const shortSub = s.subjectLabel.replace(/\s*\(30 د.*?\)/, '').trim();
    const tag = s.durationLabel === '30 د' ? `${shortSub} 30د` : shortSub;
    return `${s.timeLabel} | ${roomShort} (${s.classId}) ${tag}`;
  }
  return `${s.timeLabel} | ${roomShort} (${s.classId})`;
}

function buildSingleSlipCellXml(
  t: TeacherTwoDaySchedule | null,
  slipWidthDxa: number
): string {
  if (!t) {
    return `<w:tc><w:tcPr><w:tcW w:w="${slipWidthDxa}" w:type="dxa"/><w:tcBorders><w:top w:val="none"/><w:left w:val="none"/><w:bottom w:val="none"/><w:right w:val="none"/></w:tcBorders></w:tcPr><w:p/></w:tc>`;
  }
  const innerHalfW = Math.floor(slipWidthDxa / 2);
  const distinctSubjects = new Set(
    [...t.sundaySessions, ...t.mondaySessions].map((s) =>
      s.subjectLabel.replace(/\s*\(.*?\)/g, '').trim()
    )
  );
  const showSub = distinctSubjects.size > 1;

  const sunLines =
    t.sundaySessions.length === 0
      ? '— راحة —'
      : t.sundaySessions.map((s) => formatSlipSessionLine(s, showSub)).join('\n');
  const monLines =
    t.mondaySessions.length === 0
      ? '— راحة —'
      : t.mondaySessions.map((s) => formatSlipSessionLine(s, showSub)).join('\n');

  const innerTable = `
    <w:tbl>
      <w:tblPr>
        <w:bidiVisual/>
        <w:tblW w:w="${slipWidthDxa}" w:type="dxa"/>
        <w:tblLayout w:type="fixed"/>
        <w:tblBorders>
          <w:top w:val="dashed" w:sz="8" w:space="0" w:color="334155"/>
          <w:left w:val="dashed" w:sz="8" w:space="0" w:color="334155"/>
          <w:bottom w:val="dashed" w:sz="8" w:space="0" w:color="334155"/>
          <w:right w:val="dashed" w:sz="8" w:space="0" w:color="334155"/>
          <w:insideH w:val="single" w:sz="4" w:space="0" w:color="94A3B8"/>
          <w:insideV w:val="single" w:sz="4" w:space="0" w:color="94A3B8"/>
        </w:tblBorders>
      </w:tblPr>
      <w:tr>
        ${xmlCell(
          xmlParagraph(`${t.teacherName} — ${t.subjectLabel} (${t.totalSessions}ح)`, {
            bold: true,
            sizeHalfPt: 15,
            align: 'center',
            colorHex: '0F172A',
            spaceAfter: 0,
          }),
          { widthDxa: slipWidthDxa, gridSpan: 2, fillHex: 'E2E8F0', pad: 22 }
        )}
      </w:tr>
      <w:tr>
        ${xmlCell(
          xmlParagraph(`الأحد (${t.sundaySessions.length}ح)`, {
            bold: true,
            sizeHalfPt: 13,
            colorHex: '065F46',
            spaceAfter: 0,
          }),
          { widthDxa: innerHalfW, fillHex: 'ECFDF5', pad: 16 }
        )}
        ${xmlCell(
          xmlParagraph(`الإثنين (${t.mondaySessions.length}ح)`, {
            bold: true,
            sizeHalfPt: 13,
            colorHex: '1E3A8A',
            spaceAfter: 0,
          }),
          { widthDxa: slipWidthDxa - innerHalfW, fillHex: 'EFF6FF', pad: 16 }
        )}
      </w:tr>
      <w:tr>
        ${xmlCell(
          xmlParagraph(sunLines, {
            sizeHalfPt: 12,
            align: 'right',
            colorHex: t.sundaySessions.length === 0 ? '64748B' : '0F172A',
            spaceAfter: 0,
          }),
          { widthDxa: innerHalfW, pad: 18 }
        )}
        ${xmlCell(
          xmlParagraph(monLines, {
            sizeHalfPt: 12,
            align: 'right',
            colorHex: t.mondaySessions.length === 0 ? '64748B' : '0F172A',
            spaceAfter: 0,
          }),
          { widthDxa: slipWidthDxa - innerHalfW, pad: 18 }
        )}
      </w:tr>
    </w:tbl>
  `;

  return `<w:tc><w:tcPr><w:tcW w:w="${slipWidthDxa}" w:type="dxa"/><w:tcBorders><w:top w:val="none"/><w:left w:val="none"/><w:bottom w:val="none"/><w:right w:val="none"/></w:tcBorders><w:tcMar><w:top w:w="0" w:type="dxa"/><w:left w:w="0" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tcMar><w:vAlign w:val="top"/></w:tcPr>${innerTable}<w:p><w:pPr><w:spacing w:before="0" w:after="20"/><w:rPr><w:sz w:val="4"/></w:rPr></w:pPr></w:p></w:tc>`;
}

function buildSlipPairGridXml(
  pairs: TeacherSlipPair[],
  usableWidthDxa: number
): string {
  const gapW = 240;
  const slipW = Math.floor((usableWidthDxa - gapW) / 2);
  const rowsXml = pairs
    .map(
      (pair) => `<w:tr>
        ${buildSingleSlipCellXml(pair.left, slipW)}
        ${xmlCell('<w:p/>', { widthDxa: gapW, borders: false, pad: 0 })}
        ${buildSingleSlipCellXml(pair.right, slipW)}
      </w:tr>`
    )
    .join('');

  return `<w:tbl>
    <w:tblPr>
      <w:bidiVisual/>
      <w:tblW w:w="${usableWidthDxa}" w:type="dxa"/>
      <w:tblLayout w:type="fixed"/>
      <w:tblBorders>
        <w:top w:val="none"/><w:left w:val="none"/><w:bottom w:val="none"/>
        <w:right w:val="none"/><w:insideH w:val="none"/><w:insideV w:val="none"/>
      </w:tblBorders>
    </w:tblPr>
    ${rowsXml}
  </w:tbl>`;
}

export async function generateCorrectionWordDocxBlob(
  plan: FullCorrectionPlan,
  meta: CorrectionDocMeta
): Promise<Blob> {
  const zip = new JSZip();

  const isLandscape = meta.viewMode === 'grid';
  const pageW = isLandscape ? 16838 : 11906;
  const pageH = isLandscape ? 11906 : 16838;
  const marginX = isLandscape ? 500 : 540;
  const usableW = pageW - marginX * 2;
  const orientAttr = isLandscape ? ' w:orient="landscape"' : '';

  let bodyXml = '';
  if (meta.viewMode === 'perTeacher') {
    const allTeachers = buildTeacherTwoDaySchedules(plan);
    const filteredTeachers =
      meta.teacherFilterId && meta.teacherFilterId !== 'all'
        ? allTeachers.filter((t) => t.teacherId === meta.teacherFilterId)
        : allTeachers;
    const pages = paginateTeacherSlipPages(filteredTeachers, 44);
    bodyXml = pages
      .map((pagePairs, idx) => {
        const titleBand = `${xmlParagraph(
          `${meta.schoolName} — قصاصات التصحيح للأساتذة (الأحد + الإثنين) — ${meta.termTitle}  |  صفحة ${idx + 1} من ${pages.length}`,
          { bold: true, sizeHalfPt: 18, align: 'center', colorHex: '0F172A', spaceAfter: 50 }
        )}`;
        const grid = buildSlipPairGridXml(pagePairs, usableW);
        const sep = idx > 0 ? '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' : '';
        return `${sep}${titleBand}${grid}`;
      })
      .join('');
  } else {
    const renderTable = (day: CorrectionDaySchedule) => {
      if (meta.viewMode === 'grid') return buildDayGridTableXml(day, usableW);
      if (meta.viewMode === 'teachers') return buildDayTeachersTableXml(day, usableW);
      return buildDayListTableXml(day, usableW);
    };

    const dayFilter = meta.dayFilter ?? 'both';
    const blocks: string[] = [];

    if (dayFilter === 'both' || dayFilter === 'sunday') {
      blocks.push(`
        ${buildDocxHeaderAndTitleXml(plan.sunday, meta, meta.sundayDateLabel, usableW)}
        ${renderTable(plan.sunday)}
        ${buildDocxFooterStampXml(meta, usableW)}
      `);
    }
    if (dayFilter === 'both' || dayFilter === 'monday') {
      blocks.push(`
        ${buildDocxHeaderAndTitleXml(plan.monday, meta, meta.mondayDateLabel, usableW)}
        ${renderTable(plan.monday)}
        ${buildDocxFooterStampXml(meta, usableW)}
      `);
    }

    bodyXml = blocks.join('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
  }

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${bodyXml}
    <w:sectPr>
      <w:pgSz w:w="${pageW}" w:h="${pageH}"${orientAttr}/>
      <w:pgMar w:top="450" w:right="${marginX}" w:bottom="420" w:left="${marginX}" w:header="220" w:footer="220" w:gutter="0"/>
      <w:bidi/>
    </w:sectPr>
  </w:body>
</w:document>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/contentTypes">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const wordRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>`;

  zip.file('[Content_Types].xml', contentTypesXml);
  zip.folder('_rels')?.file('.rels', relsXml);
  zip.folder('word')?.file('document.xml', documentXml);
  zip.folder('word')?.folder('_rels')?.file('document.xml.rels', wordRelsXml);

  return zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    compression: 'DEFLATE',
  });
}
