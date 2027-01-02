"use client";

import Link from "next/link";
import { Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { clientApi } from "../../../lib/client-api";
import { AdminConfirmDialog } from "../../../components/shells/admin/AdminConfirmDialog";
import {
  analyticsTableHeadClassName,
  analyticsTableRowClassName,
  analyticsTableShellClassName,
  fieldClassName,
  ghostButtonClassName,
  primaryButtonClassName,
} from "../../analytics/analytics-admin-shared";
import {
  assignBatchMember,
  createBatch,
  deleteBatch,
  fetchBatch,
  fetchBatches,
  updateBatch,
  type Batch,
  type BatchSettings,
} from "./admin-domain-api";
import { BatchScorecardPanel } from "./BatchScorecardPanel";
import { BatchSeatRequestsPanel } from "./BatchSeatRequestsPanel";
import { AdminDomainPageShell, adminDomainCardClassName } from "./admin-domain-shared";
import { formatDateTime } from "../../../lib/format/academy-format";

type CourseOption = { id: string; title: string };

/** A day from a date input as the start of that day in UTC, or null. */
function dayToIso(day: string): string | null {
  return day ? `${day}T00:00:00.000Z` : null;
}

function isoToDay(iso: string | null): string {
  return iso ? iso.slice(0, 10) : "";
}

function seatLimitOf(text: string): number | null {
  const value = Number.parseInt(text, 10);
  return Number.isFinite(value) && value > 0 ? value : null;
}

function seatsLabel(batch: Batch): string {
  return batch.seatLimit == null
    ? `${batch.memberCount} (no limit)`
    : `${batch.memberCount} of ${batch.seatLimit}`;
}

/** Course, seat limit and dates: the same fields on create and edit (competitor plan #18). */
function BatchSettingsFields({
  courses,
  courseId,
  seatLimit,
  startsOn,
  endsOn,
  onChange,
}: {
  courses: CourseOption[];
  courseId: string;
  seatLimit: string;
  startsOn: string;
  endsOn: string;
  onChange: (
    patch: Partial<{ courseId: string; seatLimit: string; startsOn: string; endsOn: string }>,
  ) => void;
}) {
  const labelClass = "mb-1 block font-medium text-[var(--admin-on-surface-variant)]";
  return (
    <>
      <label className="block text-sm">
        <span className={labelClass}>Course</span>
        <select
          className={fieldClassName}
          value={courseId}
          onChange={(e) => {
            onChange({ courseId: e.target.value });
          }}
        >
          <option value="">No course</option>
          {courses.map((course) => (
            <option key={course.id} value={course.id}>
              {course.title}
            </option>
          ))}
        </select>
        <span className="mt-1 block text-xs text-[var(--admin-on-surface-variant)]">
          Learners ask for a seat from this course&apos;s page. Approving enrols them.
        </span>
      </label>
      <label className="block text-sm">
        <span className={labelClass}>Seats</span>
        <input
          className={fieldClassName}
          type="number"
          min={1}
          max={100000}
          inputMode="numeric"
          value={seatLimit}
          placeholder="No limit"
          onChange={(e) => {
            onChange({ seatLimit: e.target.value });
          }}
        />
        <span className="mt-1 block text-xs text-[var(--admin-on-surface-variant)]">
          When every seat is taken, new requests wait on the waitlist.
        </span>
      </label>
      <label className="block text-sm">
        <span className={labelClass}>Starts on</span>
        <input
          className={fieldClassName}
          type="date"
          value={startsOn}
          onChange={(e) => {
            onChange({ startsOn: e.target.value });
          }}
        />
      </label>
      <label className="block text-sm">
        <span className={labelClass}>Ends on</span>
        <input
          className={fieldClassName}
          type="date"
          value={endsOn}
          min={startsOn || undefined}
          onChange={(e) => {
            onChange({ endsOn: e.target.value });
          }}
        />
        <span className="mt-1 block text-xs text-[var(--admin-on-surface-variant)]">
          After this day the batch stops taking requests.
        </span>
      </label>
    </>
  );
}

type SettingsDraft = { courseId: string; seatLimit: string; startsOn: string; endsOn: string };
const EMPTY_SETTINGS: SettingsDraft = { courseId: "", seatLimit: "", startsOn: "", endsOn: "" };

function settingsBody(draft: SettingsDraft): BatchSettings {
  return {
    courseId: draft.courseId || null,
    seatLimit: seatLimitOf(draft.seatLimit),
    startsAt: dayToIso(draft.startsOn),
    endsAt: dayToIso(draft.endsOn),
  };
}

export function AdminBatchesPanel() {
  const [batches, setBatches] = useState<Batch[]>([]);
  const [courses, setCourses] = useState<CourseOption[]>([]);
  const [createSettings, setCreateSettings] = useState<SettingsDraft>(EMPTY_SETTINGS);
  const [editSettings, setEditSettings] = useState<SettingsDraft>(EMPTY_SETTINGS);
  const [requestsBatchId, setRequestsBatchId] = useState("");
  const [scorecardBatchId, setScorecardBatchId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [key, setKey] = useState("");
  const [name, setName] = useState("");
  const [assignBatchId, setAssignBatchId] = useState("");
  const [membershipId, setMembershipId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [editingBatchId, setEditingBatchId] = useState("");
  const [editName, setEditName] = useState("");
  const [editStatus, setEditStatus] = useState("ACTIVE");
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingBatchId, setDeletingBatchId] = useState("");
  const [pendingDelete, setPendingDelete] = useState<{ id: string; name: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetchBatches();
      setBatches(response.data.items);
    } catch (loadError) {
      setError(loadError);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    let cancelled = false;
    void clientApi
      .get<{ data: { items: CourseOption[] } }>("/api/v1/courses?view=studio&limit=100")
      .then((response) => {
        if (!cancelled) setCourses(response.data.items);
      })
      .catch(() => {
        if (!cancelled) setCourses([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const courseTitleById = new Map(courses.map((course) => [course.id, course.title]));
  const requestsBatch = batches.find((batch) => batch.id === requestsBatchId) ?? null;
  const scorecardBatch = batches.find((batch) => batch.id === scorecardBatchId) ?? null;

  async function handleCreate(event: React.SyntheticEvent) {
    event.preventDefault();
    if (!key.trim() || !name.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const settings = settingsBody(createSettings);
      await createBatch({
        key: key.trim(),
        name: name.trim(),
        ...(settings.courseId ? { courseId: settings.courseId } : {}),
        seatLimit: settings.seatLimit ?? null,
        startsAt: settings.startsAt ?? null,
        endsAt: settings.endsAt ?? null,
      });
      setKey("");
      setName("");
      setCreateSettings(EMPTY_SETTINGS);
      await load();
    } catch (createError) {
      setError(createError);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAssign(event: React.SyntheticEvent) {
    event.preventDefault();
    if (!assignBatchId || !membershipId.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      await assignBatchMember(assignBatchId, membershipId.trim());
      setMembershipId("");
      await load();
    } catch (assignError) {
      setError(assignError);
    } finally {
      setSubmitting(false);
    }
  }

  /**
   * Re-reads the batch before editing rather than trusting the list row, which
   * is a snapshot from whenever the table last loaded. Editing from a stale row
   * would overwrite a concurrent change with whatever that row happened to hold.
   */
  async function handleStartEdit(batchId: string) {
    setError(null);
    try {
      const response = await fetchBatch(batchId);
      setEditingBatchId(batchId);
      setEditName(response.data.name);
      setEditStatus(response.data.status);
      setEditSettings({
        courseId: response.data.courseId ?? "",
        seatLimit: response.data.seatLimit == null ? "" : String(response.data.seatLimit),
        startsOn: isoToDay(response.data.startsAt),
        endsOn: isoToDay(response.data.endsAt),
      });
    } catch (editError) {
      setError(editError);
    }
  }

  async function handleSaveEdit(event: React.SyntheticEvent) {
    event.preventDefault();
    if (!editingBatchId || !editName.trim()) return;

    setSavingEdit(true);
    setError(null);
    try {
      await updateBatch(editingBatchId, {
        name: editName.trim(),
        status: editStatus,
        ...settingsBody(editSettings),
      });
      setEditingBatchId("");
      await load();
    } catch (saveError) {
      setError(saveError);
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDelete(batchId: string) {
    setDeletingBatchId(batchId);
    setError(null);
    try {
      await deleteBatch(batchId);
      if (editingBatchId === batchId) setEditingBatchId("");
      if (assignBatchId === batchId) setAssignBatchId("");
      if (requestsBatchId === batchId) setRequestsBatchId("");
      if (scorecardBatchId === batchId) setScorecardBatchId("");
      await load();
    } catch (deleteError) {
      setError(deleteError);
    } finally {
      setDeletingBatchId("");
    }
  }

  return (
    <AdminDomainPageShell
      title="Batches"
      description="Create learner batches with a course, seats and dates. Learners ask for a seat; you approve or decline."
      error={error}
    >
      <div className={adminDomainCardClassName}>
        <h2 className="text-lg font-semibold text-[var(--admin-on-surface)]">Create batch</h2>
        <form
          className="mt-4 grid gap-3 sm:grid-cols-2"
          onSubmit={(event) => void handleCreate(event)}
        >
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-[var(--admin-on-surface-variant)]">
              Key
            </span>
            <input
              className={fieldClassName}
              value={key}
              onChange={(e) => {
                setKey(e.target.value);
              }}
              required
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-[var(--admin-on-surface-variant)]">
              Name
            </span>
            <input
              className={fieldClassName}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
              }}
              required
            />
          </label>
          <BatchSettingsFields
            courses={courses}
            {...createSettings}
            onChange={(patch) => {
              setCreateSettings((current) => ({ ...current, ...patch }));
            }}
          />
          <div className="sm:col-span-2">
            <button type="submit" className={primaryButtonClassName} disabled={submitting}>
              {submitting ? "Saving…" : "Create batch"}
            </button>
          </div>
        </form>
      </div>

      <div className={adminDomainCardClassName}>
        <h2 className="text-lg font-semibold text-[var(--admin-on-surface)]">Assign member</h2>
        <form
          className="mt-4 grid gap-3 sm:grid-cols-2"
          onSubmit={(event) => void handleAssign(event)}
        >
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-[var(--admin-on-surface-variant)]">
              Batch
            </span>
            <select
              className={fieldClassName}
              value={assignBatchId}
              onChange={(e) => {
                setAssignBatchId(e.target.value);
              }}
              required
            >
              <option value="">Select batch</option>
              {batches.map((batch) => (
                <option key={batch.id} value={batch.id}>
                  {batch.name} ({batch.key})
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-[var(--admin-on-surface-variant)]">
              Membership ID
            </span>
            <input
              className={fieldClassName}
              value={membershipId}
              onChange={(e) => {
                setMembershipId(e.target.value);
              }}
              placeholder="UUID"
              required
            />
          </label>
          <div className="sm:col-span-2">
            <button
              type="submit"
              className={primaryButtonClassName}
              disabled={submitting || batches.length === 0}
            >
              Assign member
            </button>
          </div>
        </form>
      </div>

      <section className={adminDomainCardClassName}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-[var(--admin-on-surface)]">All batches</h2>
          <button
            type="button"
            className={ghostButtonClassName}
            disabled={loading}
            onClick={() => void load()}
          >
            Refresh
          </button>
        </div>
        {loading ? (
          <p className="mt-3 text-sm text-[var(--admin-on-surface-variant)]">Loading…</p>
        ) : batches.length === 0 ? (
          <p className="mt-3 text-sm text-[var(--admin-on-surface-variant)]">No batches yet.</p>
        ) : (
          <div className={`${analyticsTableShellClassName} mt-4`}>
            <table className="min-w-full text-sm">
              <thead>
                <tr>
                  <th className={`${analyticsTableHeadClassName} px-4 py-3`}>Key</th>
                  <th className={`${analyticsTableHeadClassName} px-4 py-3`}>Name</th>
                  <th className={`${analyticsTableHeadClassName} px-4 py-3`}>Course</th>
                  <th className={`${analyticsTableHeadClassName} px-4 py-3`}>Seats taken</th>
                  <th className={`${analyticsTableHeadClassName} px-4 py-3`}>Waiting</th>
                  <th className={`${analyticsTableHeadClassName} px-4 py-3`}>Status</th>
                  <th className={`${analyticsTableHeadClassName} px-4 py-3`}>Starts</th>
                  <th className={`${analyticsTableHeadClassName} px-4 py-3`}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {batches.map((batch) => (
                  <tr key={batch.id} className={analyticsTableRowClassName}>
                    <td className="px-4 py-3 font-mono text-xs">{batch.key}</td>
                    <td className="px-4 py-3">{batch.name}</td>
                    <td className="px-4 py-3">
                      {batch.courseId ? (courseTitleById.get(batch.courseId) ?? "Course") : "None"}
                    </td>
                    <td className="px-4 py-3 tabular-nums">{seatsLabel(batch)}</td>
                    <td className="px-4 py-3 tabular-nums">
                      {batch.pendingRequestCount > 0 ? (
                        <span className="font-semibold text-[var(--admin-primary)]">
                          {batch.pendingRequestCount}
                        </span>
                      ) : (
                        "0"
                      )}
                    </td>
                    <td className="px-4 py-3 capitalize">{batch.status.toLowerCase()}</td>
                    <td className="px-4 py-3">
                      {batch.startsAt ? formatDateTime(new Date(batch.startsAt)) : "Not set"}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          className={ghostButtonClassName}
                          onClick={() => void handleStartEdit(batch.id)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className={ghostButtonClassName}
                          aria-pressed={requestsBatchId === batch.id}
                          onClick={() => {
                            setRequestsBatchId((current) => (current === batch.id ? "" : batch.id));
                          }}
                        >
                          Requests
                        </button>
                        <button
                          type="button"
                          className={ghostButtonClassName}
                          aria-pressed={scorecardBatchId === batch.id}
                          onClick={() => {
                            setScorecardBatchId((current) =>
                              current === batch.id ? "" : batch.id,
                            );
                          }}
                        >
                          Scorecard
                        </button>
                        <button
                          type="button"
                          className={ghostButtonClassName}
                          onClick={() => {
                            setPendingDelete({ id: batch.id, name: batch.name });
                          }}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {editingBatchId ? (
        <section className={adminDomainCardClassName}>
          <h2 className="text-lg font-semibold text-[var(--admin-on-surface)]">Edit batch</h2>
          <form className="mt-4 space-y-3" onSubmit={(event) => void handleSaveEdit(event)}>
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-[var(--admin-on-surface-variant)]">
                Name
              </span>
              <input
                className={fieldClassName}
                value={editName}
                onChange={(e) => {
                  setEditName(e.target.value);
                }}
                required
              />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-[var(--admin-on-surface-variant)]">
                Status
              </span>
              <select
                className={fieldClassName}
                value={editStatus}
                onChange={(e) => {
                  setEditStatus(e.target.value);
                }}
              >
                <option value="DRAFT">Draft</option>
                <option value="ACTIVE">Active</option>
                <option value="ARCHIVED">Archived</option>
              </select>
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <BatchSettingsFields
                courses={courses}
                {...editSettings}
                onChange={(patch) => {
                  setEditSettings((current) => ({ ...current, ...patch }));
                }}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="submit" className={primaryButtonClassName} disabled={savingEdit}>
                {savingEdit ? "Saving…" : "Save changes"}
              </button>
              <button
                type="button"
                className={ghostButtonClassName}
                onClick={() => {
                  setEditingBatchId("");
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        </section>
      ) : null}

      {requestsBatch ? (
        <BatchSeatRequestsPanel
          batch={requestsBatch}
          onChanged={() => void load()}
          onClose={() => {
            setRequestsBatchId("");
          }}
        />
      ) : null}

      {scorecardBatch ? (
        <BatchScorecardPanel
          key={scorecardBatch.id}
          batch={scorecardBatch}
          onClose={() => {
            setScorecardBatchId("");
          }}
        />
      ) : null}

      <p className="text-sm text-[var(--admin-on-surface-variant)]">
        <Link
          href="/admin/reports/batches"
          className="font-semibold text-[var(--admin-primary)] hover:underline"
        >
          View batches report
        </Link>
      </p>

      <AdminConfirmDialog
        open={pendingDelete != null}
        title="Delete batch?"
        description={`Delete "${pendingDelete?.name ?? "this batch"}"? Members are unassigned from it.`}
        confirmLabel="Delete batch"
        busyLabel="Deleting…"
        cancelLabel="Keep batch"
        icon={Trash2}
        tone="danger"
        busy={deletingBatchId !== ""}
        onConfirm={() => {
          if (pendingDelete) {
            const { id } = pendingDelete;
            setPendingDelete(null);
            void handleDelete(id);
          }
        }}
        onCancel={() => {
          setPendingDelete(null);
        }}
      />
    </AdminDomainPageShell>
  );
}
