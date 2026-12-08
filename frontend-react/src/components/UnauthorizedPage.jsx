import { ArrowLeft, Compass, Home, ShieldAlert } from 'lucide-react';

/**
 * Handcrafted inline SVG matching the 401 Error Unauthorized officer & STOP barrier illustration.
 */
export function UnauthorizedStopSvg() {
  return (
    <svg
      className="unauth-svg"
      viewBox="0 0 420 340"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="401 Error Unauthorized illustration"
    >
      {/* Subtle framed backdrop & soft clouds */}
      <g className="unauth-cloud-drift">
        <path
          d="M84 44 C84 35, 93 29, 102 32 C106 23, 120 22, 126 30 C135 28, 144 35, 143 44 Z"
          fill="#f1f5f9"
        />
        <path
          d="M294 82 C294 75, 301 70, 309 72 C313 65, 325 65, 330 72 C338 71, 345 76, 344 82 Z"
          fill="#f1f5f9"
        />
        <path
          d="M150 116 C150 107, 159 101, 168 104 C172 95, 186 94, 192 102 C201 100, 210 107, 209 116 Z"
          fill="#f1f5f9"
        />
      </g>

      {/* Roadblock / STOP Barricade silhouettes behind guard */}
      <g opacity="0.92">
        {/* Left X crossbars */}
        <rect
          x="74"
          y="162"
          width="18"
          height="112"
          rx="4"
          transform="rotate(-48 74 162)"
          fill="#eef2f6"
        />
        <rect
          x="130"
          y="150"
          width="18"
          height="112"
          rx="4"
          transform="rotate(48 130 150)"
          fill="#eef2f6"
        />
        <rect x="86" y="160" width="22" height="106" rx="4" fill="#f1f5f9" />

        {/* Right X crossbars */}
        <rect
          x="252"
          y="148"
          width="20"
          height="118"
          rx="4"
          transform="rotate(-48 252 148)"
          fill="#eef2f6"
        />
        <rect
          x="318"
          y="136"
          width="20"
          height="118"
          rx="4"
          transform="rotate(48 318 136)"
          fill="#eef2f6"
        />
        <rect x="272" y="150" width="22" height="114" rx="4" fill="#f1f5f9" />

        {/* Horizontal Barrier Beam */}
        <rect x="82" y="186" width="206" height="28" rx="5" fill="#f8fafc" stroke="#e2e8f0" strokeWidth="1" />

        {/* Central STOP Octagon */}
        <polygon
          points="154,168 188,168 206,186 206,220 188,238 154,238 136,220 136,186"
          fill="#e2e8f0"
        />
        <polygon
          points="156,172 186,172 202,188 202,218 186,234 156,234 140,218 140,188"
          fill="#cbd5e1"
        />
        <text
          x="171"
          y="211"
          textAnchor="middle"
          fill="#ffffff"
          fontSize="21"
          fontWeight="800"
          letterSpacing="0.03em"
        >
          STOP
        </text>
      </g>

      {/* Ground shadow ellipse */}
      <ellipse cx="212" cy="296" rx="146" ry="12" fill="#f1f5f9" />

      {/* Bold Dark-Slate Numerals "4" and "1" + "Error unauthorized" label */}
      <g fill="#1e293b">
        {/* Digit 4 */}
        <path d="M111 38 H134 V83 H146 V101 H134 V116 H112 V101 H68 V83 L111 38 Z M112 83 V58 L89 83 H112 Z" />
        {/* Digit 1 */}
        <path d="M276 38 H299 V116 H276 V59 L259 68 V50 L276 38 Z" />
      </g>
      <text x="68" y="138" fill="#1e293b" fontSize="18" fontWeight="700" letterSpacing="-0.01em">
        Error
      </text>
      <text x="68" y="158" fill="#1e293b" fontSize="18" fontWeight="700" letterSpacing="-0.01em">
        unauthorized
      </text>

      {/* Security / Police Officer Figure (right) */}
      <g className="unauth-guard-group">
        {/* Right outstretched arm holding the sign pole */}
        <path
          d="M242 128 L216 148 C209 152, 203 149, 200 140 L204 134 C208 139, 212 140, 217 137 L237 120 Z"
          fill="#fca58b"
        />
        {/* Left arm on hip */}
        <path
          d="M286 126 L305 150 C309 156, 306 164, 294 176 L286 171 C295 162, 296 156, 292 150 L277 134 Z"
          fill="#fb9478"
        />

        {/* Held Prohibition Stop-Hand Sign ("0" of 401) */}
        <g className="unauth-sign-sway">
          {/* Pole */}
          <rect
            x="196"
            y="108"
            width="5"
            height="58"
            rx="2.5"
            transform="rotate(-9 196 108)"
            fill="#1e293b"
          />
          {/* White Sign Face + Blue Prohibition Circle */}
          <circle cx="192" cy="74" r="37" fill="#ffffff" />
          <circle cx="192" cy="74" r="35" stroke="#3b7bff" strokeWidth="9.5" fill="none" />
          {/* Raised Dark Stop Hand inside Sign */}
          <path
            d="M178 86 L176 70 C176 68, 179 67, 180 70 L182 77 V59 C182 56.5, 185.5 56.5, 185.5 59 V74 H187 V55 C187 52.5, 190.5 52.5, 190.5 55 V74 H192.5 V56 C192.5 53.5, 196 53.5, 196 56 V75 H198 V60.5 C198 58, 201.5 58, 201.5 60.5 V78 L205 71.5 C206.5 69, 210 70.5, 209 73.5 L204.5 87.5 C202.5 94.5, 197 98, 189.5 98 C182.5 98, 178.5 93, 178 86 Z"
            fill="#1e293b"
          />
          {/* Diagonal Prohibition Slash */}
          <line
            x1="168"
            y1="98"
            x2="216"
            y2="50"
            stroke="#3b7bff"
            strokeWidth="7.5"
            strokeLinecap="round"
          />
        </g>

        {/* Trousers & Legs */}
        <path
          d="M245 184 L238 287 H249 L261 218 L275 287 H287 L283 184 Z"
          fill="#1e293b"
        />
        {/* Trouser Blue Cuffs */}
        <rect x="237" y="282" width="13" height="5" rx="1.5" fill="#3b7bff" />
        <rect x="275" y="282" width="13" height="5" rx="1.5" fill="#3b7bff" />
        {/* Shoes */}
        <path d="M236 287 H250 V293 H231 C231 289.5, 233 287, 236 287 Z" fill="#0f172a" />
        <path d="M275 287 H289 V293 H270 C270 289.5, 272 287, 275 287 Z" fill="#0f172a" />

        {/* Belt & Buckle */}
        <rect x="245" y="180" width="38" height="6" rx="2" fill="#0f172a" />
        <rect x="259" y="179.5" width="9" height="7" rx="1.5" fill="#e2e8f0" />

        {/* Shirt Torso (Royal Blue) */}
        <path
          d="M242 117 L286 117 L298 134 L288 144 L283 139 L283 180 H245 V139 L240 144 L230 134 Z"
          fill="#3b7bff"
        />
        {/* Dark Cuffs & Shoulder Epaulettes */}
        <path d="M230 134 L240 144 L243 141 L233 131 Z" fill="#1e293b" />
        <path d="M298 134 L288 144 L285 141 L295 131 Z" fill="#1e293b" />
        <rect x="244" y="115" width="11" height="4" rx="1.5" fill="#1e293b" />
        <rect x="273" y="115" width="11" height="4" rx="1.5" fill="#1e293b" />
        {/* White Undershirt V-Neck */}
        <polygon points="256,117 271,117 263.5,129" fill="#ffffff" />
        {/* White Chest Badge */}
        <path
          d="M269 135 H280 V142 C280 146, 274.5 149, 274.5 149 C274.5 149, 269 146, 269 142 Z"
          fill="#ffffff"
        />

        {/* Neck & Head */}
        <rect x="258" y="106" width="10" height="14" rx="4" fill="#fb9478" />
        <path
          d="M253 91 C253 84, 271 84, 271 94 V106 C271 112, 264 115, 258 113 C254 111, 252 106, 253 91 Z"
          fill="#fca58b"
        />
        {/* Hair & Mustache */}
        <path
          d="M254 92 C258 85, 273 87, 274 97 C275 103, 270 106, 267 104 C267 99, 263 96, 254 94 Z"
          fill="#475569"
        />
        <path d="M253 102 C255 99.5, 260 99.5, 262 103 H253 Z" fill="#334155" />
        <circle cx="257" cy="96" r="1.2" fill="#0f172a" />
        <circle cx="262.5" cy="96" r="1.2" fill="#0f172a" />

        {/* Peaked Guard Cap */}
        <path
          d="M250 86 C254 78, 270 76, 278 86 L276 92 C267 88, 258 88, 250 90 Z"
          fill="#3b7bff"
        />
        <path d="M249 88 C257 86, 267 88, 275 93 L273 95 C265 90, 256 89, 248 91 Z" fill="#1e293b" />
        {/* Cap White Shield */}
        <path
          d="M259 80 H265 V84 C265 86, 262 87.5, 262 87.5 C262 87.5, 259 86, 259 84 Z"
          fill="#ffffff"
        />
      </g>
    </svg>
  );
}

