import { jsPDF } from 'jspdf';
import {
  CORRECTION_TIME_SLOTS,
  expandCorrectionEntriesToListLines,
  paginateTeacherSlipPages,
  type CorrectionDaySchedule,
  type FullCorrectionPlan,
  type TeacherDaySessionItem,
  type TeacherTwoDaySchedule,
} from './correctionSchedule';

export interface CorrectionPdfOptions {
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

interface AndroidBridgeApi {
  savePdfBase64?: (base64: string, fileName: string) => boolean;
}

const FONT_FAMILY = '"Cairo", "Tahoma", "Arial", sans-serif';
const PORTRAIT_W = 1654;
const PORTRAIT_H = 2339;
const LANDSCAPE_W = 2339;
const LANDSCAPE_H = 1654;

function createWhiteA4Canvas(orientation: 'portrait' | 'landscape'): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
} {
  const w = orientation === 'landscape' ? LANDSCAPE_W : PORTRAIT_W;
  const h = orientation === 'landscape' ? LANDSCAPE_H : PORTRAIT_H;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }
  // Explicit solid white page canvas (never transparent, never dark-mode affected)
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  return { canvas, ctx, w, h };
}

function drawTextFit(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  opts: {
    size: number;
    minSize?: number;
    bold?: boolean;
    color?: string;
    align?: CanvasTextAlign;
    dir?: CanvasDirection;
  }
): void {
  const minSize = opts.minSize ?? Math.max(10, Math.floor(opts.size * 0.65));
  const weight = opts.bold ? '800' : '600';
  let curSize = opts.size;

  ctx.save();
  ctx.direction = opts.dir ?? 'rtl';
  ctx.textAlign = opts.align ?? 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = opts.color ?? '#000000';

  while (curSize > minSize) {
    ctx.font = `${weight} ${curSize}px ${FONT_FAMILY}`;
    if (maxWidth <= 0 || ctx.measureText(text).width <= maxWidth) break;
    curSize -= 1;
  }
  ctx.font = `${weight} ${curSize}px ${FONT_FAMILY}`;
  ctx.fillText(text, x, y);
  ctx.restore();
}

function drawRectFillAndBorder(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  fillHex: string,
  strokeHex = '#000000',
  lineWidth = 1.4
): void {
  ctx.fillStyle = fillHex;
  ctx.fillRect(x, y, w, h);
  if (lineWidth > 0) {
    ctx.strokeStyle = strokeHex;
    ctx.lineWidth = lineWidth;
    ctx.strokeRect(x, y, w, h);
  }
}

function drawOfficialHeader(
  ctx: CanvasRenderingContext2D,
  w: number,
  meta: CorrectionPdfOptions,
  title: string,
  subtitle: string
): number {
  const padX = 58;
  let y = 42;

  drawTextFit(ctx, 'الجمهورية الجزائرية الديمقراطية الشعبية', w / 2, y, w - padX * 2, {
    size: 24,
    bold: true,
    color: '#000000',
    align: 'center',
  });

  y += 32;
  drawTextFit(ctx, meta.directorateName, w - padX, y, (w - padX * 2) * 0.45, {
    size: 20,
    bold: true,
    color: '#000000',
    align: 'right',
  });
  drawTextFit(ctx, meta.schoolName, padX, y, (w - padX * 2) * 0.45, {
    size: 20,
    bold: true,
    color: '#000000',
    align: 'left',
  });

  y += 28;
  drawTextFit(ctx, 'وزارة التربية الوطنية', w - padX, y, (w - padX * 2) * 0.45, {
    size: 19,
    bold: true,
    color: '#000000',
    align: 'right',
  });
  drawTextFit(ctx, `السنة الدراسية: ${meta.academicYear}`, padX, y, (w - padX * 2) * 0.45, {
    size: 19,
    bold: true,
    color: '#000000',
    align: 'left',
  });

  y += 20;
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(padX, y);
  ctx.lineTo(w - padX, y);
  ctx.stroke();

  y += 30;
  drawTextFit(ctx, title, w / 2, y, w - padX * 2, {
    size: 28,
    bold: true,
    color: '#000000',
    align: 'center',
  });

  y += 32;
  drawTextFit(ctx, subtitle, w / 2, y, w - padX * 2, {
    size: 21,
    bold: true,
    color: '#0f766e',
    align: 'center',
  });

  return y + 26;
}

