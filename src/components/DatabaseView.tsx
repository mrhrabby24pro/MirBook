import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Archive,
  Check,
  Database,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth, type UserProfile } from '../contexts/AuthContext';
import {
  db,
  handleFirestoreError,
  OperationType,
  SCHEMA_LIMITS,
} from '../lib/firebase';

type RecordStatus = 'active' | 'archived';
type StatusFilter = 'all' | 'active' | 'archived';

interface WorkspaceRecord {
  id: string;
  ownerId: string;
  title: string;
  notes: string;
  status: RecordStatus;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

interface DatabaseViewProps {
  openCreateSignal: number;
  selectedOwnerId?: string;
  onSelectOwnerId?: (uid: string) => void;
}

function formatTimestamp(ts: Timestamp | null): string {
  if (!ts) return 'Pending';
  const date = ts.toDate();
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function DatabaseView({
  openCreateSignal,
  selectedOwnerId,
  onSelectOwnerId,
}: DatabaseViewProps) {
  const { user, profile, authReady, profileReady, isSuperAdmin } = useAuth();
  const [records, setRecords] = useState<WorkspaceRecord[]>([]);
  const [directoryUsers, setDirectoryUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<WorkspaceRecord | null>(null);
  const [titleInput, setTitleInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyRecordId, setBusyRecordId] = useState<string | null>(null);
  const [, setBoundaryError] = useState<unknown>(null);

  const effectiveOwnerId =
    isSuperAdmin && selectedOwnerId ? selectedOwnerId : user?.uid ?? '';

  useEffect(() => {
    if (openCreateSignal > 0) {
      openCreateModal();
    }
  }, [openCreateSignal]);

  // Allow Super Admin to switch between any user's data collection
  useEffect(() => {
    if (!authReady || !profileReady || !user || !isSuperAdmin) return;

    const unsubscribe = onSnapshot(
      collection(db, 'users'),
      (snapshot) => {
        const list: UserProfile[] = snapshot.docs.map((d) => {
          const data = d.data();
          return {
            uid: String(data.uid ?? d.id),
            username: String(data.username ?? ''),
            fullName: String(data.fullName ?? 'User'),
            email: String(data.email ?? ''),
            role: data.role === 'super_admin' ? 'super_admin' : 'user',
            status:
              data.status === 'active' ||
              data.status === 'rejected' ||
              data.status === 'suspended'
                ? data.status
                : 'pending',
            authProvider: data.authProvider === 'google' ? 'google' : 'password',
            emailVerified: Boolean(data.emailVerified),
          };
        });
        setDirectoryUsers(list);
      },
      (error) => {
        setBoundaryError(() => {
          handleFirestoreError(error, OperationType.LIST, 'users');
        });
      }
    );

    return unsubscribe;
  }, [authReady, profileReady, user, isSuperAdmin]);

  useEffect(() => {
    if (!authReady || !profileReady || !user || !profile || !effectiveOwnerId) {
      return;
    }

    setLoading(true);
    const collectionPath = `users/${effectiveOwnerId}/records`;
    const recordsQuery = query(
      collection(db, 'users', effectiveOwnerId, 'records'),
      where('ownerId', '==', effectiveOwnerId)
    );

    const unsubscribe = onSnapshot(
      recordsQuery,
      (snapshot) => {
        const items: WorkspaceRecord[] = snapshot.docs.map((docSnap) => {
          const data = docSnap.data();
          return {
            id: docSnap.id,
            ownerId: String(data.ownerId ?? effectiveOwnerId),
            title: String(data.title ?? ''),
            notes: String(data.notes ?? ''),
            status: data.status === 'archived' ? 'archived' : 'active',
            createdAt: data.createdAt instanceof Timestamp ? data.createdAt : null,
            updatedAt: data.updatedAt instanceof Timestamp ? data.updatedAt : null,
          };
        });

        items.sort((a, b) => {
          const aMs = a.updatedAt?.toMillis() ?? Date.now();
          const bMs = b.updatedAt?.toMillis() ?? Date.now();
          return bMs - aMs;
        });

        setRecords(items);
        setLoading(false);
      },
      (error) => {
        setLoading(false);
        setBoundaryError(() => {
          handleFirestoreError(error, OperationType.LIST, collectionPath);
        });
      }
    );

    return unsubscribe;
  }, [authReady, profileReady, user, profile, effectiveOwnerId]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((record) => {
      if (statusFilter !== 'all' && record.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        record.title.toLowerCase().includes(q) ||
        record.notes.toLowerCase().includes(q) ||
        record.id.toLowerCase().includes(q)
      );
    });
  }, [records, searchQuery, statusFilter]);

  function openCreateModal() {
    setEditingRecord(null);
    setTitleInput('');
    setNotesInput('');
    setFormError(null);
    setModalOpen(true);
  }

  function openEditModal(record: WorkspaceRecord) {
    if (record.status === 'archived' && !isSuperAdmin) return;
    setEditingRecord(record);
    setTitleInput(record.title);
    setNotesInput(record.notes);
    setFormError(null);
    setModalOpen(true);
  }

  function closeModal() {
    if (submitting) return;
    setModalOpen(false);
    setEditingRecord(null);
    setFormError(null);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!user || !effectiveOwnerId) return;

    const trimmedTitle = titleInput.trim();
    const trimmedNotes = notesInput.trim();

    if (
      trimmedTitle.length < SCHEMA_LIMITS.TITLE_MIN ||
      trimmedTitle.length > SCHEMA_LIMITS.TITLE_MAX
    ) {
      setFormError(
        `Title must be between ${SCHEMA_LIMITS.TITLE_MIN} and ${SCHEMA_LIMITS.TITLE_MAX} characters.`
      );
      return;
    }

    if (trimmedNotes.length > SCHEMA_LIMITS.NOTES_MAX) {
      setFormError(`Notes cannot exceed ${SCHEMA_LIMITS.NOTES_MAX} characters.`);
      return;
    }

    setFormError(null);
    setSubmitting(true);

    try {
      if (editingRecord) {
        const docPath = `users/${effectiveOwnerId}/records/${editingRecord.id}`;
        try {
          await updateDoc(doc(db, 'users', effectiveOwnerId, 'records', editingRecord.id), {
            title: trimmedTitle,
            notes: trimmedNotes,
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, docPath);
        }
      } else {
        const colPath = `users/${effectiveOwnerId}/records`;
        try {
          await addDoc(collection(db, 'users', effectiveOwnerId, 'records'), {
            ownerId: effectiveOwnerId,
            title: trimmedTitle,
            notes: trimmedNotes,
            status: 'active',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.CREATE, colPath);
        }
      }
      setModalOpen(false);
      setEditingRecord(null);
    } catch (err) {
      setBoundaryError(() => {
        throw err;
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleArchive(record: WorkspaceRecord) {
    if (!user || !effectiveOwnerId || record.status === 'archived') return;
    setBusyRecordId(record.id);
    const docPath = `users/${effectiveOwnerId}/records/${record.id}`;
    try {
      try {
        await updateDoc(doc(db, 'users', effectiveOwnerId, 'records', record.id), {
          status: 'archived',
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, docPath);
      }
    } catch (err) {
      setBoundaryError(() => {
        throw err;
      });
    } finally {
      setBusyRecordId(null);
    }
  }

  async function handleDelete(recordId: string) {
    if (!user || !effectiveOwnerId) return;
    setBusyRecordId(recordId);
    const docPath = `users/${effectiveOwnerId}/records/${recordId}`;
    try {
      try {
        await deleteDoc(doc(db, 'users', effectiveOwnerId, 'records', recordId));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, docPath);
      }
      setConfirmDeleteId(null);
    } catch (err) {
      setBoundaryError(() => {
        throw err;
      });
    } finally {
      setBusyRecordId(null);
    }
  }

  return (
    <div className="space-y-5">
      {isSuperAdmin && directoryUsers.length > 0 && onSelectOwnerId && (
        <div className="bg-white border border-[#E4E6EB] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-[#050505]">Target Account Scope</p>
            <p className="text-xs text-[#65676B] mt-0.5">
              Select whose Firestore collection to view and manage.
            </p>
          </div>
          <select
            aria-label="Select target user"
            value={effectiveOwnerId}
            onChange={(e) => onSelectOwnerId(e.target.value)}
            className="min-h-[44px] px-3.5 py-2 text-sm bg-white border border-[#DADDE1] rounded-lg text-[#050505] focus:outline-none focus:border-[#1877F2] focus:ring-2 focus:ring-[#1877F2]/20"
          >
            {directoryUsers.map((u) => (
              <option key={u.uid} value={u.uid}>
                {u.fullName} (@{u.username}) — {u.role === 'super_admin' ? 'Super Admin' : u.status}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#65676B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search records by title, notes, or ID"
            aria-label="Search records"
            className="w-full min-h-[44px] pl-10 pr-4 py-2 text-sm bg-white border border-[#DADDE1] rounded-full text-[#050505] placeholder:text-[#65676B] focus:outline-none focus:border-[#1877F2] focus:ring-2 focus:ring-[#1877F2]/20"
          />
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-3">
          <div
            role="group"
            aria-label="Filter by status"
            className="inline-flex items-center gap-1 p-1 bg-[#E4E6EB] rounded-xl"
          >
            {(['all', 'active', 'archived'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-lg capitalize transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1877F2] ${
                  statusFilter === tab
                    ? 'bg-white text-[#1877F2] shadow-sm'
                    : 'text-[#65676B] hover:text-[#050505]'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 text-sm font-semibold text-white bg-[#1877F2] rounded-lg hover:bg-[#166FE5] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1877F2] focus-visible:ring-offset-2 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>New Record</span>
          </button>
        </div>
      </div>

      <div className="bg-white border border-[#E4E6EB] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E4E6EB] flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-xs text-[#65676B] min-w-0">
            <span className="font-mono truncate">
              users/{effectiveOwnerId || '...'}/records
            </span>
          </div>
          <span className="text-xs font-mono tabular-nums text-[#65676B] whitespace-nowrap shrink-0">
            {filteredRecords.length} {filteredRecords.length === 1 ? 'record' : 'records'}
          </span>
        </div>

        {loading ? (
          <div className="divide-y divide-[#E4E6EB]/70">
            {[1, 2, 3].map((row) => (
              <div key={row} className="px-5 py-4 flex items-center justify-between gap-4">
                <div className="space-y-2 flex-1">
                  <div className="h-4 w-44 bg-[#E4E6EB] rounded animate-pulse" />
                  <div className="h-3 w-72 max-w-full bg-[#F0F2F5] rounded animate-pulse" />
                </div>
                <div className="h-4 w-20 bg-[#F0F2F5] rounded animate-pulse" />
              </div>
            ))}
          </div>
        ) : records.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <div className="w-11 h-11 rounded-full bg-[#E7F3FF] text-[#1877F2] flex items-center justify-center mx-auto mb-4">
              <Database className="w-5 h-5" />
            </div>
            <h3 className="text-base font-semibold text-[#050505] mb-1.5">
              No records stored yet
            </h3>
            <p className="text-sm text-[#65676B] max-w-md mx-auto mb-6 leading-relaxed">
              This Firestore collection is currently empty. Create a record to save data in the
              cloud.
            </p>
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 text-sm font-semibold text-white bg-[#1877F2] rounded-lg hover:bg-[#166FE5] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1877F2] focus-visible:ring-offset-2 whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Create First Record</span>
            </button>
          </div>
        ) : filteredRecords.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-semibold text-[#050505] mb-1">No matching records</p>
            <p className="text-xs text-[#65676B] mb-4">
              Adjust your search query or status filter.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setStatusFilter('all');
              }}
              className="min-h-[40px] px-4 py-2 text-xs font-semibold text-[#050505] bg-[#E4E6EB] rounded-lg hover:bg-[#D8DADF] transition-colors whitespace-nowrap shrink-0"
            >
              Clear filters
            </button>
          </div>
        ) : (
          <ul className="divide-y divide-[#E4E6EB]/70">
            {filteredRecords.map((record) => {
              const isBusy = busyRecordId === record.id;
              const isArchived = record.status === 'archived';
              const isConfirmingDelete = confirmDeleteId === record.id;

              return (
                <li
                  key={record.id}
                  className="px-4 sm:px-5 py-4 hover:bg-[#F0F2F5]/60 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="text-sm font-semibold text-[#050505] truncate">
                        {record.title}
                      </span>
                      <span aria-hidden="true" className="text-[#DADDE1]">
                        ·
                      </span>
                      <span
                        className={`text-xs font-semibold ${
                          isArchived ? 'text-[#65676B]' : 'text-[#31A24C]'
                        }`}
                      >
                        {isArchived ? 'Archived' : 'Active'}
                      </span>
                    </div>

                    {record.notes && (
                      <p className="text-sm text-[#65676B] mt-1 line-clamp-2 break-words">
                        {record.notes}
                      </p>
                    )}

                    <div className="flex items-center gap-2 text-xs text-[#65676B] mt-2 font-mono tabular-nums">
                      <span className="truncate max-w-[140px] sm:max-w-[200px]">{record.id}</span>
                      <span aria-hidden="true">·</span>
                      <span className="whitespace-nowrap">
                        Updated {formatTimestamp(record.updatedAt)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-1.5 shrink-0">
                    {(!isArchived || isSuperAdmin) && (
                      <button
                        type="button"
                        onClick={() => openEditModal(record)}
                        disabled={isBusy}
                        aria-label={`Edit ${record.title}`}
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-full text-[#65676B] hover:text-[#1877F2] hover:bg-[#E7F3FF] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1877F2]"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                    )}

                    {!isArchived && (
                      <button
                        type="button"
                        onClick={() => void handleArchive(record)}
                        disabled={isBusy}
                        aria-label={`Archive ${record.title}`}
                        title="Archive record"
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-full text-[#65676B] hover:text-amber-700 hover:bg-amber-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1877F2]"
                      >
                        <Archive className="w-4 h-4" />
                      </button>
                    )}

                    {isConfirmingDelete ? (
                      <div className="inline-flex items-center gap-1 pl-1">
                        <button
                          type="button"
                          onClick={() => void handleDelete(record.id)}
                          disabled={isBusy}
                          className="min-h-[40px] px-3 py-1.5 text-xs font-semibold text-white bg-[#E41E3F] rounded-lg hover:bg-[#C81835] transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Confirm</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          disabled={isBusy}
                          aria-label="Cancel delete"
                          className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-[#65676B] hover:bg-[#F0F2F5] transition-colors"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(record.id)}
                        disabled={isBusy}
                        aria-label={`Delete ${record.title}`}
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-full text-[#65676B] hover:text-[#E41E3F] hover:bg-[#F0F2F5] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1877F2]"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="record-modal-title"
        >
          <div className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-xl border border-[#E4E6EB] p-6 sm:p-7 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="w-10 h-1 bg-[#DADDE1] rounded-full mx-auto mb-4 sm:hidden" />

            <div className="flex items-center justify-between gap-4 mb-5">
              <h2 id="record-modal-title" className="text-lg font-bold text-[#050505]">
                {editingRecord ? 'Edit Record' : 'New Record'}
              </h2>
              <button
                type="button"
                onClick={closeModal}
                aria-label="Close modal"
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-full text-[#65676B] hover:text-[#050505] hover:bg-[#F0F2F5] transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="record-title" className="text-sm font-medium text-[#050505]">
                    Title
                  </label>
                  <span className="text-xs font-mono tabular-nums text-[#65676B]">
                    {titleInput.trim().length}/{SCHEMA_LIMITS.TITLE_MAX}
                  </span>
                </div>
                <input
                  id="record-title"
                  type="text"
                  required
                  maxLength={SCHEMA_LIMITS.TITLE_MAX}
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                  placeholder="Enter a short title"
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm bg-white border border-[#DADDE1] rounded-lg text-[#050505] placeholder:text-[#65676B] focus:outline-none focus:border-[#1877F2] focus:ring-2 focus:ring-[#1877F2]/20"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="record-notes" className="text-sm font-medium text-[#050505]">
                    Notes
                  </label>
                  <span className="text-xs font-mono tabular-nums text-[#65676B]">
                    {notesInput.trim().length}/{SCHEMA_LIMITS.NOTES_MAX}
                  </span>
                </div>
                <textarea
                  id="record-notes"
                  rows={4}
                  maxLength={SCHEMA_LIMITS.NOTES_MAX}
                  value={notesInput}
                  onChange={(e) => setNotesInput(e.target.value)}
                  placeholder="Optional details stored in Firestore"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#DADDE1] rounded-lg text-[#050505] placeholder:text-[#65676B] focus:outline-none focus:border-[#1877F2] focus:ring-2 focus:ring-[#1877F2]/20 resize-y"
                />
              </div>

              {formError && (
                <p role="alert" className="text-xs text-[#E41E3F]">
                  {formError}
                </p>
              )}

              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={closeModal}
                  disabled={submitting}
                  className="min-h-[44px] px-4 py-2 text-sm font-semibold text-[#050505] bg-[#E4E6EB] rounded-lg hover:bg-[#D8DADF] transition-colors whitespace-nowrap shrink-0"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[44px] px-5 py-2 text-sm font-semibold text-white bg-[#1877F2] rounded-lg hover:bg-[#166FE5] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
                >
                  {submitting
                    ? 'Saving...'
                    : editingRecord
                      ? 'Save Changes'
                      : 'Create Record'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
