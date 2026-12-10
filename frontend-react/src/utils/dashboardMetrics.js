import {
  getAssignedInspectorsList,
  isTaskAccepted,
  isTaskAssignee,
} from './taskAccess.js';

function normEmail(val) {
  return String(val || '').trim().toLowerCase();
}

function getGreetingPrefix(now = new Date()) {
  const hr = now.getHours();
  if (hr < 12) return 'Good morning';
  if (hr < 17) return 'Good afternoon';
  return 'Good evening';
}

function toDayKey(val) {
  if (!val) return '';
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return '';
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function shortDate(val) {
  if (!val) return '—';
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return String(val).slice(0, 10);
  return dt.toLocaleDateString(undefined, { day: '2-digit', month: 'short' });
}

function shortTime(val) {
  if (!val) return '';
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

export function resolveDashboardRoleProfile(user) {
  const role = String(user?.role || '').trim();
  if (role === 'Administration') return 'admin';
  if (role === 'QC Manager') return 'manager';
  if (role === 'QC Engineer' || role === 'QC Engineer Vendor Line') return 'engineer';
  if (role === 'QC Inspector') return 'inspector';
  if (user?.permissions?.rbac?.manage || user?.permissions?.users?.manage) return 'admin';
  if (user?.permissions?.approvals?.approve) return 'manager';
  if (user?.permissions?.ncrs?.work) return 'engineer';
  return 'inspector';
}

function isUserRelevantTask(task, user) {
  if (!task || !user) return false;
  const email = normEmail(user.email);
  const name = String(user.name || '').trim().toLowerCase();
  if (isTaskAssignee(task, user)) return true;
  if (email && normEmail(task.acceptedBy) === email) return true;
  if (email && normEmail(task.createdBy) === email) return true;
  if (email && normEmail(task.iirReport?.completedByEmail) === email) return true;
  if (name && String(task.iirReport?.inspectorCompletedByName || '').trim().toLowerCase() === name) {
    return true;
  }
  return getAssignedInspectorsList(task).some(
    (entry) =>
      (email && normEmail(entry.email) === email) ||
      (name && String(entry.name || '').trim().toLowerCase() === name)
  );
}

function isInWindow(dateVal, rangeDays, now = new Date()) {
  if (!rangeDays || rangeDays >= 365) return true;
  if (!dateVal) return true;
  const dt = new Date(dateVal);
  if (Number.isNaN(dt.getTime())) return true;
  const diffMs = now.getTime() - dt.getTime();
  return diffMs <= rangeDays * 86400000;
}

function buildTimeBuckets(tasks, ncrs, rangeDays, mode, now = new Date()) {
  const bucketCount = rangeDays <= 7 ? 7 : rangeDays <= 30 ? 6 : 6;
  const buckets = [];

  if (rangeDays <= 7) {
    for (let i = bucketCount - 1; i >= 0; i -= 1) {
      const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = toDayKey(dt);
      buckets.push({
        key,
        label: dt.toLocaleDateString(undefined, { weekday: 'short' }),
        fullLabel: dt.toLocaleDateString(undefined, { day: '2-digit', month: 'short' }),
        primary: 0,
        secondary: 0,
        isCurrent: i === 0,
      });
    }
  } else if (rangeDays <= 30) {
    const span = 5;
    for (let i = bucketCount - 1; i >= 0; i -= 1) {
      const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i * span);
      const start = new Date(end.getFullYear(), end.getMonth(), end.getDate() - (span - 1));
      buckets.push({
        startMs: start.setHours(0, 0, 0, 0),
        endMs: end.setHours(23, 59, 59, 999),
        label: `${end.getDate()} ${end.toLocaleDateString(undefined, { month: 'short' })}`,
        fullLabel: `${shortDate(start)} – ${shortDate(end)}`,
        primary: 0,
        secondary: 0,
        isCurrent: i === 0,
      });
    }
  } else {
    for (let i = bucketCount - 1; i >= 0; i -= 1) {
      const dt = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      buckets.push({
        key,
        label: dt.toLocaleDateString(undefined, { month: 'short' }),
        fullLabel: dt.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
        primary: 0,
        secondary: 0,
        isCurrent: i === 0,
      });
    }
  }

  function locateBucket(dateVal) {
    if (!dateVal) return null;
    const dt = new Date(dateVal);
    if (Number.isNaN(dt.getTime())) return null;
    if (rangeDays <= 7) {
      const k = toDayKey(dt);
      return buckets.find((b) => b.key === k) || null;
    }
    if (rangeDays <= 30) {
      const ms = dt.getTime();
      return buckets.find((b) => ms >= b.startMs && ms <= b.endMs) || null;
    }
    const mk = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    return buckets.find((b) => b.key === mk) || null;
  }

  if (mode === 'ncr') {
    for (const n of ncrs) {
      const b = locateBucket(n.reviewedAt || n.updatedAt || n.createdAt);
      if (!b) continue;
      if (['Review', 'Pending Approval'].includes(n.status)) {
        b.secondary += 1;
      } else {
        b.primary += 1;
      }
    }
  } else {
    for (const t of tasks) {
      const refDate =
        t.iirReport?.completedAt ||
        t.iirReport?.updatedAt ||
        t.updatedAt ||
        t.acceptedAt ||
        t.createdAt;
      const b = locateBucket(refDate);
      if (!b) continue;
      const rpt = t.iirReport || {};
      const acc = Number(rpt.acceptedQty || 0);
      const rej = Number(rpt.rejectedQty || 0);
      if (acc > 0 || rej > 0) {
        b.primary += acc;
        b.secondary += rej;
      } else {
        // Count inspection task units so empty lots still visualize throughput cleanly
        b.primary += t.status === 'Complete' || t.status === 'Review' ? 1 : 0;
        b.secondary += t.status === 'In Progress' || t.status === 'To Do' ? 1 : 0;
      }
    }
  }

  // Also compute daily trend sparkline (last 7 days)
  const spark = [];
  for (let i = 6; i >= 0; i -= 1) {
    const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const dk = toDayKey(dt);
    let count = 0;
    for (const t of tasks) {
      const td = toDayKey(t.iirReport?.completedAt || t.updatedAt || t.createdAt);
      if (td === dk) count += 1;
    }
    for (const n of ncrs) {
      const nd = toDayKey(n.updatedAt || n.createdAt);
      if (nd === dk) count += 1;
    }
    spark.push({
      day: dt.toLocaleDateString(undefined, { weekday: 'short' }),
      activity: count,
    });
  }

  return {
    bars: buckets.map((b) => ({
      period: b.label,
      fullLabel: b.fullLabel,
      primary: b.primary,
      secondary: b.secondary,
      total: b.primary + b.secondary,
      isCurrent: b.isCurrent,
    })),
    spark,
  };
}

function sumReportQty(taskList) {
  let received = 0;
  let accepted = 0;
  let rejected = 0;
  let sampled = 0;
  for (const t of taskList) {
    const rpt = t.iirReport || {};
    const d = t.details || {};
    received += Number(d.receivedQty || d.sampleQty || rpt.receivedQty || 0);
    accepted += Number(rpt.acceptedQty || 0);
    rejected += Number(rpt.rejectedQty || 0);
    sampled += Number(rpt.sampledQty || 0);
  }
  return { received, accepted, rejected, sampled };
}

function buildCalendarEvents(tasks, ncrs, dirs, profileKey, user) {
  const map = new Map();
  const push = (dateVal, item) => {
    const key = toDayKey(dateVal);
    if (!key) return;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  };

  for (const t of tasks) {
    if (profileKey === 'inspector' && !isTaskAssignee(t, user) && normEmail(t.acceptedBy) !== normEmail(user?.email)) {
      continue;
    }
    if (t.dueDate) {
      push(t.dueDate, {
        id: `due-${t._id}`,
        kind: t.status === 'Complete' ? 'completed' : 'due',
        code: t.taskCode || 'Task',
        label: `Due: ${t.title || t.subCategory || t.taskCode}`,
        section: t.iirNumber || t.status === 'In Progress' ? 'task-iir' : 'tasks',
        entityId: t._id,
      });
    }
    const doneDate = t.iirReport?.grnClosedAt || t.iirReport?.completedAt || t.acceptedAt;
    if (doneDate) {
      push(doneDate, {
        id: `act-${t._id}`,
        kind: t.status === 'Complete' ? 'completed' : 'progress',
        code: t.iirNumber || t.taskCode,
        label:
          t.status === 'Complete'
            ? `Completed ${t.iirNumber || t.taskCode}`
            : `Inspection ${t.iirNumber || t.taskCode}`,
        section: 'task-iir',
        entityId: t._id,
      });
    } else if (!t.dueDate && t.createdAt) {
      push(t.createdAt, {
        id: `assigned-${t._id}`,
        kind: t.status === 'Complete' ? 'completed' : 'due',
        code: t.taskCode || 'Task',
        label: `${t.status === 'To Do' ? 'Assigned' : t.status || 'Assigned'}: ${t.title || t.subCategory || t.taskCode}`,
        section: t.iirNumber || t.status === 'In Progress' ? 'task-iir' : 'tasks',
        entityId: t._id,
      });
    }
  }

  if (profileKey !== 'inspector') {
    for (const n of ncrs) {
      const refDate = n.reviewedAt || n.capa?.addedAt || n.createdAt;
      push(refDate, {
        id: `ncr-${n._id}`,
        kind: ['Review', 'Pending Approval'].includes(n.status) ? 'ncr' : 'completed',
        code: n.ncrNumber || 'NCR',
        label: `${n.ncrNumber}: ${n.partName || n.vendorName || n.status}`,
        section: 'ncr-review',
        entityId: n._id,
      });
    }
  }

  const userEmail = normEmail(user?.email);
  for (const d of dirs) {
    if (profileKey === 'inspector' && normEmail(d.staffEmail) !== userEmail) continue;
    push(d.reportDate || d.submittedAt, {
      id: `dir-${d._id}`,
      kind: d.status === 'Approved' ? 'completed' : 'dir',
      code: d.dirNumber || 'DIR',
      label: `DIR · ${d.staffName || 'Daily Log'} (${d.status || 'Submitted'})`,
      section: 'dirs',
      entityId: d._id,
    });
  }

  return map;
}

/**
 * Computes role-specific KPIs, Shadcn chart datasets, pipeline stages,
 * focus queues, and calendar events tailored to the signed-in user.
 */
export function buildDashboardData({
  user,
  tasks = [],
  ncrs = [],
  dirs = [],
  users = [],
  rangeDays = 30,
  now = new Date(),
}) {
  const profileKey = resolveDashboardRoleProfile(user);
  const fullName = String(user?.name || 'Team Member').trim();
  const firstName = fullName.split(/\s+/)[0] || fullName;
  const userEmail = normEmail(user?.email);

  const canApprove = Boolean(
    user?.permissions?.approvals?.approve ??
      ['QC Manager', 'Administration'].includes(user?.role)
  );
  const canCreateTasks = Boolean(user?.permissions?.tasks?.create);
  const canWorkNcr = Boolean(user?.permissions?.ncrs?.work);
  const canViewUsers = Boolean(user?.permissions?.users?.view);
  const canViewTraceability = Boolean(user?.permissions?.traceability?.view ?? canApprove);

  // Scoped datasets
  const myTasks = tasks.filter((t) => isUserRelevantTask(t, user));
  const inspectorPool = profileKey === 'inspector' ? myTasks : tasks;

  const isVendorLineRole = user?.role === 'QC Engineer Vendor Line';
  const roleNcrPool = isVendorLineRole
    ? ncrs.filter((n) => {
        const linkedTask = tasks.find((t) => t._id === n.taskId);
        return !linkedTask || linkedTask.category === 'Vendor-line Inspection';
      })
    : ncrs;

  const windowedTasks = inspectorPool.filter((t) =>
    isInWindow(t.updatedAt || t.createdAt, rangeDays, now)
  );
  const windowedNcrs = (profileKey === 'inspector'
    ? ncrs.filter((n) => myTasks.some((t) => t._id === n.taskId))
    : roleNcrPool
  ).filter((n) => isInWindow(n.updatedAt || n.createdAt, rangeDays, now));

  const todayKey = toDayKey(now);
  const myDirs = dirs.filter((d) => normEmail(d.staffEmail) === userEmail);
  const todayDirSubmitted = myDirs.some((d) => toDayKey(d.reportDate) === todayKey);

  const todoTasks = inspectorPool.filter((t) => t.status === 'To Do');
  const inProgressTasks = inspectorPool.filter((t) => t.status === 'In Progress');
  const reviewTasks = inspectorPool.filter((t) => t.status === 'Review');
  const completeTasks = inspectorPool.filter((t) => t.status === 'Complete');
  const pendingAcceptanceTasks = todoTasks.filter((t) => !isTaskAccepted(t));

  // Approvals counters (same logic as Approvals / App)
  const ncrByTaskId = new Map(ncrs.filter((n) => n.taskId).map((n) => [n.taskId, n]));
  const pendingTaskApprovals = tasks.filter(
    (t) =>
      Boolean(t.requiresTaskApproval) ||
      Boolean(!t.iirNumber && !t.iirReport && t.status === 'Review')
  );
  const pendingOrderClosures = tasks.filter((t) => {
    if (!t.iirNumber && !t.iirReport) return false;
    if (t.iirReport?.grnClosed) return false;
    if (t.status !== 'Complete') return false;
    const linked = ncrByTaskId.get(t._id);
    const blocked = Boolean(
      linked && ['Review', 'Pending Approval'].includes(linked.status) && !linked.grnClosed
    );
    return !blocked;
  });
  const pendingIirReviews = tasks.filter(
    (t) => (Boolean(t.iirNumber) || Boolean(t.iirReport)) && t.status === 'Review'
  );
  const openNcrs = roleNcrPool.filter((n) => ['Review', 'Pending Approval'].includes(n.status));
  const pendingApprovalNcrs = roleNcrPool.filter((n) => n.status === 'Pending Approval');
  const closedOrdersOrGrns = tasks.filter((t) => Boolean(t.iirReport?.grnClosed));
  const drnIssuedCount = ncrs.filter((n) => Boolean(n.drnNumber) || n.status === 'DRN Issued').length;
  const pendingDirApprovals = dirs.filter((d) => d.status === 'Submitted' || d.editRequested);

  const qtyStats = sumReportQty(windowedTasks);
  const totalEvaluated = qtyStats.accepted + qtyStats.rejected;
  const passYieldPct =
    totalEvaluated > 0
      ? Number(((qtyStats.accepted / totalEvaluated) * 100).toFixed(1))
      : completeTasks.length > 0
        ? Math.round((completeTasks.length / Math.max(inspectorPool.length, 1)) * 100)
        : 100;

  // Category breakdown
  const catInward = windowedTasks.filter((t) => t.category === 'Inward Inspection').length;
  const catDevice = windowedTasks.filter((t) => t.category === 'Device Inspection').length;
  const catVendor = windowedTasks.filter((t) => t.category === 'Vendor-line Inspection').length;
  const catTotal = Math.max(catInward + catDevice + catVendor, 1);

  const ncrCapaReview = windowedNcrs.filter((n) => n.status === 'Review').length;
  const ncrWaitingApproval = windowedNcrs.filter((n) => n.status === 'Pending Approval').length;
  const ncrResolved = windowedNcrs.filter(
    (n) => !['Review', 'Pending Approval'].includes(n.status)
  ).length;
  const ncrTotal = Math.max(windowedNcrs.length, 1);

  // Build charts
  const chartMode = profileKey === 'engineer' ? 'ncr' : 'qty';
  const { bars, spark } = buildTimeBuckets(windowedTasks, windowedNcrs, rangeDays, chartMode, now);

  const primaryChartConfig =
    profileKey === 'engineer'
      ? {
          primary: { label: 'Resolved / Cleared NCRs', color: '#059669' },
          secondary: { label: 'Open / Pending CAPA', color: '#f59e0b' },
        }
      : {
          primary: { label: 'Accepted Qty', color: '#4f46e5' },
          secondary: { label: 'Rejected Qty', color: '#f43f5e' },
        };

  // Role-specific configuration
  let roleMeta = {
    subtitle: 'Your QMS operational overview.',
    primaryAction: { label: 'Open Task Manager', section: 'tasks' },
  };
  let kpis = [];
  let darkHero = null;
  let pipelineCard = null;
  let gaugeCard = null;
  let primaryChartHeader = null;

  if (profileKey === 'inspector') {
    roleMeta = {
      subtitle: 'Personal inspection queue, acceptance tasks, first-pass yield, and daily DIR check-in.',
      primaryAction:
        pendingAcceptanceTasks.length > 0
          ? { label: `Accept Pending (${pendingAcceptanceTasks.length})`, section: 'tasks' }
          : { label: todayDirSubmitted ? 'View Today’s DIR' : 'Submit Daily DIR', section: 'dirs' },
    };

    kpis = [
      {
        id: 'my-total',
        label: 'My Assigned Tasks',
        value: myTasks.length,
        sub: `${todoTasks.length} awaiting accept · ${inProgressTasks.length} active`,
        iconName: 'clipboard',
        tone: 'indigo',
        targetSection: 'tasks',
      },
      {
        id: 'my-pending',
        label: 'Awaiting My Action',
        value: pendingAcceptanceTasks.length + inProgressTasks.length,
        sub: `${pendingAcceptanceTasks.length} to accept · ${inProgressTasks.length} in QC`,
        iconName: 'clock',
        tone: 'amber',
        targetSection: 'tasks',
      },
      {
        id: 'my-completed',
        label: 'Completed Reports',
        value: completeTasks.length,
        sub: `${reviewTasks.length} waiting QC Manager approval`,
        iconName: 'check',
        tone: 'emerald',
        targetSection: 'iirs',
      },
      {
        id: 'my-dir',
        label: 'Daily Work Log (DIR)',
        value: todayDirSubmitted ? 'Logged' : 'Due Today',
        sub: `${myDirs.filter((d) => d.status === 'Approved').length} approved logs total`,
        iconName: 'fileText',
        tone: todayDirSubmitted ? 'emerald' : 'rose',
        targetSection: 'dirs',
      },
    ];

    const myDonePct =
      myTasks.length > 0
        ? Math.round(((completeTasks.length + reviewTasks.length) / myTasks.length) * 100)
        : 0;

    pipelineCard = {
      title: 'My Inspection Pipeline',
      subtitle: 'Personal workload progress',
      pct: myDonePct,
      badge: `${completeTasks.length}/${Math.max(myTasks.length, 1)} Done`,
      etaLabel:
        inProgressTasks.length > 0
          ? `${inProgressTasks.length} open report${inProgressTasks.length === 1 ? '' : 's'} ready for completion`
          : pendingAcceptanceTasks.length > 0
            ? `${pendingAcceptanceTasks.length} new assignment${pendingAcceptanceTasks.length === 1 ? '' : 's'} waiting acceptance`
            : 'All assigned tasks cleared',
      stages: [
        { label: 'Accept', count: pendingAcceptanceTasks.length, tone: 'todo' },
        { label: 'In QC', count: inProgressTasks.length, tone: 'progress' },
        { label: 'Review', count: reviewTasks.length, tone: 'review' },
        { label: 'Done', count: completeTasks.length, tone: 'complete' },
      ],
      ctaLabel: 'Open My Tasks',
      targetSection: 'tasks',
    };

    gaugeCard = {
      title: 'My Inspection Pass Rate',
      subtitle: 'Accepted vs rejected lots across my reports',
      ratePct: passYieldPct,
      deltaLabel: `${qtyStats.accepted.toLocaleString()} acc`,
      leftLabel: 'Accepted Pcs',
      leftValue: qtyStats.accepted.toLocaleString(),
      rightLabel: 'Rejected Pcs',
      rightValue: qtyStats.rejected.toLocaleString(),
      caption:
        totalEvaluated > 0
          ? `Inspected ${totalEvaluated.toLocaleString()} total units across ${windowedTasks.length} task(s).`
          : 'Complete an IIR or FIR report to populate piece-level yield metrics.',
      accentColor: '#059669',
    };

    primaryChartHeader = {
      title: 'My Inspection Output',
      subtitle: 'Accepted vs rejected quantities recorded in my inspections',
      primaryValue: qtyStats.accepted.toLocaleString(),
      primaryLabel: 'Accepted Units',
      primaryBadge: `${passYieldPct}% Yield`,
      primaryTone: 'good',
      secondaryValue: qtyStats.rejected.toLocaleString(),
      secondaryLabel: 'Rejected Units',
      secondaryBadge: qtyStats.rejected > 0 ? 'NCR Raised' : 'Zero Defects',
      secondaryTone: qtyStats.rejected > 0 ? 'warn' : 'good',
    };

    darkHero = {
      eyebrow: `${user?.role || 'QC Inspector'} Spotlight`,
      title: pendingAcceptanceTasks.length > 0 ? 'Next Task to Accept' : 'Active Inspection Workspace',
      metric:
        pendingAcceptanceTasks[0]?.taskCode ||
        inProgressTasks[0]?.iirNumber ||
        `${completeTasks.length} Cleared`,
      sub:
        pendingAcceptanceTasks[0]?.title ||
        inProgressTasks[0]?.title ||
        'Up to date on your assigned inspections',
      statA: { label: 'My FIRs', value: myTasks.filter((t) => t.category === 'Device Inspection').length },
      statB: { label: 'My IIRs', value: myTasks.filter((t) => t.category === 'Inward Inspection').length },
      primaryBtn: { label: 'Task Board', section: 'tasks' },
      secondaryBtn: { label: 'Daily DIR', section: 'dirs' },
    };
  } else if (profileKey === 'engineer') {
    roleMeta = {
      subtitle: isVendorLineRole
        ? 'Vendor-line NCR investigation, CAPA engineering turnaround, and supplier visit tasks.'
        : 'NCR CAPA engineering queue, DRN/deviation dispositions, and inspection tasks.',
      primaryAction:
        ncrs.filter((n) => n.status === 'Review').length > 0
          ? { label: `Work Open NCRs (${roleNcrPool.filter((n) => n.status === 'Review').length})`, section: 'ncrs' }
          : { label: 'Create Inspection Task', section: 'tasks' },
    };

    const reviewNeedCapa = roleNcrPool.filter((n) => n.status === 'Review');
    const resolvedNcrsAll = roleNcrPool.filter(
      (n) => !['Review', 'Pending Approval'].includes(n.status)
    );
    const ncrClearanceRate =
      roleNcrPool.length > 0
        ? Number(((resolvedNcrsAll.length / roleNcrPool.length) * 100).toFixed(1))
        : 100;

    kpis = [
      {
        id: 'eng-open-ncr',
        label: 'NCRs Needing CAPA',
        value: reviewNeedCapa.length,
        sub: `${pendingApprovalNcrs.length} submitted for Manager sign-off`,
        iconName: 'alert',
        tone: reviewNeedCapa.length > 0 ? 'rose' : 'emerald',
        targetSection: 'ncrs',
      },
      {
        id: 'eng-my-tasks',
        label: isVendorLineRole ? 'Vendor-Line Tasks' : 'Active QC Tasks',
        value: myTasks.length || tasks.filter((t) => t.status !== 'Complete').length,
        sub: `${inProgressTasks.length} in inspection · ${todoTasks.length} to do`,
        iconName: 'clipboard',
        tone: 'indigo',
        targetSection: 'tasks',
      },
      {
        id: 'eng-drns',
        label: 'DRNs / Deviations',
        value: drnIssuedCount,
        sub: `${roleNcrPool.filter((n) => n.status === 'Accepted with Deviation').length} accepted with deviation`,
        iconName: 'fileWarning',
        tone: 'amber',
        targetSection: 'drns',
      },
      {
        id: 'eng-dir',
        label: 'Daily Work Log (DIR)',
        value: todayDirSubmitted ? 'Logged' : 'Pending',
        sub: `${myDirs.length} DIR entries submitted`,
        iconName: 'fileText',
        tone: todayDirSubmitted ? 'emerald' : 'indigo',
        targetSection: 'dirs',
      },
    ];

    pipelineCard = {
      title: 'NCR & CAPA Pipeline',
      subtitle: 'Engineering disposition progress',
      pct: ncrClearanceRate,
      badge: `${resolvedNcrsAll.length}/${Math.max(roleNcrPool.length, 1)} Resolved`,
      etaLabel:
        reviewNeedCapa.length > 0
          ? `${reviewNeedCapa.length} open NCR${reviewNeedCapa.length === 1 ? ' requires' : 's require'} CAPA & proposed disposition`
          : 'No NCRs blocked in Engineering review',
      stages: [
        { label: 'CAPA Due', count: reviewNeedCapa.length, tone: 'todo' },
        { label: 'Sign-Off', count: pendingApprovalNcrs.length, tone: 'review' },
        { label: 'DRN', count: drnIssuedCount, tone: 'progress' },
        { label: 'Closed', count: resolvedNcrsAll.length, tone: 'complete' },
      ],
      ctaLabel: 'Open NCR Register',
      targetSection: 'ncrs',
    };

    gaugeCard = {
      title: 'NCR Resolution Rate',
      subtitle: 'Dispositioned vs open engineering NCRs',
      ratePct: ncrClearanceRate,
      deltaLabel: `${resolvedNcrsAll.length} cleared`,
      leftLabel: 'Open / Pending',
      leftValue: openNcrs.length.toLocaleString(),
      rightLabel: 'Resolved NCRs',
      rightValue: resolvedNcrsAll.length.toLocaleString(),
      caption: `Tracking ${roleNcrPool.length} total non-conformance record(s) across ${drnIssuedCount} DRN(s).`,
      accentColor: '#4f46e5',
    };

    primaryChartHeader = {
      title: 'NCR & CAPA Throughput',
      subtitle: 'Resolved vs open CAPA cases across selected timeline',
      primaryValue: ncrResolved.toLocaleString(),
      primaryLabel: 'Cleared NCRs',
      primaryBadge: `${ncrClearanceRate}% Resolved`,
      primaryTone: 'good',
      secondaryValue: (ncrCapaReview + ncrWaitingApproval).toLocaleString(),
      secondaryLabel: 'Active NCRs',
      secondaryBadge: ncrCapaReview > 0 ? `${ncrCapaReview} CAPA Due` : 'All Submitted',
      secondaryTone: ncrCapaReview > 0 ? 'warn' : 'good',
    };

    darkHero = {
      eyebrow: isVendorLineRole ? 'Vendor-Line Command' : 'Engineering Focus',
      title: 'Active Defect Triage',
      metric: `${openNcrs.length} Open`,
      sub: `${reviewNeedCapa.length} awaiting root cause & CAPA entry · ${pendingApprovalNcrs.length} awaiting QC Manager`,
      statA: { label: 'Rejected Units', value: qtyStats.rejected.toLocaleString() },
      statB: { label: 'DRNs Raised', value: drnIssuedCount },
      primaryBtn: { label: 'NCR Queue', section: 'ncrs' },
      secondaryBtn: { label: 'Task Manager', section: 'tasks' },
    };
  } else if (profileKey === 'manager') {
    const totalPendingApprovals =
      pendingTaskApprovals.length +
      pendingOrderClosures.length +
      pendingIirReviews.length +
      openNcrs.length +
      pendingDirApprovals.length;
    const closedRate =
      tasks.length > 0 ? Number(((closedOrdersOrGrns.length / tasks.length) * 100).toFixed(1)) : 0;

    roleMeta = {
      subtitle: 'Team approvals queue, GRN / Order releases, First-Pass Yield, and inspection compliance.',
      primaryAction:
        totalPendingApprovals > 0
          ? { label: `Review Approvals (${totalPendingApprovals})`, section: 'approvals' }
          : { label: 'Create New Task', section: 'tasks' },
    };

    kpis = [
      {
        id: 'mgr-approvals',
        label: 'Approvals Queue',
        value: totalPendingApprovals,
        sub: `${pendingOrderClosures.length} release · ${pendingIirReviews.length} IIR/FIR · ${pendingDirApprovals.length} DIR`,
        iconName: 'shield',
        tone: totalPendingApprovals > 0 ? 'amber' : 'emerald',
        targetSection: 'approvals',
      },
      {
        id: 'mgr-tasks',
        label: 'Active Inspection Lots',
        value: tasks.filter((t) => t.status !== 'Complete').length,
        sub: `${todoTasks.length} To Do · ${inProgressTasks.length} In Progress · ${reviewTasks.length} Review`,
        iconName: 'clipboard',
        tone: 'indigo',
        targetSection: 'tasks',
      },
      {
        id: 'mgr-ncrs',
        label: 'Open NCRs / Pending Sign-Off',
        value: openNcrs.length,
        sub: `${pendingApprovalNcrs.length} ready for your disposition`,
        iconName: 'alert',
        tone: pendingApprovalNcrs.length > 0 ? 'rose' : 'indigo',
        targetSection: 'ncrs',
      },
      {
        id: 'mgr-closures',
        label: 'GRN / Order Closures',
        value: closedOrdersOrGrns.length,
        sub: `${pendingOrderClosures.length} ready for closure in Approvals`,
        iconName: 'check',
        tone: 'emerald',
        targetSection: 'grns',
      },
    ];

    pipelineCard = {
      title: 'Release & Closure Status',
      subtitle: 'Plant-wide lot verification pipeline',
      pct: closedRate,
      badge: `${closedOrdersOrGrns.length}/${Math.max(tasks.length, 1)} Closed`,
      etaLabel:
        pendingOrderClosures.length > 0
          ? `${pendingOrderClosures.length} lot${pendingOrderClosures.length === 1 ? '' : 's'} ready for final GRN / Order release`
          : 'No completed lots waiting for closure',
      stages: [
        { label: 'To Do', count: todoTasks.length, tone: 'todo' },
        { label: 'Inspect', count: inProgressTasks.length, tone: 'progress' },
        { label: 'Approve', count: pendingIirReviews.length + pendingOrderClosures.length, tone: 'review' },
        { label: 'Closed', count: closedOrdersOrGrns.length, tone: 'complete' },
      ],
      ctaLabel: 'Open Approvals',
      targetSection: 'approvals',
    };

    gaugeCard = {
      title: 'Plant First-Pass Yield',
      subtitle: 'Accepted vs rejected pcs across completed lots',
      ratePct: passYieldPct,
      deltaLabel: `${closedOrdersOrGrns.length} released`,
      leftLabel: 'Accepted Qty',
      leftValue: qtyStats.accepted.toLocaleString(),
      rightLabel: 'Rejected Qty',
      rightValue: qtyStats.rejected.toLocaleString(),
      caption: `${drnIssuedCount} DRN(s) issued · ${pendingDirApprovals.length} DIR log(s) awaiting review.`,
      accentColor: '#059669',
    };

    primaryChartHeader = {
      title: 'Inspection Quality Output',
      subtitle: 'Accepted vs rejected inspection volume across lots',
      primaryValue: qtyStats.accepted.toLocaleString(),
      primaryLabel: 'Accepted Units',
      primaryBadge: `${passYieldPct}% Yield`,
      primaryTone: 'good',
      secondaryValue: qtyStats.rejected.toLocaleString(),
      secondaryLabel: 'Rejected Units',
      secondaryBadge: `${openNcrs.length} Open NCR`,
      secondaryTone: qtyStats.rejected > 0 ? 'warn' : 'good',
    };

    darkHero = {
      eyebrow: 'QC Manager Command',
      title: 'Sign-Off Attention Needed',
      metric: `${totalPendingApprovals} Pending`,
      sub: `${pendingOrderClosures.length} GRN / Order · ${pendingApprovalNcrs.length} NCR · ${pendingDirApprovals.length} DIR`,
      statA: { label: 'Team Members', value: users.length || '—' },
      statB: { label: 'Total Lots', value: tasks.length },
      primaryBtn: { label: 'Approvals Hub', section: 'approvals' },
      secondaryBtn: { label: 'Traceability', section: 'traceability' },
    };
  } else {
    // Administration executive dashboard
    const totalPendingApprovals =
      pendingTaskApprovals.length +
      pendingOrderClosures.length +
      pendingIirReviews.length +
      openNcrs.length +
      pendingDirApprovals.length;
    const completionPct =
      tasks.length > 0 ? Number(((completeTasks.length / tasks.length) * 100).toFixed(1)) : 0;

    roleMeta = {
      subtitle: 'System-wide operations, team capacity, quality SLA compliance, and governance.',
      primaryAction: { label: 'Manage Users & RBAC', section: 'users' },
    };

    kpis = [
      {
        id: 'adm-tasks',
        label: 'Workspace Tasks',
        value: tasks.length,
        sub: `${completeTasks.length} completed · ${tasks.length - completeTasks.length} active`,
        iconName: 'clipboard',
        tone: 'indigo',
        targetSection: 'tasks',
      },
      {
        id: 'adm-approvals',
        label: 'Pending Approvals',
        value: totalPendingApprovals,
        sub: `${pendingOrderClosures.length} closures · ${pendingTaskApprovals.length} task approvals`,
        iconName: 'shield',
        tone: totalPendingApprovals > 0 ? 'amber' : 'emerald',
        targetSection: 'approvals',
      },
      {
        id: 'adm-ncr',
        label: 'Open NCR / DRN Risk',
        value: openNcrs.length,
        sub: `${drnIssuedCount} DRNs issued · ${ncrResolved} cleared in range`,
        iconName: 'alert',
        tone: openNcrs.length > 0 ? 'rose' : 'emerald',
        targetSection: 'ncrs',
      },
      {
        id: 'adm-users',
        label: 'Registered QMS Users',
        value: users.length,
        sub: `${users.filter((u) => u.role === 'QC Inspector').length} Inspectors · ${users.filter((u) => u.role?.includes('Engineer')).length} Engineers`,
        iconName: 'users',
        tone: 'emerald',
        targetSection: 'users',
      },
    ];

    pipelineCard = {
      title: 'Workspace SLA Pipeline',
      subtitle: 'End-to-end lot completion progress',
      pct: completionPct,
      badge: `${completeTasks.length}/${Math.max(tasks.length, 1)} Complete`,
      etaLabel: `${closedOrdersOrGrns.length} GRN / Order closed · ${pendingDirApprovals.length} DIR log(s) pending`,
      stages: [
        { label: 'To Do', count: todoTasks.length, tone: 'todo' },
        { label: 'In QC', count: inProgressTasks.length, tone: 'progress' },
        { label: 'Review', count: reviewTasks.length, tone: 'review' },
        { label: 'Complete', count: completeTasks.length, tone: 'complete' },
      ],
      ctaLabel: 'Open Approvals',
      targetSection: 'approvals',
    };

    gaugeCard = {
      title: 'Overall Quality Yield',
      subtitle: 'Accepted vs rejected units across QMS workspace',
      ratePct: passYieldPct,
      deltaLabel: `${users.length} active users`,
      leftLabel: 'Accepted Pcs',
      leftValue: qtyStats.accepted.toLocaleString(),
      rightLabel: 'Rejected Pcs',
      rightValue: qtyStats.rejected.toLocaleString(),
      caption: `Across ${tasks.length} tasks, ${ncrs.length} NCRs, and ${dirs.length} Daily Work Logs.`,
      accentColor: '#4f46e5',
    };

    primaryChartHeader = {
      title: 'Organization QC Throughput',
      subtitle: 'Accepted vs rejected inspection units across time range',
      primaryValue: qtyStats.accepted.toLocaleString(),
      primaryLabel: 'Accepted Units',
      primaryBadge: `${passYieldPct}% Yield`,
      primaryTone: 'good',
      secondaryValue: qtyStats.rejected.toLocaleString(),
      secondaryLabel: 'Rejected Units',
      secondaryBadge: `${drnIssuedCount} DRNs`,
      secondaryTone: qtyStats.rejected > 0 ? 'warn' : 'good',
    };

    darkHero = {
      eyebrow: 'Executive Administration',
      title: 'QMS Operations Summary',
      metric: `${closedOrdersOrGrns.length} Released`,
      sub: `${totalPendingApprovals} items in approval pipeline · ${users.length} staff active`,
      statA: { label: 'Completion', value: `${completionPct}%` },
      statB: { label: 'DIR Logs', value: dirs.length },
      primaryBtn: { label: 'User Directory', section: 'users' },
      secondaryBtn: { label: 'Traceability', section: 'traceability' },
    };
  }

  // Category Mix Card (Image 3 style)
  const categoryMixCard =
    profileKey === 'engineer'
      ? {
          title: 'NCR Disposition Mix',
          subtitle: 'Breakdown of CAPA & disposition states',
          segments: [
            {
              key: 'cleared',
              label: 'Resolved / Approved',
              count: ncrResolved,
              pct: Math.round((ncrResolved / ncrTotal) * 100),
              color: '#059669',
            },
            {
              key: 'approval',
              label: 'Pending Manager Approval',
              count: ncrWaitingApproval,
              pct: Math.round((ncrWaitingApproval / ncrTotal) * 100),
              color: '#f59e0b',
            },
            {
              key: 'capa',
              label: 'Open CAPA Needed',
              count: ncrCapaReview,
              pct: Math.round((ncrCapaReview / ncrTotal) * 100),
              color: '#e11d48',
            },
          ],
          trendSeries: spark,
          trendLabel: '7-Day QC Activity',
        }
      : {
          title: 'Inspection Mix',
          subtitle: 'Distribution across QMS workflows',
          segments: [
            {
              key: 'inward',
              label: 'Inward & Sub-Assy',
              count: catInward,
              pct: Math.round((catInward / catTotal) * 100),
              color: '#4f46e5',
            },
            {
              key: 'device',
              label: 'Device Inspection (FIR)',
              count: catDevice,
              pct: Math.round((catDevice / catTotal) * 100),
              color: '#059669',
            },
            {
              key: 'vendor',
              label: 'Vendor-line (VIR)',
              count: catVendor,
              pct: Math.round((catVendor / catTotal) * 100),
              color: '#f59e0b',
            },
          ],
          trendSeries: spark,
          trendLabel: '7-Day Inspection Pulse',
        };

  // Focus Tasks Card (Image 1 Taskly 2-card queue preview)
  const focusSource =
    profileKey === 'engineer' && openNcrs.length > 0
      ? openNcrs.map((n) => ({
          id: n._id,
          taskCode: n.ncrNumber || 'NCR',
          title: n.partName || n.vendorName || n.defectDescription || 'Open NCR',
          subCategory: n.status === 'Pending Approval' ? 'Pending Sign-off' : 'CAPA Required',
          priority: 'High',
          dueDateLabel: shortDate(n.updatedAt || n.createdAt),
          status: n.status,
          badgeRef: n.iirNumber || n.taskCode || '',
          assigneeName: n.submittedForApprovalByName || n.inspectorName || 'QC Engineer',
          checksCount: Array.isArray(n.capaActivities) ? n.capaActivities.length : 0,
          progressLabel: `${Number(n.rejectedQty || 0)} rej pcs`,
          openSection: 'ncr-review',
          entityId: n._id,
        }))
      : (todoTasks.length + inProgressTasks.length + reviewTasks.length > 0
          ? [...inProgressTasks, ...todoTasks, ...reviewTasks]
          : completeTasks
        )
          .slice(0, 6)
          .map((t) => ({
            id: t._id,
            taskCode: t.taskCode || 'TASK',
            title: t.title || t.subCategory || 'Inspection Task',
            subCategory: t.subCategory || t.category,
            priority: t.priority || 'Medium',
            dueDateLabel: t.dueDate ? `Due ${shortDate(t.dueDate)}` : shortDate(t.createdAt),
            status: t.status,
            badgeRef: t.iirNumber || '',
            assigneeName: t.assignedTo || t.acceptedByName || 'Unassigned',
            checksCount: Array.isArray(t.iirReport?.checks) ? t.iirReport.checks.length : 0,
            progressLabel: `${Number(t.iirReport?.acceptedQty || 0)}/${Number(
              t.details?.receivedQty || t.details?.sampleQty || t.iirReport?.receivedQty || 0
            )} pcs`,
            openSection: t.iirNumber || t.status === 'In Progress' ? 'task-iir' : 'tasks',
            entityId: t._id,
          }));

  const focusQueueCard = {
    title:
      profileKey === 'inspector'
        ? 'My Focus Queue'
        : profileKey === 'engineer'
          ? 'Priority CAPA & Tasks'
          : 'Active Operational Queue',
    statusTabs: [
      { id: 'todo', label: 'To Do', count: todoTasks.length, tone: 'todo' },
      { id: 'progress', label: 'In Progress', count: inProgressTasks.length, tone: 'progress' },
      { id: 'review', label: 'Review', count: reviewTasks.length, tone: 'review' },
      { id: 'complete', label: 'Completed', count: completeTasks.length, tone: 'complete' },
    ],
    items: focusSource.slice(0, 4),
  };

  // Recent Activity Table (Image 2 Recent Emails + Image 3 Transactions)
  const rawActivity = [
    ...inspectorPool.map((t) => ({
      id: `t-${t._id}`,
      sortAt: new Date(t.iirReport?.completedAt || t.updatedAt || t.createdAt || 0).getTime(),
      code: t.iirNumber || t.taskCode || 'TASK',
      title: t.title || t.subCategory || 'Inspection Task',
      sub: t.subCategory || t.category,
      person: t.acceptedByName || t.assignedTo || t.createdBy || 'QC Team',
      stageLabel: t.iirReport?.grnClosed
        ? 'Closed'
        : t.status === 'Complete'
          ? 'Ready Closure'
          : t.status || 'To Do',
      stageTone: t.iirReport?.grnClosed || t.status === 'Complete'
        ? 'complete'
        : t.status === 'Review'
          ? 'review'
          : t.status === 'In Progress'
            ? 'progress'
            : 'todo',
      dateLabel: shortDate(t.updatedAt || t.createdAt),
      timeLabel: shortTime(t.updatedAt || t.createdAt),
      openSection: t.iirNumber || t.status === 'In Progress' ? 'task-iir' : 'tasks',
      entityId: t._id,
    })),
    ...(profileKey !== 'inspector'
      ? roleNcrPool.map((n) => ({
          id: `n-${n._id}`,
          sortAt: new Date(n.updatedAt || n.createdAt || 0).getTime(),
          code: n.ncrNumber || 'NCR',
          title: n.partName || n.vendorName || 'Non-Conformance Report',
          sub: n.managerDecision || n.proposedDisposition || 'NCR Disposition',
          person: n.reviewedByName || n.submittedForApprovalByName || 'QC Engineer',
          stageLabel: n.status || 'Review',
          stageTone: ['Review', 'Pending Approval'].includes(n.status) ? 'warn' : 'complete',
          dateLabel: shortDate(n.updatedAt || n.createdAt),
          timeLabel: shortTime(n.updatedAt || n.createdAt),
          openSection: 'ncr-review',
          entityId: n._id,
        }))
      : []),
  ]
    .sort((a, b) => b.sortAt - a.sortAt)
    .slice(0, 6);

  return {
    profileKey,
    greeting: `${getGreetingPrefix(now)}, ${firstName}!`,
    roleLabel: user?.role || 'QMS Member',
    subtitle: roleMeta.subtitle,
    primaryAction: roleMeta.primaryAction,
    capabilities: {
      canApprove,
      canCreateTasks,
      canWorkNcr,
      canViewUsers,
      canViewTraceability,
    },
    darkHero,
    kpis,
    primaryChart: {
      ...primaryChartHeader,
      data: bars,
      config: primaryChartConfig,
    },
    pipelineCard,
    gaugeCard,
    categoryMixCard,
    focusQueueCard,
    calendarEvents: buildCalendarEvents(tasks, ncrs, dirs, profileKey, user),
    recentActivity: rawActivity,
  };
}
