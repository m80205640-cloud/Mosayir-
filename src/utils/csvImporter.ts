import { normalizeArabicText } from './attendanceLogic';

export interface CsvStudentImportRow {
  name: string;
  classId: string;
  residence: 'خ' | 'ن';
}

export interface CsvStudentsParseResult {
  students: CsvStudentImportRow[];
  classesDetected: string[];
  skippedLines: number;
}

function splitDelimitedLine(line: string): string[] {
  const cleaned = line.trim();
  if (!cleaned) return [];
  if (cleaned.includes('\t')) return cleaned.split('\t').map((c) => c.trim());
  if (cleaned.includes(';')) return cleaned.split(';').map((c) => c.trim());
  if (cleaned.includes('|')) return cleaned.split('|').map((c) => c.trim());
  if (cleaned.includes('،')) return cleaned.split('،').map((c) => c.trim());

  // Basic CSV parser respecting double quotes
  const cols: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (ch === '"') {
      if (inQuotes && cleaned[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cols.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cols.push(current.trim());
  return cols;
}

function normalizeClassToken(raw: string, knownClasses: string[]): string | null {
  const compact = raw.replace(/\s+/g, '').trim();
  if (!compact) return null;
  const exact = knownClasses.find((c) => c === compact);
  if (exact) return exact;
  const mMatch = compact.match(/^([1-4])\s*[مM]\s*([1-9][0-9]?)$/i);
  if (mMatch) {
    return `${mMatch[1]}م${mMatch[2]}`;
  }
  return null;
}

function isResidenceToken(raw: string): 'ن' | 'خ' | null {
  const norm = normalizeArabicText(raw);
  if (!norm) return null;
  if (norm === 'ن' || norm.includes('نصف') || norm.includes('داخلي')) return 'ن';
  if (norm === 'خ' || norm.includes('خارجي')) return 'خ';
  return null;
}

function isLikelyHeaderRow(cols: string[]): boolean {
  const joined = normalizeArabicText(cols.join(' '));
  return (
    joined.includes('الاسم') ||
    joined.includes('اللقب') ||
    joined.includes('التلميذ') ||
    joined.includes('student') ||
    joined.includes('name')
  ) && (joined.includes('القسم') || joined.includes('الصفة') || joined.includes('class') || cols.length <= 4);
}

export function parseStudentsCsvOrText(
  rawText: string,
  defaultClassId: string,
  knownClasses: string[] = []
): CsvStudentsParseResult {
  const lines = rawText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const students: CsvStudentImportRow[] = [];
  const seen = new Set<string>();
  const classesSet = new Set<string>();
  let skippedLines = 0;

  for (let idx = 0; idx < lines.length; idx += 1) {
    const rawLine = lines[idx];
    const rawCols = splitDelimitedLine(rawLine).map((c) => c.replace(/^["']|["']$/g, '').trim());
    if (rawCols.length === 0) continue;
    if (idx === 0 && isLikelyHeaderRow(rawCols)) {
      continue;
    }

    // Drop leading serial index if present (e.g. "1", "01")
    const cols =
      rawCols.length >= 2 && /^\d{1,3}$/.test(rawCols[0]) ? rawCols.slice(1) : rawCols;

    let classId = defaultClassId;
    let residence: 'خ' | 'ن' = 'خ';
    const nameParts: string[] = [];

    for (const col of cols) {
      if (!col) continue;
      const cls = normalizeClassToken(col, knownClasses);
      if (cls && classId === defaultClassId && cols.length >= 2) {
        classId = cls;
        continue;
      }
      const res = isResidenceToken(col);
      if (res && cols.length >= 2) {
        residence = res;
        continue;
      }
      if (/^\d{1,3}$/.test(col)) continue;
      nameParts.push(col);
    }

    const name = nameParts.join(' ').replace(/\s+/g, ' ').trim();
    if (name.length < 3) {
      skippedLines += 1;
      continue;
    }

    const dedupeKey = `${classId}::${normalizeArabicText(name)}`;
    if (seen.has(dedupeKey)) {
      skippedLines += 1;
      continue;
    }
    seen.add(dedupeKey);
    classesSet.add(classId);
    students.push({ name, classId, residence });
  }

  return {
    students,
    classesDetected: Array.from(classesSet),
    skippedLines,
  };
}

export interface CsvTeacherImportRow {
  name: string;
  subject: string;
}

export function parseTeachersCsvOrText(rawText: string): CsvTeacherImportRow[] {
  const lines = rawText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const out: CsvTeacherImportRow[] = [];
  const seen = new Set<string>();

  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx];
    let cols = splitDelimitedLine(line).map((c) => c.replace(/^["']|["']$/g, '').trim());
    if (cols.length === 1 && line.includes(' - ')) {
      cols = line.split(' - ').map((c) => c.trim());
    }
    if (cols.length === 0) continue;

    if (idx === 0) {
      const joined = normalizeArabicText(cols.join(' '));
      if (
        joined.includes('الاسم') ||
        joined.includes('الاستاذ') ||
        joined.includes('المادة') ||
        joined.includes('teacher')
      ) {
        continue;
      }
    }

    const cleanCols =
      cols.length >= 2 && /^\d{1,3}$/.test(cols[0]) ? cols.slice(1) : cols;
    const name = (cleanCols[0] || '').replace(/\s+/g, ' ').trim();
    if (name.length < 3) continue;
    const subject = (cleanCols[1] || 'غير ذلك').replace(/\s+/g, ' ').trim() || 'غير ذلك';

    const norm = normalizeArabicText(name);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    out.push({ name, subject });
  }

  return out;
}
