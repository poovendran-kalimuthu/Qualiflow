function normalizeEmail(email = '') {
  return String(email || '').trim().toLowerCase();
}

export function getAssignedInspectorsList(task) {
  if (Array.isArray(task?.assignedInspectors) && task.assignedInspectors.length > 0) {
    const seen = new Set();
    const list = [];
    for (const item of task.assignedInspectors) {
      const name = String(item?.name || item?.assignedTo || item?.email || '').trim();
      const email = String(item?.email || item?.assignedToEmail || '').trim().toLowerCase();
      if (!email && (!name || name.toLowerCase() === 'unassigned')) continue;
      const key = email || name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      list.push({ name: name || email, email });
    }
    if (list.length > 0) return list;
  }

  const singleEmail = String(task?.assignedToEmail || '').trim().toLowerCase();
  const singleName = String(task?.assignedTo || '').trim();
  if (singleEmail || (singleName && singleName.toLowerCase() !== 'unassigned')) {
    return [{ name: singleName || singleEmail, email: singleEmail }];
  }
  return [];
}

export function getTaskAssigneesLabel(task) {
  const list = getAssignedInspectorsList(task);
  if (list.length > 0) {
    return list.map((a) => a.name).join(', ');
  }
  return 'Unassigned';
}

export function isTaskAssigned(task) {
  return getAssignedInspectorsList(task).length > 0;
}

export function isTaskAssigner(task, currentUser) {
  if (!task || !currentUser) return false;
  const userEmail = String(currentUser.email || '').trim().toLowerCase();
  const assignerEmail = String(task.assignedBy || task.createdBy || '').trim().toLowerCase();
  return Boolean(assignerEmail && userEmail && assignerEmail === userEmail);
}

export function isTaskAssignee(task, currentUser) {
  if (!task || !currentUser || !isTaskAssigned(task)) return false;
  const userEmail = String(currentUser.email || '').trim().toLowerCase();
  const userName = String(currentUser.name || '').trim().toLowerCase();

  return getAssignedInspectorsList(task).some((assignee) => {
    const assigneeEmail = String(assignee.email || '').trim().toLowerCase();
    const assigneeName = String(assignee.name || '').trim().toLowerCase();
    return (
      (Boolean(assigneeEmail) && Boolean(userEmail) && assigneeEmail === userEmail) ||
      (!assigneeEmail && Boolean(assigneeName) && Boolean(userName) && assigneeName === userName)
    );
  });
}

export function isTaskAccepted(task) {
  if (!task) return false;
  return Boolean(task.acceptedAt) || (Boolean(task.status) && task.status !== 'To Do');
}

export function isTaskAcceptedByUser(task, currentUser) {
  if (!task || !currentUser) return false;
  const acceptedBy = normalizeEmail(task.acceptedBy);
  if (!acceptedBy) return false;
  return acceptedBy === normalizeEmail(currentUser.email);
}

export function canApproveSubmittedIir(task, currentUser) {
  if (!task || !currentUser) return false;
  if (task.category === 'Device Inspection') {
    return ['QC Manager', 'Administration'].includes(currentUser.role);
  }
  if (task.category === 'Vendor-line Inspection') {
    return (
      ['QC Manager', 'Administration'].includes(currentUser.role) ||
      isTaskAssigner(task, currentUser)
    );
  }
  if (currentUser.role === 'Administration') return true;

  const canApproveRole =
    Boolean(currentUser.permissions?.approvals?.approve) ||
    ['QC Manager', 'QC Engineer', 'QC Engineer Vendor Line', 'Administration'].includes(
      currentUser.role
    );
  if (!canApproveRole) return false;

  const assignerEmail = normalizeEmail(task.assignedBy || task.createdBy || '');
  const assignerIsInspector = task.assignedByRole === 'QC Inspector';
  const designatedApproverEmail = assignerIsInspector
    ? normalizeEmail(task.taskApprovedBy || '')
    : assignerEmail;

  if (designatedApproverEmail) {
    return normalizeEmail(currentUser.email) === designatedApproverEmail;
  }

  return Boolean(currentUser.permissions?.approvals?.approve);
}

export function canUserWorkOnTask(task, currentUser) {
  if (!task || !currentUser) return false;
  if (task.status === 'Complete') return false;
  if (task.status === 'Review') {
    return canApproveSubmittedIir(task, currentUser);
  }
  if (normalizeEmail(task.acceptedBy)) {
    return isTaskAcceptedByUser(task, currentUser);
  }
  if (!isTaskAssigned(task)) return true;

  return isTaskAssignee(task, currentUser);
}

export function canAssignerDeleteTask(task, currentUser) {
  return isTaskAssigner(task, currentUser) && !isTaskAccepted(task);
}
