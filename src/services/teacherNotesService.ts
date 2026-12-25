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
  type DocumentData,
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
  recipientUid?: string;
  recipientName?: string;
  replyMessage?: string;
  replyByUid?: string;
  replyByName?: string;
  replyAtMs?: number;
  recipientReadAtMs?: number;
  createdAtMs: number;
}

export const TEACHER_NOTE_MAX_LEN = 800;
const NOTES_LIMIT = 30;

function generateSafeNoteId(): string {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 10);
  return `tn_${ts}_${rand}`;
}

function mapTeacherNoteDoc(docId: string, schoolId: string, raw: DocumentData): TeacherNoteDoc {
  return {
    noteId: String(raw.noteId || docId),
    schoolId: String(raw.schoolId || schoolId),
    authorUid: String(raw.authorUid || ''),
    authorName: String(raw.authorName || 'عضو الفريق'),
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
    recipientUid: raw.recipientUid ? String(raw.recipientUid) : undefined,
    recipientName: raw.recipientName ? String(raw.recipientName) : undefined,
    replyMessage: raw.replyMessage ? String(raw.replyMessage) : undefined,
    replyByUid: raw.replyByUid ? String(raw.replyByUid) : undefined,
    replyByName: raw.replyByName ? String(raw.replyByName) : undefined,
    replyAtMs: typeof raw.replyAtMs === 'number' ? raw.replyAtMs : undefined,
    recipientReadAtMs:
      typeof raw.recipientReadAtMs === 'number' ? raw.recipientReadAtMs : undefined,
    createdAtMs: typeof raw.createdAtMs === 'number' ? raw.createdAtMs : 0,
  };
}

export function isNoteUnreadForTeacher(note: TeacherNoteDoc, uid: string): boolean {
  if (!uid) return false;
  if (note.recipientUid === uid && note.authorUid !== uid) {
    return !note.recipientReadAtMs;
  }
  if (note.authorUid === uid && note.replyMessage) {
    return !note.recipientReadAtMs || (note.replyAtMs || 0) > note.recipientReadAtMs;
  }
  return false;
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
      const items = snap.docs.map((d) => mapTeacherNoteDoc(d.id, schoolId, d.data()));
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
  uid: string,
  onData: (notes: TeacherNoteDoc[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `schools/${schoolId}/teacherNotes`;
  const authoredMap = new Map<string, TeacherNoteDoc>();
  const receivedMap = new Map<string, TeacherNoteDoc>();

  const emitMerged = () => {
    const merged = new Map<string, TeacherNoteDoc>();
    for (const [k, v] of authoredMap.entries()) merged.set(k, v);
    for (const [k, v] of receivedMap.entries()) merged.set(k, v);
    const items = Array.from(merged.values())
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .slice(0, NOTES_LIMIT);
    onData(items);
  };

  const handleErr = (error: unknown) => {
    if (isFirestoreTransientOfflineError(error)) return;
    onError?.(error);
    try {
      handleFirestoreError(error, OperationType.LIST, path);
    } catch {
      // surfaced cleanly without crashing app
    }
  };

  const qAuthored = query(
    collection(db, 'schools', schoolId, 'teacherNotes'),
    where('authorUid', '==', uid),
    limit(20)
  );
  const qReceived = query(
    collection(db, 'schools', schoolId, 'teacherNotes'),
    where('recipientUid', '==', uid),
    limit(20)
  );

  const unsubAuthored = onSnapshot(
    qAuthored,
    (snap) => {
      authoredMap.clear();
      snap.docs.forEach((d) => {
        const mapped = mapTeacherNoteDoc(d.id, schoolId, d.data());
        authoredMap.set(mapped.noteId, mapped);
      });
      emitMerged();
    },
    handleErr
  );

  const unsubReceived = onSnapshot(
    qReceived,
    (snap) => {
      receivedMap.clear();
      snap.docs.forEach((d) => {
        const mapped = mapTeacherNoteDoc(d.id, schoolId, d.data());
        receivedMap.set(mapped.noteId, mapped);
      });
      emitMerged();
    },
    handleErr
  );

  return () => {
    unsubAuthored();
    unsubReceived();
  };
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
  recipientUid?: string;
  recipientName?: string;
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
  if (params.recipientUid?.trim()) {
    payload.recipientUid = params.recipientUid.trim().slice(0, 128);
    if (params.recipientName?.trim()) {
      payload.recipientName = params.recipientName.trim().slice(0, 80);
    }
  }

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

export async function replyToTeacherNote(params: {
  schoolId: string;
  noteId: string;
  replyMessage: string;
  replyByUid: string;
  replyByName: string;
}): Promise<void> {
  const cleanReply = params.replyMessage.trim().slice(0, TEACHER_NOTE_MAX_LEN);
  if (cleanReply.length < 2) {
    throw new Error('الرد قصير جداً.');
  }
  const nowMs = Date.now();
  const safeName = params.replyByName.trim().slice(0, 80) || 'المالك';
  const path = `schools/${params.schoolId}/teacherNotes/${params.noteId}`;
  try {
    await updateDoc(doc(db, 'schools', params.schoolId, 'teacherNotes', params.noteId), {
      status: 'read',
      readByUid: params.replyByUid,
      readByName: safeName,
      readAtMs: nowMs,
      replyMessage: cleanReply,
      replyByUid: params.replyByUid,
      replyByName: safeName,
      replyAtMs: nowMs,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markTeacherNoteSeenByRecipient(params: {
  schoolId: string;
  noteId: string;
}): Promise<void> {
  const path = `schools/${params.schoolId}/teacherNotes/${params.noteId}`;
  try {
    await updateDoc(doc(db, 'schools', params.schoolId, 'teacherNotes', params.noteId), {
      recipientReadAtMs: Date.now(),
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
