export function SetupStatusPills({ emailConfirmed }) {
  if (emailConfirmed) {
    return (
      <span className="cs-pill cs-pill-completed">
        <span className="cs-pill-dot" />
        Confirmed
      </span>
    );
  }

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
      <span className="cs-pill cs-pill-info">
        <span className="cs-pill-dot" />
        Request Sent
      </span>
      <span className="cs-pill cs-pill-medium">
        <span className="cs-pill-dot" />
        Pending
      </span>
    </div>
  );
}

export function AccountStatusPill({ isActive, emailConfirmed }) {
  if (!isActive) {
    return (
      <span className="cs-pill cs-pill-inactive">
        <span className="cs-pill-dot" />
        Disabled
      </span>
    );
  }

  if (!emailConfirmed) {
    return (
      <span className="cs-pill cs-pill-medium">
        <span className="cs-pill-dot" />
        Pending Setup
      </span>
    );
  }

  return (
    <span className="cs-pill cs-pill-active">
      <span className="cs-pill-dot" />
      Active
    </span>
  );
}
