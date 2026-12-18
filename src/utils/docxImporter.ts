import JSZip from 'jszip';
import { normalizeArabicText } from './attendanceLogic';

export interface ImportedDocxStudent {
  id: string;
  name: string;
  classId: string;
}

export interface DocxImportResult {
  fileName: string;
  tablesFound: number;
  classesDetected: string[];
  students: ImportedDocxStudent[];
  countsByClass: Record<string, number>;
  notes: string[];
}

function detectClassId(text: string): string | null {
  const m1 = text.match(/([1-4])\s*[مmM]\s*(10|[1-9])/);
  if (m1) return `${m1[1]}م${m1[2]}`;

  const m2 = text.match(/([1-4])\s*AM\s*(10|[1-9])/i);
  if (m2) return `${m2[1]}م${m2[2]}`;

  const norm = normalizeArabicText(text);
  const levelPatterns: Array<[RegExp, string]> = [
    [/(?:الاولي|اولي)\s*(?:متوسط)?\s*(?:فوج|قسم|رقم)?\s*(10|[1-9])/, '1'],
    [/(?:الثانيه|ثانيه)\s*(?:متوسط)?\s*(?:فوج|قسم|رقم)?\s*(10|[1-9])/, '2'],
    [/(?:الثالثه|ثالثه)\s*(?:متوسط)?\s*(?:فوج|قسم|رقم)?\s*(10|[1-9])/, '3'],
    [/(?:الرابعه|رابعه)\s*(?:متوسط)?\s*(?:فوج|قسم|رقم)?\s*(10|[1-9])/, '4'],
  ];

  for (const [regex, level] of levelPatterns) {
    const match = norm.match(regex);
    if (match) return `${level}م${match[1]}`;
  }
  return null;
}

function extractParagraphsText(el: Element): string {
  const ps = Array.from(el.getElementsByTagName('w:p'));
  if (ps.length === 0) return (el.textContent || '').trim();
  return ps
    .map((p) =>
      Array.from(p.getElementsByTagName('w:t'))
        .map((t) => t.textContent || '')
        .join('')
        .trim()
    )
    .filter(Boolean)
    .join(' ');
}

function cleanText(str: string): string {
  return str.replace(/ـ/g, '').replace(/\s+/g, ' ').trim();
}

const IGNORED_HEADERS = new Set([
  'الرقم',
  'رقم',
  'ر ت',
  'اللقب',
  'لقب',
  'الاسم',
  'اسم',
  'الاسم واللقب',
  'اللقب والاسم',
  'اسم التلميذ',
  'اسم ولقب التلميذ',
  'التلميذ',
  'تاريخ الميلاد',
  'تاريخ الازدياد',
  'مكان الميلاد',
  'الجنس',
  'الصفة',
  'ملاحظات',
  'ملاحظة',
  'القسم',
  'الفوج',
  'المجموع',
  'العدد',
  'ذكر',
  'انثى',
  'نعم',
  'لا',
  'معيد',
  'داخلي',
  'نصف داخلي',
  'خارجي',
]);

function isLikelyStudentName(text: string): boolean {
  const cleaned = cleanText(text);
  if (
    cleaned.length < 3 ||
    cleaned.length > 80 ||
    /^\d+([/.-]\d+)*$/.test(cleaned) ||
    /\d{4}[/-]\d{1,2}[/-]\d{1,2}/.test(cleaned) ||
    /\d{1,2}[/-]\d{1,2}[/-]\d{4}/.test(cleaned)
  ) {
    return false;
  }

  const norm = normalizeArabicText(cleaned);
  if (IGNORED_HEADERS.has(norm) || (detectClassId(cleaned) && cleaned.length <= 8)) {
    return false;
  }
  const letters = cleaned.match(/[ء-يa-zA-Z]/g);
  return !!(letters && letters.length >= 2);
}