function drawOfficialFooter(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  meta: CorrectionPdfOptions
): void {
  const padX = 58;
  const topY = h - 134;

  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(padX, topY);
  ctx.lineTo(w - padX, topY);
  ctx.stroke();

  const usableW = w - padX * 2;
  const rightCenter = w - padX - usableW / 6;
  const midCenter = w / 2;
  const leftCenter = padX + usableW / 6;

  drawTextFit(ctx, 'مستشار(ة) التربية', rightCenter, topY + 28, usableW * 0.28, {
    size: 20,
    bold: true,
    color: '#000000',
  });
  drawTextFit(ctx, 'الإمضاء:', rightCenter, topY + 56, usableW * 0.28, {
    size: 17,
    bold: false,
    color: '#475569',
  });

  drawTextFit(
    ctx,
    'التوقيت: 08:00–12:00 و 13:00–17:00 (إفطار 12:00–13:00)',
    midCenter,
    topY + 26,
    usableW * 0.42,
    { size: 17, bold: true, color: '#334155' }
  );
  drawTextFit(
    ctx,
    'الأحد: 2م ساعة كاملة (0 دمج) • الإثنين: 6 أقسام 1م ساعة كاملة + قسمان مدمجان 30د • القاعات تصاعدياً',
    midCenter,
    topY + 52,
    usableW * 0.42,
    { size: 16, bold: false, color: '#334155' }
  );
  drawTextFit(
    ctx,
    'مستثنى: الإعلام الآلي، الرسم، التربية البدنية',
    midCenter,
    topY + 76,
    usableW * 0.42,
    { size: 16, bold: false, color: '#475569' }
  );

  drawTextFit(ctx, `المدير(ة) — ${meta.schoolName}`, leftCenter, topY + 26, usableW * 0.3, {
    size: 19,
    bold: true,
    color: '#000000',
  });

  ctx.save();
  ctx.setLineDash([7, 5]);
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 1.6;
  ctx.strokeRect(leftCenter - 150, topY + 46, 300, 60);
  ctx.restore();
  drawTextFit(ctx, 'الدمغة والختم الرسمي', leftCenter, topY + 76, 280, {
    size: 18,
    bold: true,
    color: '#475569',
  });
}

