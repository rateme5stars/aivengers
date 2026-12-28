import { useState } from 'react'
import { Bar, BarChart, Cell, LabelList, Pie, PieChart, XAxis, YAxis } from 'recharts'
import type { RoomAgent } from '@shared/api'
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig
} from '@/components/ui/chart'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { agentColor } from '@/lib/agents'
import { formatTokens, totalTokens, type UsedTotal, type UsedTurn } from '@/lib/usage'

/** An agent of the Usage view, with its turns and what they used together. */
export interface UsageRow {
  agent: RoomAgent
  turns: UsedTurn[]
  total: UsedTotal
}

/** The four kinds of tokens, in the order of the columns of the table. */
const KINDS: ChartConfig = {
  input: { label: 'Input', color: 'var(--tokens-input)' },
  cacheRead: { label: 'Cache read', color: 'var(--tokens-cache-read)' },
  cacheWrite: { label: 'Cache write', color: 'var(--tokens-cache-write)' },
  output: { label: 'Output', color: 'var(--tokens-output)' }
}

/** How high one agent's row is on a chart, and what the axis and the legend take. */
const ROW = 36
const AROUND = 56

/**
 * The part of the longest bar a last, unseen piece of each bar takes: it
 * carries the count written at the end, which a piece that counts nothing
 * would not draw.
 */
const END = 0.001

/** The tokens of each agent, one bar an agent, cut in the four kinds. */
function TokensByAgent({ rows }: { rows: UsageRow[] }): React.JSX.Element {
  const most = Math.max(...rows.map(({ total }) => totalTokens(total.usage)), 1)
  const data = rows.map(({ agent, total }) => ({
    agent: agent.name,
    ...total.usage,
    total: totalTokens(total.usage),
    end: most * END
  }))
  return (
    <section aria-label="Tokens by agent" className="min-w-0">
      <h3 className="text-sm font-medium">Tokens by agent</h3>
      <ChartContainer
        config={KINDS}
        className="aspect-auto w-full"
        style={{ height: rows.length * ROW + AROUND }}
      >
        <BarChart data={data} layout="vertical" margin={{ left: 0, right: 64 }} barSize={16}>
          <XAxis type="number" hide />
          <YAxis type="category" dataKey="agent" width="auto" tickLine={false} axisLine={false} />
          <ChartTooltip cursor={false} content={<ChartTooltipContent />} />
          {/* The legend keeps the order of the bars and of the table. */}
          <ChartLegend itemSorter={null} content={<ChartLegendContent />} />
          {Object.keys(KINDS).map((kind) => (
            <Bar
              key={kind}
              dataKey={kind}
              stackId="tokens"
              fill={`var(--color-${kind})`}
              stroke="var(--background)"
              strokeWidth={2}
              radius={4}
              isAnimationActive={false}
            ></Bar>
          ))}
          <Bar
            dataKey="end"
            stackId="tokens"
            fill="transparent"
            legendType="none"
            tooltipType="none"
            activeBar={false}
            isAnimationActive={false}
          >
            <LabelList
              dataKey="total"
              position="right"
              className="fill-foreground tabular-nums"
              formatter={(value: unknown) => formatTokens(Number(value))}
            />
          </Bar>
        </BarChart>
      </ChartContainer>
    </section>
  )
}

/** The two ends a tool call has. The failed ones wear the colour of what went wrong. */
const CALLS: ChartConfig = {
  done: { label: 'Done', color: 'var(--tokens-input)' },
  failed: { label: 'Failed', color: 'var(--destructive)' }
}

