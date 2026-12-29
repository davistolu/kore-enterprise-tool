import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { money, number, shortMoney } from '@kore/ui/utils/format';

export interface ChartData { title: string; kind: 'bars' | 'columns' | 'line'; unit: 'number' | 'money'; series: string[]; points: { name: string; values: number[] }[] }

/** Always used in this order. Checked for colour blindness and contrast on white. */
const COLOURS = ['#1f7a55', '#c28405', '#2f6fc4'];
const full = (unit: ChartData['unit'], n: number) => (unit === 'money' ? money(n) : number(n));
const short = (unit: ChartData['unit'], n: number) => (unit === 'money' ? shortMoney(n) : number(n));

function Legend({ series, line }: { series: string[]; line?: boolean }) {
  if (series.length < 2) return null;
  return <ul className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-ink-soft">{series.map((s, i) => <li key={s} className="flex items-center gap-1.5"><span aria-hidden className={line ? 'h-0.5 w-4 rounded-full' : 'size-2.5 rounded-xs'} style={{ background: COLOURS[i] }} />{s}</li>)}</ul>;
}

/** Names down the side with the amount at the end of each bar, so nothing depends on hovering. */
function Bars({ series, points, unit }: ChartData) {
  const most = Math.max(...points.flatMap((p) => p.values), 1);
  return (
    <>
      <Legend series={series} />
      <ul className="space-y-2.5">
        {points.map((p) => (
          <li key={p.name} className="group grid grid-cols-[minmax(6rem,36%)_1fr] items-center gap-3">
            <span className="leading-snug break-words text-ink-soft">{p.name}</span>
            <div className="space-y-0.5">
              {p.values.map((v, i) => (
                <div key={i} className="flex items-center gap-2" title={`${p.name}, ${series[i].toLowerCase()}: ${full(unit, v)}`}>
                  {/* The value needs room at the end of the longest bar. */}
                  <div className="h-4 rounded-r-sm group-hover:opacity-85" style={{ width: `calc((100% - 5.5rem) * ${v / most})`, minWidth: v ? 2 : 0, background: COLOURS[i] }} />
                  <span className="text-[13px] whitespace-nowrap tabular-nums">{short(unit, v)}</span>
                </div>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

function Tip({ active, payload, label, unit, names }: { active?: boolean; payload?: { dataKey?: unknown; value?: unknown }[]; label?: string | number; unit: ChartData['unit']; names: string[] }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border border-line bg-surface px-3 py-2 shadow-pop">
      <p className="mb-1 text-[13px] text-muted">{label}</p>
      {payload.map((p) => { const i = Number(String(p.dataKey).slice(1)); return <p key={i} className="flex items-center gap-2"><span aria-hidden className="h-0.5 w-3 rounded-full" style={{ background: COLOURS[i] }} /><span className="font-semibold tabular-nums">{full(unit, Number(p.value))}</span><span className="text-[13px] text-muted">{names[i]}</span></p>; })}
    </div>
  );
}

/** Steps people count in: 1, 2 or 5 of something. */
export function steps(most: number) {
  const rough = Math.max(most, 1) / 4;
  const ten = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(1, [1, 2, 5, 10].find((x) => x * ten >= rough)! * ten);
  return Array.from({ length: Math.ceil(most / step) + 1 }, (_, i) => i * step);
}

const AXIS = { tick: { fontSize: 12, fill: '#706b63' }, tickLine: false, axisLine: false } as const;

function Plot({ kind, series, points, unit, title }: ChartData) {
  const rows = points.map((p) => ({ name: p.name, ...Object.fromEntries(p.values.map((v, i) => [`v${i}`, v])) }));
  const ticks = steps(Math.max(...points.flatMap((p) => p.values)));
  const shared = (
    <>
      <CartesianGrid vertical={false} stroke="#e9e5db" />
      <XAxis dataKey="name" {...AXIS} axisLine={{ stroke: '#d5d0c4' }} minTickGap={16} />
      <YAxis {...AXIS} width={unit === 'money' ? 58 : 36} ticks={ticks} domain={[0, ticks[ticks.length - 1]]} tickFormatter={(n: number) => short(unit, n)} />
      <Tooltip cursor={kind === 'line' ? { stroke: '#d5d0c4' } : { fill: 'rgb(25 29 49 / 0.04)' }} content={<Tip unit={unit} names={series} />} isAnimationActive={false} />
    </>
  );
  return (
    <>
      <Legend series={series} line={kind === 'line'} />
      <div className="h-60" role="img" aria-label={title}>
        <ResponsiveContainer width="100%" height="100%">
          {kind === 'line' ? (
            <LineChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>{shared}{series.map((s, i) => <Line key={s} dataKey={`v${i}`} stroke={COLOURS[i]} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" dot={rows.length < 2 ? { r: 4, fill: COLOURS[i] } : false} activeDot={{ r: 5, stroke: '#fff', strokeWidth: 2 }} isAnimationActive={false} />)}</LineChart>
          ) : (
            <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barGap={2} maxBarSize={24}>{shared}{series.map((s, i) => <Bar key={s} dataKey={`v${i}`} fill={COLOURS[i]} radius={[4, 4, 0, 0]} isAnimationActive={false} />)}</BarChart>
          )}
        </ResponsiveContainer>
      </div>
    </>
  );
}

export function Chart(props: ChartData) {
  if (!props.points.some((p) => p.values.some(Boolean))) return <p className="text-muted">Nothing to show for this time.</p>;
  return props.kind === 'bars' ? <Bars {...props} /> : <Plot {...props} />;
}
