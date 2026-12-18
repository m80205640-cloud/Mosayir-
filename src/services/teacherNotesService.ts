import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, isFirestoreTransientOfflineError, OperationType } from '../lib/firebase';

export type TeacherNoteCategory = 'note' | 'suggestion' | 'urgent';

export interface TeacherNoteDoc {
  noteId: string;
  schoolId: string;
  authorUid: string;
  authorName: string;
  authorRole?: string;
  room?: string;
  classId?: string;
  category: TeacherNoteCategory;
  message: string;
  status: 'unread' | 'read';
  readByUid?: string;
  readByName?: string;
  readAtMs?: number;
  createdAtMs: number;
}

export const TEACHER_NOTE_MAX_LEN = 800;
const NOTES_LIMIT = 30;

function generateSafeNoteId(): string {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 10);
  return `tn_${ts}_${rand}`;
}

export function subscribeTeacherNotesForAdmin(
  schoolId: string,
  onData: (notes: TeacherNoteDoc[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `schools/${schoolId}/teacherNotes`;
  const q = query(
    collection(db, 'schools', schoolId, 'teacherNotes'),
    orderBy('createdAtMs', 'desc'),
    limit(NOTES_LIMIT)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: TeacherNoteDoc[] = snap.docs.map((d) => {
        const raw = d.data();
        return {
          noteId: String(raw.noteId || d.id),
          schoolId: String(raw.schoolId || schoolId),
          authorUid: String(raw.authorUid || ''),
          authorName: String(raw.authorName || 'عضو الفريق'),
          authorRole: raw.authorRole ? String(raw.authorRole) : undefined,
          room: raw.room ? String(raw.room) : undefined,
          classId: raw.classId ? String(raw.classId) : undefined,
          category:
            raw.category === 'urgent' || raw.category === 'suggestion' ? raw.category : 'note',
          message: String(raw.message || ''),
          status: raw.status === 'read' ? 'read' : 'unread',
          readByUid: raw.readByUid ? String(raw.readByUid) : undefined,
          readByName: raw.readByName ? String(raw.readByName) : undefined,
          readAtMs: typeof raw.readAtMs === 'number' ? raw.readAtMs : undefined,
          createdAtMs: typeof raw.createdAtMs === 'number' ? raw.createdAtMs : 0,
        };
      });
      onData(items);
    },
    (error) => {
      if (isFirestoreTransientOfflineError(error)) return;
      onError?.(error);
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // surfaced via console / optional callback without crashing UI
      }
    }
  );
}

export function subscribeMyTeacherNotes(
  schoolId: string,
  authorUid: string,
  onData: (notes: TeacherNoteDoc[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `schools/${schoolId}/teacherNotes`;
  const q = query(
    collection(db, 'schools', schoolId, 'teacherNotes'),
    where('authorUid', '==', authorUid),
    limit(30)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: TeacherNoteDoc[] = snap.docs
        .map((d) => {
          const raw = d.data();
          return {
            noteId: String(raw.noteId || d.id),
            schoolId: String(raw.schoolId || schoolId),
            authorUid: String(raw.authorUid || ''),
            authorName: String(raw.authorName || ''),
            authorRole: raw.authorRole ? String(raw.authorRole) : undefined,
            room: raw.room ? String(raw.room) : undefined,
            classId: raw.classId ? String(raw.classId) : undefined,
            category:
              raw.category === 'urgent' || raw.category === 'suggestion'
                ? (raw.category as TeacherNoteCategory)
                : ('note' as TeacherNoteCategory),
            message: String(raw.message || ''),
            status: raw.status === 'read' ? ('read' as const) : ('unread' as const),
            readByUid: raw.readByUid ? String(raw.readByUid) : undefined,
            readByName: raw.readByName ? String(raw.readByName) : undefined,
            readAtMs: typeof raw.readAtMs === 'number' ? raw.readAtMs : undefined,
            createdAtMs: typeof raw.createdAtMs === 'number' ? raw.createdAtMs : 0,
          };
        })
        .sort((a, b) => b.createdAtMs - a.createdAtMs)
        .slice(0, 15);
      onData(items);
    },
    (error) => {
      if (isFirestoreTransientOfflineError(error)) return;
      onError?.(error);
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // surfaced cleanly without crashing app
      }
    }
  );
}

export async function sendTeacherNote(params: {
  schoolId: string;
  authorUid: string;
  authorName: string;
  authorRole?: string;
  room?: string;
  classId?: string;
  category: TeacherNoteCategory;
  message: string;
}): Promise<string> {
  const cleanMsg = params.message.trim().slice(0, TEACHER_NOTE_MAX_LEN);
  if (cleanMsg.length < 2) {
    throw new Error('الرسالة قصيرة جداً.');
  }
  const noteId = generateSafeNoteId();
  const path = `schools/${params.schoolId}/teacherNotes/${noteId}`;
  const payload: Record<string, unknown> = {
    noteId,
    schoolId: params.schoolId.slice(0, 64),
    authorUid: params.authorUid,
    authorName: params.authorName.trim().slice(0, 80) || 'عضو الفريق',
    category: params.category,
    message: cleanMsg,
    status: 'unread',
    createdAtMs: Date.now(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (params.authorRole?.trim()) payload.authorRole = params.authorRole.trim().slice(0, 40);
  if (params.room?.trim()) payload.room = params.room.trim().slice(0, 40);
  if (params.classId?.trim()) payload.classId = params.classId.trim().slice(0, 32);

  try {
    await setDoc(doc(db, 'schools', params.schoolId, 'teacherNotes', noteId), payload);
    return noteId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function markTeacherNoteRead(params: {
  schoolId: string;
  noteId: string;
  readByUid: string;
  readByName: string;
}): Promise<void> {
  const path = `schools/${params.schoolId}/teacherNotes/${params.noteId}`;
  try {
    await updateDoc(doc(db, 'schools', params.schoolId, 'teacherNotes', params.noteId), {
      status: 'read',
      readByUid: params.readByUid,
      readByName: params.readByName.trim().slice(0, 80) || 'الإدارة',
      readAtMs: Date.now(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTeacherNote(schoolId: string, noteId: string): Promise<void> {
  const path = `schools/${schoolId}/teacherNotes/${noteId}`;
  try {
    await deleteDoc(doc(db, 'schools', schoolId, 'teacherNotes', noteId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