function renderGridDayCanvas(
  day: CorrectionDaySchedule,
  dateLabel: string,
  meta: CorrectionPdfOptions
): HTMLCanvasElement {
  const { canvas, ctx, w, h } = createWhiteA4Canvas('landscape');
  const subtitle = `${day.dayTitle}${dateLabel.trim() ? ` (${dateLabel.trim()})` : ''} — ${day.levelsSubtitle}`;
  const tableTop = drawOfficialHeader(
    ctx,
    w,
    meta,
    `جدول التصحيح الجماعي — ${meta.termTitle}`,
    subtitle
  );

  const padX = 58;
  const tableW = w - padX * 2;
  const tableBottom = h - 148;
  const tableH = tableBottom - tableTop;

  const roomColW = 112;
  const classColW = 98;
  const slotColW = (tableW - roomColW - classColW) / 8;

  const shiftHdrH = 42;
  const timeHdrH = 52;
  const bodyH = tableH - shiftHdrH - timeHdrH;
  const rowH = bodyH / Math.max(1, day.rows.length);

  // RTL column layout: rightmost is القاعة, then القسم, then slots 0..7 moving leftwards
  const roomX = w - padX - roomColW;
  const classX = roomX - classColW;
  const slotX = (idx: number) => classX - (idx + 1) * slotColW;

  // Row 1 Header: الترتيب | الفترة الصباحية | الفترة المسائية
  drawRectFillAndBorder(ctx, classX, tableTop, roomColW + classColW, shiftHdrH, '#e2e8f0', '#000000', 1.6);
  drawTextFit(ctx, 'الترتيب', classX + (roomColW + classColW) / 2, tableTop + shiftHdrH / 2, roomColW + classColW - 12, {
    size: 19,
    bold: true,
    color: '#000000',
  });

  const morningX = slotX(3);
  drawRectFillAndBorder(ctx, morningX, tableTop, slotColW * 4, shiftHdrH, '#d1fae5', '#000000', 1.6);
  drawTextFit(
    ctx,
    'الفترة الصباحية (08:00 – 12:00) — 4 ساعات',
    morningX + slotColW * 2,
    tableTop + shiftHdrH / 2,
    slotColW * 4 - 20,
    { size: 20, bold: true, color: '#065f46' }
  );

  const afternoonX = slotX(7);
  drawRectFillAndBorder(ctx, afternoonX, tableTop, slotColW * 4, shiftHdrH, '#dbeafe', '#000000', 1.6);
  drawTextFit(
    ctx,
    'الفترة المسائية (13:00 – 17:00 بعد الإفطار) — 4 ساعات',
    afternoonX + slotColW * 2,
    tableTop + shiftHdrH / 2,
    slotColW * 4 - 20,
    { size: 20, bold: true, color: '#1e3a8a' }
  );

  // Row 2 Header: القاعة | القسم | 8 time slots
  const hdr2Y = tableTop + shiftHdrH;
  drawRectFillAndBorder(ctx, roomX, hdr2Y, roomColW, timeHdrH, '#f1f5f9', '#000000', 1.6);
  drawTextFit(ctx, 'القاعة', roomX + roomColW / 2, hdr2Y + timeHdrH / 2, roomColW - 10, {
    size: 19,
    bold: true,
  });

  drawRectFillAndBorder(ctx, classX, hdr2Y, classColW, timeHdrH, '#f1f5f9', '#000000', 1.6);
  drawTextFit(ctx, 'القسم', classX + classColW / 2, hdr2Y + timeHdrH / 2, classColW - 10, {
    size: 19,
    bold: true,
  });

  for (let s = 0; s < CORRECTION_TIME_SLOTS.length; s++) {
    const slot = CORRECTION_TIME_SLOTS[s];
    const sx = slotX(s);
    const fill = slot.shift === 'morning' ? '#ecfdf5' : '#eff6ff';
    drawRectFillAndBorder(ctx, sx, hdr2Y, slotColW, timeHdrH, fill, '#000000', 1.6);
    const parts = slot.shortLabel.split('\n');
    if (parts.length === 2) {
      drawTextFit(ctx, parts[0], sx + slotColW / 2, hdr2Y + timeHdrH * 0.32, slotColW - 12, {
        size: 17,
        bold: true,
        dir: 'ltr',
      });
      drawTextFit(ctx, parts[1], sx + slotColW / 2, hdr2Y + timeHdrH * 0.72, slotColW - 12, {
        size: 17,
        bold: true,
        dir: 'ltr',
      });
    } else {
      drawTextFit(ctx, slot.shortLabel, sx + slotColW / 2, hdr2Y + timeHdrH / 2, slotColW - 12, {
        size: 18,
        bold: true,
        dir: 'ltr',
      });
    }
  }

  // Body rows
  const bodyStartY = hdr2Y + timeHdrH;
  for (let rIdx = 0; rIdx < day.rows.length; rIdx++) {
    const row = day.rows[rIdx];
    const ry = bodyStartY + rIdx * rowH;
    const prevRow = rIdx > 0 ? day.rows[rIdx - 1] : null;
    const levelBreak = prevRow && prevRow.levelPrefix !== row.levelPrefix;

    drawRectFillAndBorder(ctx, roomX, ry, roomColW, rowH, '#e2e8f0', '#000000', 1.2);
    drawTextFit(ctx, row.roomLabel, roomX + roomColW / 2, ry + rowH / 2, roomColW - 10, {
      size: 19,
      bold: true,
    });

    drawRectFillAndBorder(ctx, classX, ry, classColW, rowH, '#f1f5f9', '#000000', 1.2);
    drawTextFit(ctx, row.classId, classX + classColW / 2, ry + rowH / 2, classColW - 10, {
      size: 20,
      bold: true,
    });

    for (let s = 0; s < 8; s++) {
      const cell = row.slots[s];
      const sx = slotX(s);
      const fill = !cell
        ? '#f1f5f9'
        : cell.mergedSecondary
          ? '#fef3c7'
          : cell.isCore
            ? '#f0fdf4'
            : '#ffffff';

      drawRectFillAndBorder(ctx, sx, ry, slotColW, rowH, fill, '#000000', 1.2);

      if (!cell) {
        drawTextFit(ctx, 'خروج مبكر', sx + slotColW / 2, ry + rowH / 2, slotColW - 12, {
          size: 16,
          bold: true,
          color: '#64748b',
        });
      } else if (cell.mergedSecondary) {
        const m = cell.mergedSecondary;
        const pStart = (cell.primaryHalfTimeLabel || '').split('–')[0].trim();
        const mStart = m.halfTimeLabel.split('–')[0].trim();
        const firstLine =
          m.half === 1
            ? `${mStart} ${m.shortSubjectLabel}30د (${m.teacherName})`
            : `${pStart} ${cell.shortSubjectLabel}30د (${cell.teacherName})`;
        const secondLine =
          m.half === 1
            ? `${pStart} ${cell.shortSubjectLabel}30د (${cell.teacherName})`
            : `${mStart} ${m.shortSubjectLabel}30د (${m.teacherName})`;

        drawTextFit(ctx, firstLine, sx + slotColW / 2, ry + rowH * 0.28, slotColW - 10, {
          size: 15,
          minSize: 10,
          bold: true,
          color: '#000000',
        });
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(sx + 8, ry + rowH * 0.5);
        ctx.lineTo(sx + slotColW - 8, ry + rowH * 0.5);
        ctx.stroke();
        drawTextFit(ctx, secondLine, sx + slotColW / 2, ry + rowH * 0.74, slotColW - 10, {
          size: 15,
          minSize: 10,
          bold: true,
          color: '#134e4a',
        });
      } else {
        drawTextFit(ctx, cell.shortSubjectLabel, sx + slotColW / 2, ry + rowH * 0.34, slotColW - 10, {
          size: 19,
          minSize: 12,
          bold: true,
          color: '#000000',
        });
        drawTextFit(ctx, cell.teacherName, sx + slotColW / 2, ry + rowH * 0.72, slotColW - 10, {
          size: 16,
          minSize: 10,
          bold: false,
          color: '#334155',
        });
      }
    }

    if (levelBreak) {
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(padX, ry);
      ctx.lineTo(w - padX, ry);
      ctx.stroke();
    }
  }

  // Thick divider between morning (slot 3) and afternoon (slot 4)
  const splitX = slotX(3);
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.moveTo(splitX, tableTop);
  ctx.lineTo(splitX, tableBottom);
  ctx.stroke();

  // Outer thick table frame
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 2.4;
  ctx.strokeRect(padX, tableTop, tableW, tableH);

  drawOfficialFooter(ctx, w, h, meta);
  return canvas;
}

