import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

export const COLORS = ['#5b7cf0', '#2fb5a3', '#f0a44b', '#e8708a', '#4aa8e0', '#9b7fe6']
const TIP = { borderRadius: 12, border: '1px solid #e8eaef', boxShadow: '0 8px 24px -12px rgb(20 23 31 / 0.18)', fontSize: 12 }
const AXIS = { fontSize: 12, stroke: '#9aa1ae', tickLine: false, axisLine: false }
const short = (s) => (String(s).length > 28 ? `${String(s).slice(0, 27)}…` : s)

function Frame({ data, height = 240, children }) {
  if (!data?.length) return <p className="py-10 text-center text-sm text-slate-400">No data yet</p>
  return <ResponsiveContainer width="100%" height={height}>{children}</ResponsiveContainer>
}

export const Bars = ({ data, x = 'name', y = 'value', label = 'Count', horizontal }) => (
  <Frame data={data}>
    <BarChart data={data} layout={horizontal ? 'vertical' : 'horizontal'}>
      <CartesianGrid stroke="#f0f1f5" horizontal={!horizontal} vertical={Boolean(horizontal)} />
      {horizontal ? <XAxis {...AXIS} type="number" allowDecimals={false} /> : <XAxis {...AXIS} dataKey={x} tickFormatter={short} />}
      {horizontal ? <YAxis {...AXIS} type="category" dataKey={x} width={175} interval={0} fontSize={11} tickFormatter={short} /> : <YAxis {...AXIS} allowDecimals={false} width={40} />}
      <Tooltip contentStyle={TIP} cursor={{ fill: '#f3f6ff' }} />
      <Bar isAnimationActive={false} dataKey={y} name={label} fill={COLORS[0]} radius={6} maxBarSize={48} />
    </BarChart>
  </Frame>
)

export const Lines = ({ data, keys }) => (
  <Frame data={data}>
    <LineChart data={data}>
      <CartesianGrid stroke="#f0f1f5" vertical={false} />
      <XAxis {...AXIS} dataKey="date" />
      <YAxis {...AXIS} allowDecimals={false} width={40} />
      <Tooltip contentStyle={TIP} cursor={{ fill: '#f3f6ff' }} />
      <Legend />
      {keys.map((k, i) => <Line key={k} dataKey={k} stroke={COLORS[i]} strokeWidth={2} />)}
    </LineChart>
  </Frame>
)

export const Donut = ({ data }) => (
  <Frame data={data}>
    <PieChart>
      <Pie isAnimationActive={false} data={data} dataKey="value" nameKey="name" innerRadius={62} outerRadius={86} paddingAngle={data?.length > 1 ? 3 : 0} stroke="none">
        {data?.map((d, i) => <Cell key={d.name} fill={COLORS[i % COLORS.length]} />)}
      </Pie>
      <Tooltip contentStyle={TIP} cursor={{ fill: '#f3f6ff' }} />
      <Legend />
    </PieChart>
  </Frame>
)