/** The tools each agent called, one bar an agent, the calls that failed apart. */
function ToolCallsByAgent({ rows }: { rows: UsageRow[] }): React.JSX.Element {
  const most = Math.max(...rows.map(({ total }) => total.tools), 1)
  const data = rows.map(({ agent, total }) => ({
    agent: agent.name,
    end: most * END,
    done: total.tools - total.toolsFailed,
    failed: total.toolsFailed,
    // The count at the end of the bar: all the calls; the failed ones show in red and over the bar.
    told: formatTokens(total.tools)
  }))
  return (
    <section aria-label="Tool calls by agent" className="min-w-0">
      <h3 className="text-sm font-medium">Tool calls by agent</h3>
      <ChartContainer
        config={CALLS}
        className="aspect-auto w-full"
        style={{ height: rows.length * ROW + AROUND }}
      >
        <BarChart data={data} layout="vertical" margin={{ left: 0, right: 64 }} barSize={16}>
          <XAxis type="number" hide />
          <YAxis type="category" dataKey="agent" width="auto" tickLine={false} axisLine={false} />
          <ChartTooltip cursor={false} content={<ChartTooltipContent />} />
          <ChartLegend itemSorter={null} content={<ChartLegendContent />} />
          <Bar
            dataKey="done"
            stackId="calls"
            fill="var(--color-done)"
            stroke="var(--background)"
            strokeWidth={2}
            radius={4}
            isAnimationActive={false}
          />
          <Bar
            dataKey="failed"
            stackId="calls"
            fill="var(--color-failed)"
            stroke="var(--background)"
            strokeWidth={2}
            radius={4}
            isAnimationActive={false}
          />
          <Bar
            dataKey="end"
            stackId="calls"
            fill="transparent"
            legendType="none"
            tooltipType="none"
            activeBar={false}
            isAnimationActive={false}
          >
            <LabelList dataKey="told" position="right" className="fill-foreground tabular-nums" />
          </Bar>
        </BarChart>
      </ChartContainer>
    </section>
  )
}

/** A tooltip of these charts, drawn as the ones of the chart component. */
const TIP =
  'grid max-w-xs gap-1 rounded-lg border border-border/50 bg-background px-2.5 py-1.5 text-xs shadow-xl'

/** One part of a pie: an agent, or every agent of a CLI together. */
interface Share {
  name: string
  color: string
  /** Agents of one CLI keep its colour, each one lighter than the one before. */
  opacity: number
  /** All it read: input, cache read and cache write together. */
  input: number
  output: number
}

/** A count of tokens in a few letters: "1.8M", "425K". */
const formatShort = (count: number): string =>
  new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(count)

const formatShare = (part: number, whole: number): string =>
  whole === 0 ? '—' : `${((part / whole) * 100).toFixed(part / whole < 0.1 ? 1 : 0)}%`

/** What shows over a part of a pie. */
function ShareTip({
  active,
  payload,
  whole
}: {
  active?: boolean
  payload?: { name?: unknown; value?: unknown }[]
  whole: number
}): React.JSX.Element | null {
  const hit = payload?.[0]
  if (!active || hit === undefined) return null
  return (
    <div className={TIP}>
      <div className="font-medium">{String(hit.name)}</div>
      <div className="tabular-nums">
        {formatTokens(Number(hit.value))} tokens · {formatShare(Number(hit.value), whole)}
      </div>
    </div>
  )
}

