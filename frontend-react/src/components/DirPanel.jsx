import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  FileDown,
  FileSpreadsheet,
  Lock,
  Plus,
  RotateCcw,
  Save,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
  Users,
} from 'lucide-react';
import { qmsApi } from '../api/client.js';
import CustomSelect from './CustomSelect.jsx';
import { SyncStatusBadge, TasksSkeletonGrid } from './SkeletonLoaders.jsx';
import {
  downloadConsolidatedDirCsv,
  downloadConsolidatedDirPdfReport,
  downloadDirPdfReport,
} from '../utils/dirPdfReport.js';
import { reportAlert } from '../utils/toastBus.js';
import { confirmAction } from '../utils/confirmBus.js';
import { buildDraftKey, clearDraft, readDraft, writeDraft } from '../utils/draftStorage.js';

const QC_CATEGORY_OPTIONS = [
  'Inward Inspection',
  'Device Inspection',
  'Vendor-line Inspection',
  'General QC / Calibration',
  'Documentation / Audit',
];

function getTodayDateKey() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function parseTimeToMins(val = '') {
  const m = String(val || '').trim().match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function parseTimeParts12h(val = '') {
  const m = String(val || '').trim().match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  if (!m) return { hour12: '', minute: '', period: 'AM' };
  const h24 = Number(m[1]);
  const minute = m[2];
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return {
    hour12: String(h12).padStart(2, '0'),
    minute,
    period,
  };
}

function formatTimePartsTo24h(hour12, minute, period) {
  if (!hour12) return '';
  const h12 = Number(hour12);
  if (!Number.isFinite(h12) || h12 < 1 || h12 > 12) return '';
  let h24 = h12 % 12;
  if (period === 'PM') h24 += 12;
  const min = minute || '00';
  return `${String(h24).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

function formatTime12h(val = '') {
  const { hour12, minute, period } = parseTimeParts12h(val);
  if (!hour12 || !minute) return val || '';
  return `${hour12}:${minute} ${period}`;
}

const HOURS_12 = ['12', '01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11'];
const MINUTES_60 = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));

function TimePicker12h({ id, value = '', disabled = false, label = 'Time', onChange }) {
  const { hour12, minute, period } = parseTimeParts12h(value);

  const handleHourChange = (nextHour) => {
    if (!nextHour) {
      onChange?.('');
      return;
    }
    onChange?.(formatTimePartsTo24h(nextHour, minute || '00', period || 'AM'));
  };

  const handleMinuteChange = (nextMin) => {
    if (!nextMin) {
      onChange?.('');
      return;
    }
    onChange?.(formatTimePartsTo24h(hour12 || '09', nextMin, period || 'AM'));
  };

  const handlePeriodChange = (nextPeriod) => {
    if (!hour12) {
      onChange?.(formatTimePartsTo24h('09', '00', nextPeriod));
      return;
    }
    onChange?.(formatTimePartsTo24h(hour12, minute || '00', nextPeriod));
  };

  return (
    <div
      id={id}
      className={`dir-time-12h ${disabled ? 'is-disabled' : ''}`}
      data-time-value={value || ''}
      role="group"
      aria-label={label}
    >
      <select
        id={`${id}-hour`}
        aria-label={`${label} Hour`}
        disabled={disabled}
        value={hour12}
        onChange={(e) => handleHourChange(e.target.value)}
      >
        <option value="">HH</option>
        {HOURS_12.map((h) => (
          <option key={h} value={h}>
            {h}
          </option>
        ))}
      </select>
      <span className="dir-time-12h-sep" aria-hidden="true">:</span>
      <select
        id={`${id}-minute`}
        aria-label={`${label} Minute`}
        disabled={disabled}
        value={minute}
        onChange={(e) => handleMinuteChange(e.target.value)}
      >
        <option value="">MM</option>
        {MINUTES_60.map((m) => (
          <option key={m} value={m}>
            {m}
          </option>
        ))}
      </select>
      <select
        id={`${id}-period`}
        className="dir-time-period"
        aria-label={`${label} AM or PM`}
        disabled={disabled}
        value={period}
        onChange={(e) => handlePeriodChange(e.target.value)}
      >
        <option value="AM">AM</option>
        <option value="PM">PM</option>
      </select>
    </div>
  );
}

function calcActualDuration(startTime = '', endTime = '') {
  const s = parseTimeToMins(startTime);
  const e = parseTimeToMins(endTime);
  if (s === null || e === null || e <= s) {
    return { actualMinutes: 0, actualWorkedHours: 0, invalid: Boolean(startTime && endTime && e !== null && s !== null && e <= s) };
  }
  const mins = e - s;
  return {
    actualMinutes: mins,
    actualWorkedHours: Math.round((mins / 60) * 100) / 100,
    invalid: false,
  };
}

function createEmptyEntry(slNo = 1) {
  return {
    slNo,
    entryType: 'manual',
    taskId: '',
    taskCode: '',
    refNumber: '',
    qcCategory: '',
    partName: '',
    startTime: '',
    endTime: '',
    actualMinutes: 0,
    actualWorkedHours: 0,
    manualWorkedHours: '',
    qtyInspected: '',
    qtyPassed: '',
    qtyFailed: '',
    remarks: '',
    linkedLocked: false,
  };
}

function hydrateEntriesFromDoc(doc) {
  if (!Array.isArray(doc?.entries) || doc.entries.length === 0) {
    return [createEmptyEntry(1)];
  }
  return doc.entries.map((e, idx) => ({
    slNo: idx + 1,
    entryType: e.entryType || 'manual',
    taskId: e.taskId || '',
    taskCode: e.taskCode || '',
    refNumber: e.refNumber || '',
    qcCategory: e.qcCategory || '',
    partName: e.partName || '',
    startTime: e.startTime || '',
    endTime: e.endTime || '',
    actualMinutes: Number(e.actualMinutes || 0),
    actualWorkedHours: Number(e.actualWorkedHours || 0),
    manualWorkedHours:
      e.manualWorkedHours !== undefined && e.manualWorkedHours !== null && e.manualWorkedHours !== ''
        ? String(e.manualWorkedHours)
        : '',
    qtyInspected: String(e.qtyInspected ?? 0),
    qtyPassed: String(e.qtyPassed ?? 0),
    qtyFailed: String(e.qtyFailed ?? 0),
    remarks: e.remarks || '',
    linkedLocked: Boolean(e.linkedLocked ?? Boolean(e.taskId)),
  }));
}

export default function DirPanel({
  dirs = [],
  users = [],
  currentUser,
  loading = false,
  onSaveDir,
  onRequestEdit,
  onReviewDir,
  onDeleteDir,
  onForceDeleteDirs,
}) {
  const [activeView, setActiveView] = useState('entry'); // 'entry' | 'consolidated'
  const [bulkDeleteMode, setBulkDeleteMode] = useState(false);
  const [selectedDirIdsForDelete, setSelectedDirIdsForDelete] = useState([]);
  const [selectedDirId, setSelectedDirId] = useState('');
  const [reportDate, setReportDate] = useState(getTodayDateKey);
  const [entries, setEntries] = useState(() => [createEmptyEntry(1)]);
  const [plannedHoursInput, setPlannedHoursInput] = useState('');
  const [plannedMinutes, setPlannedMinutes] = useState(0);
  const [hoursSplitReady, setHoursSplitReady] = useState(false);
  const [overallRemarks, setOverallRemarks] = useState('');
  const [eligibleTasks, setEligibleTasks] = useState([]);
  const [eligibleLoading, setEligibleLoading] = useState(false);
  const [busyAction, setBusyAction] = useState('');
  const [formError, setFormError] = useState('');
  const [undoEntryState, setUndoEntryState] = useState(null);

  const [editRequestOpen, setEditRequestOpen] = useState(false);
  const [editRequestScope, setEditRequestScope] = useState('both');
  const [editRequestReason, setEditRequestReason] = useState('');
  const [managerReviewNotes, setManagerReviewNotes] = useState('');

  // Consolidated view state
  const [fromDate, setFromDate] = useState(getTodayDateKey);
  const [toDate, setToDate] = useState(getTodayDateKey);
  const [filterStaffEmail, setFilterStaffEmail] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [consolidatedData, setConsolidatedData] = useState(null);
  const [consolidatedLoading, setConsolidatedLoading] = useState(false);

  const consolidatedStaffOptions = useMemo(() => {
    const byEmail = new Map();
    for (const u of users) {
      const email = String(u?.email || '').trim().toLowerCase();
      if (!email) continue;
      byEmail.set(email, { value: email, label: u.name || email, sublabel: u.role || '' });
    }
    for (const d of dirs) {
      const email = String(d?.staffEmail || '').trim().toLowerCase();
      if (!email || byEmail.has(email)) continue;
      byEmail.set(email, {
        value: email,
        label: d.staffName || email,
        sublabel: d.staffRole || '',
      });
    }
    return [{ value: '', label: 'All Staffs' }, ...Array.from(byEmail.values())];
  }, [users, dirs]);

  const isAdmin = currentUser?.role === 'Administration';
  const isApprover = Boolean(
    currentUser?.permissions?.approvals?.approve ??
      ['QC Manager', 'Administration'].includes(currentUser?.role)
  );
  const currentUserEmail = String(currentUser?.email || '').trim().toLowerCase();

  const visibleDirs = useMemo(
    () =>
      isApprover
        ? dirs
        : dirs.filter((d) => String(d.staffEmail || '').toLowerCase() === currentUserEmail),
    [dirs, isApprover, currentUserEmail]
  );

  useEffect(() => {
    if (!isApprover && activeView !== 'entry') {
      setActiveView('entry');
    }
  }, [isApprover, activeView]);

  const selectedDir = useMemo(
    () => visibleDirs.find((d) => d._id === selectedDirId) || null,
    [visibleDirs, selectedDirId]
  );

  // Sync automatically if user already has a DIR for the picked reportDate when creating new
  const ownDirForSelectedDate = useMemo(
    () =>
      visibleDirs.find(
        (d) =>
          String(d.staffEmail || '').toLowerCase() === currentUserEmail &&
          d.reportDate === reportDate
      ) || null,
    [visibleDirs, currentUserEmail, reportDate]
  );

  const activeDoc = selectedDir || ownDirForSelectedDate;

  useEffect(() => {
    if (activeDoc) {
      const hydrated = hydrateEntriesFromDoc(activeDoc);
      setEntries(hydrated);
      const savedPlannedHrs = Number(activeDoc.totals?.plannedWorkedHours || 0);
      const savedPlannedMins = Number(
        activeDoc.totals?.plannedWorkedMinutes || Math.round(savedPlannedHrs * 60)
      );
      setPlannedHoursInput(savedPlannedHrs > 0 ? String(savedPlannedHrs) : '');
      setPlannedMinutes(savedPlannedMins > 0 ? savedPlannedMins : 0);
      setHoursSplitReady(
        savedPlannedMins > 0 ||
          hydrated.some((r) => Boolean(r.taskId || r.partName || r.startTime || r.endTime))
      );
      setOverallRemarks(activeDoc.overallRemarks || '');
      setManagerReviewNotes(activeDoc.managerNotes || '');
    } else {
      setEntries([createEmptyEntry(1)]);
      setPlannedHoursInput('');
      setPlannedMinutes(0);
      setHoursSplitReady(false);
      setOverallRemarks('');
      setManagerReviewNotes('');
    }
    setFormError('');
    setEditRequestOpen(false);
    setEditRequestReason('');

    const serverUpdatedMs = activeDoc?.updatedAt ? new Date(activeDoc.updatedAt).getTime() : 0;
    const isEditableDoc =
      !activeDoc ||
      activeDoc.editUnlocked ||
      ['Draft', 'Returned'].includes(activeDoc.status);
    const dirDraftKey = buildDraftKey(
      'dir',
      `${currentUserEmail || 'user'}_${activeDoc?.reportDate || reportDate}`
    );
    const localDraft = isEditableDoc ? readDraft(dirDraftKey) : null;
    if (localDraft?.data && (!serverUpdatedMs || localDraft.savedAt >= serverUpdatedMs)) {
      const d = localDraft.data;
      if (Array.isArray(d.entries) && d.entries.length > 0) setEntries(d.entries);
      if (d.plannedHoursInput !== undefined) setPlannedHoursInput(d.plannedHoursInput);
      if (d.plannedMinutes !== undefined) setPlannedMinutes(d.plannedMinutes);
      if (d.hoursSplitReady !== undefined) setHoursSplitReady(d.hoursSplitReady);
      if (d.overallRemarks !== undefined) setOverallRemarks(d.overallRemarks);
    }
  }, [activeDoc?._id, activeDoc?.updatedAt, reportDate, currentUserEmail]);

  const effectiveDate = activeDoc ? activeDoc.reportDate : reportDate;
  const effectiveStaffEmail = activeDoc ? activeDoc.staffEmail : currentUserEmail;

  const loadEligibleTasks = useCallback(async () => {
    if (!effectiveDate) return;
    setEligibleLoading(true);
    try {
      const res = await qmsApi.listDirEligibleTasks({
        date: effectiveDate,
        ...(isApprover && effectiveStaffEmail ? { staffEmail: effectiveStaffEmail } : {}),
      });
      setEligibleTasks(Array.isArray(res?.data) ? res.data : []);
    } catch {
      setEligibleTasks([]);
    } finally {
      setEligibleLoading(false);
    }
  }, [effectiveDate, effectiveStaffEmail, isApprover]);

  useEffect(() => {
    if (activeView === 'entry') {
      loadEligibleTasks();
    }
  }, [activeView, loadEligibleTasks]);

  const loadConsolidated = useCallback(async () => {
    if (!isApprover) return;
    setConsolidatedLoading(true);
    try {
      const res = await qmsApi.getConsolidatedDirs({
        fromDate,
        toDate,
        staffEmail: filterStaffEmail,
        status: filterStatus,
      });
      setConsolidatedData(res);
    } catch (err) {
      reportAlert(setFormError, err.message, 'Consolidated Report');
    } finally {
      setConsolidatedLoading(false);
    }
  }, [isApprover, fromDate, toDate, filterStaffEmail, filterStatus]);

  useEffect(() => {
    if (isApprover && activeView === 'consolidated') {
      loadConsolidated();
    }
  }, [isApprover, activeView, loadConsolidated, visibleDirs.length]);

  const isOwner = !activeDoc || String(activeDoc.staffEmail || '').toLowerCase() === currentUserEmail;
  const isDocLockedByStatus =
    Boolean(activeDoc) &&
    ['Pending Approval', 'Approved'].includes(activeDoc.status) &&
    !activeDoc.editUnlocked;
  const canEditForm = Boolean(isApprover ? !activeDoc || isOwner || activeDoc.editUnlocked || activeDoc.status === 'Draft' || activeDoc.status === 'Returned' : !isDocLockedByStatus && isOwner);
  const canEditLinkedValues = Boolean(isApprover || activeDoc?.allowLinkedFieldEdit);

  useEffect(() => {
    if (!canEditForm) return;
    const key = buildDraftKey(
      'dir',
      `${currentUserEmail || 'user'}_${effectiveDate || reportDate}`
    );
    const timer = window.setTimeout(() => {
      writeDraft(key, {
        entries,
        plannedHoursInput,
        plannedMinutes,
        hoursSplitReady,
        overallRemarks,
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [
    canEditForm,
    currentUserEmail,
    effectiveDate,
    reportDate,
    entries,
    plannedHoursInput,
    plannedMinutes,
    hoursSplitReady,
    overallRemarks,
  ]);

  const liveTotals = useMemo(() => {
    let manualHours = 0;
    let actualMins = 0;
    let inspected = 0;
    let passed = 0;
    let failed = 0;
    for (const row of entries) {
      const d = calcActualDuration(row.startTime, row.endTime);
      manualHours += Number(row.manualWorkedHours || 0) || 0;
      actualMins += d.actualMinutes;
      inspected += Number(row.qtyInspected || 0) || 0;
      passed += Number(row.qtyPassed || 0) || 0;
      failed += Number(row.qtyFailed || 0) || 0;
    }
    const plannedHours =
      plannedMinutes > 0 ? Math.round((plannedMinutes / 60) * 100) / 100 : 0;
    const shortageMinutes =
      plannedMinutes > 0 ? Math.max(0, plannedMinutes - actualMins) : 0;
    const shortageHours = Math.round((shortageMinutes / 60) * 100) / 100;
    return {
      plannedHours,
      plannedMinutes,
      shortageMinutes,
      shortageHours,
      totalManualWorkedHours: Math.round(manualHours * 100) / 100,
      totalActualMinutes: actualMins,
      totalActualWorkedHours: Math.round((actualMins / 60) * 100) / 100,
      totalQtyInspected: inspected,
      totalQtyPassed: passed,
      totalQtyFailed: failed,
    };
  }, [entries, plannedMinutes]);

  const taskOptions = useMemo(
    () => [
      { value: '', label: 'Manual Entry (Custom Row)' },
      ...eligibleTasks.map((t) => ({
        value: t.taskId,
        label: `${t.refNumber} · ${t.partName}`,
        sublabel: `${t.entryType === 'iir_partial' ? 'Partial (Pending)' : 'Completed'} · ${
          t.qcCategory
        } · Insp: ${t.qtyInspected}`,
      })),
    ],
    [eligibleTasks]
  );

  function handleSelectTaskForRow(rowIdx, nextTaskId) {
    setFormError('');
    if (!nextTaskId) {
      setEntries((prev) =>
        prev.map((r, i) =>
          i === rowIdx
            ? {
                ...r,
                entryType: 'manual',
                taskId: '',
                taskCode: '',
                refNumber: '',
                linkedLocked: false,
              }
            : r
        )
      );
      return;
    }
    const matched = eligibleTasks.find((t) => t.taskId === nextTaskId);
    if (!matched) return;
    setEntries((prev) =>
      prev.map((r, i) =>
        i === rowIdx
          ? {
              ...r,
              entryType: matched.entryType,
              taskId: matched.taskId,
              taskCode: matched.taskCode,
              refNumber: matched.refNumber,
              qcCategory: matched.qcCategory,
              partName: matched.partName,
              qtyInspected: String(matched.qtyInspected ?? 0),
              qtyPassed: String(matched.qtyPassed ?? 0),
              qtyFailed: String(matched.qtyFailed ?? 0),
              remarks: matched.remarks || '',
              linkedLocked: !isOwner && !canEditLinkedValues,
            }
          : r
      )
    );
  }

  function updateEntryField(rowIdx, field, value) {
    setFormError('');
    setEntries((prev) =>
      prev.map((row, idx) => {
        if (idx !== rowIdx) return row;
        const next = { ...row, [field]: value };
        if (field === 'startTime' || field === 'endTime') {
          const calc = calcActualDuration(next.startTime, next.endTime);
          next.actualMinutes = calc.actualMinutes;
          next.actualWorkedHours = calc.actualWorkedHours;
          if (calc.actualMinutes > 0 && (!row.manualWorkedHours || Number(row.manualWorkedHours) === Number(row.actualWorkedHours))) {
            next.manualWorkedHours = String(calc.actualWorkedHours);
          }
        }
        return next;
      })
    );
  }

  function handleAddWorkedHours() {
    if (!canEditForm) return;
    setFormError('');
    const hrs = Number(plannedHoursInput);
    if (!String(plannedHoursInput || '').trim() || !Number.isFinite(hrs) || hrs <= 0) {
      reportAlert(
        setFormError,
        'Enter how many hours you worked today (> 0) before clicking Add.',
        'Worked Hours Required'
      );
      return;
    }
    const mins = Math.round(hrs * 60);
    setPlannedMinutes(mins);
    setHoursSplitReady(true);

    if (eligibleTasks.length > 0) {
      setEntries((prev) => {
        const existingTaskIds = new Set(prev.map((r) => r.taskId).filter(Boolean));
        const hasOnlyBlankRow =
          prev.length === 1 &&
          !prev[0].taskId &&
          !String(prev[0].partName || '').trim() &&
          !String(prev[0].startTime || '').trim() &&
          !String(prev[0].endTime || '').trim();
        const toAdd = eligibleTasks
          .filter((t) => !existingTaskIds.has(t.taskId))
          .map((matched, i) => ({
            ...createEmptyEntry(i + 1),
            entryType: matched.entryType,
            taskId: matched.taskId,
            taskCode: matched.taskCode,
            refNumber: matched.refNumber,
            qcCategory: matched.qcCategory,
            partName: matched.partName,
            qtyInspected: String(matched.qtyInspected ?? 0),
            qtyPassed: String(matched.qtyPassed ?? 0),
            qtyFailed: String(matched.qtyFailed ?? 0),
            remarks: matched.remarks || '',
            linkedLocked: !isOwner && !canEditLinkedValues,
          }));
        if (toAdd.length === 0) return prev;
        const base = hasOnlyBlankRow ? [] : prev;
        return [...base, ...toAdd].map((row, idx) => ({ ...row, slNo: idx + 1 }));
      });
    }
  }

  function addEntryRow() {
    if (!canEditForm) return;
    setHoursSplitReady(true);
    setEntries((prev) => [...prev, createEmptyEntry(prev.length + 1)]);
  }

  function removeEntryRow(rowIdx) {
    if (!canEditForm) return;
    const removedRow = entries[rowIdx];
    const hasContent =
      removedRow &&
      (removedRow.taskId ||
        String(removedRow.partName || '').trim() ||
        String(removedRow.startTime || '').trim() ||
        String(removedRow.endTime || '').trim());
    if (hasContent) {
      setUndoEntryState({ row: removedRow, index: rowIdx, key: Date.now() });
    }
    setEntries((prev) => {
      const next = prev.filter((_, i) => i !== rowIdx);
      return next.length > 0
        ? next.map((r, i) => ({ ...r, slNo: i + 1 }))
        : [createEmptyEntry(1)];
    });
  }

  async function handleUndoRemoveEntry() {
    if (!undoEntryState) return;
    const confirmed = await confirmAction({
      title: 'Confirm Undo',
      message: `Restore the removed work log row (${undoEntryState.row?.partName || undoEntryState.row?.taskCode || 'Entry'})?`,
      confirmLabel: 'Undo & Restore',
      tone: 'primary',
    });
    if (!confirmed) return;
    const { row, index } = undoEntryState;
    setEntries((prev) => {
      const hasOnlyBlank =
        prev.length === 1 &&
        !prev[0].taskId &&
        !String(prev[0].partName || '').trim() &&
        !String(prev[0].startTime || '').trim();
      const base = hasOnlyBlank ? [] : [...prev];
      base.splice(Math.min(index, base.length), 0, row);
      return base.map((r, i) => ({ ...r, slNo: i + 1 }));
    });
    setUndoEntryState(null);
  }

  async function handleSaveOrSubmit(action) {
    if (!onSaveDir || busyAction) return;
    setFormError('');

    for (let idx = 0; idx < entries.length; idx += 1) {
      const r = entries[idx];
      const calc = calcActualDuration(r.startTime, r.endTime);
      if (calc.invalid) {
        reportAlert(
          setFormError,
          `Row #${idx + 1}: End Time (${r.endTime}) must be later than Start Time (${r.startTime}).`,
          'Daily Work Log'
        );
        return;
      }
      if (action === 'submit') {
        if (!String(r.qcCategory || '').trim()) {
          reportAlert(setFormError, `Row #${idx + 1}: Select or enter QC Category.`, 'Daily Work Log');
          return;
        }
        if (!String(r.partName || '').trim()) {
          reportAlert(
            setFormError,
            `Row #${idx + 1}: Enter Part Name / Product.`,
            'Daily Work Log'
          );
          return;
        }
        if (!String(r.startTime || '').trim() || !String(r.endTime || '').trim()) {
          reportAlert(
            setFormError,
            `Row #${idx + 1}: Enter both Start Time and End Time.`,
            'Daily Work Log'
          );
          return;
        }
        const manualNum = Number(r.manualWorkedHours);
        if (r.manualWorkedHours === '' || !Number.isFinite(manualNum) || manualNum <= 0) {
          reportAlert(
            setFormError,
            `Row #${idx + 1}: Enter Worked Hrs (> 0).`,
            'Daily Work Log'
          );
          return;
        }
      }
    }

    const payloadEntries = entries.map((r, idx) => {
      const calc = calcActualDuration(r.startTime, r.endTime);
      return {
        slNo: idx + 1,
        entryType: r.taskId ? r.entryType : 'manual',
        taskId: r.taskId || '',
        taskCode: r.taskCode || '',
        refNumber: r.refNumber || '',
        qcCategory: String(r.qcCategory || '').trim(),
        partName: String(r.partName || '').trim(),
        startTime: String(r.startTime || '').trim(),
        endTime: String(r.endTime || '').trim(),
        manualWorkedHours: r.manualWorkedHours === '' ? 0 : Number(r.manualWorkedHours),
        qtyInspected: Number(r.qtyInspected || 0),
        qtyPassed: Number(r.qtyPassed || 0),
        qtyFailed: Number(r.qtyFailed || 0),
        remarks: String(r.remarks || '').trim(),
        actualMinutes: calc.actualMinutes,
        actualWorkedHours: calc.actualWorkedHours,
      };
    });

    if (action === 'submit') {
      const confirmed = await confirmAction({
        title: 'Submit Daily Work Log',
        message: `Complete and submit this Daily QC Work Log (${effectiveDate}) for QC Manager approval?`,
        confirmLabel: 'Submit for Approval',
        tone: 'primary',
      });
      if (!confirmed) return;
    }

    setBusyAction(action);
    try {
      const saved = await onSaveDir(activeDoc?._id || null, {
        action,
        reportDate: effectiveDate,
        plannedWorkedHours: liveTotals.plannedHours,
        entries: payloadEntries,
        overallRemarks: overallRemarks.trim(),
      });
      if (saved?.data?._id) {
        setSelectedDirId(saved.data._id);
      }
      clearDraft(
        buildDraftKey('dir', `${currentUserEmail || 'user'}_${effectiveDate || reportDate}`)
      );
    } catch (err) {
      reportAlert(setFormError, err.message, 'Daily Work Log');
    } finally {
      setBusyAction('');
    }
  }

  async function handleSendEditRequest(e) {
    e.preventDefault();
    if (!activeDoc || !onRequestEdit || busyAction) return;
    if (!editRequestReason.trim()) {
      reportAlert(setFormError, 'Enter a reason explaining the edit request.', 'Edit Request');
      return;
    }
    setFormError('');
    setBusyAction('request_edit');
    try {
      await onRequestEdit(activeDoc._id, {
        reason: editRequestReason.trim(),
        scope: editRequestScope,
      });
      setEditRequestOpen(false);
      setEditRequestReason('');
    } catch (err) {
      reportAlert(setFormError, err.message, 'Edit Request');
    } finally {
      setBusyAction('');
    }
  }

  async function handleManagerReview(action) {
    if (!activeDoc || !onReviewDir || busyAction) return;
    setFormError('');
    if (action === 'submit') {
      const confirmed = await confirmAction({
        title: 'Submit Daily Work Log',
        message: `Complete and submit this Daily QC Work Log (${effectiveDate}) for QC Manager approval?`,
        confirmLabel: 'Submit for Approval',
        tone: 'primary',
      });
      if (!confirmed) return;
    }

    setBusyAction(action);
    try {
      await onReviewDir(activeDoc._id, {
        action,
        managerNotes: managerReviewNotes.trim(),
        allowLinkedFieldEdit:
          action === 'grant_edit' &&
          (activeDoc.editRequest?.scope === 'linked_fields' ||
            activeDoc.editRequest?.scope === 'both'),
      });
    } catch (err) {
      reportAlert(setFormError, err.message, 'DIR Review');
    } finally {
      setBusyAction('');
    }
  }

  const pendingApprovalsCount = dirs.filter(
    (d) => d.status === 'Pending Approval' || d.editRequest?.status === 'Pending'
  ).length;

  const hasLinkedRow = entries.some((r) => Boolean(r.taskId));

  return (
    <section className="panel" aria-label="Daily Inspection Report (DIR)">
      <div className="panel-header dir-header-bar">
        <div className="dir-header-title-col">
          <div className="iir-band-title">
            <h2>Daily Inspection Report (DIR) — QC Work Log</h2>
            <span className="iir-count-tag">{visibleDirs.length}</span>
            {isApprover && pendingApprovalsCount > 0 && (
              <span className="iir-balance-pill is-warn">
                {pendingApprovalsCount} pending review / edit req
              </span>
            )}
          </div>
          <p className="panel-subtitle">
            {isApprover
              ? 'Manual daily work log with same-date Completed/Partial IIR·FIR·VIR task selection, auto-calculated Start–End duration, approval workflow, and consolidated staff reporting.'
              : 'Your personal daily work log with same-date Completed/Partial IIR·FIR·VIR task selection, auto-calculated Start–End duration, and approval workflow.'}
          </p>
        </div>

        <div className="dir-header-controls">
          {loading && <SyncStatusBadge label="Syncing DIRs..." />}
          {isAdmin && onForceDeleteDirs && dirs.length > 0 && (
            <button
              type="button"
              className={`btn tm-btn-icon ${bulkDeleteMode ? 'btn-danger-solid' : 'btn-ghost'}`}
              disabled={loading || Boolean(busyAction)}
              title="Administration only: select one or more DIRs (any status) to force delete"
              onClick={() => {
                setActiveView('entry');
                setBulkDeleteMode((prev) => {
                  const next = !prev;
                  if (!next) setSelectedDirIdsForDelete([]);
                  return next;
                });
              }}
            >
              <Trash2 size={14} strokeWidth={1.85} aria-hidden="true" />
              <span>{bulkDeleteMode ? 'Close Selection' : 'Force Delete'}</span>
            </button>
          )}
          <div className="dir-view-tabs" role="tablist" aria-label="DIR Views">
            <button
              type="button"
              role="tab"
              aria-selected={activeView === 'entry'}
              className={`ncr-filter-tab ${activeView === 'entry' ? 'is-active' : ''}`}
              onClick={() => setActiveView('entry')}
            >
              Daily QC Work Log
            </button>
            {isApprover && (
              <button
                type="button"
                role="tab"
                aria-selected={activeView === 'consolidated'}
                className={`ncr-filter-tab ${activeView === 'consolidated' ? 'is-active' : ''}`}
                onClick={() => setActiveView('consolidated')}
              >
                <Users size={13} strokeWidth={1.85} aria-hidden="true" />
                <span>Consolidated All-Staff Report</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {activeView === 'entry' && (
        <div className="dir-workspace">
          {/* Date Selector & Saved Logs Strip */}
          <div className="dir-selector-bar">
            <div className="dir-selector-top">
              <div className="dir-date-control">
                <label htmlFor="dir-report-date">Report Date</label>
                <input
                  id="dir-report-date"
                  type="date"
                  value={effectiveDate}
                  onChange={(e) => {
                    setSelectedDirId('');
                    setReportDate(e.target.value || getTodayDateKey());
                  }}
                />
              </div>

              <div className="dir-selector-summary">
                <span>
                  <strong>{visibleDirs.length}</strong> saved report{visibleDirs.length === 1 ? '' : 's'}
                </span>
                {!ownDirForSelectedDate && (
                  <button
                    type="button"
                    className={`dir-new-log-btn ${!selectedDirId ? 'is-active' : ''}`}
                    onClick={() => setSelectedDirId('')}
                  >
                    <Plus size={13} strokeWidth={2} aria-hidden="true" />
                    <span>New Log ({reportDate})</span>
                  </button>
                )}
              </div>
            </div>

            {isAdmin && bulkDeleteMode && dirs.length > 0 && (() => {
              const allIds = dirs.map((d) => d._id);
              const selectedSet = new Set(selectedDirIdsForDelete);
              const allSelected = allIds.length > 0 && allIds.every((id) => selectedSet.has(id));
              return (
                <div className="kb-bulk-bar" role="region" aria-label="Admin Force Delete DIRs" style={{ marginBottom: 0 }}>
                  <div className="kb-bulk-left">
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => {
                        if (allSelected) {
                          setSelectedDirIdsForDelete([]);
                        } else {
                          setSelectedDirIdsForDelete(allIds);
                        }
                      }}
                    >
                      {allSelected ? 'Deselect All' : `Select All (${dirs.length})`}
                    </button>
                    <span className="kb-bulk-count">
                      <strong>{selectedDirIdsForDelete.length}</strong> selected · removes DIRs
                      regardless of Draft / Pending / Approved status
                    </span>
                  </div>
                  <div className="kb-bulk-actions">
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => {
                        setSelectedDirIdsForDelete([]);
                        setBulkDeleteMode(false);
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger-solid tm-btn-icon"
                      disabled={selectedDirIdsForDelete.length === 0 || Boolean(busyAction)}
                      onClick={() =>
                        onForceDeleteDirs(selectedDirIdsForDelete, () => {
                          if (selectedDirId && selectedDirIdsForDelete.includes(selectedDirId)) {
                            setSelectedDirId('');
                          }
                          setSelectedDirIdsForDelete([]);
                          setBulkDeleteMode(false);
                        })
                      }
                    >
                      <Trash2 size={14} strokeWidth={1.9} aria-hidden="true" />
                      <span>Force Delete ({selectedDirIdsForDelete.length})</span>
                    </button>
                  </div>
                </div>
              );
            })()}

            {visibleDirs.length > 0 && (
              <div className="dir-chips-grid" aria-label="Saved Daily Inspection Reports">
                {visibleDirs.map((d) => {
                  const isSelected = activeDoc?._id === d._id;
                  const isCheckedForDelete =
                    isAdmin && bulkDeleteMode && selectedDirIdsForDelete.includes(d._id);
                  const hasPendingEdit = d.editRequest?.status === 'Pending';
                  const toggleCheck = () => {
                    setSelectedDirIdsForDelete((prev) =>
                      prev.includes(d._id) ? prev.filter((id) => id !== d._id) : [...prev, d._id]
                    );
                  };
                  return (
                    <button
                      key={d._id}
                      type="button"
                      className={`dir-chip-btn ${isSelected ? 'is-active' : ''} ${
                        isCheckedForDelete ? 'is-selected-delete' : ''
                      }`}
                      onClick={() => {
                        if (isAdmin && bulkDeleteMode) {
                          toggleCheck();
                          return;
                        }
                        setSelectedDirId(d._id);
                        setReportDate(d.reportDate);
                      }}
                    >
                      <div className="dir-chip-top">
                        <span className="dir-chip-code-wrap">
                          {isAdmin && bulkDeleteMode && (
                            <input
                              type="checkbox"
                              className="kb-select-checkbox"
                              aria-label={`Select ${d.dirNumber} for force delete`}
                              checked={isCheckedForDelete}
                              onChange={toggleCheck}
                              onClick={(e) => e.stopPropagation()}
                            />
                          )}
                          <strong className="dir-chip-code">{d.dirNumber}</strong>
                        </span>
                        <span
                          className={`kb-status-pill ${
                            d.status === 'Approved'
                              ? 'kb-count-complete'
                              : d.status === 'Pending Approval' || hasPendingEdit
                                ? 'kb-count-review'
                                : 'kb-count-todo'
                          }`}
                        >
                          {hasPendingEdit ? 'Edit Req' : d.status}
                        </span>
                      </div>
                      <div className="dir-chip-sub">
                        <span className="dir-chip-date">{d.reportDate}</span>
                        <span aria-hidden="true">·</span>
                        <span className="dir-chip-staff" title={d.staffName}>
                          {d.staffName}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Excel-Template Daily QC Work Log Sheet */}
          <div className="iir-sheet" style={{ marginTop: 14 }}>
            <div className="dir-sheet-banner">
              <div>
                <div className="dir-banner-kicker">DAILY QC WORK LOG</div>
                <div className="dir-banner-meta">
                  <span>
                    <strong>Company:</strong> Sectorqube Technolabs Pvt. Ltd.
                  </span>
                  <span>
                    <strong>Department:</strong> Quality Control (QC)
                  </span>
                  <span>
                    <strong>QC Staff:</strong> {activeDoc?.staffName || currentUser?.name} (
                    {activeDoc?.staffRole || currentUser?.role})
                  </span>
                  <span>
                    <strong>Date:</strong> {effectiveDate}
                  </span>
                </div>
              </div>

              <div className="dir-banner-right">
                {activeDoc && <span className="kb-code-pill">{activeDoc.dirNumber}</span>}
                <span
                  className={`kb-status-pill ${
                    activeDoc?.status === 'Approved'
                      ? 'kb-count-complete'
                      : activeDoc?.status === 'Pending Approval'
                        ? 'kb-count-review'
                        : 'kb-count-progress'
                  }`}
                >
                  {activeDoc?.status || 'Draft (New)'}
                </span>
                {activeDoc && (
                  <button
                    type="button"
                    className="btn btn-ghost tm-btn-icon"
                    style={{ height: '34px' }}
                    onClick={() => downloadDirPdfReport(activeDoc)}
                  >
                    <FileDown size={14} strokeWidth={1.85} aria-hidden="true" />
                    <span>Download PDF</span>
                  </button>
                )}
              </div>
            </div>

            <div className="iir-band">
              {/* Lock / Approval / Edit Request Status Notices */}
              {isDocLockedByStatus && (
                <div className="iir-lock-banner" role="status" style={{ marginBottom: 12 }}>
                  <Lock size={15} strokeWidth={1.85} aria-hidden="true" />
                  <span>
                    <strong>{activeDoc.status}:</strong> Completed/submitted DIRs are locked and
                    cannot be edited without QC Manager / Admin permission.
                  </span>
                </div>
              )}

              {activeDoc?.editUnlocked && (
                <div className="notice-info" role="status" style={{ marginBottom: 12 }}>
                  <span>
                    <Unlock size={14} style={{ marginRight: 6, verticalAlign: 'middle' }} />
                    <strong>Edit Permission Granted:</strong> You may correct this DIR
                    {activeDoc.allowLinkedFieldEdit ? ' (including linked IIR/FIR/VIR fields)' : ''}{' '}
                    and re-submit for approval.
                  </span>
                </div>
              )}

              {activeDoc?.editRequest?.status === 'Pending' && (
                <div className="notice-info" role="status" style={{ marginBottom: 12 }}>
                  <span>
                    <ShieldAlert size={14} style={{ marginRight: 6, verticalAlign: 'middle' }} />
                    <strong>Edit Request Pending</strong> by{' '}
                    {activeDoc.editRequest.requestedByName}: “{activeDoc.editRequest.reason}”
                  </span>
                </div>
              )}

              {formError && (
                <div className="auth-error" role="alert" style={{ marginBottom: 12 }}>
                  {formError}
                </div>
              )}

              {/* Worked Hours Entry & Auto-Converted Minutes / Shortage Hub */}
              <div className="dir-hours-hub" aria-label="Worked Hours and Time Split Calculator">
                <div className="dir-hours-input-row">
                  <div className="dir-hours-field">
                    <label htmlFor="dir-planned-hours-input">
                      Hours Worked Today <span className="dir-req">*</span>
                    </label>
                    <div className="dir-hours-controls">
                      <input
                        id="dir-planned-hours-input"
                        type="number"
                        step="0.25"
                        min="0.25"
                        max="24"
                        autoComplete="off"
                        disabled={!canEditForm}
                        placeholder="e.g. 8"
                        value={plannedHoursInput}
                        onChange={(e) => setPlannedHoursInput(e.target.value)}
                      />
                      {canEditForm && (
                        <button
                          id="dir-add-hours-btn"
                          type="button"
                          className="btn btn-primary tm-btn-icon"
                          onClick={handleAddWorkedHours}
                        >
                          <Plus size={14} strokeWidth={2} aria-hidden="true" />
                          <span>Add</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="dir-hours-metrics">
                    <div className="dir-metric-pill">
                      <span>Worked Duration</span>
                      <strong>
                        {plannedMinutes > 0 ? `${plannedMinutes} min` : 'Enter hrs & click Add'}
                      </strong>
                    </div>
                    <div className="dir-metric-pill">
                      <span>Actual Split Logged</span>
                      <strong>
                        {liveTotals.totalActualWorkedHours.toFixed(2)}h ({liveTotals.totalActualMinutes}m)
                      </strong>
                    </div>
                    <div
                      className={`dir-metric-pill ${
                        plannedMinutes > 0
                          ? liveTotals.shortageMinutes > 0
                            ? 'is-shortage'
                            : 'is-complete'
                          : ''
                      }`}
                    >
                      <span>Shortage Hours</span>
                      <strong>
                        {plannedMinutes > 0
                          ? liveTotals.shortageMinutes > 0
                            ? `${liveTotals.shortageHours.toFixed(2)}h (${liveTotals.shortageMinutes}m)`
                            : '0.00h (Target Met)'
                          : '—'}
                      </strong>
                    </div>
                  </div>
                </div>

                <div className="dir-table-toolbar">
                  <div className="dir-eligible-info">
                    <strong>Completed &amp; Ongoing Tasks ({effectiveDate}):</strong>{' '}
                    {eligibleLoading ? (
                      <span>Checking IIR/FIR/VIR tasks worked on {effectiveDate}...</span>
                    ) : eligibleTasks.length > 0 ? (
                      <span>
                        {eligibleTasks.length} completed/ongoing IIR·FIR·VIR task
                        {eligibleTasks.length === 1 ? '' : 's'} ready for Start/End time split &amp;
                        auto-filled Ref No / Qty (editable by owner only).
                      </span>
                    ) : (
                      <span>
                        No completed or ongoing IIR/FIR/VIR tasks on {effectiveDate} — enter split rows
                        manually.
                      </span>
                    )}
                  </div>

                  {canEditForm && (
                    <div className="iir-banner-actions">
                      <button
                        type="button"
                        className="btn btn-ghost tm-btn-icon"
                        onClick={addEntryRow}
                      >
                        <Plus size={14} strokeWidth={2} aria-hidden="true" />
                        <span>Add Split Row</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Animated Undo Bar for Removed DIR Row */}
              {undoEntryState && canEditForm && (
                <div key={undoEntryState.key} className="qms-undo-banner" role="status">
                  <span>
                    Removed work log entry{' '}
                    <strong>{undoEntryState.row.partName || `#${undoEntryState.index + 1}`}</strong>.
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ padding: '4px 10px', fontSize: 12 }}
                      onClick={handleUndoRemoveEntry}
                    >
                      Undo
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      style={{ padding: '4px 8px', fontSize: 12, color: '#cbd5e1' }}
                      onClick={() => setUndoEntryState(null)}
                    >
                      Dismiss
                    </button>
                  </div>
                  <span
                    className="qms-undo-progress"
                    aria-hidden="true"
                    onAnimationEnd={() => setUndoEntryState(null)}
                  />
                </div>
              )}

              {/* Structured Work Log Rows (Unlocked once Add is clicked or entries exist) */}
              {!hoursSplitReady && canEditForm ? (
                <div className="empty-state" style={{ padding: '22px 16px' }}>
                  <span>
                    Enter <strong>Hours Worked Today</strong> above and click <strong>Add</strong> to
                    convert hours to minutes and open completed / ongoing task split rows.
                  </span>
                </div>
              ) : (
              <div className="dir-entries-list" aria-label="Daily QC Work Log Entries">
                {entries.map((row, idx) => {
                  const calc = calcActualDuration(row.startTime, row.endTime);
                  const isRowLinkedLocked = Boolean(row.taskId) && !isOwner && !canEditLinkedValues;
                  const disableDataFields = !canEditForm || isRowLinkedLocked;
                  return (
                    <div
                      key={idx}
                      className={`dir-entry-card ${row.taskId ? 'is-linked' : ''}`}
                    >
                      <div className="dir-entry-primary">
                        <div className="dir-entry-sl">
                          <span className="dir-sl-badge">#{idx + 1}</span>
                          {row.refNumber && (
                            <span className="dir-ref-badge" title="IIR / FIR / VIR Reference No">
                              {row.refNumber}
                            </span>
                          )}
                          {row.taskId && (
                            <span
                              className={`dir-entry-kind ${
                                row.entryType === 'iir_partial' ? 'is-partial' : 'is-linked'
                              }`}
                            >
                              {row.entryType === 'iir_partial' ? 'Ongoing' : 'Completed'}
                            </span>
                          )}
                        </div>

                        <div className="dir-field">
                          <label htmlFor={`dir-task-${idx}`}>
                            Task / Entry Source ({effectiveDate})
                          </label>
                          <CustomSelect
                            id={`dir-task-${idx}`}
                            ariaLabel={`Source task for row ${idx + 1}`}
                            disabled={!canEditForm}
                            value={row.taskId || ''}
                            placeholder="Manual or pick today's task"
                            options={taskOptions}
                            onChange={(val) => handleSelectTaskForRow(idx, val)}
                          />
                        </div>

                        <div className="dir-field">
                          <label htmlFor={`dir-cat-${idx}`}>
                            QC Category <span className="dir-req">*</span>
                          </label>
                          <div className="dir-locked-cell-wrap">
                            <CustomSelect
                              id={`dir-cat-${idx}`}
                              ariaLabel={`QC Category row ${idx + 1}`}
                              disabled={disableDataFields}
                              value={row.qcCategory || ''}
                              placeholder="Select or type category"
                              options={QC_CATEGORY_OPTIONS}
                              allowCustom
                              inlineSearch
                              onChange={(val) => updateEntryField(idx, 'qcCategory', val)}
                            />
                            {isRowLinkedLocked && (
                              <span
                                className="dir-lock-icon"
                                title="Auto-filled from IIR/FIR/VIR — requires Manager permission to edit"
                              >
                                <Lock size={12} aria-hidden="true" />
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="dir-field">
                          <label htmlFor={`dir-part-${idx}`}>
                            Part Name / Product <span className="dir-req">*</span>
                          </label>
                          <input
                            id={`dir-part-${idx}`}
                            type="text"
                            autoComplete="off"
                            disabled={disableDataFields}
                            placeholder="Part / Product"
                            value={row.partName}
                            onChange={(e) => updateEntryField(idx, 'partName', e.target.value)}
                          />
                        </div>

                        {canEditForm && (
                          <div className="dir-entry-remove-wrap">
                            <button
                              type="button"
                              className="iir-row-remove"
                              aria-label={`Remove row ${idx + 1}`}
                              title={`Remove row ${idx + 1}`}
                              onClick={() => removeEntryRow(idx)}
                            >
                              <Trash2 size={14} strokeWidth={1.75} />
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="dir-entry-secondary">
                        <div className="dir-field">
                          <label htmlFor={`dir-start-${idx}-hour`}>
                            Start Time <span className="dir-req">*</span>
                          </label>
                          <TimePicker12h
                            id={`dir-start-${idx}`}
                            label={`Row ${idx + 1} Start Time`}
                            disabled={!canEditForm}
                            value={row.startTime}
                            onChange={(val) => updateEntryField(idx, 'startTime', val)}
                          />
                        </div>

                        <div className="dir-field">
                          <label htmlFor={`dir-end-${idx}-hour`}>
                            End Time <span className="dir-req">*</span>
                          </label>
                          <TimePicker12h
                            id={`dir-end-${idx}`}
                            label={`Row ${idx + 1} End Time`}
                            disabled={!canEditForm}
                            value={row.endTime}
                            onChange={(val) => updateEntryField(idx, 'endTime', val)}
                          />
                        </div>

                        <div className="dir-field">
                          <span className="dir-field-label">Actual Hrs (Auto)</span>
                          <div className="dir-auto-pill">
                            {calc.invalid ? (
                              <span className="dir-time-err">End &le; Start</span>
                            ) : calc.actualMinutes > 0 ? (
                              <span>
                                <strong>{calc.actualWorkedHours.toFixed(2)}h</strong> (
                                {calc.actualMinutes}m)
                              </span>
                            ) : (
                              <span className="dir-auto-empty">—</span>
                            )}
                          </div>
                        </div>

                        <div className="dir-field">
                          <label htmlFor={`dir-manual-hrs-${idx}`}>
                            Worked Hrs <span className="dir-req">*</span>
                          </label>
                          <input
                            id={`dir-manual-hrs-${idx}`}
                            type="number"
                            step="0.05"
                            min="0"
                            autoComplete="off"
                            disabled={!canEditForm}
                            placeholder="e.g. 1.5"
                            value={row.manualWorkedHours}
                            onChange={(e) =>
                              updateEntryField(idx, 'manualWorkedHours', e.target.value)
                            }
                          />
                        </div>

                        <div className="dir-field">
                          <label htmlFor={`dir-insp-${idx}`}>Qty Insp.</label>
                          <input
                            id={`dir-insp-${idx}`}
                            type="number"
                            min="0"
                            autoComplete="off"
                            disabled={disableDataFields}
                            value={row.qtyInspected}
                            onChange={(e) => updateEntryField(idx, 'qtyInspected', e.target.value)}
                          />
                        </div>

                        <div className="dir-field">
                          <label htmlFor={`dir-pass-${idx}`}>Qty Pass</label>
                          <input
                            id={`dir-pass-${idx}`}
                            type="number"
                            min="0"
                            autoComplete="off"
                            disabled={disableDataFields}
                            value={row.qtyPassed}
                            onChange={(e) => updateEntryField(idx, 'qtyPassed', e.target.value)}
                          />
                        </div>

                        <div className="dir-field">
                          <label htmlFor={`dir-fail-${idx}`}>Qty Fail</label>
                          <input
                            id={`dir-fail-${idx}`}
                            type="number"
                            min="0"
                            autoComplete="off"
                            disabled={disableDataFields}
                            value={row.qtyFailed}
                            onChange={(e) => updateEntryField(idx, 'qtyFailed', e.target.value)}
                          />
                        </div>

                        <div className="dir-field dir-field-remarks">
                          <label htmlFor={`dir-rem-${idx}`}>Remarks / Failure Details</label>
                          <input
                            id={`dir-rem-${idx}`}
                            type="text"
                            autoComplete="off"
                            disabled={disableDataFields}
                            placeholder="Remarks / failure details"
                            value={row.remarks}
                            onChange={(e) => updateEntryField(idx, 'remarks', e.target.value)}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              )}

              {/* Live Totals Summary Bar */}
              <div className="iir-summary-strip dir-totals-strip" aria-label="Daily Work Log Totals">
                <div className="iir-summary-card">
                  <span className="iir-summary-label">Target Duration</span>
                  <strong className="iir-summary-value">
                    {liveTotals.plannedHours.toFixed(2)}h
                    <small className="dir-summary-sub"> ({liveTotals.plannedMinutes}m)</small>
                  </strong>
                </div>
                <div className="iir-summary-card">
                  <span className="iir-summary-label">Actual Worked (Split)</span>
                  <strong className="iir-summary-value">
                    {liveTotals.totalActualWorkedHours.toFixed(2)}h
                    <small className="dir-summary-sub"> ({liveTotals.totalActualMinutes}m)</small>
                  </strong>
                </div>
                <div className={`iir-summary-card ${liveTotals.shortageMinutes > 0 ? 'is-fail' : 'is-pass'}`}>
                  <span className="iir-summary-label">Shortage Hours</span>
                  <strong className="iir-summary-value">
                    {liveTotals.shortageHours.toFixed(2)}h
                    <small className="dir-summary-sub"> ({liveTotals.shortageMinutes}m)</small>
                  </strong>
                </div>
                <div className="iir-summary-card is-pass">
                  <span className="iir-summary-label">Passed / Inspected</span>
                  <strong className="iir-summary-value">
                    {liveTotals.totalQtyPassed} / {liveTotals.totalQtyInspected}
                  </strong>
                </div>
                <div className="iir-summary-card is-fail">
                  <span className="iir-summary-label">Total Failed</span>
                  <strong className="iir-summary-value">{liveTotals.totalQtyFailed}</strong>
                </div>
              </div>

              {/* Signatures & Remarks Block */}
              <div className="dir-footer-grid">
                <div className="dir-sign-card">
                  <div>
                    <span>QC Inspector Signature:</span>
                    <strong>
                      {activeDoc?.submittedByName || activeDoc?.staffName || currentUser?.name}
                    </strong>
                  </div>
                  <div>
                    <span>QC Head Signature:</span>
                    <strong>
                      {activeDoc?.approvedByName || 'Pending QC Manager / Admin Sign-off'}
                    </strong>
                  </div>
                  <div>
                    <span>Submission Date:</span>
                    <strong>{activeDoc?.submissionDate || 'Draft (Not Submitted)'}</strong>
                  </div>
                </div>

                <div className="iir-cell-field">
                  <label htmlFor="dir-overall-remarks">Overall Remarks</label>
                  <textarea
                    id="dir-overall-remarks"
                    rows={3}
                    disabled={!canEditForm}
                    placeholder="Shift notes, escalations, calibration notes..."
                    value={overallRemarks}
                    onChange={(e) => setOverallRemarks(e.target.value)}
                  />
                </div>
              </div>

              {/* Edit Request Inline Box */}
              {editRequestOpen && activeDoc && (
                <form className="ncr-edit-details-card" noValidate onSubmit={handleSendEditRequest} style={{ marginTop: 14 }}>
                  <div className="ncr-capa-head">
                    <div className="iir-manager-review-head">
                      <ShieldAlert size={15} strokeWidth={1.9} />
                      <h3>Request Edit Permission from QC Manager</h3>
                    </div>
                  </div>
                  <div className="iir-cell-field">
                    <label htmlFor="dir-edit-reason">Mistake / Correction Reason *</label>
                    <input
                      id="dir-edit-reason"
                      type="text"
                      autoComplete="off"
                      placeholder="Explain what needs correction (e.g. wrong worked hours / linked qty mismatch)..."
                      value={editRequestReason}
                      onChange={(e) => setEditRequestReason(e.target.value)}
                      required
                    />
                  </div>
                  <div className="ncr-edit-details-actions">
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => setEditRequestOpen(false)}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="btn btn-primary tm-btn-icon"
                      disabled={busyAction === 'request_edit'}
                    >
                      <Send size={14} strokeWidth={1.85} />
                      <span>
                        {busyAction === 'request_edit' ? 'Sending...' : 'Send Edit Request'}
                      </span>
                    </button>
                  </div>
                </form>
              )}

              {/* Approver Review Box (QC Manager / Admin) */}
              {isApprover && activeDoc && (
                <div className="iir-manager-review-panel" style={{ marginTop: 14 }}>
                  <div className="iir-manager-review-head">
                    <ShieldCheck size={16} strokeWidth={1.85} />
                    <h3>QC Manager DIR Approval &amp; Edit Control</h3>
                  </div>
                  <div className="iir-remarks-block">
                    <label htmlFor="dir-manager-notes">QC Head / Manager Remarks</label>
                    <input
                      id="dir-manager-notes"
                      type="text"
                      autoComplete="off"
                      placeholder="Optional approval or edit decision notes..."
                      value={managerReviewNotes}
                      onChange={(e) => setManagerReviewNotes(e.target.value)}
                    />
                  </div>
                </div>
              )}

              {/* Footer Action Buttons */}
              <div className="dir-actions-bar">
                <div className="iir-banner-actions">
                  {activeDoc &&
                    (isAdmin || (isOwner && activeDoc.status === 'Draft')) &&
                    onDeleteDir && (
                      <button
                        type="button"
                        className={`btn tm-btn-icon ${
                          isAdmin && activeDoc.status !== 'Draft'
                            ? 'btn-danger-solid'
                            : 'btn-ghost'
                        }`}
                        disabled={Boolean(busyAction)}
                        title={
                          isAdmin && activeDoc.status !== 'Draft'
                            ? 'Administration only: permanently force delete this DIR regardless of status'
                            : 'Delete draft DIR'
                        }
                        onClick={() =>
                          onDeleteDir(activeDoc, () => {
                            setSelectedDirId('');
                          })
                        }
                      >
                        <Trash2 size={14} strokeWidth={1.85} />
                        <span>
                          {isAdmin && activeDoc.status !== 'Draft'
                            ? 'Force Delete DIR'
                            : 'Delete Draft'}
                        </span>
                      </button>
                    )}

                  {activeDoc &&
                    isOwner &&
                    isDocLockedByStatus &&
                    activeDoc.editRequest?.status !== 'Pending' &&
                    !editRequestOpen && (
                      <button
                        type="button"
                        className="btn btn-ghost tm-btn-icon"
                        onClick={() => {
                          setEditRequestScope('both');
                          setEditRequestOpen(true);
                        }}
                      >
                        <ShieldAlert size={14} strokeWidth={1.85} />
                        <span>Request Edit Permission</span>
                      </button>
                    )}
                </div>

                <div className="iir-banner-actions" style={{ width: '100%', justifyContent: 'flex-end' }}>
                  {canEditForm && (
                    <>
                      <button
                        id="dir-reset-draft-btn"
                        type="button"
                        className="btn btn-ghost tm-btn-icon"
                        style={{ marginRight: 'auto' }}
                        disabled={Boolean(busyAction)}
                        title="Clear local draft and reset work log fields to empty"
                        onClick={async () => {
                          const confirmed = await confirmAction({
                            title: 'Reset & Empty Work Log',
                            message: 'Clear all unsaved entries and reset this Daily QC Work Log to empty?',
                            confirmLabel: 'Reset / Empty',
                            tone: 'danger',
                          });
                          if (!confirmed) return;
                          clearDraft(
                            buildDraftKey(
                              'dir',
                              `${currentUserEmail || 'user'}_${effectiveDate || reportDate}`
                            )
                          );
                          setEntries([createEmptyEntry(1)]);
                          setPlannedHoursInput('');
                          setPlannedMinutes(0);
                          setHoursSplitReady(false);
                          setOverallRemarks('');
                          setFormError('');
                        }}
                      >
                        <RotateCcw size={14} strokeWidth={1.85} />
                        <span>Reset / Empty</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost tm-btn-icon"
                        disabled={Boolean(busyAction)}
                        onClick={() => handleSaveOrSubmit('draft')}
                      >
                        <Save size={14} strokeWidth={1.85} />
                        <span>{busyAction === 'draft' ? 'Saving...' : 'Save Draft'}</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary tm-btn-icon"
                        disabled={Boolean(busyAction)}
                        onClick={() => handleSaveOrSubmit('submit')}
                      >
                        <Send size={14} strokeWidth={1.85} />
                        <span>
                          {busyAction === 'submit'
                            ? 'Submitting...'
                            : 'Complete & Submit for Approval'}
                        </span>
                      </button>
                    </>
                  )}

                  {isApprover && activeDoc?.editRequest?.status === 'Pending' && (
                    <>
                      <button
                        type="button"
                        className="btn btn-ghost tm-btn-icon"
                        disabled={Boolean(busyAction)}
                        onClick={() => handleManagerReview('reject_edit')}
                      >
                        <span>Reject Edit</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary tm-btn-icon"
                        disabled={Boolean(busyAction)}
                        onClick={() => handleManagerReview('grant_edit')}
                      >
                        <Unlock size={14} strokeWidth={1.85} />
                        <span>Grant Edit Permission</span>
                      </button>
                    </>
                  )}

                  {isApprover && activeDoc?.status === 'Pending Approval' && (
                    <>
                      <button
                        type="button"
                        className="btn btn-ghost tm-btn-icon"
                        disabled={Boolean(busyAction)}
                        onClick={() => handleManagerReview('return')}
                      >
                        <RotateCcw size={14} strokeWidth={1.85} />
                        <span>Return to Staff</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary tm-btn-icon"
                        disabled={Boolean(busyAction)}
                        onClick={() => handleManagerReview('approve')}
                      >
                        <CheckCircle2 size={14} strokeWidth={1.9} />
                        <span>Approve DIR</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CONSOLIDATED REPORT (ALL STAFFS - MANAGER / ADMIN ONLY) */}
      {isApprover && activeView === 'consolidated' && (
        <div className="dir-consolidated-wrap">
          <div className="dir-consolidated-filters">
            <div className="iir-cell-field">
              <label htmlFor="dir-cons-from">From Date</label>
              <input
                id="dir-cons-from"
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
              />
            </div>
            <div className="iir-cell-field">
              <label htmlFor="dir-cons-to">To Date</label>
              <input
                id="dir-cons-to"
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
              />
            </div>
            <div className="iir-cell-field" style={{ minWidth: '190px' }}>
              <label htmlFor="dir-cons-staff">Staff</label>
              <CustomSelect
                id="dir-cons-staff"
                ariaLabel="Filter staff"
                value={filterStaffEmail}
                placeholder="All Staffs"
                options={consolidatedStaffOptions}
                onChange={(val) => setFilterStaffEmail(val)}
              />
            </div>
            <div className="iir-cell-field" style={{ minWidth: '170px' }}>
              <label htmlFor="dir-cons-status">Approval Status</label>
              <CustomSelect
                id="dir-cons-status"
                ariaLabel="Filter status"
                value={filterStatus}
                searchable={false}
                options={[
                  { value: '', label: 'All Statuses' },
                  { value: 'Approved', label: 'Approved' },
                  { value: 'Pending Approval', label: 'Pending Approval' },
                  { value: 'Draft', label: 'Draft' },
                  { value: 'Returned', label: 'Returned' },
                ]}
                onChange={(val) => setFilterStatus(val)}
              />
            </div>

            <div className="dir-cons-exports">
              <button
                type="button"
                className="btn btn-ghost tm-btn-icon"
                disabled={!consolidatedData?.reports?.length}
                onClick={() => downloadConsolidatedDirCsv(consolidatedData)}
              >
                <FileSpreadsheet size={14} strokeWidth={1.85} />
                <span>Export CSV</span>
              </button>
              <button
                type="button"
                className="btn btn-primary tm-btn-icon"
                disabled={!consolidatedData?.reports?.length}
                onClick={() =>
                  downloadConsolidatedDirPdfReport(consolidatedData, { status: filterStatus })
                }
              >
                <FileDown size={14} strokeWidth={1.85} />
                <span>Download Consolidated PDF</span>
              </button>
            </div>
          </div>

          {consolidatedLoading ? (
            <TasksSkeletonGrid count={4} label="Loading consolidated staff report" />
          ) : (
            <>
              <div className="iir-summary-strip" style={{ marginTop: 14 }}>
                <div className="iir-summary-card">
                  <span className="iir-summary-label">Staff Count</span>
                  <strong className="iir-summary-value">
                    {consolidatedData?.grandTotals?.staffCount ?? 0}
                  </strong>
                </div>
                <div className="iir-summary-card">
                  <span className="iir-summary-label">Worked Hrs (Manual)</span>
                  <strong className="iir-summary-value">
                    {Number(consolidatedData?.grandTotals?.totalManualWorkedHours || 0).toFixed(2)}h
                  </strong>
                </div>
                <div className="iir-summary-card">
                  <span className="iir-summary-label">Actual Hrs (Auto)</span>
                  <strong className="iir-summary-value">
                    {Number(consolidatedData?.grandTotals?.totalActualWorkedHours || 0).toFixed(2)}h
                  </strong>
                </div>
                <div className="iir-summary-card is-pass">
                  <span className="iir-summary-label">Total Passed</span>
                  <strong className="iir-summary-value">
                    {consolidatedData?.grandTotals?.totalQtyPassed ?? 0} /{' '}
                    {consolidatedData?.grandTotals?.totalQtyInspected ?? 0}
                  </strong>
                </div>
                <div className="iir-summary-card is-fail">
                  <span className="iir-summary-label">Total Failed</span>
                  <strong className="iir-summary-value">
                    {consolidatedData?.grandTotals?.totalQtyFailed ?? 0}
                  </strong>
                </div>
              </div>

              <h3 className="dir-section-title">Staff-wise Consolidated Summary</h3>
              <div className="dir-table-wrap">
                <table className="dir-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Staff Name</th>
                      <th>Role</th>
                      <th>DIR Count</th>
                      <th>Work Entries</th>
                      <th>Worked Hrs (Manual)</th>
                      <th>Actual Hrs (Auto)</th>
                      <th>Qty Inspected</th>
                      <th>Qty Passed</th>
                      <th>Qty Failed</th>
                      <th>Approvals</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(consolidatedData?.staffSummary || []).length === 0 ? (
                      <tr>
                        <td colSpan={11} style={{ textAlign: 'center', padding: 18 }}>
                          No staff DIR records found for the selected filter.
                        </td>
                      </tr>
                    ) : (
                      consolidatedData.staffSummary.map((s, idx) => (
                        <tr key={s.staffEmail}>
                          <td>{idx + 1}</td>
                          <td>
                            <strong>{s.staffName}</strong>
                          </td>
                          <td>{s.staffRole}</td>
                          <td>{s.reportCount}</td>
                          <td>{s.entryCount}</td>
                          <td>{Number(s.totalManualWorkedHours || 0).toFixed(2)}h</td>
                          <td>
                            {Number(s.totalActualWorkedHours || 0).toFixed(2)}h ({s.totalActualMinutes}m)
                          </td>
                          <td>{s.totalQtyInspected}</td>
                          <td>{s.totalQtyPassed}</td>
                          <td>{s.totalQtyFailed}</td>
                          <td>
                            {s.approvedCount} Approved · {s.pendingCount} Pending
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <h3 className="dir-section-title" style={{ marginTop: 18 }}>
                Consolidated Entry-Level Work Log (All Staffs)
              </h3>
              <div className="dir-table-wrap">
                <table className="dir-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>DIR #</th>
                      <th>Staff Name</th>
                      <th>Ref #</th>
                      <th>QC Category</th>
                      <th>Part Name / Product</th>
                      <th>Start - End</th>
                      <th>Actual Hrs</th>
                      <th>Worked Hrs</th>
                      <th>Inspected</th>
                      <th>Passed</th>
                      <th>Failed</th>
                      <th>DIR Status</th>
                      <th>Remarks</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(consolidatedData?.reports || []).some((r) => (r.entries || []).length > 0) ? (
                      (consolidatedData?.reports || []).flatMap((r) =>
                        (r.entries || []).map((e, eIdx) => (
                          <tr key={`${r._id}-${eIdx}`}>
                            <td>{r.reportDate}</td>
                            <td>
                              <button
                                type="button"
                                className="btn-link-inline"
                                onClick={() => {
                                  setSelectedDirId(r._id);
                                  setReportDate(r.reportDate);
                                  setActiveView('entry');
                                }}
                              >
                                {r.dirNumber}
                              </button>
                            </td>
                            <td>{r.staffName}</td>
                            <td>{e.refNumber || 'Manual'}</td>
                            <td>{e.qcCategory}</td>
                            <td>{e.partName}</td>
                            <td>
                              {formatTime12h(e.startTime) || '-'} – {formatTime12h(e.endTime) || '-'}
                            </td>
                            <td>{Number(e.actualWorkedHours || 0).toFixed(2)}h</td>
                            <td>{Number(e.manualWorkedHours || 0).toFixed(2)}h</td>
                            <td>{e.qtyInspected}</td>
                            <td>{e.qtyPassed}</td>
                            <td>{e.qtyFailed}</td>
                            <td>{r.status}</td>
                            <td>{e.remarks || '—'}</td>
                          </tr>
                        ))
                      )
                    ) : (
                      <tr>
                        <td colSpan={14} style={{ textAlign: 'center', padding: 18 }}>
                          No work log entries match the selected filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
