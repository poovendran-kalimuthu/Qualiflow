import unauthorizedImg from '../assets/unauthorized.svg';

/**
 * 401 / Unauthorized Access Error Page matching the clean Under Construction layout.
 */
export default function UnauthorizedPage({
  missingPath = '',
  userRole = '',
}) {
  return (
    <section
      className="panel dash-shell section-transition"
      aria-label="Unauthorized Access"
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        textAlign: 'center',
        minHeight: 'calc(100vh - 150px)',
        padding: '32px 20px',
        gap: 18,
      }}
    >
      <img
        className="qms-animated-svg"
        src={unauthorizedImg}
        alt="401 Unauthorized Access"
        style={{
          width: '100%',
          maxWidth: 520,
          height: 'auto',
          display: 'block',
        }}
      />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxWidth: 460 }}>
        <h2 style={{ margin: 0, fontSize: '1.65rem', fontWeight: 700, color: '#0f172a' }}>
          401 · Unauthorized
        </h2>
        <p style={{ margin: 0, fontSize: '0.92rem', color: '#64748b', lineHeight: 1.5 }}>
          {userRole ? (
            <>
              Your current role (<strong>{userRole}</strong>) does not have permission to access{' '}
            </>
          ) : (
            <>You do not have permission to access </>
          )}
          {missingPath ? <code>{missingPath}</code> : 'this section'}. Contact an Administrator if
          you need updated access.
        </p>
      </div>
    </section>
  );
}
