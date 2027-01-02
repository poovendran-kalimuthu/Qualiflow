import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  Plus,
  ShieldCheck,
  Smartphone,
  TrendingUp,
  WifiOff,
  X,
} from 'lucide-react';
import ikinLogo from '../assets/ikin-navbar-logo.png';
import { handleFormEnterAdvance } from './CustomSelect.jsx';
import PwaInstallModal from './PwaInstallModal.jsx';
import { useMagneticButton } from '../utils/animations.js';
import { promptPwaInstall, usePwaState } from '../utils/pwaManager.js';
import { notifyError, notifyToast } from '../utils/toastBus.js';

const GSI_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';
const REMEMBERED_EMAIL_KEY = 'qms_remembered_email';
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.30';
const APP_COMMIT = typeof __APP_COMMIT__ !== 'undefined' ? __APP_COMMIT__ : 'main';

const SHOWCASE_SLIDES = [
  {
    id: 'inspection',
    headlineAccent: 'Empower',
    headlineSub: 'your quality inspection flow',
    rangeLabel: 'Shift A · Live Dec 2026',
    leftMetricLabel: 'First-Pass Yield',
    leftMetricValue: '98.4%',
    leftMetricDelta: '2.4%',
    rightMetricLabel: 'Needs Inspection',
    rightMetricValue: '12',
    rightMetricUnit: 'Lots Active',
    rightCtaLabel: 'See Queue',
    chartTitle: 'Inspection Throughput',
    points: [
      { label: '01', x: 14, y: 74, calloutTitle: 'IIR/26-27/0102', calloutValue: '1,240 pcs' },
      { label: '02', x: 54, y: 66, calloutTitle: 'FIR/26-27/0089', calloutValue: '980 pcs' },
      { label: '03', x: 96, y: 72, calloutTitle: 'VIR/26-27/0041', calloutValue: '1,120 pcs' },
      { label: '04', x: 138, y: 50, calloutTitle: 'IIR/26-27/0104', calloutValue: '1,680 pcs' },
      { label: '05', x: 180, y: 54, calloutTitle: 'IIR/26-27/0105', calloutValue: '1,540 pcs' },
      { label: '06', x: 222, y: 34, calloutTitle: 'FIR/26-27/0092', calloutValue: '2,180 pcs' },
      { label: '07', x: 264, y: 40, calloutTitle: 'GRN-000472', calloutValue: '1,920 pcs' },
    ],
    defaultPointIdx: 5,
  },
  {
    id: 'release',
    headlineAccent: 'Accelerate',
    headlineSub: 'zero-defect lot releases',
    rangeLabel: 'GRN & Dispatch Gate',
    leftMetricLabel: 'On-Time Release',
    leftMetricValue: '99.1%',
    leftMetricDelta: '1.8%',
    rightMetricLabel: 'Pending Sign-off',
    rightMetricValue: '08',
    rightMetricUnit: 'Approvals',
    rightCtaLabel: 'Review Lots',
    chartTitle: 'Lot Release Velocity',
    points: [
      { label: 'Mon', x: 14, y: 72, calloutTitle: 'GRN Releases', calloutValue: '42 lots' },
      { label: 'Tue', x: 54, y: 56, calloutTitle: 'Dispatch Gate', calloutValue: '58 lots' },
      { label: 'Wed', x: 96, y: 60, calloutTitle: 'Vendor Line', calloutValue: '51 lots' },
      { label: 'Thu', x: 138, y: 42, calloutTitle: 'IIR Cleared', calloutValue: '69 lots' },
      { label: 'Fri', x: 180, y: 46, calloutTitle: 'FIR Approved', calloutValue: '64 lots' },
      { label: 'Sat', x: 222, y: 26, calloutTitle: 'Final Gate', calloutValue: '84 lots' },
      { label: 'Sun', x: 264, y: 32, calloutTitle: 'Zero Holds', calloutValue: '79 lots' },
    ],
    defaultPointIdx: 3,
  },
  {
    id: 'traceability',
    headlineAccent: 'Trace every',
    headlineSub: 'NCR, DRN & CAPA closure',
    rangeLabel: 'Audit-Ready Ledger',
    leftMetricLabel: 'CAPA Closure',
    leftMetricValue: '96.8%',
    leftMetricDelta: '4.1%',
    rightMetricLabel: 'Verified Trace',
    rightMetricValue: '100%',
    rightMetricUnit: 'Linked Lots',
    rightCtaLabel: 'Audit Trail',
    chartTitle: 'Audit Compliance Score',
    points: [
      { label: 'W1', x: 14, y: 68, calloutTitle: 'IIR -> GRN', calloutValue: '94.2%' },
      { label: 'W2', x: 54, y: 60, calloutTitle: 'SPC Verified', calloutValue: '95.8%' },
      { label: 'W3', x: 96, y: 50, calloutTitle: 'NCR Containment', calloutValue: '97.1%' },
      { label: 'W4', x: 138, y: 44, calloutTitle: 'DRN Cleared', calloutValue: '98.0%' },
      { label: 'W5', x: 180, y: 36, calloutTitle: 'DIR Logged', calloutValue: '98.9%' },
      { label: 'W6', x: 222, y: 28, calloutTitle: 'Manager Sign-off', calloutValue: '99.4%' },
      { label: 'W7', x: 264, y: 22, calloutTitle: 'ISO 9001 Sync', calloutValue: '100%' },
    ],
    defaultPointIdx: 4,
  },
];

