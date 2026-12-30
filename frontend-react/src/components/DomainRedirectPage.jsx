import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, ExternalLink, ShieldCheck } from 'lucide-react';
import ikinLogo from '../assets/ikin-navbar-logo.png';
import redirectIllustration from '../assets/domain-redirect.svg';

const NEW_ORIGIN = 'https://ikinqms.poovendran.in';
const REDIRECT_DELAY_SECONDS = 4;

export function shouldRedirectLegacyDomain() {
  if (typeof window === 'undefined') return false;
  return window.location.hostname.toLowerCase() === 'qualiflow-iota.vercel.app';
}

export default function DomainRedirectPage() {
  const [secondsLeft, setSecondsLeft] = useState(REDIRECT_DELAY_SECONDS);

  const targetUrl = useMemo(() => {
    if (typeof window === 'undefined') return NEW_ORIGIN;
    const { pathname = '/', search = '', hash = '' } = window.location;
    return `${NEW_ORIGIN}${pathname}${search}${hash}`;
  }, []);

  useEffect(() => {
    document.title = 'Moving to ikinqms.poovendran.in — IKIN QMS';
  }, []);

  useEffect(() => {
    if (secondsLeft <= 0) {
      window.location.replace(targetUrl);
      return undefined;
    }
    const timer = window.setTimeout(() => {
      setSecondsLeft((prev) => prev - 1);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [secondsLeft, targetUrl]);

  const progressPct = Math.round(
    ((REDIRECT_DELAY_SECONDS - secondsLeft) / REDIRECT_DELAY_SECONDS) * 100
  );

  return (
    <main className="domain-redirect-page">
      <section className="domain-redirect-card" aria-labelledby="domain-redirect-title">
        <div className="domain-redirect-brand">
          <img src={ikinLogo} alt="IKIN QMS" className="domain-redirect-logo" />
        </div>

        <div className="domain-redirect-art">
          <img
            src={redirectIllustration}
            alt="Domain migration illustration"
            className="domain-redirect-svg"
          />
        </div>

        <span className="domain-redirect-badge">
          <ShieldCheck size={13} aria-hidden="true" />
          <span>Official Domain Migration</span>
        </span>

        <h1 id="domain-redirect-title" className="domain-redirect-title">
          IKIN QMS has moved to a new home
        </h1>

        <p className="domain-redirect-copy">
          The legacy address <code>qualiflow-iota.vercel.app</code> now redirects to our official
          domain. Please update your bookmarks to continue accessing your quality workspace.
        </p>

        <div className="domain-redirect-route-box" aria-label="Domain redirection path">
          <span className="domain-redirect-old">qualiflow-iota.vercel.app</span>
          <ArrowRight size={15} className="domain-redirect-arrow" aria-hidden="true" />
          <a href={targetUrl} className="domain-redirect-new">
            ikinqms.poovendran.in
          </a>
        </div>

        <div className="domain-redirect-progress-wrap" aria-live="polite">
          <div className="domain-redirect-progress-track" aria-hidden="true">
            <div
              className="domain-redirect-progress-fill"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <span className="domain-redirect-countdown">
            {secondsLeft > 0
              ? `Redirecting automatically in ${secondsLeft}s...`
              : 'Redirecting now...'}
          </span>
        </div>

        <div className="domain-redirect-actions">
          <a href={targetUrl} className="domain-redirect-btn">
            <span>Continue to ikinqms.poovendran.in</span>
            <ExternalLink size={15} aria-hidden="true" />
          </a>
        </div>
      </section>
    </main>
  );
}
