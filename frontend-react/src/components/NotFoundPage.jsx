import { ArrowLeft, Compass, Home } from 'lucide-react';

/**
 * Handcrafted inline SVG matching the 404 space rocket & astronaut illustration.
 */
export function SpaceNotFoundSvg() {
  return (
    <svg
      className="notfound-svg"
      viewBox="0 0 420 300"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="404 Page Not Found space illustration"
    >
      <defs>
        <linearGradient id="nfRocketBody" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#c7dbff" />
          <stop offset="55%" stopColor="#93b7ff" />
          <stop offset="100%" stopColor="#6c99ff" />
        </linearGradient>
        <linearGradient id="nfFlameOuter" x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#2563eb" />
          <stop offset="100%" stopColor="#60a5fa" />
        </linearGradient>
        <linearGradient id="nfSuit" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#eff6ff" />
          <stop offset="100%" stopColor="#c7d8fe" />
        </linearGradient>
      </defs>

      {/* Subtle twinkling background stars & dots */}
      <circle className="nf-star" cx="56" cy="48" r="3" fill="#cbd5e1" opacity="0.65" />
      <circle className="nf-star is-delay" cx="152" cy="36" r="2.2" fill="#bfdbfe" opacity="0.85" />
      <circle cx="80" cy="88" r="3.4" fill="#e2e8f0" />
      <circle cx="46" cy="144" r="2.5" fill="#bfdbfe" />
      <circle className="nf-star" cx="44" cy="242" r="2.5" fill="#cbd5e1" opacity="0.7" />
      <circle cx="176" cy="252" r="5" fill="#e2e8f0" />
      <circle cx="238" cy="258" r="2" fill="#cbd5e1" />
      <circle className="nf-star is-delay" cx="384" cy="196" r="2.8" fill="#cbd5e1" opacity="0.7" />
      <circle cx="322" cy="264" r="2.2" fill="#e2e8f0" />
      <circle cx="344" cy="36" r="2.2" fill="#bfdbfe" opacity="0.85" />

      {/* Top-left cratered Moon */}
      <g className="nf-planet-float">
        <circle cx="114" cy="54" r="20" fill="#a8c7ff" />
        <path
          d="M126 38 A20 20 0 0 1 102 70 A20 20 0 0 0 126 38 Z"
          fill="#8eb4ff"
          opacity="0.55"
        />
        <circle cx="106" cy="48" r="3.4" fill="#82abff" opacity="0.7" />
        <circle cx="120" cy="59" r="4.6" fill="#82abff" opacity="0.65" />
        <circle cx="109" cy="63" r="2.1" fill="#82abff" opacity="0.6" />
      </g>

      {/* Bold 404 Numerals */}
      <g fill="#3b7bff">
        {/* Left 4 */}
        <path d="M111 114H136V161H151V182H136V198H112V182H62V161L111 114ZM112 161V135L85 161H112Z" />
        {/* Center 0 */}
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M212 111C238 111 255 130 255 156C255 182 238 201 212 201C186 201 169 182 169 156C169 130 186 111 212 111ZM212 132C199 132 193 142 193 156C193 170 199 180 212 180C225 180 231 170 231 156C231 142 225 132 212 132Z"
        />
        {/* Right 4 */}
        <path d="M311 114H336V161H351V182H336V198H312V182H262V161L311 114ZM312 161V135L285 161H312Z" />
      </g>

      {/* Astronaut Tether Line weaving from backpack behind/across right 4 under 0 to rocket */}
      <path
        d="M289 65 C332 62, 378 65, 366 95 C355 122, 272 138, 258 184 C248 217, 208 242, 168 228"
        stroke="#4f83ff"
        strokeWidth="1.7"
        strokeLinecap="round"
        fill="none"
        opacity="0.88"
      />
      <path
        d="M289 68 C312 88, 286 128, 258 176"
        stroke="#3b7bff"
        strokeWidth="1.35"
        strokeLinecap="round"
        fill="none"
        opacity="0.5"
      />

      {/* Rocket flying diagonally across center 0 */}
      <g className="nf-rocket-float">
        {/* Exhaust Flame */}
        <g className="nf-flame-pulse">
          <path
            d="M119 208 C100 212, 86 225, 76 246 C94 244, 108 238, 114 233 C111 241, 104 247, 96 251 C116 249, 134 238, 139 221 Z"
            fill="url(#nfFlameOuter)"
          />
          <path
            d="M122 212 C110 216, 100 225, 94 236 C106 234, 116 227, 126 218 Z"
            fill="#93c5fd"
            opacity="0.85"
          />
        </g>

        {/* Rocket Nozzle */}
        <path d="M121 196 L139 214 L128 225 L110 207 Z" fill="#3b7bff" />

        {/* Upper & Lower Dark Swept Fins */}
        <path d="M140 166 L108 172 L126 190 Z" fill="#1e293b" />
        <path d="M169 195 L163 227 L145 209 Z" fill="#1e293b" />

        {/* Rocket Fuselage */}
        <path
          d="M236 116 C210 119, 174 139, 144 170 L124 190 L145 211 L165 191 C196 161, 216 125, 236 116 Z"
          fill="url(#nfRocketBody)"
        />
        {/* Rocket Lower Shading */}
        <path
          d="M236 116 C212 138, 185 170, 145 211 L134 200 C171 164, 202 135, 236 116 Z"
          fill="#6e9cff"
          opacity="0.48"
        />

        {/* Porthole Window */}
        <circle cx="177" cy="158" r="11" fill="#ffffff" />
        <circle cx="177" cy="158" r="7" fill="#3b7bff" />
        <circle cx="174.5" cy="155.5" r="2" fill="#bfdbfe" />
      </g>

      {/* Floating Astronaut (top-right) */}
      <g className="nf-astro-float">
        {/* Backpack */}
        <rect x="276" y="55" width="16" height="22" rx="5" transform="rotate(-12 276 55)" fill="#a8c4ff" />
        {/* Waving Arm (left) */}
        <path
          d="M262 63 L242 54 C237 52, 234 57, 238 61 L258 72 Z"
          fill="url(#nfSuit)"
        />
        {/* Lower Arm (right) */}
        <path
          d="M280 68 L298 83 C301 86, 297 92, 292 89 L275 76 Z"
          fill="#bdd2fe"
        />
        {/* Left Leg */}
        <path
          d="M272 86 L282 110 C284 115, 290 113, 289 107 L281 84 Z"
          fill="url(#nfSuit)"
        />
        {/* Right Leg */}
        <path
          d="M284 82 L308 98 C312 101, 315 95, 310 91 L289 75 Z"
          fill="#bfd3fe"
        />
        {/* Torso */}
        <rect
          x="261"
          y="58"
          width="24"
          height="30"
          rx="10"
          transform="rotate(-14 261 58)"
          fill="url(#nfSuit)"
        />
        {/* Chest Control Pack */}
        <rect
          x="267"
          y="67"
          width="11"
          height="10"
          rx="3"
          transform="rotate(-14 267 67)"
          fill="#ffffff"
        />
        <circle cx="271" cy="71" r="1.4" fill="#3b7bff" />
        <circle cx="275" cy="70" r="1.4" fill="#93c5fd" />
        {/* Helmet & Visor */}
        <circle cx="264" cy="46" r="13.5" fill="#e2edff" />
        <circle cx="261.5" cy="45.5" r="8.8" fill="#1e293b" />
        <ellipse
          cx="259"
          cy="43"
          rx="3.2"
          ry="1.8"
          transform="rotate(-24 259 43)"
          fill="#64748b"
          opacity="0.7"
        />
      </g>

      {/* Bottom-right Tilted Ringed Planet */}
      <g className="nf-planet-float is-slow">
        <circle cx="326" cy="232" r="14.5" fill="#7aa6ff" />
        <path
          d="M335 221 A14.5 14.5 0 0 1 317 244 A14.5 14.5 0 0 0 335 221 Z"
          fill="#558bff"
          opacity="0.6"
        />
        <ellipse
          cx="326"
          cy="232"
          rx="26"
          ry="6"
          transform="rotate(-16 326 232)"
          stroke="#2563eb"
          strokeWidth="3.2"
          fill="none"
          opacity="0.9"
        />
      </g>
    </svg>
  );
}

