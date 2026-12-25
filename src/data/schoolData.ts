import type { DayInfo, PeriodInfo, RawStudent, ScheduleSlot, Supervisor, Teacher } from '../types/attendance';

export interface SubjectVisualMeta {
  key: string;
  label: string;
  emoji: string;
  hex: string;
  bgTintDark: string;
  bgTintLight: string;
  borderTint: string;
}

export const SUBJECT_PALETTE: SubjectVisualMeta[] = [
  {
    key: 'arabic',
    label: 'لغة عربية',
    emoji: '📖',
    hex: '#F97316',
    bgTintDark: 'rgba(249, 115, 22, 0.16)',
    bgTintLight: 'rgba(249, 115, 22, 0.12)',
    borderTint: 'rgba(249, 115, 22, 0.45)',
  },
  {
    key: 'math',
    label: 'رياضيات',
    emoji: '🔢',
    hex: '#3B82F6',
    bgTintDark: 'rgba(59, 130, 246, 0.16)',
    bgTintLight: 'rgba(59, 130, 246, 0.12)',
    borderTint: 'rgba(59, 130, 246, 0.45)',
  },
  {
    key: 'french',
    label: 'فرنسية',
    emoji: '🇫🇷',
    hex: '#EC4899',
    bgTintDark: 'rgba(236, 72, 153, 0.16)',
    bgTintLight: 'rgba(236, 72, 153, 0.12)',
    borderTint: 'rgba(236, 72, 153, 0.45)',
  },
  {
    key: 'english',
    label: 'إنجليزية',
    emoji: '🇬🇧',
    hex: '#8B5CF6',
    bgTintDark: 'rgba(139, 92, 246, 0.16)',
    bgTintLight: 'rgba(139, 92, 246, 0.12)',
    borderTint: 'rgba(139, 92, 246, 0.45)',
  },
  {
    key: 'history',
    label: 'تاريخ وجغرافيا',
    emoji: '🌍',
    hex: '#14B8A6',
    bgTintDark: 'rgba(20, 184, 166, 0.16)',
    bgTintLight: 'rgba(20, 184, 166, 0.12)',
    borderTint: 'rgba(20, 184, 166, 0.45)',
  },
  {
    key: 'science',
    label: 'علوم طبيعية',
    emoji: '🧬',
    hex: '#22C55E',
    bgTintDark: 'rgba(34, 197, 94, 0.16)',
    bgTintLight: 'rgba(34, 197, 94, 0.12)',
    borderTint: 'rgba(34, 197, 94, 0.45)',
  },
  {
    key: 'physics',
    label: 'فيزياء',
    emoji: '⚛️',
    hex: '#06B6D4',
    bgTintDark: 'rgba(6, 182, 212, 0.16)',
    bgTintLight: 'rgba(6, 182, 212, 0.12)',
    borderTint: 'rgba(6, 182, 212, 0.45)',
  },
  {
    key: 'islamic',
    label: 'تربية إسلامية',
    emoji: '🕌',
    hex: '#EAB308',
    bgTintDark: 'rgba(234, 179, 8, 0.16)',
    bgTintLight: 'rgba(234, 179, 8, 0.12)',
    borderTint: 'rgba(234, 179, 8, 0.45)',
  },
  {
    key: 'art',
    label: 'تربية فنية',
    emoji: '🎨',
    hex: '#F43F5E',
    bgTintDark: 'rgba(244, 63, 94, 0.16)',
    bgTintLight: 'rgba(244, 63, 94, 0.12)',
    borderTint: 'rgba(244, 63, 94, 0.45)',
  },
  {
    key: 'pe',
    label: 'تربية بدنية',
    emoji: '⚽',
    hex: '#EF4444',
    bgTintDark: 'rgba(239, 68, 68, 0.16)',
    bgTintLight: 'rgba(239, 68, 68, 0.12)',
    borderTint: 'rgba(239, 68, 68, 0.45)',
  },
  {
    key: 'cs',
    label: 'إعلام آلي',
    emoji: '💻',
    hex: '#6366F1',
    bgTintDark: 'rgba(99, 102, 241, 0.16)',
    bgTintLight: 'rgba(99, 102, 241, 0.12)',
    borderTint: 'rgba(99, 102, 241, 0.45)',
  },
  {
    key: 'civic',
    label: 'تربية مدنية',
    emoji: '⚖️',
    hex: '#0EA5E9',
    bgTintDark: 'rgba(14, 165, 233, 0.16)',
    bgTintLight: 'rgba(14, 165, 233, 0.12)',
    borderTint: 'rgba(14, 165, 233, 0.45)',
  },
  {
    key: 'music',
    label: 'موسيقى',
    emoji: '🎵',
    hex: '#A855F7',
    bgTintDark: 'rgba(168, 85, 247, 0.16)',
    bgTintLight: 'rgba(168, 85, 247, 0.12)',
    borderTint: 'rgba(168, 85, 247, 0.45)',
  },
  {
    key: 'other',
    label: 'غير ذلك',
    emoji: '🎓',
    hex: '#0F766E',
    bgTintDark: 'rgba(15, 118, 110, 0.18)',
    bgTintLight: 'rgba(15, 118, 110, 0.12)',
    borderTint: 'rgba(15, 118, 110, 0.45)',
  },
];

