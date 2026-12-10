function Dashboard() {
  return (
    <section
      style={{
        backgroundColor: 'var(--bg-card)',
        border: '1px solid var(--border-color)',
        borderRadius: '6px',
        padding: '28px 24px',
        maxWidth: '640px',
      }}
    >
      <h1
        style={{
          margin: '0 0 10px',
          fontSize: '22px',
          fontWeight: 600,
          color: 'var(--text-primary)',
        }}
      >
        Welcome to our project CyberScope
      </h1>
      <p
        style={{
          margin: 0,
          fontSize: '15px',
          color: 'var(--text-secondary)',
        }}
      >
        This project is currently in the building phase.
      </p>
    </section>
  );
}

export default Dashboard;