function renderListDayCanvas(
  day: CorrectionDaySchedule,
  dateLabel: string,
  meta: CorrectionPdfOptions
): HTMLCanvasElement {
  const { canvas, ctx, w, h } = createWhiteA4Canvas('portrait');
  const subtitle = `${day.dayTitle}${dateLabel.trim() ? ` (${dateLabel.trim()})` : ''} — ${day.levelsSubtitle}`;
  const tableTop = drawOfficialHeader(
    ctx,
    w,
    meta,
    `جدول التصحيح (قائمة القاعات والتوقيت) — ${meta.termTitle}`,
    subtitle
  );

  const padX = 52;
  const gap = 22;
  const halfW = (w - padX * 2 - gap) / 2;
  const tableBottom = h - 146;
  const mid = Math.ceil(day.rows.length / 2);

  const drawSubTable = (sliceRows: typeof day.rows, rightEdgeX: number) => {
    const rawEntries = sliceRows.flatMap((r) =>
      r.slots.filter((c): c is NonNullable<typeof c> => Boolean(c))
    );
    const lines = expandCorrectionEntriesToListLines(rawEntries);
    const cols = [
      { label: 'القاعة', w: 86 },
      { label: 'القسم', w: 72 },
      { label: 'المادة', w: 214 },
      { label: 'الساعة', w: 148 },
      { label: 'الأستاذ(ة)', w: halfW - (86 + 72 + 214 + 148) },
    ];
    const hdrH = 38;
    const totalRows = Math.max(1, lines.length);
    const rowH = Math.min(26, (tableBottom - tableTop - hdrH) / totalRows);

    // Header
    let curRight = rightEdgeX;
    for (const c of cols) {
      const cx = curRight - c.w;
      drawRectFillAndBorder(ctx, cx, tableTop, c.w, hdrH, '#e2e8f0', '#000000', 1.4);
      drawTextFit(ctx, c.label, cx + c.w / 2, tableTop + hdrH / 2, c.w - 8, {
        size: 16,
        bold: true,
      });
      curRight = cx;
    }

    // Body
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const ry = tableTop + hdrH + i * rowH;
      const fill = line.isMergedHalf ? '#fef3c7' : i % 2 === 1 ? '#f8fafc' : '#ffffff';
      const prev = i > 0 ? lines[i - 1] : null;
      const isNewClass = prev && prev.classId !== line.classId;

      curRight = rightEdgeX;
      const vals = [
        { txt: line.roomLabel, bg: '#e2e8f0', bold: true, dir: 'rtl' as const, align: 'center' as const },
        { txt: line.classId, bg: '#f1f5f9', bold: true, dir: 'rtl' as const, align: 'center' as const },
        { txt: line.subjectLabel, bg: fill, bold: true, dir: 'rtl' as const, align: 'right' as const },
        { txt: line.timeLabel, bg: fill, bold: true, dir: 'ltr' as const, align: 'center' as const },
        { txt: line.teacherName, bg: fill, bold: false, dir: 'rtl' as const, align: 'center' as const },
      ];

      for (let ci = 0; ci < cols.length; ci++) {
        const c = cols[ci];
        const v = vals[ci];
        const cx = curRight - c.w;
        drawRectFillAndBorder(ctx, cx, ry, c.w, rowH, v.bg, '#334155', 1);
        const textX = v.align === 'right' ? cx + c.w - 8 : cx + c.w / 2;
        drawTextFit(ctx, v.txt, textX, ry + rowH / 2, c.w - 12, {
          size: 14,
          minSize: 9,
          bold: v.bold,
          dir: v.dir,
          align: v.align,
        });
        curRight = cx;
      }

      if (isNewClass) {
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(rightEdgeX - halfW, ry);
        ctx.lineTo(rightEdgeX, ry);
        ctx.stroke();
      }
    }
  };

  // First half on the right, second half on the left (RTL visual flow)
  drawSubTable(day.rows.slice(0, mid), w - padX);
  drawSubTable(day.rows.slice(mid), padX + halfW);

  drawOfficialFooter(ctx, w, h, meta);
  return canvas;
}

