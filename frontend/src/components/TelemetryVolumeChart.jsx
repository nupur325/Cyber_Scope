import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

function formatCompactCount(value) {
  const num = Number(value || 0);
  if (num >= 1000000) return `${(num / 1000000).toFixed(1)}M`;
  if (num >= 1000) return `${(num / 1000).toFixed(num % 1000 === 0 ? 0 : 1)}k`;
  return String(Math.round(num));
}

function getAnomalyLabel(anomalyType) {
  if (anomalyType === 'drop') return 'Unusual drop — way below normal';
  if (anomalyType === 'spike') return 'Unusual spike — higher than normal';
  if (anomalyType === 'outlier') return 'Unusual pattern — worth checking';
  return 'Unusual activity detected';
}

function AnomalyDot({ cx, cy, payload, index }) {
  if (!payload?.anomaly || cx == null || cy == null) {
    return <g key={`empty-${index}`} />;
  }

  return (
    <circle
      key={`anomaly-${index}`}
      cx={cx}
      cy={cy}
      r={6}
      fill="#c93a3a"
      stroke="#ffffff"
      strokeWidth={2}
    />
  );
}

function VolumeTooltip({ active, payload }) {
  if (!active || !payload || payload.length === 0) {
    return null;
  }

  const point = payload[0]?.payload;
  if (!point) {
    return null;
  }

  return (
    <div className="chart-tooltip">
      <div className="chart-tooltip-title">{point.label}</div>
      <div>
        <strong>{Number(point.actual || 0).toLocaleString()}</strong> logs received
      </div>
      <div>
        Normal range: {Math.round(Number(point.expectedMin || 0)).toLocaleString()} –{' '}
        {Math.round(Number(point.expectedMax || 0)).toLocaleString()}
      </div>
      {point.anomaly && (
        <div className="chart-tooltip-anomaly">{getAnomalyLabel(point.anomalyType)}</div>
      )}
    </div>
  );
}

function TelemetryVolumeChart({ data = [], xAxisTicks, showLegend = true }) {
  if (!Array.isArray(data) || data.length === 0) {
    return (
      <div
        style={{
          minHeight: '180px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          textAlign: 'center',
          padding: '24px',
          color: '#64748b',
          fontSize: '14px',
          background: '#f8fafc',
          borderRadius: '8px',
          border: '1px dashed #cbd5e1',
        }}
      >
        No date/time log data available yet. Upload a CSV or JSON file with a timestamp column to see activity over time.
      </div>
    );
  }

  const chartData = data.map((point) => ({
    ...point,
    actual: Number(point.actual || 0),
    expectedMin: Number(point.expectedMin || 0),
    expectedMax: Number(point.expectedMax || 0),
    expectedSpan: Math.max(0, Number(point.expectedMax || 0) - Number(point.expectedMin || 0)),
  }));

  const rawMax = Math.max(
    ...chartData.map((p) => Math.max(p.actual, p.expectedMax)),
    10,
  );
  // Pick a clean rounded top bound for any dataset size (10 logs up to millions)
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawMax)));
  const niceMax = Math.ceil((rawMax * 1.15) / magnitude) * magnitude;
  const ticks = xAxisTicks || undefined;

  return (
    <div className="chart-container">
      {showLegend && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '16px',
            marginBottom: '10px',
            fontSize: '12.5px',
            color: '#475569',
            fontWeight: 500,
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <span
              style={{
                width: '16px',
                height: '3px',
                backgroundColor: '#2563eb',
                borderRadius: '2px',
                display: 'inline-block',
              }}
            />
            Actual logs received
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <span
              style={{
                width: '14px',
                height: '10px',
                backgroundColor: '#cbd5e1',
                borderRadius: '2px',
                display: 'inline-block',
              }}
            />
            Normal expected range
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <span
              style={{
                width: '10px',
                height: '10px',
                backgroundColor: '#c93a3a',
                borderRadius: '50%',
                display: 'inline-block',
              }}
            />
            Unusual drop or spike
          </span>
        </div>
      )}

      <ResponsiveContainer width="100%" height={270}>
        <ComposedChart
          data={chartData}
          margin={{ top: 10, right: 16, left: 6, bottom: 4 }}
        >
          <CartesianGrid vertical={false} stroke="#e4e7ec" strokeWidth={1} />
          <XAxis
            dataKey="label"
            ticks={ticks}
            interval={ticks ? 0 : 'preserveStartEnd'}
            minTickGap={24}
            axisLine={false}
            tickLine={false}
            tick={{ fill: '#667085', fontSize: 12 }}
            dy={8}
          />
          <YAxis
            domain={[0, niceMax]}
            tickFormatter={formatCompactCount}
            axisLine={false}
            tickLine={false}
            tick={{ fill: '#667085', fontSize: 12 }}
            width={48}
          />
          <Tooltip content={<VolumeTooltip />} />
          <Area
            type="linear"
            dataKey="expectedMin"
            stackId="expectedRange"
            stroke="none"
            fill="transparent"
            isAnimationActive={false}
          />
          <Area
            type="linear"
            dataKey="expectedSpan"
            stackId="expectedRange"
            stroke="none"
            fill="#cbd5e1"
            fillOpacity={0.55}
            isAnimationActive={false}
          />
          <Line
            type="linear"
            dataKey="actual"
            stroke="#2563eb"
            strokeWidth={2.5}
            dot={<AnomalyDot />}
            activeDot={{ r: 5, fill: '#1b2945', stroke: '#ffffff', strokeWidth: 2 }}
            isAnimationActive={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export default TelemetryVolumeChart;