/** One pie: how one count is shared, with the whole in its middle. */
function SharePie({
  title,
  shares,
  count
}: {
  title: string
  shares: Share[]
  count: 'input' | 'output'
}): React.JSX.Element {
  const whole = shares.reduce((sum, share) => sum + share[count], 0)
  return (
    <figure className="min-w-0 flex-1" aria-label={title}>
      <div className="relative">
        {/* Under the chart: what shows over a part is not hidden by it. */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-base font-medium tabular-nums">{formatShort(whole)}</span>
          <span className="text-xs text-muted-foreground">tokens</span>
        </div>
        <ChartContainer config={{}} className="relative mx-auto aspect-square h-40">
          <PieChart>
            <ChartTooltip content={<ShareTip whole={whole} />} />
            <Pie
              data={shares}
              dataKey={count}
              nameKey="name"
              innerRadius={46}
              outerRadius={74}
              startAngle={90}
              endAngle={-270}
              stroke="var(--background)"
              strokeWidth={2}
              isAnimationActive={false}
            >
              {shares.map((share) => (
                <Cell key={share.name} fill={share.color} fillOpacity={share.opacity} />
              ))}
            </Pie>
          </PieChart>
        </ChartContainer>
      </div>
      <figcaption className="text-center text-xs text-muted-foreground">{title}</figcaption>
    </figure>
  )
}

/** Who used the tokens of the session, those read and those written, by CLI or by agent. */
function TokenShares({ rows }: { rows: UsageRow[] }): React.JSX.Element {
  const [by, setBy] = useState<'brand' | 'agent'>('brand')
  const shares: Share[] = []
  const seen: Record<string, number> = {}
  for (const { agent, total } of rows) {
    const counts = {
      input: total.usage.input + total.usage.cacheRead + total.usage.cacheWrite,
      output: total.usage.output
    }
    const name = by === 'brand' ? agent.title : agent.name
    const same = by === 'brand' ? shares.find((share) => share.name === name) : undefined
    if (same !== undefined) {
      same.input += counts.input
      same.output += counts.output
      continue
    }
    const before = seen[agent.brand] ?? 0
    seen[agent.brand] = before + 1
    shares.push({
      name,
      color: agentColor(agent.brand),
      opacity: Math.max(0.25, 1 - before * 0.3),
      ...counts
    })
  }
  const whole = { input: 0, output: 0 }
  for (const share of shares) {
    whole.input += share.input
    whole.output += share.output
  }
  return (
    <section aria-label="Share of the tokens" className="min-w-0">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">Share of the tokens</h3>
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          aria-label="Share the tokens by"
          value={by}
          onValueChange={(value) => {
            if (value === 'brand' || value === 'agent') setBy(value)
          }}
        >
          <ToggleGroupItem value="brand">By CLI</ToggleGroupItem>
          <ToggleGroupItem value="agent">By agent</ToggleGroupItem>
        </ToggleGroup>
      </div>
      <div className="mt-2 flex gap-4">
        <SharePie title="Input tokens" shares={shares} count="input" />
        <SharePie title="Output tokens" shares={shares} count="output" />
      </div>
      {/* The names and the numbers of the parts: the colours are not alone to tell them. */}
      <ul className="mt-3 grid grid-cols-[1fr_auto_auto] gap-x-6 gap-y-1 text-xs">
        <li className="col-span-3 grid grid-cols-subgrid text-muted-foreground">
          <span />
          <span className="text-right">Input</span>
          <span className="text-right">Output</span>
        </li>
        {shares.map((share) => (
          <li key={share.name} className="col-span-3 grid grid-cols-subgrid tabular-nums">
            <span className="flex min-w-0 items-center gap-2">
              <span
                className="size-2.5 shrink-0 rounded-[2px]"
                style={{ background: share.color, opacity: share.opacity }}
              />
              <span className="truncate">{share.name}</span>
            </span>
            <span className="text-right">{formatShare(share.input, whole.input)}</span>
            <span className="text-right">{formatShare(share.output, whole.output)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-muted-foreground">
        Input is all an agent read: input, cache read and cache write together.
      </p>
    </section>
  )
}

/** The pictures over the Usage table: who used what. */
export function UsageCharts({ rows }: { rows: UsageRow[] }): React.JSX.Element | null {
  const used = rows.filter((row) => row.turns.length > 0)
  if (used.length === 0) return null
  return (
    <div className="mb-6 grid gap-6">
      <div className="grid gap-6 xl:grid-cols-2">
        <div className="grid content-start gap-6">
          <TokensByAgent rows={used} />
          <ToolCallsByAgent rows={used} />
        </div>
        <TokenShares rows={used} />
      </div>
    </div>
  )
}
