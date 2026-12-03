import { formatCapaSummary, getSavedCapaActivities } from './capaHelpers.js';
import { getTaskAssigneesLabel, isTaskAccepted } from './taskAccess.js';

export function formatTimelineDate(val) {
  if (!val) return '';
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return String(val);
  return dt.toLocaleString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function getTaskOverview(task, linkedNcr = null) {
  if (!task) {
    return {
      label: 'Unknown',
      tone: 'todo',
      nextOwner: '—',
      summary: '',
      grnClosed: false,
      receivedQty: 0,
      sampledQty: 0,
      acceptedQty: 0,
      rejectedQty: 0,
    };
  }

  const d = task.details || {};
  const rpt = task.iirReport || {};
  const hasIir = Boolean(task.iirNumber || task.iirReport);
  const grnClosed = Boolean(linkedNcr ? linkedNcr.grnClosed : rpt.grnClosed);
  const receivedQty = Number(d.receivedQty || d.sampleQty || rpt.receivedQty || linkedNcr?.receivedQty || 0);
  const sampledQty = Number(rpt.sampledQty || linkedNcr?.sampledQty || 0);
  const acceptedQty = Number(rpt.acceptedQty || linkedNcr?.acceptedQty || 0);
  const rejectedQty = Number(rpt.rejectedQty || linkedNcr?.rejectedQty || 0);
  const assigneesLabel = getTaskAssigneesLabel(task);

  let label = task.status || 'To Do';
  let tone = 'todo';
  let nextOwner = assigneesLabel;
  let summary = `Task is currently in ${task.status || 'To Do'}.`;

  if (task.requiresTaskApproval) {
    label = 'Pending Task Approval';
    tone = 'review';
    nextOwner = 'QC Manager / Admin';
    summary = `Created by ${task.createdByRole || task.assignedByName || task.createdBy || 'Team'}; awaiting approval in Approvals > 1. Task.`;
  } else if (task.status === 'To Do') {
    label = 'Pending Acceptance';
    tone = 'todo';
    nextOwner = assigneesLabel !== 'Unassigned' ? assigneesLabel : 'Any QC Inspector';
    summary = `Waiting for ${nextOwner} to accept and start inspection.`;
  } else if (task.status === 'In Progress') {
    const checksCount = Array.isArray(rpt.checks) ? rpt.checks.length : 0;
    label = 'Inspection In Progress';
    tone = 'progress';
    nextOwner = assigneesLabel !== 'Unassigned' ? assigneesLabel : 'Assigned Inspector';
    summary = checksCount > 0
      ? `${task.iirNumber || 'IIR'} active with ${checksCount} check(s) saved.`
      : `${task.iirNumber || 'IIR'} started; awaiting inspection results.`;
  } else if (task.status === 'Review') {
    if (linkedNcr && !linkedNcr.grnClosed) {
      if (linkedNcr.status === 'Pending Approval') {
        label = 'NCR Pending Manager Approval';
        tone = 'warn';
        nextOwner = 'QC Manager / Admin';
        summary = `${linkedNcr.ncrNumber} completed by ${linkedNcr.submittedForApprovalByName || 'QC Engineer'} (Proposed: ${linkedNcr.proposedDisposition || 'Disposition'}).`;
      } else if (linkedNcr.status === 'Review') {
        label = 'Open NCR — Pending CAPA';
        tone = 'warn';
        nextOwner = 'QC Engineer / Manager';
        summary = `${linkedNcr.ncrNumber} open for ${rejectedQty} rejected pcs; CAPA and disposition required.`;
      } else if (linkedNcr.status === 'DRN Issued') {
        label = 'DRN Issued — Pending GRN Closure';
        tone = 'warn';
        nextOwner = 'QC Manager / Admin';
        summary = `${linkedNcr.drnNumber || 'DRN'} registered; awaiting GRN closure in Approvals.`;
      } else if (linkedNcr.status === 'Approved') {
        label = 'NCR Moved to IIR — Pending Approval';
        tone = 'review';
        nextOwner = 'QC Manager / Admin';
        summary = `${linkedNcr.ncrNumber} cleared back to ${task.iirNumber || 'IIR'}; awaiting final IIR & GRN approval.`;
      } else {
        label = `NCR ${linkedNcr.status}`;
        tone = 'review';
        nextOwner = 'QC Manager / Admin';
        summary = linkedNcr.managerDecision || `${linkedNcr.ncrNumber} awaiting closure.`;
      }
    } else {
      label = hasIir ? 'IIR Awaiting Manager Approval' : 'Awaiting Task Approval';
      tone = 'review';
      nextOwner = 'QC Manager / Admin';
      summary = hasIir
        ? `${task.iirNumber || 'IIR'} submitted by ${rpt.inspectorCompletedByName || assigneesLabel}; ready in Approvals > 3. IIR Approvals.`
        : 'Submitted for QC Manager review.';
    }
  } else if (task.status === 'Complete') {
    if (
      linkedNcr &&
      !linkedNcr.grnClosed &&
      ['Review', 'Pending Approval'].includes(linkedNcr.status)
    ) {
      label =
        linkedNcr.status === 'Pending Approval'
          ? 'NCR Pending Manager Approval'
          : 'Open NCR — Pending CAPA';
      tone = 'warn';
      nextOwner =
        linkedNcr.status === 'Pending Approval'
          ? 'QC Manager / Admin'
          : 'QC Engineer / Manager';
      summary =
        linkedNcr.status === 'Pending Approval'
          ? `${task.iirNumber || 'IIR'} accepted qty approved; ${linkedNcr.ncrNumber} awaiting Manager approval in Approvals > 4. NCR Approvals.`
          : `${task.iirNumber || 'IIR'} accepted qty approved; ${linkedNcr.ncrNumber} (${rejectedQty} rejected pcs) open for CAPA & NCR approval.`;
    } else if (hasIir && !grnClosed) {
      label = 'IIR Approved — Pending GRN Closure';
      tone = 'warn';
      nextOwner = 'QC Manager / Admin';
      summary = `${task.iirNumber || 'IIR'} approved; waiting for GRN release in Approvals > 2. GRN Approvals.`;
    } else {
      label = grnClosed ? 'Completed & GRN Closed' : 'Task Completed';
      tone = 'complete';
      nextOwner = 'Closed';
      summary = grnClosed
        ? `Inspection, disposition, and GRN closure completed.`
        : `Task completed cleanly.`;
    }
  }

  return {
    label,
    tone,
    nextOwner,
    summary,
    grnClosed,
    receivedQty,
    sampledQty,
    acceptedQty,
    rejectedQty,
  };
}

export function getTaskTimeline(task, linkedNcr = null) {
  if (!task) return [];

  const d = task.details || {};
  const rpt = task.iirReport || {};
  const accepted = isTaskAccepted(task);
  const hasIir = Boolean(task.iirNumber || task.iirReport);
  const grnClosed = Boolean(linkedNcr ? linkedNcr.grnClosed : rpt.grnClosed);
  const assigneesLabel = getTaskAssigneesLabel(task);
  const creatorLabel =
    task.assignedByName || task.assignedBy || task.createdBy || 'System';
  const events = [];

  // 1. Task Created
  events.push({
    id: 'created',
    title: 'Task Created',
    detail: `Assigned to ${assigneesLabel}${task.splitGroup?.total > 1 ? ` · Split ${task.splitGroup.part}/${task.splitGroup.total}` : ''}`,
    actor: task.createdByRole ? `${creatorLabel} (${task.createdByRole})` : creatorLabel,
    timestamp: task.createdAt,
    state: 'done',
  });

  // 2. Task Approval (when applicable)
  if (task.requiresTaskApproval || task.taskApprovedAt) {
    events.push({
      id: 'task-approval',
      title: task.taskApprovedAt ? 'Task Approved' : 'Task Approval Pending',
      detail: task.taskApprovedAt
        ? task.taskApprovalNotes || 'Approved for inspection execution.'
        : 'Waiting in Approvals > 1. Task for QC Manager / Admin approval.',
      actor: task.taskApprovedAt
        ? task.taskApprovedByName || task.taskApprovedBy || 'QC Manager'
        : 'QC Manager / Admin',
      timestamp: task.taskApprovedAt || null,
      state: task.taskApprovedAt ? 'done' : 'current',
    });
  }

  // 3. Task Accepted & IIR Issued
  if (accepted) {
    events.push({
      id: 'accepted',
      title: task.iirNumber ? `Accepted · ${task.iirNumber}` : 'Task Accepted',
      detail: 'Inspection started by assignee.',
      actor: task.acceptedByName || task.acceptedBy || assigneesLabel,
      timestamp: task.acceptedAt || task.updatedAt,
      state: 'done',
    });
  } else {
    events.push({
      id: 'accepted',
      title: 'Awaiting Task Acceptance',
      detail: `Waiting for ${assigneesLabel !== 'Unassigned' ? assigneesLabel : 'assignee'} to accept task.`,
      actor: assigneesLabel,
      timestamp: null,
      state: task.requiresTaskApproval ? 'pending' : 'current',
    });
  }

  // 4. IIR Inspection Progress / Submission
  const submittedAt = rpt.inspectorCompletedAt || rpt.submittedForReviewAt;
  if (submittedAt || task.status === 'Review' || task.status === 'Complete') {
    events.push({
      id: 'iir-submitted',
      title: hasIir ? 'IIR Inspection Completed' : 'Submitted for Review',
      detail: hasIir
        ? `${rpt.acceptedQty ?? 0} accepted · ${rpt.rejectedQty ?? 0} rejected (${rpt.disposition || 'Recorded'})`
        : 'Task submitted for review.',
      actor:
        rpt.inspectorCompletedByName ||
        rpt.submittedForReviewByName ||
        assigneesLabel,
      timestamp: submittedAt || rpt.updatedAt || task.updatedAt,
      state: 'done',
    });
  } else if (accepted && hasIir) {
    const checksCount = Array.isArray(rpt.checks) ? rpt.checks.length : 0;
    events.push({
      id: 'iir-draft',
      title: 'Inspection In Progress',
      detail:
        checksCount > 0
          ? `${checksCount} parameter/checkpoint row(s) recorded in draft.`
          : 'Inspector completing measurement parameters and lot quantities.',
      actor: assigneesLabel,
      timestamp: rpt.updatedAt || null,
      state: 'current',
    });
  }

  // 5. NCR / CAPA / DRN Lifecycle (if NCR exists)
  if (linkedNcr) {
    const capaList = getSavedCapaActivities(linkedNcr);
    events.push({
      id: 'ncr-created',
      title: `NCR Raised · ${linkedNcr.ncrNumber}`,
      detail: `${linkedNcr.rejectedQty ?? 0} rejected pcs routed to NCR workflow.`,
      actor: linkedNcr.createdByName || linkedNcr.createdBy || 'QC Inspector',
      timestamp: linkedNcr.createdAt,
      state: 'warn',
    });

    if (capaList.length > 0 || linkedNcr.capa?.addedAt) {
      events.push({
        id: 'ncr-capa',
        title: `CAPA Recorded (${capaList.length || 1})`,
        detail: formatCapaSummary(linkedNcr) || 'Corrective & preventive actions saved.',
        actor: linkedNcr.capa?.addedByName || linkedNcr.submittedForApprovalByName || 'QC Engineer',
        timestamp: linkedNcr.capa?.addedAt || linkedNcr.submittedForApprovalAt || linkedNcr.updatedAt,
        state: 'done',
      });
    }

    if (linkedNcr.status === 'Pending Approval' || linkedNcr.submittedForApprovalAt) {
      events.push({
        id: 'ncr-submitted',
        title:
          linkedNcr.status === 'Pending Approval'
            ? 'NCR Pending Manager Approval'
            : 'NCR Submitted by QC Engineer',
        detail: linkedNcr.proposedDisposition
          ? `Proposed disposition: ${linkedNcr.proposedDisposition}${
              linkedNcr.proposedDisposition === 'Conditionally Approved' &&
              linkedNcr.proposedConditionalQty > 0
                ? ` (+${linkedNcr.proposedConditionalQty} pcs)`
                : ''
            }`
          : 'Submitted for QC Manager approval.',
        actor: linkedNcr.submittedForApprovalByName || linkedNcr.submittedForApprovalBy || 'QC Engineer',
        timestamp: linkedNcr.submittedForApprovalAt || linkedNcr.updatedAt,
        state: linkedNcr.status === 'Pending Approval' ? 'current' : 'done',
      });
    }

    if (linkedNcr.reviewedAt && linkedNcr.status !== 'Pending Approval') {
      events.push({
        id: 'ncr-decision',
        title: linkedNcr.drnNumber
          ? `DRN Issued · ${linkedNcr.drnNumber}`
          : `NCR ${linkedNcr.status}`,
        detail: linkedNcr.managerDecision || linkedNcr.managerNotes || 'Disposition recorded.',
        actor: linkedNcr.reviewedByName || linkedNcr.reviewedBy || 'QC Manager',
        timestamp: linkedNcr.reviewedAt,
        state: 'done',
      });
    } else if (linkedNcr.status === 'Review') {
      events.push({
        id: 'ncr-pending',
        title: 'Awaiting CAPA & Disposition',
        detail: 'QC Engineer / Manager to add CAPA and submit NCR disposition.',
        actor: 'QC Engineer / Manager',
        timestamp: null,
        state: 'current',
      });
    }
  }

  // 6. IIR Manager Approval
  if (task.status === 'Complete') {
    events.push({
      id: 'iir-approved',
      title: hasIir ? 'IIR Approved' : 'Task Marked Complete',
      detail: rpt.managerReviewNotes || 'Approved and released.',
      actor:
        rpt.completedByName ||
        rpt.reviewedByName ||
        linkedNcr?.reviewedByName ||
        'QC Manager',
      timestamp: rpt.completedAt || rpt.reviewedAt || linkedNcr?.reviewedAt || task.updatedAt,
      state: 'done',
    });
  } else if (task.status === 'Review' && (!linkedNcr || linkedNcr.status === 'Approved')) {
    events.push({
      id: 'iir-approved',
      title: 'Awaiting IIR Approval',
      detail: 'Ready in Approvals > 3. IIR Approvals.',
      actor: 'QC Manager / Admin',
      timestamp: null,
      state: 'current',
    });
  } else if (hasIir) {
    events.push({
      id: 'iir-approved',
      title: 'IIR Approval',
      detail: 'Occurs after inspection is submitted.',
      actor: 'QC Manager / Admin',
      timestamp: null,
      state: 'pending',
    });
  }

  // 7. GRN Closure (for IIR-linked tasks)
  if (hasIir) {
    const grnClosedAt = linkedNcr?.grnClosedAt || rpt.grnClosedAt;
    if (grnClosed) {
      events.push({
        id: 'grn-closed',
        title: 'GRN Released & Closed',
        detail: d.grnNumber || d.poOrGrnNumber ? `GRN ${d.grnNumber || d.poOrGrnNumber} closed.` : 'GRN closed.',
        actor:
          linkedNcr?.reviewedByName ||
          rpt.reviewedByName ||
          rpt.completedByName ||
          'QC Manager',
        timestamp: grnClosedAt || task.updatedAt,
        state: 'done',
      });
    } else {
      events.push({
        id: 'grn-closed',
        title: 'GRN Release & Closure',
        detail: 'Completed in Approvals > 2. GRN Approvals once IIR / NCR clears.',
        actor: 'QC Manager / Admin',
        timestamp: null,
        state: task.status === 'Complete' || linkedNcr?.status === 'DRN Issued' ? 'current' : 'pending',
      });
    }
  }

  return events;
}