function renderTeachersSummaryCanvases(
  day: CorrectionDaySchedule,
  dateLabel: string,
  meta: CorrectionPdfOptions
): HTMLCanvasElement[] {
  const maxPerPage = 38;
  const chunks: Array<typeof day.teacherSummaries> = [];
  for (let i = 0; i < day.teacherSummaries.length; i += maxPerPage) {
    chunks.push(day.teacherSummaries.slice(i, i + maxPerPage));
  }

  return chunks.map((chunk, pIdx) => {
    const { canvas, ctx, w, h } = createWhiteA4Canvas('portrait');
    const pageNote = chunks.length > 1 ? ` (صفحة ${pIdx + 1}/${chunks.length})` : '';
    const subtitle = `${day.dayTitle}${dateLabel.trim() ? ` (${dateLabel.trim()})` : ''} — مسار الأساتذة${pageNote}`;
    const tableTop = drawOfficialHeader(
      ctx,
      w,
      meta,
      `ملخص مسار تنقّل الأساتذة — ${meta.termTitle}`,
      subtitle
    );

    const padX = 52;
    const tableW = w - padX * 2;
    const tableBottom = h - 146;
    const hdrH = 40;
    const rowH = Math.min(40, (tableBottom - tableTop - hdrH) / Math.max(1, chunk.length));

    const cols = [
      { label: 'الأستاذ(ة)', w: 230 },
      { label: 'المادة', w: 210 },
      { label: 'الحصص', w: 92 },
      { label: 'من – إلى', w: 195 },
      { label: 'فراغ', w: 78 },
      { label: 'مسار الانتقال بين القاعات بالتسلسل', w: tableW - (230 + 210 + 92 + 195 + 78) },
    ];

    let curRight = w - padX;
    for (const c of cols) {
      const cx = curRight - c.w;
      drawRectFillAndBorder(ctx, cx, tableTop, c.w, hdrH, '#e2e8f0', '#000000', 1.4);
      drawTextFit(ctx, c.label, cx + c.w / 2, tableTop + hdrH / 2, c.w - 10, {
        size: 17,
        bold: true,
      });
      curRight = cx;
    }

    for (let i = 0; i < chunk.length; i++) {
      const ts = chunk[i];
      const ry = tableTop + hdrH + i * rowH;
      const baseBg = i % 2 === 1 ? '#f8fafc' : '#ffffff';
      const cells = [
        { txt: ts.teacherName, bg: '#f1f5f9', bold: true, dir: 'rtl' as const, align: 'right' as const, color: '#000000' },
        { txt: ts.subjectLabel, bg: baseBg, bold: true, dir: 'rtl' as const, align: 'center' as const, color: '#000000' },
        { txt: `${ts.sessionCount}`, bg: baseBg, bold: true, dir: 'ltr' as const, align: 'center' as const, color: '#000000' },
        { txt: ts.timeRangeLabel, bg: baseBg, bold: true, dir: 'ltr' as const, align: 'center' as const, color: '#000000' },
        {
          txt: `${ts.gapCount}`,
          bg: ts.gapCount === 0 ? '#ecfdf5' : '#fef3c7',
          bold: true,
          dir: 'ltr' as const,
          align: 'center' as const,
          color: ts.gapCount === 0 ? '#065f46' : '#92400e',
        },
        { txt: ts.roomSequenceLabel, bg: baseBg, bold: false, dir: 'rtl' as const, align: 'right' as const, color: '#0f172a' },
      ];
      curRight = w - padX;
      for (let ci = 0; ci < cols.length; ci++) {
        const c = cols[ci];
        const v = cells[ci];
        const cx = curRight - c.w;
        drawRectFillAndBorder(ctx, cx, ry, c.w, rowH, v.bg, '#334155', 1.1);
        const tx = v.align === 'right' ? cx + c.w - 10 : cx + c.w / 2;
        drawTextFit(ctx, v.txt, tx, ry + rowH / 2, c.w - 14, {
          size: 16,
          minSize: 10,
          bold: v.bold,
          dir: v.dir,
          align: v.align,
          color: v.color,
        });
        curRight = cx;
      }
    }

    drawOfficialFooter(ctx, w, h, meta);
    return canvas;
  });
}