function buildSmoothCurvePath(points) {
  if (!points.length) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let path = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const cx = ((p0.x + p1.x) / 2).toFixed(1);
    path += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
  }
  return path;
}

function buildAreaPath(points, baselineY = 92) {
  if (!points.length) return '';
  const line = buildSmoothCurvePath(points);
  const last = points[points.length - 1];
  const first = points[0];
  return `${line} L ${last.x} ${baselineY} L ${first.x} ${baselineY} Z`;
}

function GoogleLogo() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

function ShowcasePanel() {
  const [slideIdx, setSlideIdx] = useState(0);
  const [hoveredPointIdx, setHoveredPointIdx] = useState(null);
  const [isPaused, setIsPaused] = useState(false);

  const slide = SHOWCASE_SLIDES[slideIdx];
  const activePointIdx =
    hoveredPointIdx !== null && hoveredPointIdx < slide.points.length
      ? hoveredPointIdx
      : slide.defaultPointIdx;
  const activePoint = slide.points[activePointIdx] || slide.points[0];
  const linePath = buildSmoothCurvePath(slide.points);
  const areaPath = buildAreaPath(slide.points, 92);

  useEffect(() => {
    if (isPaused) return undefined;
    const timer = window.setInterval(() => {
      setHoveredPointIdx(null);
      setSlideIdx((prev) => (prev + 1) % SHOWCASE_SLIDES.length);
    }, 5500);
    return () => window.clearInterval(timer);
  }, [isPaused]);

  const calloutLeftPct = Math.max(16, Math.min(72, (activePoint.x / 278) * 100));

  function handleSelectSlide(idx) {
    setHoveredPointIdx(null);
    setSlideIdx(idx);
  }

  return (
    <aside
      className="login-showcase"
      aria-label="IKIN QMS Capabilities Showcase"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => {
        setIsPaused(false);
        setHoveredPointIdx(null);
      }}
    >
      <div className="login-showcase-orb is-top" aria-hidden="true" />
      <div className="login-showcase-orb is-bottom" aria-hidden="true" />

      <div className="login-showcase-header">
        <div key={slide.id} className="login-hero-copy">
          <h2 className="login-hero-accent">{slide.headlineAccent}</h2>
          <p className="login-hero-sub">{slide.headlineSub}</p>
        </div>

        <div className="login-carousel-dots" role="tablist" aria-label="QMS highlights">
          {SHOWCASE_SLIDES.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={idx === slideIdx}
              aria-label={`Slide ${idx + 1}: ${item.headlineAccent} ${item.headlineSub}`}
              className={`login-carousel-dot ${idx === slideIdx ? 'is-active' : ''}`}
              onClick={() => handleSelectSlide(idx)}
            />
          ))}
        </div>
      </div>

      <div className="login-preview-stage">
        <div className="login-tilted-board" aria-hidden="true">
          <div key={`toolbar-${slide.id}`} className="login-board-toolbar is-slide-anim">
            <span className="login-board-pill">
              <Calendar size={11} />
              <span>{slide.rangeLabel}</span>
            </span>
            <div className="login-board-toolbar-right">
              <span className="login-board-pill is-subtle">
                <span>Export</span>
                <Download size={10} />
              </span>
              <button
                type="button"
                tabIndex={-1}
                className="login-board-plus"
                onClick={() => handleSelectSlide((slideIdx + 1) % SHOWCASE_SLIDES.length)}
                title="Next QMS Preview"
              >
                <Plus size={12} strokeWidth={2.5} />
              </button>
            </div>
          </div>

          <div key={`kpis-${slide.id}`} className="login-board-kpis is-slide-anim">
            <div className="login-kpi-card">
              <span className="login-kpi-label">{slide.leftMetricLabel}</span>
              <strong className="login-kpi-value">{slide.leftMetricValue}</strong>
              <span className="login-kpi-delta">
                <ArrowUpRight size={11} />
                <span>{slide.leftMetricDelta}</span>
              </span>
            </div>

            <div className="login-kpi-card is-highlight">
              <span className="login-kpi-label">
                {slide.rightMetricLabel}
                <AlertCircle size={11} className="login-kpi-info-icon" />
              </span>
              <strong className="login-kpi-value">{slide.rightMetricValue}</strong>
              <div className="login-kpi-footer">
                <span className="login-kpi-unit">{slide.rightMetricUnit}</span>
                <span className="login-kpi-cta">
                  {slide.rightCtaLabel}
                  <ChevronRight size={10} />
                </span>
              </div>
            </div>
          </div>

          <div key={`chart-${slide.id}`} className="login-chart-card is-slide-anim">
            <div className="login-chart-head">
              <span className="login-chart-title">
                <TrendingUp size={12} />
                <span>{slide.chartTitle}</span>
              </span>
              <span className="login-chart-live-tag">IIR · FIR · VIR</span>
            </div>

            <div className="login-chart-canvas">
              <div
                className="login-chart-tooltip"
                style={{ left: `${calloutLeftPct}%` }}
              >
                <span className="login-chart-tooltip-date">{activePoint.calloutTitle}</span>
                <strong className="login-chart-tooltip-val">{activePoint.calloutValue}</strong>
              </div>

              <svg
                viewBox="0 0 278 96"
                className="login-chart-svg"
              >
                <defs>
                  <linearGradient id="loginChartAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#6366f1" stopOpacity="0.22" />
                    <stop offset="100%" stopColor="#6366f1" stopOpacity="0.01" />
                  </linearGradient>
                </defs>

                <line x1="8" y1="30" x2="270" y2="30" className="login-chart-grid" />
                <line x1="8" y1="58" x2="270" y2="58" className="login-chart-grid" />
                <line x1="8" y1="86" x2="270" y2="86" className="login-chart-grid" />

                <line
                  x1={activePoint.x}
                  y1={activePoint.y}
                  x2={activePoint.x}
                  y2="90"
                  className="login-chart-guide"
                />

                <path d={areaPath} fill="url(#loginChartAreaGrad)" />
                <path d={linePath} fill="none" className="login-chart-line" />

                <circle
                  cx={activePoint.x}
                  cy={activePoint.y}
                  r="6"
                  className="login-chart-dot-halo"
                />
                <circle
                  cx={activePoint.x}
                  cy={activePoint.y}
                  r="3.2"
                  className="login-chart-dot"
                />

                {slide.points.map((pt, idx) => (
                  <circle
                    key={pt.label}
                    cx={pt.x}
                    cy={pt.y}
                    r="11"
                    fill="transparent"
                    style={{ cursor: 'pointer' }}
                    onMouseEnter={() => setHoveredPointIdx(idx)}
                  />
                ))}
              </svg>

              <div className="login-chart-axis">
                {slide.points.map((pt, idx) => (
                  <span
                    key={pt.label}
                    className={idx === activePointIdx ? 'is-active' : ''}
                  >
                    {pt.label}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}

function LoginInfoModal({ mode, health, authConfig, onClose }) {
  useEffect(() => {
    if (!mode) return undefined;
    function onKeyDown(e) {
      if (e.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode, onClose]);

  if (!mode) return null;

  const dbConnected = health?.database === 'connected';
  const apiHealthy = Boolean(health?.status && health.status !== 'error');

  return (
    <div
      className="login-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="login-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {mode === 'tour' ? (
        <div className="login-modal-card is-video">
          <div className="login-modal-head">
            <div>
              <h3 id="login-modal-title">IKIN QMS Workspace Overview</h3>
              <p>End-to-end Inward, Final Device &amp; Vendor Line Quality Control</p>
            </div>
            <button
              type="button"
              className="login-modal-close"
              onClick={onClose}
              aria-label="Close video tour"
            >
              <X size={18} />
            </button>
          </div>
          <div className="login-tour-video-wrap">
            <video
              controls
              autoPlay
              muted
              playsInline
              preload="metadata"
              poster="/media/ikin-qms-login-promo-poster.jpg"
              className="login-tour-video"
            >
              <source src="/media/ikin-qms-login-promo.webm" type="video/webm" />
              <source src="/media/ikin-qms-login-promo.mp4" type="video/mp4" />
            </video>
          </div>
        </div>
      ) : (
        <div className={`login-modal-card ${mode === 'privacy' ? 'is-policy' : ''}`}>
          <div className="login-modal-head">
            <div>
              <h3 id="login-modal-title">
                {mode === 'privacy'
                  ? 'Privacy Policy'
                  : mode === 'status'
                    ? 'Live System & Auth Status'
                    : mode === 'policy'
                      ? 'Quality Compliance & Access Policy'
                      : 'Sign-In & Dual Login Guide'}
              </h3>
              <p>
                {mode === 'privacy'
                  ? 'Qualiflow – Quality Management System (QMS) · Effective Date: 30 December 2026'
                  : 'IKIN Quality Management System · SectorQube'}
              </p>
            </div>
            <button
              type="button"
              className="login-modal-close"
              onClick={onClose}
              aria-label="Close dialog"
            >
              <X size={18} />
            </button>
          </div>

          <div className="login-modal-body">
            {mode === 'status' && (
              <div className="login-status-grid">
                <div className="login-status-item">
                  <span>API Service</span>
                  <strong className={apiHealthy ? 'is-ok' : 'is-warn'}>
                    {apiHealthy ? 'Operational' : 'Checking...'}
                  </strong>
                </div>
                <div className="login-status-item">
                  <span>MongoDB Database</span>
                  <strong className={dbConnected ? 'is-ok' : 'is-warn'}>
                    {dbConnected ? 'Connected' : health?.database || 'Connecting'}
                  </strong>
                </div>
                <div className="login-status-item">
                  <span>Google OAuth SSO</span>
                  <strong className={authConfig?.oauthConfigured ? 'is-ok' : 'is-muted'}>
                    {authConfig?.oauthConfigured ? 'Configured & Ready' : 'Not Configured'}
                  </strong>
                </div>
                <div className="login-status-item">
                  <span>Email &amp; Password Auth</span>
                  <strong className="is-ok">Enabled</strong>
                </div>
                <div className="login-status-item">
                  <span>Release Build</span>
                  <strong>{`v${APP_VERSION} (${APP_COMMIT})`}</strong>
                </div>
              </div>
            )}

            {mode === 'help' && (
              <div className="login-help-list">
                <div className="login-help-item">
                  <ShieldCheck size={16} />
                  <div>
                    <strong>Google OAuth First-Time Users</strong>
                    <p>
                      Sign in with your Google work account first. You can set a local password
                      inside <b>My Account → Password Settings</b> to enable dual login anytime.
                    </p>
                  </div>
                </div>
                <div className="login-help-item">
                  <Lock size={16} />
                  <div>
                    <strong>Forgot Password / Locked Account</strong>
                    <p>
                      Contact your QMS Administrator or QC Manager to reset credentials in{' '}
                      <b>Administration → User Management</b>.
                    </p>
                  </div>
                </div>
                <div className="login-help-item">
                  <Activity size={16} />
                  <div>
                    <strong>Fast Keyboard Entry</strong>
                    <p>
                      Press <b>Enter</b> in the Email field to jump directly to Password, and press{' '}
                      <b>Enter</b> again to sign in immediately.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {mode === 'privacy' && (
              <div className="login-policy-doc">
                <div className="login-policy-meta">
                  <span>
                    <strong>Effective Date:</strong> 30 December 2026
                  </span>
                  <span>
                    <strong>Last Updated:</strong> 30 December 2026
                  </span>
                </div>

                <section>
                  <h4>1. Introduction</h4>
                  <p>
                    Welcome to Qualiflow, a Quality Management System (QMS) designed to manage and
                    streamline quality-related operations, inspections, approvals, non-conformance
                    reports, vendor management, and other organizational quality processes.
                  </p>
                  <p>
                    This Privacy Policy explains how Qualiflow collects, uses, stores, processes,
                    and protects information when users access and use our platform.
                  </p>
                  <p>
                    By accessing or using Qualiflow, you acknowledge that you have read and
                    understood this Privacy Policy.
                  </p>
                </section>

                <section>
                  <h4>2. Information We Collect</h4>
                  <p>Qualiflow may collect and process the following categories of information:</p>

                  <h5>2.1 Personal Information</h5>
                  <ul>
                    <li>Full name and employee identification.</li>
                    <li>Email address.</li>
                    <li>Contact information.</li>
                    <li>Department and designation.</li>
                    <li>User role and access permissions.</li>
                    <li>Authentication credentials and login information.</li>
                  </ul>

                  <h5>2.2 Quality Management Information</h5>
                  <ul>
                    <li>Inspection reports and inspection results.</li>
                    <li>Incoming Inspection Reports (IIR).</li>
                    <li>Goods Receipt Notes (GRN).</li>
                    <li>Non-Conformance Reports (NCR).</li>
                    <li>Delivery Rejection Notes (DRN).</li>
                    <li>Vendor and supplier information.</li>
                    <li>Product details and identification numbers.</li>
                    <li>Approval and rejection records.</li>
                    <li>Quality-related remarks and supporting documents.</li>
                  </ul>

                  <h5>2.3 Technical Information</h5>
                  <ul>
                    <li>Login timestamps and session information.</li>
                    <li>Browser and device information.</li>
                    <li>IP addresses and access logs.</li>
                    <li>System activity and audit logs.</li>
                  </ul>
                </section>

                <section>
                  <h4>3. How We Use Your Information</h4>
                  <p>The collected information is used for the following purposes:</p>
                  <ul>
                    <li>Providing secure access to the QMS platform.</li>
                    <li>Managing employee accounts and user permissions.</li>
                    <li>Processing quality inspections and reports.</li>
                    <li>Managing product acceptance and rejection workflows.</li>
                    <li>Tracking approvals and pending activities.</li>
                    <li>Maintaining vendor quality records.</li>
                    <li>Generating operational and analytical reports.</li>
                    <li>Maintaining audit trails and accountability.</li>
                    <li>Identifying technical issues and improving system performance.</li>
                    <li>Preventing unauthorized access and misuse.</li>
                  </ul>
                </section>

                <section>
                  <h4>4. Data Storage and Security</h4>
                  <p>
                    Qualiflow implements appropriate technical and organizational security measures
                    to protect information against unauthorized access, alteration, disclosure,
                    loss, or destruction.
                  </p>
                  <p>Security measures may include:</p>
                  <ul>
                    <li>Secure authentication mechanisms.</li>
                    <li>Role-Based Access Control (RBAC).</li>
                    <li>Encrypted communication using HTTPS.</li>
                    <li>Protected database access.</li>
                    <li>Secure session management.</li>
                    <li>Audit logging and activity monitoring.</li>
                    <li>Restricted access to organizational information.</li>
                  </ul>
                  <p>
                    Although reasonable security measures are implemented, no internet-based system
                    can guarantee absolute security.
                  </p>
                </section>

                <section>
                  <h4>5. Data Sharing and Disclosure</h4>
                  <p>Qualiflow does not sell personal information to third parties.</p>
                  <p>Information may be shared only when necessary for:</p>
                  <ul>
                    <li>Authorized organizational operations.</li>
                    <li>System hosting and infrastructure services.</li>
                    <li>Database and application maintenance.</li>
                    <li>Legal and regulatory compliance.</li>
                    <li>Security investigations and incident prevention.</li>
                  </ul>
                  <p>
                    Access to information is restricted according to assigned user roles and
                    organizational authorization.
                  </p>
                </section>

                <section>
                  <h4>6. User Responsibilities</h4>
                  <p>Users are responsible for:</p>
                  <ul>
                    <li>Maintaining the confidentiality of their login credentials.</li>
                    <li>Not sharing accounts or authentication details.</li>
                    <li>Accessing only information authorized for their roles.</li>
                    <li>Providing accurate information when using the system.</li>
                    <li>Reporting suspicious activities or unauthorized access.</li>
                    <li>Logging out after completing their activities on shared devices.</li>
                  </ul>
                </section>

                <section>
                  <h4>7. Data Retention</h4>
                  <p>
                    Information is retained for as long as necessary to support organizational
                    operations, quality management requirements, audit purposes, and applicable
                    legal obligations.
                  </p>
                  <p>
                    Inspection records, approval histories, rejection records, and audit trails may
                    be retained according to the organization&apos;s data retention policies.
                  </p>
                </section>

                <section>
                  <h4>8. Cookies and Session Management</h4>
                  <p>
                    Qualiflow may use cookies, browser storage, and session-related technologies to:
                  </p>
                  <ul>
                    <li>Maintain authenticated sessions.</li>
                    <li>Improve application performance.</li>
                    <li>Remember user preferences.</li>
                    <li>Protect authenticated operations.</li>
                  </ul>
                  <p>
                    Users may manage browser storage and cookie settings through their browser.
                    However, disabling certain technologies may affect application functionality.
                  </p>
                </section>

                <section>
                  <h4>9. Third-Party Services</h4>
                  <p>
                    Qualiflow may utilize third-party infrastructure and services for hosting,
                    database management, authentication, communication, and application
                    functionality.
                  </p>
                  <p>
                    Such services may process information as required to provide their respective
                    services and are subject to their applicable privacy and security policies.
                  </p>
                </section>

                <section>
                  <h4>10. User Rights and Data Requests</h4>
                  <p>
                    Subject to applicable laws and organizational policies, users may request:
                  </p>
                  <ul>
                    <li>Access to their personal information.</li>
                    <li>Correction of inaccurate information.</li>
                    <li>Clarification regarding the processing of their information.</li>
                    <li>Deletion of personal information where legally and operationally permissible.</li>
                    <li>Assistance regarding privacy-related concerns.</li>
                  </ul>
                  <p>
                    Requests involving official quality records may require authorization from the
                    organization&apos;s administrator.
                  </p>
                </section>

                <section>
                  <h4>11. Children&apos;s Privacy</h4>
                  <p>
                    Qualiflow is an organizational business application and is not intended for use
                    by children.
                  </p>
                  <p>
                    The platform does not knowingly collect personal information from children for
                    independent use.
                  </p>
                </section>

                <section>
                  <h4>12. Changes to This Privacy Policy</h4>
                  <p>
                    We reserve the right to update this Privacy Policy when necessary to reflect
                    changes in system functionality, organizational requirements, security
                    practices, or applicable legal obligations.
                  </p>
                  <p>
                    Updated versions will be published within the Qualiflow platform with a revised
                    effective date.
                  </p>
                </section>

                <section>
                  <h4>13. Contact Information</h4>
                  <p>
                    For questions, concerns, or requests relating to this Privacy Policy or the
                    processing of personal information, please contact the organization&apos;s
                    authorized administrator or IT department.
                  </p>
                  <div className="login-policy-contact">
                    <div>
                      <strong>Application:</strong> Qualiflow – Quality Management System
                    </div>
                    <div>
                      <strong>Privacy Contact:</strong> Organization Administrator
                    </div>
                  </div>
                </section>

                <p className="login-policy-ack">
                  By using Qualiflow, users acknowledge that their information may be processed for
                  authorized quality management, operational, security, and administrative
                  purposes as described in this Privacy Policy.
                </p>
              </div>
            )}

            {mode === 'policy' && (
              <div className="login-help-list">
                <div className="login-help-item">
                  <ShieldCheck size={16} />
                  <div>
                    <strong>Role-Based Inspection Isolation</strong>
                    <p>
                      Sessions enforce strict RBAC scoping across QC Inspectors, QC Engineers, Vendor
                      Line Engineers, Managers, and Administrators.
                    </p>
                  </div>
                </div>
                <div className="login-help-item">
                  <Activity size={16} />
                  <div>
                    <strong>Full Audit Traceability</strong>
                    <p>
                      Every IIR, FIR, VIR, GRN closure, NCR CAPA, and DRN disposition records user
                      attribution and ISO-aligned timestamps.
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function LoginScreen({
  authConfig,
  health = null,
  error,
  submitting,
  onGoogleCredential,
  onPasswordSubmit,
}) {
  const tokenClientRef = useRef(null);
  const [gsiReady, setGsiReady] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [email, setEmail] = useState(() => {
    try {
      return window.localStorage.getItem(REMEMBERED_EMAIL_KEY) || '';
    } catch {
      return '';
    }
  });
  const [rememberEmail, setRememberEmail] = useState(() => {
    try {
      return Boolean(window.localStorage.getItem(REMEMBERED_EMAIL_KEY));
    } catch {
      return false;
    }
  });
  const [emailTouched, setEmailTouched] = useState(false);
  const [password, setPassword] = useState('');
  const [modalMode, setModalMode] = useState('');
  const [showInstallModal, setShowInstallModal] = useState(false);
  const magneticSubmit = useMagneticButton();
  const pwa = usePwaState();

  async function handleLoginInstallClick() {
    if (pwa.canPromptInstall) {
      const res = await promptPwaInstall();
      if (res.status === 'accepted') {
        notifyToast({
          type: 'success',
          title: 'IKIN QMS Installed',
          message: 'Launch IKIN QMS anytime from your Start menu or Home screen.',
        });
        return;
      }
    }
    setShowInstallModal(true);
  }

  useEffect(() => {
    if (!authConfig?.oauthConfigured || !authConfig?.googleClientId) {
      return undefined;
    }

    let cancelled = false;

    function initTokenClient() {
      if (cancelled || !window.google?.accounts?.oauth2) {
        return;
      }
      tokenClientRef.current = window.google.accounts.oauth2.initTokenClient({
        client_id: authConfig.googleClientId,
        scope: 'openid email profile',
        callback: (response) => {
          if (response?.error) {
            notifyError(
              response.error_description || 'Google sign-in was cancelled.',
              'Google Sign-In'
            );
            return;
          }
          if (response?.access_token) {
            onGoogleCredential({ accessToken: response.access_token });
          }
        },
      });
      setGsiReady(true);
    }

    const existing = document.querySelector(`script[src="${GSI_SCRIPT_SRC}"]`);
    if (existing && window.google?.accounts?.oauth2) {
      initTokenClient();
      return () => {
        cancelled = true;
      };
    }

    const script = existing || document.createElement('script');
    if (!existing) {
      script.src = GSI_SCRIPT_SRC;
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }

    const handleLoad = () => initTokenClient();
    const handleError = () => {
      if (!cancelled) {
        notifyError(
          'Unable to load Google OAuth script. Check your network connection.',
          'Google Sign-In'
        );
      }
    };

    script.addEventListener('load', handleLoad);
    script.addEventListener('error', handleError);

    return () => {
      cancelled = true;
      script.removeEventListener('load', handleLoad);
      script.removeEventListener('error', handleError);
    };
  }, [authConfig, onGoogleCredential]);

  function persistRememberedEmail(cleanEmail, shouldRemember) {
    try {
      if (shouldRemember && cleanEmail) {
        window.localStorage.setItem(REMEMBERED_EMAIL_KEY, cleanEmail);
      } else {
        window.localStorage.removeItem(REMEMBERED_EMAIL_KEY);
      }
    } catch {
      // Ignore storage quota / privacy mode restrictions
    }
  }

  function handleRememberChange(checked) {
    setRememberEmail(checked);
    persistRememberedEmail(String(email || '').trim(), checked);
  }

  function handleGoogleClick() {
    if (!tokenClientRef.current) {
      notifyError(
        'Google sign-in is still initializing. Please try again.',
        'Google Sign-In'
      );
      return;
    }
    tokenClientRef.current.requestAccessToken({ prompt: 'select_account' });
  }

  function updateCapsLockState(e) {
    if (typeof e.getModifierState === 'function') {
      setCapsLockOn(e.getModifierState('CapsLock'));
    }
  }

  async function handleFormSubmit(e) {
    e.preventDefault();
    setEmailTouched(true);
    const cleanEmail = String(email || '').trim();
    if (!cleanEmail) {
      notifyError('Enter your email address to log in.', 'Sign-in Required');
      return;
    }
    if (!EMAIL_PATTERN.test(cleanEmail)) {
      notifyError('Enter a valid email address.', 'Invalid Email');
      return;
    }
    if (!password || password.length < 6) {
      notifyError('Password must be at least 6 characters.', 'Password Required');
      return;
    }
    persistRememberedEmail(cleanEmail, rememberEmail);
    await onPasswordSubmit({ email: cleanEmail, password });
  }

  const trimmedEmail = String(email || '').trim();
  const isEmailValid = EMAIL_PATTERN.test(trimmedEmail);
  const inlineEmailError =
    emailTouched && trimmedEmail.length > 0 && !isEmailValid
      ? 'Enter a valid work email (e.g. name@sectorqube.com)'
      : '';
  const googleButtonDisabled =
    !authConfig?.oauthConfigured || !gsiReady || submitting;
  const suggestsGoogle = Boolean(
    error && String(error).toLowerCase().includes('sign in with google')
  );

  return (
    <main className="login-page">
      <div className="login-shell">
        <ShowcasePanel />

        <section className="login-pane" aria-label="Sign in to IKIN QMS">
          <div className="login-pane-inner">
            <div className="login-brand-wrap">
              <img src={ikinLogo} alt="IKIN QMS" className="login-brand-logo" />
            </div>

            <div className="login-header">
              <h1 className="login-title">Sign In</h1>
              <p className="login-subtitle">
                Please log in to continue to your quality workspace.
              </p>
              {!pwa.isOnline && (
                <div className="login-offline-pill" role="status">
                  <WifiOff size={13} aria-hidden="true" />
                  <span>You are offline · Reconnect to sign in</span>
                </div>
              )}
            </div>

            <form
              className="login-form"
              noValidate
              data-enter-skip-optional="true"
              onSubmit={handleFormSubmit}
              onKeyDown={(e) => handleFormEnterAdvance(e, { submitOnLast: true })}
            >
              <div className={`auth-field login-field ${inlineEmailError ? 'has-error' : ''}`}>
                <label htmlFor="auth-email">Email</label>
                <div className="login-input-wrap">
                  <Mail size={16} className="login-input-icon" aria-hidden="true" />
                  <input
                    id="auth-email"
                    type="email"
                    autoComplete="email"
                    placeholder="name@sectorqube.com"
                    value={email}
                    onChange={(e) => {
                      const nextEmail = e.target.value;
                      setEmail(nextEmail);
                      if (rememberEmail) {
                        persistRememberedEmail(nextEmail.trim(), true);
                      }
                    }}
                    onBlur={() => setEmailTouched(true)}
                    aria-invalid={Boolean(inlineEmailError)}
                    required
                  />
                  {isEmailValid && (
                    <CheckCircle2
                      size={16}
                      className="login-input-valid"
                      aria-label="Valid email format"
                    />
                  )}
                </div>
                {inlineEmailError && (
                  <span className="login-field-hint" role="alert">
                    {inlineEmailError}
                  </span>
                )}
              </div>

              <div className="auth-field login-field">
                <div className="login-label-row">
                  <label htmlFor="auth-password">Password</label>
                  <div className="login-label-meta">
                    {capsLockOn && (
                      <span className="login-caps-badge" role="status">
                        Caps Lock ON
                      </span>
                    )}
                  </div>
                </div>
                <div className="login-input-wrap">
                  <Lock size={16} className="login-input-icon" aria-hidden="true" />
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    onKeyDown={updateCapsLockState}
                    onKeyUp={updateCapsLockState}
                    onFocus={updateCapsLockState}
                    onBlur={() => setCapsLockOn(false)}
                    required
                    minLength={6}
                  />
                  <button
                    type="button"
                    className="login-eye-btn"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    title={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
              </div>

              <div className="login-remember-row">
                <label className="login-checkbox-label" htmlFor="auth-remember-email">
                  <input
                    id="auth-remember-email"
                    type="checkbox"
                    data-optional="true"
                    checked={rememberEmail}
                    onChange={(e) => handleRememberChange(e.target.checked)}
                  />
                  <span>Remember work email</span>
                </label>
              </div>

              <button
                type="submit"
                className="login-submit-btn qms-magnetic-btn"
                disabled={submitting}
                {...magneticSubmit}
              >
                {submitting ? (
                  <>
                    <Loader2 size={17} className="login-spin" aria-hidden="true" />
                    <span>Signing in...</span>
                  </>
                ) : (
                  <span>Login</span>
                )}
              </button>
            </form>

            <div className="login-divider" aria-hidden="true">
              <span>or continue with</span>
            </div>

            <button
              type="button"
              className={`login-google-btn ${suggestsGoogle ? 'is-recommended' : ''}`}
              disabled={googleButtonDisabled}
              onClick={handleGoogleClick}
              title={
                !authConfig?.oauthConfigured
                  ? 'Set GOOGLE_CLIENT_ID in .env to enable Google login'
                  : 'Sign in with your Google Workspace account'
              }
            >
              <GoogleLogo />
              <span>
                {!authConfig?.oauthConfigured
                  ? 'Google Sign-In (Not Configured)'
                  : !gsiReady
                    ? 'Initializing Google Sign-In...'
                    : 'Continue with Google'}
              </span>
            </button>
          </div>

          <footer className="login-pane-footer" aria-label="Workspace version and privacy policy">
            <span
              className="login-footer-version"
              title={`Build ${APP_COMMIT}`}
            >
              {`IKIN QMS - v${APP_VERSION}`}
            </span>

            <div className="login-footer-links">
              {!pwa.isStandalone && (
                <button
                  type="button"
                  className={`login-footer-install ${pwa.canPromptInstall ? 'is-ready' : ''}`}
                  onClick={handleLoginInstallClick}
                  title={
                    pwa.canPromptInstall
                      ? 'Install IKIN QMS directly on this device'
                      : 'View Android & Windows app installation steps'
                  }
                >
                  <Smartphone size={13} aria-hidden="true" />
                  <span>Install App</span>
                </button>
              )}

              <button
                type="button"
                className="login-footer-privacy"
                onClick={() => setModalMode('privacy')}
              >
                Privacy Policy
              </button>
            </div>
          </footer>
        </section>
      </div>

      <p className="login-dev-credit">
        Crafted by{' '}
        <a
          href="https://poovendran.in"
          target="_blank"
          rel="noopener noreferrer"
          className="login-dev-credit-link"
        >
          Poovendran.in
        </a>{' '}
        and Team
      </p>

      <LoginInfoModal
        mode={modalMode}
        health={health}
        authConfig={authConfig}
        onClose={() => setModalMode('')}
      />
      {showInstallModal && (
        <PwaInstallModal pwa={pwa} onClose={() => setShowInstallModal(false)} />
      )}
    </main>
  );
}
