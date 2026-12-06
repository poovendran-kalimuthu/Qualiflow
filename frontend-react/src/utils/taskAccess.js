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

export function canUserWorkOnTask(task, currentUser) {
  if (!task || !currentUser) return false;
  const canApprove = Boolean(
    currentUser.permissions?.approvals?.approve ??
      ['QC Manager', 'Administration'].includes(currentUser.role)
  );
  if (
    (task.status === 'Review' || task.requiresTaskApproval) &&
    canApprove
  ) {
    return true;
  }
  if (task.status === 'Review') {
    return canApprove;
  }
  if (!isTaskAssigned(task)) return true;

  return isTaskAssignee(task, currentUser) || isTaskAssigner(task, currentUser);
}

export function canAssignerDeleteTask(task, currentUser) {
  return isTaskAssigner(task, currentUser) && !isTaskAccepted(task);
}
