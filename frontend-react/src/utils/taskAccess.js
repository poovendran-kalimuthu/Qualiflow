export function isTaskAssigned(task) {
  const assigneeName = String(task?.assignedTo || '').trim().toLowerCase();
  return Boolean(task?.assignedToEmail) || (Boolean(assigneeName) && assigneeName !== 'unassigned');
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

  const assigneeEmail = String(task.assignedToEmail || '').trim().toLowerCase();
  const assigneeName = String(task.assignedTo || '').trim().toLowerCase();

  return (
    (Boolean(assigneeEmail) && Boolean(userEmail) && assigneeEmail === userEmail) ||
    (!assigneeEmail && Boolean(assigneeName) && Boolean(userName) && assigneeName === userName)
  );
}

export function isTaskAccepted(task) {
  if (!task) return false;
  return Boolean(task.acceptedAt) || (Boolean(task.status) && task.status !== 'To Do');
}

export function canUserWorkOnTask(task, currentUser) {
  if (!task || !currentUser) return false;
  if (task.status === 'Review') {
    return currentUser.role === 'QC Manager' || currentUser.role === 'Administration';
  }
  if (!isTaskAssigned(task)) return true;

  return isTaskAssignee(task, currentUser) || isTaskAssigner(task, currentUser);
}

export function canAssignerDeleteTask(task, currentUser) {
  return isTaskAssigner(task, currentUser) && !isTaskAccepted(task);
}