function drawSingleSlipOnCanvas(
  ctx: CanvasRenderingContext2D,
  t: TeacherTwoDaySchedule,
  x: number,
  y: number,
  w: number,
  h: number,
  lineH: number
): void {
  const hdrH = 44;
  const subHdrH = 34;
  const halfW = w / 2;

  // Slip background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x, y, w, h);

  // Header band
  drawRectFillAndBorder(ctx, x, y, w, hdrH, '#e2e8f0', '#64748b', 1);
  drawTextFit(ctx, `✂ ${t.teacherName} — ${t.subjectLabel}`, x + w - 12, y + hdrH / 2, w - 125, {
    size: 19,
    minSize: 12,
    bold: true,
    color: '#000000',
    align: 'right',
  });
  drawTextFit(ctx, `${t.totalSessions} ح`, x + 12, y + hdrH / 2, 100, {
    size: 18,
    bold: true,
    color: '#0f172a',
    align: 'left',
  });

  // Sub-header row: الأحد (right half) | الإثنين (left half)
  const subY = y + hdrH;
  const sunX = x + halfW;
  const monX = x;

  drawRectFillAndBorder(ctx, sunX, subY, halfW, subHdrH, '#ecfdf5', '#94a3b8', 1);
  drawTextFit(ctx, `الأحد (${t.sundaySessions.length}ح)`, sunX + halfW / 2, subY + subHdrH / 2, halfW - 12, {
    size: 16,
    bold: true,
    color: '#065f46',
  });

  drawRectFillAndBorder(ctx, monX, subY, halfW, subHdrH, '#eff6ff', '#94a3b8', 1);
  drawTextFit(ctx, `الإثنين (${t.mondaySessions.length}ح)`, monX + halfW / 2, subY + subHdrH / 2, halfW - 12, {
    size: 16,
    bold: true,
    color: '#1e3a8a',
  });

  // Vertical divider between Sunday & Monday
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(x + halfW, subY);
  ctx.lineTo(x + halfW, y + h);
  ctx.stroke();

  const distinctSubjects = new Set(
    [...t.sundaySessions, ...t.mondaySessions].map((s) =>
      s.subjectLabel.replace(/\s*\(.*?\)/g, '').trim()
    )
  );
  const showSub = distinctSubjects.size > 1;

  const drawDaySessions = (
    sessions: TeacherDaySessionItem[],
    colX: number,
    emptyText: string
  ) => {
    const startY = subY + subHdrH;
    if (sessions.length === 0) {
      drawTextFit(ctx, emptyText, colX + halfW / 2, startY + lineH * 0.6, halfW - 16, {
        size: 15,
        bold: false,
        color: '#64748b',
      });
      return;
    }

    for (let i = 0; i < sessions.length; i++) {
      const s = sessions[i];
      const ry = startY + i * lineH;
      const isMerged = s.durationLabel === '30 د';
      if (isMerged) {
        ctx.fillStyle = '#fef3c7';
        ctx.fillRect(colX + 1, ry + 1, halfW - 2, lineH - 2);
      } else if (i % 2 === 1) {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(colX + 1, ry + 1, halfW - 2, lineH - 2);
      }

      if (i > 0) {
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(colX + 4, ry);
        ctx.lineTo(colX + halfW - 4, ry);
        ctx.stroke();
      }

      // Draw clean separated columns inside each day half: [Time LTR] [Room] [Class] [optional subject]
      const timeStr = isMerged
        ? s.timeLabel
        : s.timeLabel.replace('–', '–');
      const roomStr = `ق${s.roomNumber}`;
      const midY = ry + lineH / 2;

      if (isMerged || showSub) {
        const shortSub = s.subjectLabel.replace(/\s*\(30 د.*?\)/, '').trim();
        const tag = isMerged ? `${shortSub} 30د` : shortSub;
        drawTextFit(ctx, timeStr, colX + halfW - 10, midY, 134, {
          size: 14,
          minSize: 10,
          bold: true,
          color: '#0f172a',
          dir: 'ltr',
          align: 'right',
        });
        drawTextFit(ctx, roomStr, colX + halfW - 150, midY, 54, {
          size: 15,
          minSize: 11,
          bold: true,
          color: '#000000',
          align: 'right',
        });
        drawTextFit(ctx, s.classId, colX + halfW - 208, midY, 54, {
          size: 15,
          minSize: 11,
          bold: true,
          color: '#0f172a',
          align: 'right',
        });
        drawTextFit(ctx, tag, colX + 8, midY, halfW - 266, {
          size: 13.5,
          minSize: 9.5,
          bold: true,
          color: isMerged ? '#92400e' : '#0f766e',
          align: 'left',
        });
      } else {
        drawTextFit(ctx, timeStr, colX + halfW - 12, midY, 152, {
          size: 15.5,
          minSize: 11,
          bold: true,
          color: '#0f172a',
          dir: 'ltr',
          align: 'right',
        });
        drawTextFit(ctx, roomStr, colX + halfW - 178, midY, 72, {
          size: 16.5,
          minSize: 12,
          bold: true,
          color: '#000000',
          align: 'right',
        });
        drawTextFit(ctx, s.classId, colX + 16, midY, 80, {
          size: 16.5,
          minSize: 12,
          bold: true,
          color: '#0f172a',
          align: 'left',
        });
      }
    }
  };

  drawDaySessions(t.sundaySessions, sunX, '— راحة —');
  drawDaySessions(t.mondaySessions, monX, '— راحة —');

  // Outer dashed scissors-cut border
  ctx.save();
  ctx.setLineDash([12, 7]);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 2.2;
  ctx.strokeRect(x, y, w, h);
  ctx.restore();
}

