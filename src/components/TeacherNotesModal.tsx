import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCheck,
  CheckCircle2,
  Lightbulb,
  MessageSquarePlus,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import {
  TEACHER_NOTE_MAX_LEN,
  type TeacherNoteCategory,
  type TeacherNoteDoc,
} from '../services/teacherNotesService';

interface TeacherNotesModalProps {
  isOpen: boolean;
  onClose: () => void;
  isReviewer: boolean;
  notes: TeacherNoteDoc[];
  unreadCount: number;
  defaultAuthorName: string;
  defaultAuthorRole?: string;
  contextRoom?: string;
  contextClassId?: string;
  onSend: (payload: {
    category: TeacherNoteCategory;
    message: string;
    room?: string;
    classId?: string;
  }) => Promise<boolean>;
  onMarkRead: (noteId: string) => Promise<void>;
  onMarkAllRead: () => Promise<void>;
  onDelete: (noteId: string) => Promise<void>;
}

const CATEGORY_META: Record<
  TeacherNoteCategory,
  {
    label: string;
    Icon: React.ComponentType<{ className?: string }>;
    badgeClass: string;
    btnActiveClass: string;
  }
> = {
  note: {
    label: 'ملاحظة',
    Icon: MessageSquarePlus,
    badgeClass: 'bg-sky-500/20 border-sky-400/50 text-sky-200',
    btnActiveClass: 'bg-sky-500/25 border-sky-400 text-white',
  },
  suggestion: {
    label: 'اقتراح',
    Icon: Lightbulb,
    badgeClass: 'bg-amber-500/20 border-amber-400/50 text-amber-200',
    btnActiveClass: 'bg-amber-500/25 border-amber-400 text-white',
  },
  urgent: {
    label: 'عاجل',
    Icon: AlertTriangle,
    badgeClass: 'bg-rose-500/20 border-rose-400/60 text-rose-200',
    btnActiveClass: 'bg-rose-500/25 border-rose-400 text-white',
  },
};

