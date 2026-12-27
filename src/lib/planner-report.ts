// spec: F35-AC10 (E45 report), F35-AC11 (E46 CSV), 9.2 — sirf active students, sirf khule hue din (aaj tak); sirf admin
// CSV mein phone aur roll number nahin (owner: roll number se hi quiz khulta hai).
import { BOM, csvRow, karachiTime } from './admin-export';
import { requireAdmin } from './admin-auth';
import { fail, ok, toResponse, API_MSG, type ApiResult } from './api';
import type { ContentEnv } from './content-import';
import { pkDate } from './pkdate';
import { byAttention, RANGE_MSG, validRange, type PlannerReport } from './planner-report-rules';

type Deps = { now?: () => Date };

/** Har khula din: us ka behtar score. CROSS JOIN: pehle active students, phir har ek ke din index se. MATERIALIZED: behtar score ek hi dafa nikle */
const DAYS = `WITH x AS MATERIALIZED (SELECT s.id AS sid, d.quiz_date AS date, d.question_count AS total,
    (SELECT MAX(a.score) FROM planner_attempts a WHERE a.day_id = d.id) AS best
  FROM planner_students s CROSS JOIN planner_days d ON d.student_id = s.id AND d.quiz_date BETWEEN ?1 AND ?2
  WHERE s.is_active = 1)`;
const AVG = 'AVG(best * 100.0 / total)';
const round = (n: number | null) => (n === null ? null : Math.round(n));

function range(request: Request, deps: Deps): { from: string; to: string } | null {
  const p = new URL(request.url).searchParams;
  const from = p.get('from') ?? '';
  const to = p.get('to') ?? '';
  if (!validRange(from, to)) return null;
  // Aage ke din abhi khule nahin: "nahin diye" mein na ginein
  const today = pkDate((deps.now ?? (() => new Date()))());
  return { from, to: to > today ? today : to };
}

export async function plannerReport(request: Request, env: ContentEnv, deps: Deps = {}): Promise<ApiResult> {
  const denied = await requireAdmin(request, env);
  if (denied) return denied;
  const r = range(request, deps);
  if (!r) return fail(400, 'invalid', RANGE_MSG);
  const db = env.DB;
  try {
    const [count, days, list] = await Promise.all([
      db.prepare('SELECT COUNT(*) AS n FROM planner_students WHERE is_active = 1').first<{ n: number }>(),
      db
        .prepare(
          `${DAYS} SELECT date, COUNT(*) AS due, COUNT(best) AS given, ${AVG} AS avg, COALESCE(SUM(best * 100.0 / total), 0) AS sum,
             COALESCE(SUM(best * 100 >= total * 80), 0) AS high, COALESCE(SUM(best * 100 < total * 50), 0) AS low
           FROM x GROUP BY date ORDER BY date`,
        )
        .bind(r.from, r.to)
        .all<{ date: string; due: number; given: number; avg: number | null; sum: number; high: number; low: number }>(),
      db
        .prepare(
          `${DAYS} SELECT s.id, s.student_name AS name, s.roll_number AS roll, g.due, g.given, g.avg
           FROM (SELECT sid, COUNT(*) AS due, COUNT(best) AS given, ${AVG} AS avg FROM x GROUP BY sid) g JOIN planner_students s ON s.id = g.sid`,
        )
        .bind(r.from, r.to)
        .all<{ id: number; name: string; roll: string; due: number; given: number; avg: number | null }>(),
    ]);
    const sum = (k: 'due' | 'given' | 'sum' | 'high' | 'low') => days.results.reduce((n, d) => n + d[k], 0);
    const given = sum('given');
    const report: PlannerReport = {
      ...r,
      students: count?.n ?? 0,
      due: sum('due'),
      given,
      avg: given ? round(sum('sum') / given) : null,
      high: sum('high'),
      mid: given - sum('high') - sum('low'),
      low: sum('low'),
      days: days.results.map((d) => ({ date: d.date, due: d.due, given: d.given, avg: round(d.avg) })),
      list: list.results.map((s) => ({ ...s, avg: round(s.avg) })).sort(byAttention),
    };
    return ok({ report });
  } catch {
    return fail(503, 'unavailable', API_MSG.unavailable);
  }
}

export const RESULTS_HEADER = ['Naam', 'Quiz ki tareekh', 'Planner ka kaam', 'Koshishein', 'Behtar score', 'Kul sawal', 'Feesad', 'Jama ka waqt (Pakistan)'] as const;

export async function exportResults(request: Request, env: ContentEnv, deps: Deps = {}): Promise<Response> {
  const denied = await requireAdmin(request, env);
  if (denied) return toResponse(denied);
  const r = range(request, deps);
  if (!r) return toResponse(fail(400, 'invalid', RANGE_MSG));
  try {
    // Jama ka waqt: behtar koshish ka (barabar score par pehli)
    const { results } = await env.DB.prepare(
      `SELECT s.student_name AS name, d.quiz_date AS date, d.work, d.question_count AS total,
         (SELECT COUNT(*) FROM planner_attempts a WHERE a.day_id = d.id) AS tries,
         (SELECT MAX(a.score) FROM planner_attempts a WHERE a.day_id = d.id) AS best,
         (SELECT a.submitted_at FROM planner_attempts a WHERE a.day_id = d.id AND a.score IS NOT NULL ORDER BY a.score DESC, a.attempt_number LIMIT 1) AS at
       FROM planner_students s CROSS JOIN planner_days d ON d.student_id = s.id AND d.quiz_date BETWEEN ?1 AND ?2
       WHERE s.is_active = 1 ORDER BY s.student_name, s.id, d.quiz_date`,
    )
      .bind(r.from, r.to)
      .all<{ name: string; date: string; work: string; total: number; tries: number; best: number | null; at: string | null }>();
    const lines = [csvRow([...RESULTS_HEADER]), ...results.map((x) => csvRow([x.name, x.date, x.work, x.tries, x.best, x.total, x.best === null ? '' : Math.round((x.best * 100) / x.total), karachiTime(x.at)]))];
    return new Response(BOM + lines.join('\r\n') + '\r\n', {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="gvs-planner-${r.from}-se-${r.to}.csv"`,
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex',
      },
    });
  } catch {
    return toResponse(fail(503, 'unavailable', API_MSG.unavailable));
  }
}