function renderTeacherSlipCanvases(
  teachers: TeacherTwoDaySchedule[],
  meta: CorrectionPdfOptions
): HTMLCanvasElement[] {
  const pages = paginateTeacherSlipPages(teachers, 44);
  const padX = 52;
  const colGap = 32;
  const rowGap = 24;
  const slipW = (PORTRAIT_W - padX * 2 - colGap) / 2;
  const lineH = 38;
  const chromeH = 44 + 34 + 10;

  return pages.map((pagePairs, pageIdx) => {
    const { canvas, ctx, w, h } = createWhiteA4Canvas('portrait');

    // Compact page top banner (saves vertical space for more slips per page)
    const bannerText = `${meta.schoolName}  •  قصاصات التصحيح للأساتذة (الأحد + الإثنين)  •  ${meta.termTitle}  •  صفحة ${pageIdx + 1} من ${pages.length}`;
    drawTextFit(ctx, bannerText, w / 2, 46, w - padX * 2, {
      size: 20,
      minSize: 14,
      bold: true,
      color: '#0f172a',
      align: 'center',
    });
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(padX, 74);
    ctx.lineTo(w - padX, 74);
    ctx.stroke();

    let curY = 92;
    const rightColX = w - padX - slipW;
    const leftColX = padX;

    for (const pair of pagePairs) {
      const boxH = chromeH + pair.maxRows * lineH;
      drawSingleSlipOnCanvas(ctx, pair.left, rightColX, curY, slipW, boxH, lineH);
      if (pair.right) {
        drawSingleSlipOnCanvas(ctx, pair.right, leftColX, curY, slipW, boxH, lineH);
      }
      curY += boxH + rowGap;
    }

    drawTextFit(
      ctx,
      'ملاحظة: قص القصاصات على الخط المتقطع — 2م ساعة كاملة في التربية الإسلامية، وفي 1م قسمان مدمجان 30د مع الفرنسية/الإنجليزية.',
      w / 2,
      h - 32,
      w - padX * 2,
      { size: 16, bold: false, color: '#475569', align: 'center' }
    );

    return canvas;
  });
}

