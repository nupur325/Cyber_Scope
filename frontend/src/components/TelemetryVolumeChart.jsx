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
      <div>Actual: {point.actual.toLocaleString()}</div>
      <div>
        Expected: {point.expectedMin.toLocaleString()} – {point.expectedMax.toLocaleString()}
      </div>
      {point.anomaly && <div className="chart-tooltip-anomaly">Anomaly detected</div>}
    </div>
  );
}

function TelemetryVolumeChart({ data, xAxisTicks }) {
  const chartData = data.map((point) => ({
    ...point,
    expectedSpan: Math.max(0, point.expectedMax - point.expectedMin),
  }));

  return (
    <div className="chart-container">
      <ResponsiveContainer width="100%" height={280}>
        <ComposedChart
          data={chartData}
          margin={{ top: 10, right: 14, left: 0, bottom: 4 }}
        >
          <CartesianGrid vertical={false} stroke="#e4e7ec" strokeWidth={1} />
          <XAxis
            dataKey="label"
            ticks={xAxisTicks}
            axisLine={false}
            tickLine={false}
            tick={{ fill: '#667085', fontSize: 12 }}
            dy={8}
          />
          <YAxis
            domain={[0, 100000]}
            ticks={[0, 25000, 50000, 75000, 100000]}
            tickFormatter={(value) => `${value / 1000}k`}
            axisLine={false}
            tickLine={false}
            tick={{ fill: '#667085', fontSize: 12 }}
            width={44}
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
