import { useCallback, useEffect, useRef, useState } from 'react';

function AnimatedStepIcon({ state }) {
  if (state === 'done') {
    return (
      <span className="lwl-icon-slot is-done" aria-hidden="true">
        <svg viewBox="0 0 20 20" className="lwl-check-svg">
          <path
            d="M4.5 10.5L8.2 14.2L15.6 6.4"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="lwl-check-path"
          />
        </svg>
      </span>
    );
  }

  if (state === 'active') {
    return (
      <span className="lwl-icon-slot is-active" aria-hidden="true">
        <svg viewBox="0 0 20 20" className="lwl-spinner-svg">
          <circle
            cx="10"
            cy="10"
            r="7.5"
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.14"
            strokeWidth="2"
          />
          <path
            d="M10 2.5A7.5 7.5 0 0 1 17.5 10"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
        </svg>
      </span>
    );
  }

  return (
    <span className="lwl-icon-slot is-pending" aria-hidden="true">
      <svg viewBox="0 0 20 20" className="lwl-ring-svg">
        <circle
          cx="10"
          cy="10"
          r="7.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
        />
      </svg>
    </span>
  );
}

/**
 * Post-login workspace setup & realtime backend API sync animation.
 * Renders only during interactive login transitions (never on page refresh).
 */
export default function LoginWorkspaceLoader({
  loginFlow,
  user,
  profileSynced = false,
  workspaceSynced = false,
  stats = {},
  onComplete,
}) {
  // Visual stage gates purely on real API completion booleans:
  // 1 = authenticating session, 2 = syncing role & RBAC, 3 = syncing workspace queues, 4 = all done
  const [visualStage, setVisualStage] = useState(1);
  const [isExiting, setIsExiting] = useState(false);
  const completedRef = useRef(false);

  const authDone = Boolean(user);
  const step1Done = authDone && visualStage > 1;
  const step2Done = authDone && profileSynced && visualStage > 2;
  const step3Done = authDone && profileSynced && workspaceSynced && visualStage > 3;

  const triggerExit = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    setIsExiting(true);
    window.setTimeout(() => {
      onComplete?.();
    }, 480);
  }, [onComplete]);

  // Advance step 1 -> 2 only after real auth API response resolves
  useEffect(() => {
    if (visualStage !== 1 || !authDone) return undefined;
    const t = window.setTimeout(() => setVisualStage(2), 620);
    return () => window.clearTimeout(t);
  }, [visualStage, authDone]);

  // Advance step 2 -> 3 only after real RBAC / profile API queries settle
  useEffect(() => {
    if (visualStage !== 2 || !profileSynced) return undefined;
    const t = window.setTimeout(() => setVisualStage(3), 620);
    return () => window.clearTimeout(t);
  }, [visualStage, profileSynced]);

  // Advance step 3 -> 4 only after real workspace API queues sync
  useEffect(() => {
    if (visualStage !== 3 || !workspaceSynced) return undefined;
    const t = window.setTimeout(() => setVisualStage(4), 680);
    return () => window.clearTimeout(t);
  }, [visualStage, workspaceSynced]);

  // Once all 3 steps are checked off, smoothly enter the workspace
  useEffect(() => {
    if (visualStage < 4) return undefined;
    const t = window.setTimeout(() => {
      triggerExit();
    }, 760);
    return () => window.clearTimeout(t);
  }, [visualStage, triggerExit]);

  const methodLabel =
    loginFlow?.method === 'google'
      ? 'Verifying Google Workspace account'
      : loginFlow?.email
        ? `Verifying ${loginFlow.email}`
        : 'Checking credentials with IKIN QMS';

  const syncSummary = stats?.canViewTasks
    ? `${stats.tasksCount ?? 0} tasks & ${stats.ncrsCount ?? 0} NCRs synchronized`
    : `${stats.complaintsCount ?? 0} support records synchronized`;

  const steps = [
    {
      id: 'auth',
      state: step1Done ? 'done' : 'active',
      title: step1Done ? 'Workspace authenticated' : 'Authenticating your session...',
      subtitle: step1Done
        ? `Welcome back, ${user?.name || 'Quality Team'}`
        : methodLabel,
    },
    {
      id: 'rbac',
      state: step2Done ? 'done' : visualStage === 2 ? 'active' : 'pending',
      title: step2Done
        ? 'Permissions configured!'
        : visualStage === 2
          ? 'Personalizing role & permissions...'
          : 'Loading role permissions...',
      subtitle: step2Done
        ? `${user?.role || 'Member'} access ready for action`
        : user?.role
          ? `Syncing ${user.role} workspace policies`
          : 'Preparing your role-based workspace',
    },
    {
      id: 'sync',
      state: step3Done ? 'done' : visualStage === 3 ? 'active' : 'pending',
      title: step3Done
        ? 'Live workspace ready!'
        : visualStage === 3
          ? 'Syncing live QMS queues...'
          : 'Connecting realtime data...',
      subtitle: step3Done
        ? syncSummary
        : stats?.realtimeConnected
          ? 'Realtime stream linked · fetching inspection records'
          : 'Fetching inspection reports, approvals & queues',
    },
  ];

  return (
    <div
      className={`lwl-overlay ${isExiting ? 'is-exiting' : ''}`}
      role="status"
      aria-live="polite"
      aria-label="Signing in and synchronizing workspace"
    >
      <div className="lwl-card">
        <div className="lwl-steps-stage">
          <div className="lwl-steps-list">
            {steps.map((step) => (
              <div key={step.id} className={`lwl-step is-${step.state}`}>
                <AnimatedStepIcon state={step.state} />
                <div className="lwl-step-text">
                  <div className="lwl-step-title">{step.title}</div>
                  <div className="lwl-step-sub">{step.subtitle}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
