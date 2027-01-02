import underConstructionImg from '../assets/under-construction.svg';

export default function DashboardPanel({
  ariaLabel = 'Under Construction',
  title = 'Under Construction',
  description = 'This module is currently being upgraded. Please check back shortly.',
}) {
  return (
    <section
      className="panel dash-shell section-transition"
      aria-label={ariaLabel}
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
        src={underConstructionImg}
        alt={title}
        style={{
          width: '100%',
          maxWidth: 520,
          height: 'auto',
          display: 'block',
        }}
      />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxWidth: 460 }}>
        <h2 style={{ margin: 0, fontSize: '1.65rem', fontWeight: 700, color: '#0f172a' }}>
          {title}
        </h2>
        <p style={{ margin: 0, fontSize: '0.92rem', color: '#64748b', lineHeight: 1.5 }}>
          {description}
        </p>
      </div>
    </section>
  );
}