function normalizeSubjectKey(raw: string): string {
  return (raw || '')
    .trim()
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/\s+/g, ' ');
}

export interface SpecialTeacherDefaults {
  subjectLabel: string;
  canonicalRoom: string;
  iconKey: 'art' | 'cs';
}

export function getSpecialTeacherDefaults(teacherName?: string): SpecialTeacherDefaults | null {
  const n = normalizeSubjectKey(teacherName || '');
  if (!n) return null;
  // جياح خولة — أستاذة الرسم وقاعتها قاعة الرسم
  if (n.includes('جياح') && n.includes('خوله')) {
    return {
      subjectLabel: 'الرسم',
      canonicalRoom: 'قاعة الرسم',
      iconKey: 'art',
    };
  }
  // خميس وسام — أستاذة الإعلام الآلي وقاعتها قاعة الاعلام
  if (n.includes('خميس') && n.includes('وسام')) {
    return {
      subjectLabel: 'الإعلام الآلي',
      canonicalRoom: 'قاعة الاعلام',
      iconKey: 'cs',
    };
  }
  return null;
}

export function getSubjectVisualMeta(
  subject: string,
  teacherName?: string
): SubjectVisualMeta {
  const s = normalizeSubjectKey(subject);
  if (s.includes('عربي')) return SUBJECT_PALETTE[0];
  if (s.includes('رياضي')) return SUBJECT_PALETTE[1];
  if (s.includes('فرنس')) return SUBJECT_PALETTE[2];
  if (s.includes('نجليز') || s.includes('نغل')) return SUBJECT_PALETTE[3];
  if (s.includes('تاريخ') || s.includes('جغرافي') || s.includes('اجتماع')) return SUBJECT_PALETTE[4];
  if (s.includes('علوم') || s.includes('طبيع')) return SUBJECT_PALETTE[5];
  if (s.includes('فيزيا') || s.includes('تكنولوج')) return SUBJECT_PALETTE[6];
  if (s.includes('اسلام')) return SUBJECT_PALETTE[7];
  if (s.includes('فني') || s.includes('رسم') || s.includes('تشكيل')) return SUBJECT_PALETTE[8];
  if (s.includes('بدني') || s.includes('رياض')) return SUBJECT_PALETTE[9];
  if (
    s.includes('اعلام') ||
    s.includes('معلومات') ||
    s.includes('حاسوب') ||
    s.includes('كمبيوتر')
  ) {
    return SUBJECT_PALETTE[10];
  }
  if (s.includes('مدني')) return SUBJECT_PALETTE[11];
  if (s.includes('موسيق')) return SUBJECT_PALETTE[12];

  const special = getSpecialTeacherDefaults(teacherName);
  if (special?.iconKey === 'art') return SUBJECT_PALETTE[8];
  if (special?.iconKey === 'cs') return SUBJECT_PALETTE[10];

  return SUBJECT_PALETTE[13];
}

export const CLASSES: string[] = [
  '1م1', '1م2', '1م3', '1م4', '1م5', '1م6', '1م7', '1م8', '1م9', '1م10',
  '2م1', '2م2', '2م3', '2م4', '2م5', '2م6', '2م7', '2م8',
  '3م1', '3م2', '3م3', '3م4', '3م5', '3م6', '3م7', '3م8',
  '4م1', '4م2', '4م3', '4م4', '4م5', '4م6', '4م7',
];

