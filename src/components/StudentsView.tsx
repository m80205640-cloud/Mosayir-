import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  Download,
  FileUp,
  Lock,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  UserCog,
  UserMinus,
  Upload,
  X,
} from 'lucide-react';
import type { AppState, ResidenceType } from '../types/attendance';
import { readTextFileSmart } from '../utils/backupCodec';
import { parseStudentsCsvOrText } from '../utils/csvImporter';
import { parseStudentsDocx, type ImportedDocxStudent } from '../utils/docxImporter';

interface StudentsViewProps {
  state: AppState;
  canManageAdminEdits?: boolean;
  canManageRoomsAndSchedules?: boolean;
  hideSupervisorsSection?: boolean;
  hideScheduleButton?: boolean;
  onToggleResidence: (studentId: string) => void;
  onAddStudent: (name: string, classId: string, residence: ResidenceType) => void;
  onEditStudentName?: (studentId: string, newName: string) => void;
  onTransferStudentClass: (studentId: string, newClassId: string) => void;
  onArchiveStudent: (studentId: string, reason: 'removal' | 'transfer_out') => void;
  onRestoreArchivedStudent: (studentId: string) => void;
  onReplaceStudentsFromDocx: (list: ImportedDocxStudent[]) => void;
  onImportStudentsBulk?: (
    rows: Array<{ name: string; classId: string; residence: ResidenceType }>,
    mode: 'merge' | 'replace'
  ) => void;
  onExportBackupJson: () => void;
  onShareOrCopyBackupJson: () => void;
  onImportBackupJson: (file: File) => void;
  onImportBackupText: (rawText: string) => { ok: boolean; error?: string };
  onOpenSmartSchedule: (initialTab?: 'teachers' | 'class_grid') => void;
  onUpdateSupervisorsList: (names: string[]) => void;
  onAddSupervisor?: (name: string) => void;
  onRemoveSupervisor?: (supervisorId: string, supervisorName: string) => void;
  onNotify: (text: string, tone?: 'info' | 'success' | 'warning') => void;
}