function formatNoteTime(ms: number): string {
  if (!ms) return '';
  try {
    return new Intl.DateTimeFormat('ar-DZ', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return '';
  }
}

export const TeacherNotesModal: React.FC<TeacherNotesModalProps> = ({
  isOpen,
  onClose,
  isReviewer,
  notes,
  unreadCount,
  defaultAuthorName,
  defaultAuthorRole,
  contextRoom,
  contextClassId,
  onSend,
  onMarkRead,
  onMarkAllRead,
  onDelete,
}) => {
  const [view, setView] = useState<'inbox' | 'compose'>(() => (isReviewer ? 'inbox' : 'compose'));
  const [category, setCategory] = useState<TeacherNoteCategory>('note');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const sortedNotes = useMemo(
    () => [...notes].sort((a, b) => b.createdAtMs - a.createdAtMs),
    [notes]
  );

  // Sync initial view if modal opens for reviewer vs teacher
  React.useEffect(() => {
    if (isOpen) {
      setView(isReviewer ? 'inbox' : 'compose');
      setErrorMsg(null);
    }
  }, [isOpen, isReviewer]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = message.trim();
    if (trimmed.length < 2) {
      setErrorMsg('يرجى كتابة الملاحظة أو الاقتراح قبل الإرسال.');
      return;
    }
    setSending(true);
    setErrorMsg(null);
    const ok = await onSend({
      category,
      message: trimmed,
      room: contextRoom,
      classId: contextClassId,
    });
    setSending(false);
    if (ok) {
      setMessage('');
      setCategory('note');
      if (!isReviewer) {
        setView('inbox');
      }
    }
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
      dir="rtl"
    >
      <div
        className="w-full sm:max-w-lg max-h-[90dvh] rounded-t-3xl sm:rounded-2xl bg-[#0b1120] border border-slate-700/90 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-slate-800 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-extrabold text-white flex items-center gap-2">
              <MessageSquarePlus className="w-5 h-5 text-emerald-400 shrink-0" />
              <span className="truncate">
                {isReviewer ? 'ملاحظات واقتراحات الأساتذة' : 'ملاحظة أو اقتراح للإدارة'}
              </span>
              {isReviewer && unreadCount > 0 && (
                <span className="tabular-nums px-2 py-0.5 rounded-lg bg-rose-500/25 border border-rose-400/60 text-rose-200 text-[11px] font-extrabold">
                  {unreadCount} جديدة
                </span>
              )}
            </h2>
            <p className="text-[11px] font-semibold text-slate-400 mt-0.5 truncate">
              {isReviewer
                ? 'تظهر تلقائياً للمالك والمستشار فور فتح التطبيق'
                : 'تصل رسالتك مباشرة إلى المالك والمستشار'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 flex items-center justify-center shrink-0"
            aria-label="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Sub-tabs */}
        <div className="px-4 pt-3 flex items-center gap-1.5">
          <div className="flex-1 inline-flex items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-xl">
            <button
              type="button"
              onClick={() => setView(isReviewer ? 'inbox' : 'compose')}
              className={`flex-1 min-h-[36px] px-3 rounded-lg text-xs font-extrabold transition-colors ${
                view === (isReviewer ? 'inbox' : 'compose')
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {isReviewer ? `الرسائل (${notes.length})` : 'رسالة جديدة'}
            </button>
            <button
              type="button"
              onClick={() => setView(isReviewer ? 'compose' : 'inbox')}
              className={`flex-1 min-h-[36px] px-3 rounded-lg text-xs font-extrabold transition-colors ${
                view === (isReviewer ? 'compose' : 'inbox')
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {isReviewer ? 'إرسال ملاحظة' : `رسائلي (${notes.length})`}
            </button>
          </div>

          {isReviewer && view === 'inbox' && unreadCount > 0 && (
            <button
              type="button"
              onClick={() => void onMarkAllRead()}
              className="min-h-[44px] px-3 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/50 text-sky-200 text-xs font-extrabold flex items-center gap-1.5 shrink-0"
            >
              <CheckCheck className="w-4 h-4" />
              <span className="hidden sm:inline">قراءة الكل</span>
            </button>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {view === 'compose' ? (
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
              <div className="grid grid-cols-3 gap-2">
                {(['note', 'suggestion', 'urgent'] as TeacherNoteCategory[]).map((cat) => {
                  const meta = CATEGORY_META[cat];
                  const Icon = meta.Icon;
                  const active = category === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategory(cat)}
                      className={`min-h-[46px] px-2 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all ${
                        active
                          ? meta.btnActiveClass
                          : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{meta.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="rounded-xl bg-slate-950/70 border border-slate-800 px-3 py-2 text-[11px] font-bold text-slate-300 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>
                  المرسل: <span className="text-white">{defaultAuthorName}</span>
                </span>
                {defaultAuthorRole && <span className="text-slate-400">({defaultAuthorRole})</span>}
                {(contextRoom || contextClassId) && (
                  <span className="text-sky-300">
                    {contextRoom || ''} {contextClassId ? `· ${contextClassId}` : ''}
                  </span>
                )}
              </div>

              <div className="space-y-1.5">
                <textarea
                  value={message}
                  onChange={(e) => {
                    setMessage(e.target.value.slice(0, TEACHER_NOTE_MAX_LEN));
                    if (errorMsg) setErrorMsg(null);
                  }}
                  rows={4}
                  placeholder={
                    category === 'urgent'
                      ? 'اكتب تفاصيل الأمر العاجل ليظهر فوراً للمالك والمستشار...'
                      : category === 'suggestion'
                        ? 'اكتب اقتراحك لتحسين التسيير أو التطبيق...'
                        : 'اكتب ملاحظتك للإدارة أو المستشار...'
                  }
                  className="w-full rounded-xl bg-slate-900 border border-slate-700 focus:border-emerald-400 focus:outline-none p-3 text-sm font-semibold text-white placeholder:text-slate-500 resize-none"
                />
                <div className="flex items-center justify-between text-[11px] font-bold">
                  <span className="text-rose-300">{errorMsg || ''}</span>
                  <span className="tabular-nums text-slate-500">
                    {message.length} / {TEACHER_NOTE_MAX_LEN}
                  </span>
                </div>
              </div>

              <button
                type="submit"
                disabled={sending || message.trim().length < 2}
                className="w-full min-h-[48px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-45 text-slate-950 text-sm font-extrabold flex items-center justify-center gap-2 transition-colors"
              >
                <Send className="w-4 h-4 shrink-0" />
                <span>{sending ? 'جاري الإرسال...' : 'إرسال للمالك والمستشار'}</span>
              </button>
            </form>
          ) : sortedNotes.length === 0 ? (
            <div className="py-10 text-center space-y-2 rounded-2xl bg-slate-950/60 border border-slate-800 px-4">
              <MessageSquarePlus className="w-8 h-8 text-slate-600 mx-auto" />
              <p className="text-sm font-extrabold text-slate-300">لا توجد رسائل حالياً</p>
              <p className="text-xs font-semibold text-slate-500">
                {isReviewer
                  ? 'أي ملاحظة أو اقتراح يرسله الأساتذة سيظهر هنا فوراً.'
                  : 'يمكنك إرسال ملاحظة أو اقتراح وسيصل مباشرة للمالك والمستشار.'}
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {sortedNotes.map((n) => {
                const meta = CATEGORY_META[n.category];
                const Icon = meta.Icon;
                const isUnread = n.status === 'unread';
                return (
                  <article
                    key={n.noteId}
                    className={`rounded-2xl border p-3.5 space-y-2 transition-colors ${
                      isUnread
                        ? n.category === 'urgent'
                          ? 'bg-rose-950/35 border-rose-400/70'
                          : 'bg-[#101c33] border-sky-400/50'
                        : 'bg-slate-950/75 border-slate-800'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[10px] font-extrabold ${meta.badgeClass}`}
                          >
                            <Icon className="w-3 h-3" />
                            <span>{meta.label}</span>
                          </span>
                          <span className="text-xs sm:text-sm font-extrabold text-white">
                            {n.authorName}
                          </span>
                          {isUnread && (
                            <span className="text-[10px] font-extrabold text-emerald-300">
                              ● جديدة
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-semibold text-slate-400 flex flex-wrap items-center gap-x-2">
                          <span className="tabular-nums">{formatNoteTime(n.createdAtMs)}</span>
                          {(n.room || n.classId) && (
                            <span className="text-sky-300">
                              {n.room || ''} {n.classId ? `(${n.classId})` : ''}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <p className="text-xs sm:text-sm font-semibold text-slate-100 leading-relaxed whitespace-pre-wrap break-words">
                      {n.message}
                    </p>

                    <div className="pt-1 flex items-center justify-between gap-2 border-t border-slate-800/80">
                      <div className="text-[11px] font-bold text-slate-400">
                        {n.status === 'read' ? (
                          <span className="inline-flex items-center gap-1 text-emerald-400">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>اطّلع عليها {n.readByName || 'الإدارة'}</span>
                          </span>
                        ) : (
                          <span className="text-amber-300">بانتظار الاطلاع</span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        {isReviewer && isUnread && (
                          <button
                            type="button"
                            disabled={busyId === n.noteId}
                            onClick={async () => {
                              setBusyId(n.noteId);
                              await onMarkRead(n.noteId);
                              setBusyId(null);
                            }}
                            className="min-h-[34px] px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-extrabold disabled:opacity-50"
                          >
                            تم الاطلاع ✓
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyId === n.noteId}
                          onClick={async () => {
                            setBusyId(n.noteId);
                            await onDelete(n.noteId);
                            setBusyId(null);
                          }}
                          className="min-h-[34px] min-w-[34px] rounded-lg bg-slate-900 hover:bg-rose-950/60 border border-slate-700 hover:border-rose-500/50 text-slate-400 hover:text-rose-300 flex items-center justify-center disabled:opacity-50"
                          title="حذف الرسالة"
                          aria-label="حذف الرسالة"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