/**
 * Friendly 404 page displayed for unrecognized routes with quick QMS navigation.
 */
export default function NotFoundPage({
  missingPath = '',
  isAuthenticated = true,
  onGoHome,
  onOpenTasks,
  onGoBack,
}) {
  return (
    <section className="notfound-shell section-transition" aria-label="404 Page Not Found">
      <div className="notfound-card">
        <div className="notfound-art-wrap">
          <SpaceNotFoundSvg />
        </div>

        <span className="notfound-badge">Error 404</span>
        <h1 className="notfound-title">Houston, this page drifted out of orbit</h1>
        <p className="notfound-desc">
          We couldn&apos;t find{' '}
          {missingPath ? (
            <code className="notfound-path-chip">{missingPath}</code>
          ) : (
            'the requested route'
          )}{' '}
          in your QMS workspace. It may have moved or the URL may have a typo.
        </p>

        <div className="notfound-actions">
          <button type="button" className="btn btn-primary notfound-btn" onClick={onGoHome}>
            <Home size={15} strokeWidth={2} aria-hidden="true" />
            <span>{isAuthenticated ? 'Back to Dashboard' : 'Go to Sign In'}</span>
          </button>

          {isAuthenticated && onOpenTasks && (
            <button type="button" className="btn btn-outline notfound-btn" onClick={onOpenTasks}>
              <Compass size={15} strokeWidth={2} aria-hidden="true" />
              <span>Open Task Manager</span>
            </button>
          )}

          {onGoBack && (
            <button type="button" className="btn btn-outline notfound-btn" onClick={onGoBack}>
              <ArrowLeft size={15} strokeWidth={2} aria-hidden="true" />
              <span>Go Back</span>
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