export const SCHOOL_DAYS: DayInfo[] = [
  { index: 0, name: 'الأحد', short: 'أحد', jsDay: 0 },
  { index: 1, name: 'الإثنين', short: 'إثنين', jsDay: 1 },
  { index: 2, name: 'الثلاثاء', short: 'ثلاثاء', jsDay: 2 },
  { index: 3, name: 'الأربعاء', short: 'أربعاء', jsDay: 3 },
  { index: 4, name: 'الخميس', short: 'خميس', jsDay: 4 },
];

export const PERIODS: PeriodInfo[] = [
  {
    index: 0,
    label: 'الحصة 1',
    start: '08:00',
    end: '09:00',
    startMinutes: 480,
    endMinutes: 540,
    shift: 'صباحًا',
    isLastInShift: false,
    isFirstAfternoon: false,
    isLastOfDay: false,
  },
  {
    index: 1,
    label: 'الحصة 2',
    start: '09:00',
    end: '09:55',
    startMinutes: 540,
    endMinutes: 595,
    shift: 'صباحًا',
    isLastInShift: false,
    isFirstAfternoon: false,
    isLastOfDay: false,
  },
  {
    index: 2,
    label: 'الحصة 3',
    start: '10:05',
    end: '11:00',
    startMinutes: 605,
    endMinutes: 660,
    shift: 'صباحًا',
    isLastInShift: false,
    isFirstAfternoon: false,
    isLastOfDay: false,
  },
  {
    index: 3,
    label: 'الحصة 4',
    start: '11:00',
    end: '12:00',
    startMinutes: 660,
    endMinutes: 720,
    shift: 'صباحًا',
    isLastInShift: true,
    isFirstAfternoon: false,
    isLastOfDay: false,
  },
  {
    index: 4,
    label: 'الحصة 5',
    start: '13:00',
    end: '14:00',
    startMinutes: 780,
    endMinutes: 840,
    shift: 'مساءً',
    isLastInShift: false,
    isFirstAfternoon: true,
    isLastOfDay: false,
  },
  {
    index: 5,
    label: 'الحصة 6',
    start: '14:00',
    end: '15:00',
    startMinutes: 840,
    endMinutes: 900,
    shift: 'مساءً',
    isLastInShift: false,
    isFirstAfternoon: false,
    isLastOfDay: false,
  },
  {
    index: 6,
    label: 'الحصة 7',
    start: '15:00',
    end: '16:00',
    startMinutes: 900,
    endMinutes: 960,
    shift: 'مساءً',
    isLastInShift: false,
    isFirstAfternoon: false,
    isLastOfDay: false,
  },
  {
    index: 7,
    label: 'الحصة 8',
    start: '16:00',
    end: '17:00',
    startMinutes: 960,
    endMinutes: 1020,
    shift: 'مساءً',
    isLastInShift: true,
    isFirstAfternoon: false,
    isLastOfDay: true,
  },
];

export const ROOMS: string[] = [
  'قاعة 1', 'قاعة 2', 'قاعة 3', 'قاعة 4', 'قاعة 5',
  'قاعة 6', 'قاعة 7', 'قاعة 8', 'قاعة 9', 'قاعة 10',
  'قاعة 11', 'قاعة 12', 'قاعة 13', 'قاعة 14', 'قاعة 15',
  'قاعة 16', 'قاعة 17', 'قاعة 18', 'قاعة 19', 'قاعة 20',
  'قاعة 21', 'مخبر 1', 'مخبر 2', 'ورشة 1', 'ورشة 2', 'الملعب',
];

export const ARABIC_LETTERS: string[] = [
  'ا', 'ب', 'ت', 'ث', 'ج', 'ح', 'خ', 'د', 'ذ', 'ر', 'ز', 'س', 'ش', 'ص',
  'ض', 'ط', 'ظ', 'ع', 'غ', 'ف', 'ق', 'ك', 'ل', 'م', 'ن', 'ه', 'و', 'ي',
];

// No student/teacher/schedule PII is embedded in the client bundle.
// All records are loaded strictly after authentication from Firestore or Owner server seed import.
export const TEACHERS: Teacher[] = [];
export const ASSIGNMENTS: Record<string, string> = {};
export const CLASS_SCHEDULES: Record<string, (ScheduleSlot | null)[][]> = {};
export const DEFAULT_STUDENTS: RawStudent[] = [];
export const DEFAULT_SUPERVISORS: Supervisor[] = [];