export async function exportCorrectionSchedulePdf(
  plan: FullCorrectionPlan,
  teachers: TeacherTwoDaySchedule[],
  fileName: string,
  meta: CorrectionPdfOptions
): Promise<'saved-android' | 'saved-browser'> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await Promise.race([
        document.fonts.ready,
        new Promise((resolve) => setTimeout(resolve, 600)),
      ]);
    } catch {
      // ignore
    }
  }

  const orientation: 'portrait' | 'landscape' =
    meta.viewMode === 'grid' ? 'landscape' : 'portrait';
  const pageCanvases: HTMLCanvasElement[] = [];

  if (meta.viewMode === 'perTeacher') {
    const filtered =
      meta.teacherFilterId && meta.teacherFilterId !== 'all'
        ? teachers.filter((t) => t.teacherId === meta.teacherFilterId)
        : teachers;
    pageCanvases.push(...renderTeacherSlipCanvases(filtered, meta));
  } else {
    const dayFilter = meta.dayFilter ?? 'both';
    const days: Array<{ day: CorrectionDaySchedule; dateLabel: string }> = [];
    if (dayFilter === 'both' || dayFilter === 'sunday') {
      days.push({ day: plan.sunday, dateLabel: meta.sundayDateLabel });
    }
    if (dayFilter === 'both' || dayFilter === 'monday') {
      days.push({ day: plan.monday, dateLabel: meta.mondayDateLabel });
    }

    for (const item of days) {
      if (meta.viewMode === 'grid') {
        pageCanvases.push(renderGridDayCanvas(item.day, item.dateLabel, meta));
      } else if (meta.viewMode === 'list') {
        pageCanvases.push(renderListDayCanvas(item.day, item.dateLabel, meta));
      } else {
        pageCanvases.push(...renderTeachersSummaryCanvases(item.day, item.dateLabel, meta));
      }
    }
  }

  if (pageCanvases.length === 0) {
    throw new Error('لا توجد صفحات للتصدير');
  }

  const pageWidthMm = orientation === 'landscape' ? 297 : 210;
  const pageHeightMm = orientation === 'landscape' ? 210 : 297;

  const doc = new jsPDF({
    orientation,
    unit: 'mm',
    format: 'a4',
    compress: true,
  });
  doc.setProperties({ title: fileName.replace(/\.pdf$/i, '') });

  for (let i = 0; i < pageCanvases.length; i++) {
    if (i > 0) doc.addPage();
    const imgData = pageCanvases[i].toDataURL('image/jpeg', 0.94);
    doc.addImage(imgData, 'JPEG', 0, 0, pageWidthMm, pageHeightMm, undefined, 'FAST');
  }

  const win = typeof window !== 'undefined' ? (window as unknown as { AndroidBridge?: AndroidBridgeApi }) : null;
  const bridge = win?.AndroidBridge;
  if (bridge?.savePdfBase64) {
    const dataUri = doc.output('datauristring');
    const base64 = dataUri.split(',')[1] || '';
    if (bridge.savePdfBase64(base64, fileName)) {
      return 'saved-android';
    }
  }

  doc.save(fileName);
  return 'saved-browser';
}
