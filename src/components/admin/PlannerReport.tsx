// spec: F35-AC10, AC11 — planner report: muddat, cards, din-war ausat (SVG), score ki taqseem, kis par tawajjo, CSV (E45, E46)
import { useEffect, useState } from 'preact/hooks';
import { adminJson } from '../../lib/admin-fetch';
import { addDays, pkDate } from '../../lib/pkdate';
import { eachDay, RANGE_MSG, validRange, type PlannerReport as Report, type ReportDay } from '../../lib/planner-report-rules';

const PRESETS = [
  { days: 1, label: 'Aaj' },
  { days: 7, label: '7 din' },
  { days: 30, label: '30 din' },
];
const PAGE = 20;
const field = 'min-h-[44px] w-full rounded-lg border border-border bg-surface px-3';
const card = 'flex flex-col gap-3 rounded-xl border border-border bg-surface p-4';
const pct = (n: number | null) => (n === null ? '—' : `${n}%`);
const short = (d: string) => `${Number(d.slice(8))}/${Number(d.slice(5, 7))}`;

/** Har tareekh ka ek bar (ausat feesad). Chhune/hover par us din ke number upar; poore number neeche table mein */
function DayChart(p: { from: string; to: string; days: ReportDay[] }) {
  const dates = eachDay(p.from, p.to);
  const byDate = new Map(p.days.map((d) => [d.date, d]));
  const last = p.days[p.days.length - 1]?.date ?? p.to;
  const [picked, setPicked] = useState(last);
  const W = 320;
  const H = 150;
  const left = 30;
  const top = 8;
  const base = 128;
  const step = (W - left) / dates.length;
  const bar = Math.min(24, Math.max(2, step - 2));
  const y = (v: number) => base - ((base - top) * v) / 100;
  const cur = byDate.get(picked);
  const at = (e: PointerEvent) => {
    const box = (e.currentTarget as SVGElement).getBoundingClientRect();
    const i = Math.floor((((e.clientX - box.left) / box.width) * W - left) / step);
    if (i >= 0 && i < dates.length) setPicked(dates[i]);
  };
  // Pehli, darmiyan, aakhri tareekh
  const labels = [...new Set([0, Math.floor((dates.length - 1) / 2), dates.length - 1])];
  return (
    <div class="flex flex-col gap-2">
      <p class="tabular text-sm" data-chart-pick>
        <strong>{picked}</strong>: {cur ? `ausat ${pct(cur.avg)}, ${cur.due} mein se ${cur.given} diye` : 'koi quiz nahin tha'}
      </p>
      <svg viewBox={`0 0 ${W} ${H}`} class="w-full touch-pan-y" role="img" aria-label="Din-war ausat score. Poore number neeche table mein." onPointerMove={at} onPointerDown={at} data-chart>
        {[0, 50, 100].map((v) => (
          <g key={v}>
            <line x1={left} x2={W} y1={y(v)} y2={y(v)} class="stroke-border" stroke-width="1" />
            <text x={left - 4} y={y(v) + 3.5} text-anchor="end" class="fill-muted" font-size="10">
              {v}%
            </text>
          </g>
        ))}
        {dates.map((d, i) => {
          const x = left + i * step + (step - bar) / 2;
          const avg = byDate.get(d)?.avg ?? null;
          const r = Math.min(4, bar / 2);
          const h = avg === null ? 0 : base - y(avg);
          return (
            <g key={d}>
              {d === picked && <rect x={left + i * step} y={top} width={step} height={base - top} class="fill-surface-2" />}
              {h > r && <path d={`M${x},${base}V${base - h + r}Q${x},${base - h} ${x + r},${base - h}H${x + bar - r}Q${x + bar},${base - h} ${x + bar},${base - h + r}V${base}Z`} class="fill-primary" data-bar={d} />}
              {avg !== null && h <= r && <rect x={x} y={base - Math.max(h, 2)} width={bar} height={Math.max(h, 2)} class="fill-primary" data-bar={d} />}
            </g>
          );
        })}
        {labels.map((i) => (
          <text key={i} x={left + (i + 0.5) * step} y={H - 6} text-anchor={dates.length === 1 ? 'middle' : i === 0 ? 'start' : i === dates.length - 1 ? 'end' : 'middle'} class="fill-muted" font-size="10">
            {short(dates[i])}
          </text>
        ))}
      </svg>
      <details class="text-sm">
        <summary class="flex min-h-[44px] cursor-pointer items-center font-medium">Table mein dekhein ▾</summary>
        <table class="tabular w-full text-left">
          <thead class="text-xs text-muted">
            <tr>
              <th scope="col" class="py-1 font-medium">Tareekh</th>
              <th scope="col" class="py-1 text-right font-medium">Quiz</th>
              <th scope="col" class="py-1 text-right font-medium">Diye</th>
              <th scope="col" class="py-1 text-right font-medium">Ausat</th>
            </tr>
          </thead>
          <tbody data-day-table>
            {p.days.map((d) => (
              <tr key={d.date} class="border-t border-border">
                <th scope="row" class="py-1 font-normal">{d.date}</th>
                <td class="py-1 text-right">{d.due}</td>
                <td class="py-1 text-right">{d.given}</td>
                <td class="py-1 text-right font-semibold">{pct(d.avg)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

export default function PlannerReport() {
  const today = pkDate();
  const [preset, setPreset] = useState<number | null>(7);
  const [from, setFrom] = useState(addDays(today, -6));
  const [to, setTo] = useState(today);
  const [data, setData] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const [csv, setCsv] = useState<{ busy: boolean; error: string }>({ busy: false, error: '' });
  const [shown, setShown] = useState(PAGE);
  const ok = validRange(from, to);
  const qs = `from=${from}&to=${to}`;

  useEffect(() => {
    let live = true;
    setData(null);
    setError('');
    setShown(PAGE);
    setCsv({ busy: false, error: '' });
    if (!ok) {
      setError(RANGE_MSG);
      return;
    }
    void adminJson<{ report: Report }>(`/api/admin/planner/report?${qs}`).then((r) => {
      if (!live) return;
      if (r.ok) setData(r.data.report);
      else setError(r.message);
    });
    return () => {
      live = false;
    };
  }, [qs]);

  function choose(days: number) {
    setPreset(days);
    setFrom(addDays(today, 1 - days));
    setTo(today);
  }

  async function download() {
    setCsv({ busy: true, error: '' });
    try {
      const res = await fetch(`/api/admin/planner/export?${qs}`, { cache: 'no-store', signal: AbortSignal.timeout(30_000) });
      if (res.status === 401) return location.reload();
      if (!res.ok) throw new Error(String(res.status));
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'gvs-planner.csv';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setCsv({ busy: false, error: '' });
    } catch {
      setCsv({ busy: false, error: 'CSV nahin ban saki. Internet dekh kar dobara koshish karein.' });
    }
  }

  const chip = (on: boolean) => `min-h-[44px] rounded-full px-4 text-sm font-semibold ${on ? 'bg-primary text-on-primary' : 'border border-border'}`;
  const parts = data && [
    { label: '80% ya zyada', n: data.high, key: 'high' },
    { label: '50 se 79%', n: data.mid, key: 'mid' },
    { label: '50% se kam', n: data.low, key: 'low' },
    { label: 'Abhi nahin diye', n: data.due - data.given, key: 'none' },
  ];
  return (
    <div class="flex flex-col gap-4" data-planner-report>
      <div class="flex flex-wrap gap-2" role="group" aria-label="Muddat">
        {PRESETS.map((x) => (
          <button key={x.days} type="button" aria-pressed={preset === x.days} onClick={() => choose(x.days)} class={chip(preset === x.days)} data-preset={x.days}>
            {x.label}
          </button>
        ))}
        <button type="button" aria-pressed={preset === null} onClick={() => setPreset(null)} class={chip(preset === null)} data-preset="own">
          Apni tareekhein
        </button>
      </div>
      {preset === null && (
        <div class="grid grid-cols-2 gap-2">
          <label class="flex flex-col gap-1 text-sm">
            Shuru
            <input type="date" value={from} max={today} onInput={(e) => setFrom((e.target as HTMLInputElement).value)} class={field} data-from />
          </label>
          <label class="flex flex-col gap-1 text-sm">
            Aakhir
            <input type="date" value={to} max={today} onInput={(e) => setTo((e.target as HTMLInputElement).value)} class={field} data-to />
          </label>
        </div>
      )}

      {error ? (
        <p class="text-sm text-wrong" role="alert" data-report-error>
          {error}
        </p>
      ) : !data || !parts ? (
        <p class="text-muted">Load ho raha hai…</p>
      ) : data.due === 0 ? (
        <p class="rounded-xl bg-surface-2 p-4" data-report-empty>
          {data.from === data.to ? 'Is din' : 'Is muddat mein'} kisi active student ka quiz nahin tha.
        </p>
      ) : (
        <>
          <dl class="grid grid-cols-2 gap-2" data-cards>
            {(
              [
                ['Active students', data.students],
                ['Ausat score', pct(data.avg)],
                ['Quiz diye', `${data.given} / ${data.due}`],
                ['Abhi nahin diye', data.due - data.given],
              ] as const
            ).map(([l, v]) => (
              <div key={l} class="rounded-xl border border-border bg-surface p-3">
                <dt class="text-xs text-muted">{l}</dt>
                <dd class="tabular text-2xl font-bold">{v}</dd>
              </div>
            ))}
          </dl>

          {data.from !== data.to && (
            <section class={card} aria-labelledby="rep-days">
              <h2 id="rep-days" class="text-lg">
                Din-war ausat score
              </h2>
              <DayChart key={qs} from={data.from} to={data.to} days={data.days} />
            </section>
          )}

          <section class={card} aria-labelledby="rep-parts">
            <h2 id="rep-parts" class="text-lg">
              Score ki taqseem
            </h2>
            <ul class="flex flex-col gap-3" data-parts>
              {parts.map((x) => (
                <li key={x.key} data-part={x.key}>
                  <p class="flex justify-between gap-2 text-sm">
                    <span>{x.label}</span>
                    <span class="tabular">
                      <strong>{x.n}</strong> quiz <span class="text-muted">({Math.round((x.n / data.due) * 100)}%)</span>
                    </span>
                  </p>
                  <div class="mt-1 h-2 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
                    <div class={`h-full rounded-full ${x.key === 'none' ? 'bg-muted' : 'bg-primary'}`} style={{ width: `${(x.n / data.due) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <section class={card} aria-labelledby="rep-list">
            <h2 id="rep-list" class="text-lg">
              Kis par tawajjo chahiye
            </h2>
            <p class="text-sm text-muted">Jin ke zyada quiz baqi hain woh upar.</p>
            <ul class="flex flex-col divide-y divide-border" data-attention>
              {data.list.slice(0, shown).map((s) => (
                <li key={s.id} class="flex items-start justify-between gap-3 py-2 text-sm">
                  <div class="min-w-0">
                    <p class="break-words font-semibold">{s.name}</p>
                    <p class="text-xs text-muted">{s.roll}</p>
                  </div>
                  <p class="tabular shrink-0 text-right">
                    <strong class={s.given < s.due ? 'text-warn' : 'text-correct'}>{s.given < s.due ? `${s.due - s.given} baqi` : '✓ sab diye'}</strong>
                    <span class="block text-xs text-muted">
                      {s.given} / {s.due} · ausat {pct(s.avg)}
                    </span>
                  </p>
                </li>
              ))}
            </ul>
            {data.list.length > shown && (
              <button type="button" onClick={() => setShown(shown + PAGE)} class="min-h-[44px] rounded-lg border border-border px-4 text-sm font-semibold" data-more>
                Aur dikhayen ({data.list.length - shown})
              </button>
            )}
          </section>

          <section class={card} aria-label="CSV">
            <button type="button" onClick={() => void download()} disabled={csv.busy} class="min-h-[44px] rounded-lg bg-primary px-4 text-sm font-semibold text-on-primary disabled:opacity-60" data-results-csv>
              {csv.busy ? 'Ban rahi hai…' : '⬇ Nateeje CSV (Excel)'}
            </button>
            {csv.error && (
              <p class="text-sm text-wrong" role="alert">
                {csv.error}
              </p>
            )}
            <ul class="flex list-disc flex-col gap-1 pl-5 text-xs text-muted">
              <li>Isi muddat ke nateeje: har student ka har din ka behtar score. Phone aur roll number nahin.</li>
              <li>Ausat sirf diye hue quiz ka hai. Baad mein diya hua quiz apni planner ki tareekh par ginta hai.</li>
              <li>Band kiye hue students shamil nahin.</li>
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