export async function parseStudentsDocx(
  file: File,
  fallbackClassId: string
): Promise<DocxImportResult> {
  const buffer = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buffer);
  const docFile = zip.file('word/document.xml');
  if (!docFile) {
    throw new Error('الملف لا يحتوي على بنية Word صالحة (word/document.xml).');
  }

  const xml = await docFile.async('string');
  const body = new DOMParser().parseFromString(xml, 'application/xml').getElementsByTagName('w:body')[0];
  if (!body) {
    throw new Error('تعذر قراءة محتوى مستند Word.');
  }

  const students: ImportedDocxStudent[] = [];
  const countsByClass: Record<string, number> = {};
  const seen = new Set<string>();
  const classesSet = new Set<string>();
  const notes: string[] = [];

  const addStudent = (rawName: string, classId: string) => {
    const cleaned = cleanText(rawName);
    if (!isLikelyStudentName(cleaned)) return;
    const key = `${classId}::${normalizeArabicText(cleaned)}`;
    if (seen.has(key)) return;
    seen.add(key);
    classesSet.add(classId);
    countsByClass[classId] = (countsByClass[classId] || 0) + 1;
    students.push({
      id: `stu_doc_${students.length + 1}_${Date.now().toString(36)}`,
      name: cleaned,
      classId,
    });
  };

  const recentParagraphs: string[] = [];
  let tablesFound = 0;

  for (const child of Array.from(body.children)) {
    if (child.tagName === 'w:p') {
      const pText = cleanText(extractParagraphsText(child));
      if (pText) {
        recentParagraphs.push(pText);
        if (recentParagraphs.length > 5) recentParagraphs.shift();
      }
      continue;
    }
    if (child.tagName !== 'w:tbl') continue;

    tablesFound++;
    const rows = Array.from(child.getElementsByTagName('w:tr'));
    if (rows.length < 2) continue;

    const matrix = rows.map((tr) =>
      Array.from(tr.getElementsByTagName('w:tc')).map((tc) => cleanText(extractParagraphsText(tc)))
    );

    const contextHeader = recentParagraphs.join(' | ');
    let currentClassId =
      detectClassId(recentParagraphs[recentParagraphs.length - 1] || '') ||
      detectClassId(contextHeader) ||
      detectClassId((matrix[0] || []).join(' ')) ||
      detectClassId((matrix[1] || []).join(' '));

    let headerIdx = 0;
    const row0Norm = (matrix[0] || []).map(normalizeArabicText);
    const row1Norm = (matrix[1] || []).map(normalizeArabicText);
    const hasHeaderCols = (cells: string[]) =>
      cells.some(
        (c) =>
          c.includes('اللقب') ||
          c.includes('الاسم') ||
          c.includes('التلميذ') ||
          c.includes('الرقم') ||
          c.includes('تاريخ')
      );

    if (!hasHeaderCols(row0Norm) && hasHeaderCols(row1Norm)) {
      headerIdx = 1;
    }

    const headerCells = (matrix[headerIdx] || []).map(normalizeArabicText);
    let lastNameCol = -1;
    let firstNameCol = -1;
    let fullNameCol = -1;
    let classCol = -1;
    const skipCols = new Set<number>();

    headerCells.forEach((cell, colIdx) => {
      if (!cell) return;
      if (cell.includes('الاسم واللقب') || cell.includes('اللقب والاسم') || cell.includes('الاسم الكامل') || cell.includes('التلميذ')) {
        fullNameCol = colIdx;
      } else if (cell.includes('اللقب') || cell === 'لقب') {
        lastNameCol = colIdx;
      } else if (cell.includes('الاسم') || cell === 'اسم') {
        firstNameCol = colIdx;
      } else if (cell.includes('القسم') || cell.includes('الفوج')) {
        classCol = colIdx;
      } else if (
        cell.includes('رقم') ||
        cell.includes('تاريخ') ||
        cell.includes('مكان') ||
        cell.includes('جنس') ||
        cell.includes('ملاحظ') ||
        cell.includes('صفه') ||
        cell.includes('اعاد')
      ) {
        skipCols.add(colIdx);
      }
    });

    const dataStart = hasHeaderCols(headerCells) ? headerIdx + 1 : 0;
    for (let r = dataStart; r < matrix.length; r++) {
      const row = matrix[r];
      if (!row || row.length === 0) continue;

      const rowClass = (classCol >= 0 ? detectClassId(row[classCol] || '') : null) || currentClassId || fallbackClassId;
      if (row.length <= 2) {
        const maybeClass = detectClassId(row.join(' '));
        if (maybeClass && row.every((cell) => cell.length < 30)) {
          currentClassId = maybeClass;
          continue;
        }
      }

      if (lastNameCol >= 0 && firstNameCol >= 0) {
        const full = `${row[lastNameCol] || ''} ${row[firstNameCol] || ''}`.trim();
        if (full) addStudent(full, rowClass);
        continue;
      }

      if (fullNameCol >= 0) {
        const full = row[fullNameCol] || '';
        if (full) addStudent(full, rowClass);
        continue;
      }

      const candidateParts = row.filter((cell, idx) => !skipCols.has(idx) && idx !== classCol && isLikelyStudentName(cell));
      if (candidateParts.length >= 2) addStudent(`${candidateParts[0]} ${candidateParts[1]}`, rowClass);
      else if (candidateParts.length === 1) addStudent(candidateParts[0], rowClass);
    }
  }

  if (students.length === 0) {
    let curClass = fallbackClassId;
    for (const child of Array.from(body.children)) {
      if (child.tagName !== 'w:p') continue;
      const pText = cleanText(extractParagraphsText(child));
      if (!pText) continue;
      const maybeClass = detectClassId(pText);
      if (maybeClass && pText.length < 35) {
        curClass = maybeClass;
        continue;
      }
      addStudent(pText.replace(/^\d+\s*[-.)/]\s*/, '').trim(), curClass);
    }
  }

  if (students.length === 0) {
    notes.push('لم يُعثر على أسماء تلاميذ داخل جداول أو فقرات الملف.');
  }

  return {
    fileName: file.name,
    tablesFound,
    classesDetected: Array.from(classesSet).sort(),
    students,
    countsByClass,
    notes,
  };
}
