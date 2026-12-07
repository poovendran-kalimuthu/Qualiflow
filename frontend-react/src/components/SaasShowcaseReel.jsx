import { useRef, useState } from 'react';
import { Pause, Play, Volume2, VolumeX } from 'lucide-react';
import ikinLogo from '../assets/ikin-logo.png';

const VIDEO_CHAPTERS = [
  { step: '01', label: 'Overview', time: 0 },
  { step: '02', label: 'Tasks & Tracks', time: 4.2 },
  { step: '03', label: 'Inspections', time: 8.2 },
  { step: '04', label: 'NCR & DRN', time: 13.2 },
  { step: '05', label: 'Approvals', time: 18.2 },
  { step: '06', label: 'Trace & DIR', time: 22.2 },
];

export default function SaasShowcaseReel() {
  const videoRef = useRef(null);
  const [playing, setPlaying] = useState(true);
  const [muted, setMuted] = useState(true);
  const [progressPct, setProgressPct] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(33.8);
  const [videoFailed, setVideoFailed] = useState(false);

  const activeChapterIdx = VIDEO_CHAPTERS.reduce(
    (acc, ch, idx) => (currentTime + 0.15 >= ch.time ? idx : acc),
    0
  );

  function togglePlayback() {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      vid.play().catch(() => { });
      setPlaying(true);
    } else {
      vid.pause();
      setPlaying(false);
    }
  }

  function seekToTime(targetSec) {
    const vid = videoRef.current;
    if (!vid) return;
    const total = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : duration;
    const clamped = Math.max(0, Math.min(total, targetSec));
    vid.currentTime = clamped;
    setCurrentTime(clamped);
    setProgressPct((clamped / total) * 100);
    if (vid.paused) {
      vid.play().catch(() => { });
      setPlaying(true);
    }
  }

  function handleProgressBarClick(e) {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const vid = videoRef.current;
    const total = vid && Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : duration;
    seekToTime(ratio * total);
  }

  return (
    <aside className="auth-showcase" aria-label="ikin QMS Product Intro Video">
      <div className="auth-showcase-glow is-top" aria-hidden="true" />
      <div className="auth-showcase-glow is-bottom" aria-hidden="true" />

      <div className="auth-showcase-top">
        <div className="auth-showcase-brand">
          <img src={ikinLogo} alt="ikin" className="auth-showcase-logo" />
          <span className="auth-showcase-wordmark">ikin QMS</span>
          <span className="auth-showcase-pill">Sectorqube Technolabs</span>
        </div>

        <h2 className="auth-showcase-heading">
          Inspect smarter.
          <br />
          Approve with zero gaps.
        </h2>
        <p className="auth-showcase-copy">
          Unified Quality Management System covering Incoming (IIR), Device (FIR), Vendor-Line
          (VIR), NCR/CAPA, Daily QC Work Logs, and end-to-end lot traceability.
        </p>
      </div>

      {/* Real Rendered MP4 SaaS Intro Video Player */}
      <div className="saas-reel-frame">
        <div className="saas-reel-topbar">
          <div className="saas-reel-dots" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <span className="saas-reel-tag">
            {VIDEO_CHAPTERS[activeChapterIdx]?.step || '01'} / 06 ·{' '}
            {VIDEO_CHAPTERS[activeChapterIdx]?.label || 'Product Tour'}
          </span>
          <button
            type="button"
            className="saas-mute-btn"
            aria-label={muted ? 'Unmute intro video' : 'Mute intro video'}
            onClick={() => {
              const nextMuted = !muted;
              setMuted(nextMuted);
              if (videoRef.current) videoRef.current.muted = nextMuted;
            }}
          >
            {muted ? <VolumeX size={13} aria-hidden="true" /> : <Volume2 size={13} aria-hidden="true" />}
            <span>{muted ? 'MUTED' : 'SOUND'}</span>
          </button>
        </div>

        <div className="saas-video-wrap" onClick={togglePlayback}>
          {!videoFailed ? (
            <video
              ref={videoRef}
              className="saas-video-player"
              autoPlay
              loop
              muted={muted}
              playsInline
              preload="auto"
              onLoadedMetadata={(e) => {
                const dur = e.currentTarget.duration;
                if (Number.isFinite(dur) && dur > 0) setDuration(dur);
              }}
              onLoadedData={() => setVideoFailed(false)}
              onTimeUpdate={(e) => {
                const cur = e.currentTarget.currentTime;
                const dur = e.currentTarget.duration || duration || 33.8;
                setCurrentTime(cur);
                setProgressPct(Math.min(100, (cur / dur) * 100));
              }}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onError={() => setVideoFailed(true)}
            >
              <source src="/media/ikin-qms-login-landscape.webm" type="video/webm" />
              <source
                src="/media/ikin-qms-login-landscape.mp4"
                type="video/mp4"
                onError={() => setVideoFailed(true)}
              />
            </video>
          ) : (
            <div className="saas-video-fallback">
              <strong>ikin QMS Product Tour</strong>
              <span>Incoming · Device · Vendor-Line · NCR/CAPA · DIR · Traceability</span>
            </div>
          )}
        </div>

        <div className="saas-reel-chapters" role="tablist" aria-label="Intro video chapters">
          {VIDEO_CHAPTERS.map((ch, idx) => (
            <button
              key={ch.step}
              type="button"
              role="tab"
              aria-selected={idx === activeChapterIdx}
              className={`saas-chapter-btn ${idx === activeChapterIdx ? 'is-active' : ''}`}
              onClick={() => seekToTime(ch.time)}
            >
              <span>{ch.step}</span>
              <small>{ch.label}</small>
            </button>
          ))}
        </div>
      </div>

      {/* Bottom Video Controls Bar */}
      <div className="auth-showcase-footer">
        <div className="saas-player-bar">
          <button
            type="button"
            className="saas-play-toggle"
            aria-label={playing ? 'Pause intro video' : 'Play intro video'}
            onClick={togglePlayback}
          >
            {playing ? (
              <Pause size={18} fill="currentColor" />
            ) : (
              <Play size={18} fill="currentColor" />
            )}
          </button>

          <div
            className="saas-progress-track is-clickable"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progressPct)}
            aria-label="Intro video progress"
            onClick={handleProgressBarClick}
          >
            <div className="saas-progress-fill" style={{ width: `${progressPct}%` }} />
          </div>
        </div>

        <p className="auth-showcase-legal">
          &copy; {new Date().getFullYear()} Sectorqube Technolabs Pvt. Ltd. · Quality Management
          System
        </p>
      </div>
    </aside>
  );
}