/**
 * 401 / Unauthorized Access Error Page for restricted QMS routes.
 */
export default function UnauthorizedPage({
  missingPath = '',
  userRole = '',
  isAuthenticated = true,
  isComplaintsOnly = false,
  onGoHome,
  onOpenTasks,
  onGoBack,
}) {
  return (
    <section className="notfound-shell section-transition" aria-label="Unauthorized Access">
      <div className="notfound-card">
        <div className="notfound-art-wrap unauth-art-wrap">
          <UnauthorizedStopSvg />
        </div>

        <span className="notfound-badge unauth-badge">
          <ShieldAlert size={13} strokeWidth={2} aria-hidden="true" />
          <span>401 · Unauthorized Access</span>
        </span>

        <h1 className="notfound-title">You don&apos;t have permission to enter this section</h1>
        <p className="notfound-desc">
          {userRole ? (
            <>
              Your current role (<strong>{userRole}</strong>) does not have clearance for{' '}
            </>
          ) : (
            <>Access is restricted for </>
          )}
          {missingPath ? (
            <code className="notfound-path-chip">{missingPath}</code>
          ) : (
            'this protected route'
          )}
          . Contact an Administrator if you need updated RBAC permissions.
        </p>

        <div className="notfound-actions">
          <button type="button" className="btn btn-primary notfound-btn" onClick={onGoHome}>
            <Home size={15} strokeWidth={2} aria-hidden="true" />
            <span>
              {isAuthenticated
                ? isComplaintsOnly
                  ? 'Back to Field Complaints'
                  : 'Back to Dashboard'
                : 'Go to Sign In'}
            </span>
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