export const StudentsView: React.FC<StudentsViewProps> = ({
  state,
  canManageAdminEdits = true,
  canManageRoomsAndSchedules = true,
  hideSupervisorsSection = false,
  hideScheduleButton = false,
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
  onAddSupervisor,
  onRemoveSupervisor,
  onNotify,
}) => {
  const [selectedClass, setSelectedClass] = useState<string>(state.classes[0] || '1م1');
  const [searchQuery, setSearchQuery] = useState('');
  const [newName, setNewName] = useState('');
  const [newResidence, setNewResidence] = useState<ResidenceType>('خ');
  const [importingDocx, setImportingDocx] = useState(false);
  const [confirmArchiveId, setConfirmArchiveId] = useState<string | null>(null);
  const [editingStudentId, setEditingStudentId] = useState<string | null>(null);
  const [editingStudentName, setEditingStudentName] = useState('');
  const [pasteModalOpen, setPasteModalOpen] = useState(false);
  const [pasteJsonText, setPasteJsonText] = useState('');
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [csvRawText, setCsvRawText] = useState('');
  const [csvDefaultClass, setCsvDefaultClass] = useState<string>(state.classes[0] || '1م1');
  const [supervisorDrafts, setSupervisorDrafts] = useState<string[]>(() =>
    state.supervisors.map((s) => s.name)
  );
  const [newSupervisorInput, setNewSupervisorInput] = useState('');
  const [confirmDeleteSupId, setConfirmDeleteSupId] = useState<string | null>(null);
  const [residenceSectionOpen, setResidenceSectionOpen] = useState(false);

  useEffect(() => {
    setSupervisorDrafts(state.supervisors.map((s) => s.name));
  }, [state.supervisors]);

  useEffect(() => {
    if (state.classes.length > 0 && !state.classes.includes(selectedClass)) {
      setSelectedClass(state.classes[0]);
    }
  }, [state.classes, selectedClass]);

  const visibleStudents = useMemo(() => {
    const q = searchQuery.trim();
    return state.students
      .map((s, idx) => ({ student: s, globalIdx: idx }))
      .filter(({ student }) =>
        q ? student.name.includes(q) || student.classId.includes(q) : student.classId === selectedClass
      );
  }, [state.students, selectedClass, searchQuery]);

  const halfBoardCount = useMemo(
    () => state.students.filter((s) => s.residence === 'ن').length,
    [state.students]
  );

  const handleAddStudentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newName.trim();
    if (!cleaned) return;
    onAddStudent(cleaned, selectedClass, newResidence);
    setNewName('');
    onNotify(`تمت إضافة ${cleaned} إلى ${selectedClass}.`, 'success');
  };

  const handleDocxUpload = async (file?: File) => {
    if (!file) return;
    setImportingDocx(true);
    try {
      const result = await parseStudentsDocx(file, selectedClass);
      if (result.students.length === 0) {
        onNotify('لم يُعثر على أسماء تلاميذ داخل ملف Word المحدد.', 'warning');
      } else {
        onReplaceStudentsFromDocx(result.students);
        onNotify(
          `تم استيراد ${result.students.length} تلميذًا من ${result.classesDetected.length} قسمًا.`,
          'success'
        );
      }
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'تعذر قراءة ملف Word (.docx).',
        'warning'
      );
    } finally {
      setImportingDocx(false);
    }
  };

  const handleExportStudentsJsonOnly = async () => {
    const classOrder = new Map(state.classes.map((c, idx) => [c, idx]));
    const activeStudents = [...state.students]
      .sort((a, b) => {
        const ca = classOrder.get(a.classId) ?? 9999;
        const cb = classOrder.get(b.classId) ?? 9999;
        if (ca !== cb) return ca - cb;
        return a.name.localeCompare(b.name, 'ar');
      })
      .map((s) => ({
        id: s.id,
        name: s.name,
        classId: s.classId,
      }));

    const classesSet = new Set<string>(state.classes);
    for (const s of activeStudents) classesSet.add(s.classId);

    const payload = {
      classes: Array.from(classesSet),
      students: activeStudents,
    };

    const jsonText = JSON.stringify(payload, null, 2);
    const today = new Date().toISOString().slice(0, 10);
    const fileName = `students-classes-${today}.json`;

    try {
      const file = new File([jsonText], fileName, { type: 'application/json;charset=utf-8' });
      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        (typeof navigator.canShare !== 'function' || navigator.canShare({ files: [file] }))
      ) {
        await navigator.share({
          files: [file],
          title: 'التلاميذ والأقسام JSON',
        });
        onNotify(`تم تصدير ${activeStudents.length} تلميذًا في ${payload.classes.length} قسمًا (JSON) ✓`, 'success');
        return;
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
    }

    const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    onNotify(`تم تحميل ${fileName} (${activeStudents.length} تلميذًا · ${payload.classes.length} قسمًا) ✓`, 'success');
  };

  return (
    <div className="space-y-4">
      {!canManageAdminEdits && !canManageRoomsAndSchedules && (
        <div className="rounded-2xl bg-amber-950/35 border border-amber-500/45 px-4 py-3 text-xs font-extrabold text-amber-200 flex items-center gap-2">
          <Lock className="w-4 h-4 shrink-0 text-amber-300" />
          <span>
            تعديل القاعات والجداول وقوائم التلاميذ مقتصر على المخوّلين فقط — أي تغيير تقوم به الإدارة سيصلك تلقائياً على هاتفك.
          </span>
        </div>
      )}

      <div className="bg-[#0f172a] border border-slate-800 rounded-2xl p-4 space-y-3">
          <div>
            <h2 className="text-base font-extrabold text-white">
              تحديث القوائم والنسخ الاحتياطي
            </h2>
            <p className="text-xs font-semibold text-slate-400">
              الإجمالي:{' '}
              <span className="font-mono-num text-white">{state.students.length}</span> تلميذ ·
              نصف داخلي (ن):{' '}
              <span className="font-mono-num text-amber-300">{halfBoardCount}</span> · خارجي (خ):{' '}
              <span className="font-mono-num text-slate-200">
                {state.students.length - halfBoardCount}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canManageRoomsAndSchedules && !hideScheduleButton && (
              <button
                type="button"
                onClick={() => onOpenSmartSchedule('teachers')}
                className="min-h-[42px] px-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap"
              >
                <CalendarDays className="w-4 h-4" />
                <span>تعديل الجداول وتبديل الأساتذة</span>
              </button>
            )}

            {canManageAdminEdits && (
              <>
                <label className="min-h-[42px] px-3.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
                  <FileUp className="w-4 h-4" />
                  <span>{importingDocx ? 'جاري القراءة...' : 'استيراد قوائم Word (.docx)'}</span>
                  <input
                    type="file"
                    accept=".docx"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      handleDocxUpload(file);
                      e.target.value = '';
                    }}
                  />
                </label>

                {onImportStudentsBulk && (
                  <button
                    type="button"
                    onClick={() => {
                      setCsvDefaultClass(selectedClass);
                      setCsvModalOpen(true);
                    }}
                    className="min-h-[42px] px-3.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <ClipboardPaste className="w-4 h-4" />
                    <span>استيراد CSV / لصق تلاميذ</span>
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              onClick={onExportBackupJson}
              className="min-h-[42px] px-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              <span>حفظ ملف نسخة (.txt عربي)</span>
            </button>

            <button
              type="button"
              onClick={() => void handleExportStudentsJsonOnly()}
              className="min-h-[42px] px-3.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/50 text-cyan-200 text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap"
              title="تحميل ملف JSON يحتوي فقط على أسماء التلاميذ وأقسامهم"
            >
              <Download className="w-4 h-4" />
              <span>تصدير التلاميذ والأقسام (.json)</span>
            </button>

            <button
              type="button"
              onClick={onShareOrCopyBackupJson}
              className="min-h-[42px] px-3.5 rounded-xl bg-emerald-950/70 hover:bg-emerald-900/80 border border-emerald-500/40 text-emerald-200 text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap"
              title="نسخ أو مشاركة ملف النسخة بالعربية الواضحة دون رموز غريبة"
            >
              <Copy className="w-4 h-4" />
              <span>نسخ / مشاركة النسخة (.txt)</span>
            </button>

            {canManageAdminEdits && (
              <>
                <label className="min-h-[42px] px-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap border border-slate-700">
                  <Upload className="w-4 h-4" />
                  <span>استعادة ملف (.txt)</span>
                  <input
                    type="file"
                    accept=".txt,.json,text/plain,application/json,*/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) onImportBackupJson(file);
                      e.target.value = '';
                    }}
                  />
                </label>

                <button
                  type="button"
                  onClick={() => {
                    setPasteError(null);
                    setPasteModalOpen(true);
                  }}
                  className="min-h-[42px] px-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-sky-200 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap border border-slate-700"
                >
                  <ClipboardPaste className="w-4 h-4" />
                  <span>لصق نص النسخة</span>
                </button>
              </>
            )}
          </div>
      </div>

      {canManageRoomsAndSchedules && !hideSupervisorsSection && (
        <div className="bg-[#0f172a] border border-slate-800 rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-extrabold text-white flex items-center gap-2">
                <UserCog className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>
                  إدارة المشرفين التربويين ({state.supervisors.length})
                </span>
              </h2>
              <p className="text-xs font-semibold text-slate-400">
                يمكنك إضافة أو حذف أي مشرف تربوي أو تعديل أسمائهم في التقرير اليومي والحسابات.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                const cleaned = supervisorDrafts
                  .map((name, i) => name.trim() || `المشرف التربوي ${i + 1}`)
                  .filter(Boolean);
                setSupervisorDrafts(cleaned);
                onUpdateSupervisorsList(cleaned);
                onNotify(`تم حفظ قائمة المشرفين (${cleaned.length}) بنجاح ✓`, 'success');
              }}
              className="min-h-[40px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Check className="w-4 h-4 shrink-0" />
              <span>حفظ التعديلات</span>
            </button>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const clean = newSupervisorInput.trim();
              if (clean.length < 2) return;
              if (onAddSupervisor) {
                onAddSupervisor(clean);
              } else {
                onUpdateSupervisorsList([...supervisorDrafts.filter(Boolean), clean]);
              }
              setNewSupervisorInput('');
            }}
            className="flex flex-wrap gap-2"
          >
            <input
              type="text"
              value={newSupervisorInput}
              onChange={(e) => setNewSupervisorInput(e.target.value)}
              placeholder="إضافة مشرف تربوي جديد (الاسم واللقب)..."
              className="flex-1 min-w-[200px] min-h-[40px] px-3 bg-slate-950 border border-slate-700 rounded-xl text-xs font-bold text-white placeholder:text-slate-500"
            />
            <button
              type="submit"
              className="min-h-[40px] px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة مشرف</span>
            </button>
          </form>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {state.supervisors.map((sup, idx) => (
              <div
                key={sup.id}
                className="flex items-center gap-1.5 bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5"
              >
                <span className="w-6 h-6 rounded-lg bg-slate-800 text-emerald-300 text-xs font-extrabold font-mono-num flex items-center justify-center shrink-0">
                  {idx + 1}
                </span>
                <input
                  type="text"
                  value={supervisorDrafts[idx] ?? sup.name}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSupervisorDrafts((prev) =>
                      state.supervisors.map((_, i) => (i === idx ? val : (prev[i] ?? state.supervisors[i]?.name ?? '')))
                    );
                  }}
                  placeholder={`المشرف التربوي ${idx + 1}`}
                  className="flex-1 min-w-0 min-h-[34px] bg-transparent text-xs font-bold text-white placeholder:text-slate-600 focus:outline-none"
                />
                {confirmDeleteSupId === sup.id ? (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDeleteSupId(null);
                        if (onRemoveSupervisor) {
                          onRemoveSupervisor(sup.id, sup.name);
                        } else {
                          onUpdateSupervisorsList(
                            state.supervisors.filter((s) => s.id !== sup.id).map((s) => s.name)
                          );
                        }
                      }}
                      className="px-1.5 py-1 rounded bg-rose-600 text-white text-[10px] font-extrabold"
                    >
                      حذف
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteSupId(null)}
                      className="px-1.5 py-1 rounded bg-slate-800 text-slate-300 text-[10px] font-bold"
                    >
                      لا
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    aria-label={`حذف ${sup.name}`}
                    onClick={() => setConfirmDeleteSupId(sup.id)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-rose-500/15 transition-colors shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="bg-[#0f172a] border border-slate-800 rounded-2xl p-4 space-y-3">
        <button
          type="button"
          onClick={() => setResidenceSectionOpen((prev) => !prev)}
          aria-expanded={residenceSectionOpen}
          className="w-full flex items-center justify-between gap-3 text-right group"
        >
          <div className="min-w-0">
            <h2 className="text-base font-extrabold text-white group-hover:text-sky-300 transition-colors">
              ضبط صفة التلميذ (خارجي «خ» / نصف داخلي «ن»)
            </h2>
            <p className="text-xs font-semibold text-slate-400">
              {residenceSectionOpen
                ? 'اضغط على زر الصفة بجانب أي تلميذ لتحويله بين خارجي ونصف داخلي في الجدول الرسمي'
                : `اضغط هنا لفتح قوائم الأقسام والتلاميذ (${state.classes.length} قسمًا · ${state.students.length} تلميذ)`}
            </p>
          </div>
          <span className="min-h-[36px] px-3 rounded-xl bg-slate-900 border border-slate-700 text-xs font-extrabold text-sky-300 flex items-center gap-1.5 shrink-0">
            <span>{residenceSectionOpen ? 'إغلاق' : 'فتح القوائم'}</span>
            {residenceSectionOpen ? (
              <ChevronUp className="w-4 h-4 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 shrink-0" />
            )}
          </span>
        </button>

        {residenceSectionOpen && (
          <>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
          <select
            value={selectedClass}
            onChange={(e) => {
              setSelectedClass(e.target.value);
              setSearchQuery('');
            }}
            className="md:col-span-3 min-h-[42px] px-3 bg-slate-950 border border-slate-700 rounded-xl text-xs font-bold text-white"
          >
            {state.classes.map((c) => (
              <option key={c} value={c}>
                قسم {c}
              </option>
            ))}
          </select>

          <div className="md:col-span-4 relative">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث في كل التلاميذ..."
              className="w-full min-h-[42px] pr-9 pl-3 bg-slate-950 border border-slate-700 rounded-xl text-xs font-semibold text-white placeholder:text-slate-500"
            />
          </div>

          {canManageAdminEdits && (
            <form onSubmit={handleAddStudentSubmit} className="md:col-span-5 flex gap-2">
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={`إضافة تلميذ لـ ${selectedClass}...`}
                className="flex-1 min-h-[42px] px-3 bg-slate-950 border border-slate-700 rounded-xl text-xs font-semibold text-white placeholder:text-slate-500"
              />
              <button
                type="button"
                onClick={() => setNewResidence((r) => (r === 'خ' ? 'ن' : 'خ'))}
                className="min-h-[42px] px-3 rounded-xl bg-slate-800 border border-slate-700 text-xs font-extrabold text-white"
                title="تبديل الصفة قبل الإضافة"
              >
                {newResidence}
              </button>
              <button
                type="submit"
                className="min-h-[42px] px-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold flex items-center gap-1 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>إضافة</span>
              </button>
            </form>
          )}
        </div>

        <div className="divide-y divide-slate-800 border border-slate-800 rounded-xl overflow-hidden max-h-[520px] overflow-y-auto">
          {visibleStudents.map(({ student }, idx) => (
            <div
              key={student.id}
              className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 hover:bg-slate-900"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <span className="w-7 text-center text-xs font-mono-num font-bold text-slate-500 shrink-0">
                  {idx + 1}
                </span>
                <div className="min-w-0 flex-1">
                  {editingStudentId === student.id && canManageAdminEdits && onEditStudentName ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const cleaned = editingStudentName.trim();
                        if (cleaned.length < 2) {
                          onNotify('يرجى كتابة اسم تلميذ صحيح (حرفان على الأقل).', 'warning');
                          return;
                        }
                        onEditStudentName(student.id, cleaned);
                        setEditingStudentId(null);
                      }}
                      className="flex flex-wrap items-center gap-1.5"
                    >
                      <input
                        type="text"
                        value={editingStudentName}
                        onChange={(e) => setEditingStudentName(e.target.value)}
                        autoFocus
                        className="flex-1 min-w-[160px] min-h-[34px] px-2.5 bg-slate-950 border border-sky-400 rounded-lg text-xs font-bold text-white"
                      />
                      <button
                        type="submit"
                        className="min-h-[34px] px-2.5 rounded-lg bg-emerald-500 text-slate-950 text-[11px] font-extrabold flex items-center gap-1"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>حفظ</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingStudentId(null)}
                        className="min-h-[34px] px-2 rounded-lg bg-slate-800 text-slate-300 text-[11px] font-bold"
                      >
                        إلغاء
                      </button>
                    </form>
                  ) : (
                    <>
                      <div className="text-sm font-bold text-white leading-snug break-words">
                        {student.name}
                      </div>
                      <div className="text-[11px] font-semibold text-slate-400 font-mono-num">
                        {student.classId}
                      </div>
                    </>
                  )}
                </div>
              </div>

              {canManageAdminEdits ? (
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {onEditStudentName && editingStudentId !== student.id && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingStudentId(student.id);
                        setEditingStudentName(student.name);
                      }}
                      className="min-h-[38px] px-2.5 rounded-lg border border-slate-700 bg-slate-900 hover:border-sky-400 text-sky-200 text-xs font-bold flex items-center gap-1"
                      title="تعديل اسم التلميذ"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>تعديل الاسم</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onToggleResidence(student.id)}
                    className={`min-h-[38px] px-2.5 rounded-lg text-xs font-extrabold border transition-colors ${
                      student.residence === 'ن'
                        ? 'bg-amber-500/20 border-amber-400/50 text-amber-300'
                        : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                    }`}
                  >
                    {student.residence === 'ن' ? 'ن (نصف داخلي)' : 'خ (خارجي)'}
                  </button>

                  <div className="flex items-center gap-1 bg-slate-950 border border-slate-700 rounded-lg px-2 min-h-[38px]">
                    <ArrowLeftRight className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <select
                      aria-label={`نقل ${student.name} إلى قسم آخر`}
                      value={student.classId}
                      onChange={(e) => {
                        const nextClass = e.target.value;
                        if (nextClass && nextClass !== student.classId) {
                          onTransferStudentClass(student.id, nextClass);
                          onNotify(`تم نقل ${student.name} من ${student.classId} إلى ${nextClass} ✓`, 'success');
                        }
                      }}
                      className="bg-transparent text-xs font-bold font-mono-num text-sky-200 focus:outline-none"
                    >
                      {state.classes.map((cls) => (
                        <option key={cls} value={cls} className="bg-slate-900 text-white">
                          {cls}
                        </option>
                      ))}
                    </select>
                  </div>

                  {confirmArchiveId === student.id ? (
                    <div className="flex items-center gap-1 bg-rose-950/50 border border-rose-500/40 rounded-lg p-1">
                      <button
                        type="button"
                        onClick={() => {
                          onArchiveStudent(student.id, 'removal');
                          setConfirmArchiveId(null);
                          onNotify(`تم شطب ${student.name} من القوائم النشطة ✓`, 'warning');
                        }}
                        className="min-h-[30px] px-2 rounded bg-rose-500 text-white text-[11px] font-extrabold"
                      >
                        شطب
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onArchiveStudent(student.id, 'transfer_out');
                          setConfirmArchiveId(null);
                          onNotify(`تم تسجيل انتقال ${student.name} لمؤسسة أخرى ✓`, 'info');
                        }}
                        className="min-h-[30px] px-2 rounded bg-amber-500 text-slate-950 text-[11px] font-extrabold"
                      >
                        انتقال لمؤسسة
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmArchiveId(null)}
                        className="min-h-[30px] px-2 rounded text-[11px] font-bold text-slate-300"
                      >
                        إلغاء
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmArchiveId(student.id)}
                      className="min-h-[38px] px-2.5 rounded-lg border border-slate-700 bg-slate-900 hover:border-rose-500/50 text-slate-300 hover:text-rose-300 text-xs font-bold flex items-center gap-1"
                    >
                      <UserMinus className="w-3.5 h-3.5" />
                      <span>شطب / انتقال</span>
                    </button>
                  )}
                </div>
              ) : (
                <span className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-[11px] font-bold text-slate-300 shrink-0">
                  {student.residence === 'ن' ? 'ن (نصف داخلي)' : 'خ (خارجي)'}
                </span>
              )}
            </div>
          ))}
        </div>
          </>
        )}
      </div>

      {Object.keys(state.archivedStudents || {}).length > 0 && (
        <div className="bg-[#0f172a] border border-slate-800 rounded-2xl p-4 space-y-3">
          <div>
            <h3 className="text-sm font-extrabold text-white">
              أرشيف المشطوبين والمنتقلين لمؤسسات أخرى (
              <span className="font-mono-num text-amber-300">
                {Object.keys(state.archivedStudents || {}).length}
              </span>
              )
            </h3>
            <p className="text-xs font-semibold text-slate-400">
              يُحذفون من القوائم اليومية والإحصاء الجديد مع الحفاظ على أسمائهم في تقارير الأيام السابقة.
            </p>
          </div>
          <div className="divide-y divide-slate-800 border border-slate-800 rounded-xl overflow-hidden max-h-60 overflow-y-auto">
            {Object.values(state.archivedStudents || {}).map((item) => (
              <div
                key={item.id}
                className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 bg-slate-900/50 text-xs"
              >
                <div>
                  <span className="font-extrabold text-white">{item.name}</span>
                  <span className="text-slate-400 font-semibold mr-2">
                    ({item.classId}) · {item.reason === 'removal' ? 'شطب' : 'انتقال لمؤسسة أخرى'} ·{' '}
                    <span className="font-mono-num">{item.date}</span>
                  </span>
                </div>
                {canManageAdminEdits && (
                  <button
                    type="button"
                    onClick={() => {
                      onRestoreArchivedStudent(item.id);
                      onNotify(`تمت إعادة ${item.name} إلى قسم ${item.classId} ✓`, 'success');
                    }}
                    className="min-h-[34px] px-3 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-200 font-extrabold flex items-center gap-1"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>إرجاع للقائمة</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {pasteModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg bg-[#0f172a] border border-slate-700 rounded-2xl shadow-2xl overflow-hidden space-y-3 p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm sm:text-base font-extrabold text-white">
                استعادة نسخة احتياطية عبر اللصق (.txt عربي أو JSON)
              </h3>
              <button
                type="button"
                onClick={() => setPasteModalOpen(false)}
                className="min-h-[36px] min-w-[36px] rounded-xl bg-slate-800 text-slate-300 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs font-semibold text-slate-400">
              ألصق هنا محتوى ملف النسخة الاحتياطية العربية (.txt) أو قائمة غيابات واتساب، كما يقبل النسخ القديمة إن وُجدت.
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={async () => {
                  try {
                    const clip = await navigator.clipboard.readText();
                    if (clip) {
                      setPasteJsonText(clip);
                      setPasteError(null);
                    } else {
                      setPasteError('الحافظة فارغة — الصق النص يدوياً داخل الصندوق أدناه.');
                    }
                  } catch {
                    setPasteError('اضغط مطوّلاً داخل الصندوق أدناه ثم اختر «لصق».');
                  }
                }}
                className="min-h-[34px] px-3 rounded-lg bg-sky-500/15 border border-sky-500/40 text-sky-200 text-xs font-extrabold flex items-center gap-1.5"
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
                <span>لصق تلقائي من الحافظة</span>
              </button>
              {pasteJsonText.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setPasteJsonText('');
                    setPasteError(null);
                  }}
                  className="min-h-[34px] px-2.5 rounded-lg bg-slate-800 text-slate-300 text-xs font-bold"
                >
                  مسح النص
                </button>
              )}
            </div>
            <textarea
              rows={7}
              value={pasteJsonText}
              onChange={(e) => {
                setPasteJsonText(e.target.value);
                if (pasteError) setPasteError(null);
              }}
              placeholder="ألصق هنا نص النسخة العربية الواضحة (مثال: نسخة احتياطية لمسيّر الغيابات...)"
              dir="auto"
              className="w-full p-3 bg-slate-950 border border-slate-700 rounded-xl text-xs font-semibold text-white placeholder:text-slate-600"
            />
            {pasteJsonText.trim().length > 0 && (
              <div className="text-[11px] font-bold">
                {pasteJsonText.includes('نسخة احتياطية لمسيّر الغيابات') ||
                pasteJsonText.includes('--- التلاميذ الغائبون ---') ||
                pasteJsonText.includes('=== يوم:') ? (
                  <span className="text-emerald-300">
                    تم رصد نسخة عربية واضحة · {pasteJsonText.trim().length} حرفاً ✓
                  </span>
                ) : pasteJsonText.includes('AB2SYNC1:') ? (
                  <span className="text-emerald-300">
                    تم رصد رمز مزامنة واتساب · {pasteJsonText.trim().length} حرفاً ✓
                  </span>
                ) : pasteJsonText.trim().startsWith('{') && pasteJsonText.trim().endsWith('}') ? (
                  <span className="text-emerald-300">
                    صيغة JSON مكتملة ({pasteJsonText.trim().length} حرفاً) ✓
                  </span>
                ) : pasteJsonText.trim().startsWith('{') ? (
                  <span className="text-amber-300">
                    تنبيه: النص يبدأ بـ {'{'} ولا ينتهي بـ {'}'} ({pasteJsonText.trim().length} حرفاً) — قد يكون مقصوصاً؛ سنحاول إنقاذ ما أمكن عند الاستعادة.
                  </span>
                ) : (
                  <span className="text-slate-400">
                    الطول الحالي: {pasteJsonText.trim().length} حرفاً
                  </span>
                )}
              </div>
            )}
            {pasteError && (
              <div className="p-2.5 rounded-xl bg-amber-950/70 border border-amber-500/50 text-amber-200 text-xs font-bold leading-relaxed">
                {pasteError}
              </div>
            )}
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPasteModalOpen(false)}
                className="min-h-[40px] px-4 rounded-xl bg-slate-800 text-slate-200 text-xs font-bold"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => {
                  const res = onImportBackupText(pasteJsonText);
                  if (res.ok) {
                    setPasteJsonText('');
                    setPasteError(null);
                    setPasteModalOpen(false);
                  } else if (res.error) {
                    setPasteError(res.error);
                  }
                }}
                className="min-h-[40px] px-5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold"
              >
                استعادة الآن ✓
              </button>
            </div>
          </div>
        </div>
      )}

      {csvModalOpen && onImportStudentsBulk && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          {(() => {
            const parsedCsv = csvRawText.trim()
              ? parseStudentsCsvOrText(csvRawText, csvDefaultClass, state.classes)
              : null;
            return (
              <div className="w-full max-w-xl bg-[#0f172a] border border-indigo-500/45 rounded-2xl shadow-2xl overflow-hidden space-y-3 p-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm sm:text-base font-extrabold text-white">
                    استيراد التلاميذ من ملف CSV أو باللصق المباشر
                  </h3>
                  <button
                    type="button"
                    onClick={() => setCsvModalOpen(false)}
                    className="min-h-[36px] min-w-[36px] rounded-xl bg-slate-800 text-slate-300 flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <p className="text-xs font-semibold text-slate-300 leading-relaxed">
                  ألصق قائمة من Excel / CSV (كل سطر تلميذ): مثل{' '}
                  <span className="font-mono-num text-indigo-300">أحمد بن علي, 1م1, خ</span> أو مجرد الاسم وسيُنسب للقسم الافتراضي المختار أدناه.
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={csvDefaultClass}
                    onChange={(e) => setCsvDefaultClass(e.target.value)}
                    className="min-h-[38px] px-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs font-bold text-white"
                    title="القسم الافتراضي للأسطر التي لا تذكر القسم"
                  >
                    {state.classes.map((c) => (
                      <option key={c} value={c}>
                        القسم الافتراضي: {c}
                      </option>
                    ))}
                  </select>

                  <label className="min-h-[38px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>اختيار ملف CSV / TXT</span>
                    <input
                      type="file"
                      accept=".csv,.txt,text/csv,text/plain"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          try {
                            const txt = await readTextFileSmart(file);
                            setCsvRawText(txt);
                          } catch {
                            onNotify('تعذر قراءة الملف المحدد.', 'warning');
                          }
                        }
                        e.target.value = '';
                      }}
                    />
                  </label>

                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const clip = await navigator.clipboard.readText();
                        if (clip) setCsvRawText(clip);
                      } catch {
                        onNotify('استخدم اللصق اليدوي داخل المربع أدناه.', 'info');
                      }
                    }}
                    className="min-h-[38px] px-3 rounded-xl bg-sky-500/15 border border-sky-500/40 text-sky-200 text-xs font-extrabold flex items-center gap-1.5"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" />
                    <span>لصق من الحافظة</span>
                  </button>
                </div>

                <textarea
                  rows={7}
                  value={csvRawText}
                  onChange={(e) => setCsvRawText(e.target.value)}
                  placeholder={'الاسم واللقب, القسم, الصفة\nياسين أمين، 1م1، خ\nسارة مريم، 2م3، ن'}
                  dir="auto"
                  className="w-full p-3 bg-slate-950 border border-slate-700 rounded-xl text-xs font-semibold text-white placeholder:text-slate-600"
                />

                {parsedCsv && (
                  <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800 space-y-1.5 text-xs">
                    <div className="font-extrabold text-emerald-300 font-mono-num">
                      تم التعرف على {parsedCsv.students.length} تلميذًا في {parsedCsv.classesDetected.length} قسمًا
                      {parsedCsv.skippedLines > 0 ? ` · تم تجاوز ${parsedCsv.skippedLines} سطراً` : ''}
                    </div>
                    {parsedCsv.students.slice(0, 4).map((st, i) => (
                      <div key={i} className="text-[11px] font-semibold text-slate-300 flex items-center gap-2">
                        <span className="font-mono-num text-sky-300">{st.classId}</span>
                        <span>{st.name}</span>
                        <span className="text-amber-300">({st.residence})</span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setCsvModalOpen(false)}
                    className="min-h-[40px] px-4 rounded-xl bg-slate-800 text-slate-200 text-xs font-bold"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    disabled={!parsedCsv || parsedCsv.students.length === 0}
                    onClick={() => {
                      if (!parsedCsv || parsedCsv.students.length === 0) return;
                      onImportStudentsBulk(parsedCsv.students, 'merge');
                      setCsvRawText('');
                      setCsvModalOpen(false);
                    }}
                    className="min-h-[40px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-45 text-slate-950 text-xs font-extrabold"
                  >
                    دمج مع القوائم ✓
                  </button>
                  <button
                    type="button"
                    disabled={!parsedCsv || parsedCsv.students.length === 0}
                    onClick={() => {
                      if (!parsedCsv || parsedCsv.students.length === 0) return;
                      onImportStudentsBulk(parsedCsv.students, 'replace');
                      setCsvRawText('');
                      setCsvModalOpen(false);
                    }}
                    className="min-h-[40px] px-4 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-45 text-slate-950 text-xs font-extrabold"
                  >
                    استبدال كل التلاميذ
                  </button>
                </div>
              </div>
            );
          })()}
        </div>
      )}
    </div>
  );
};
