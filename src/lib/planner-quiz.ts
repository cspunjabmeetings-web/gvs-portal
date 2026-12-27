// spec: F35-AC6..AC8, AC16, AC17, E42 (start, submit, finalize), 9.2, 9.3 — student ka apna planner; sirf server
// Sahih jawab aur tashreeh sirf final ke baad (viewOf). Phone, roll number, naam kisi public jawab mein nahin.
import * as v from 'valibot';
import { clientIp, fail, ok, readJson, sameOrigin, API_MSG, type ApiResult } from './api';
import { safeEqual } from './admin-auth';
import { checkLimit } from './ratelimit';
import { normalizeLocal } from './phone';
import { pkDate } from './pkdate';
import { normalizeRoll, PLAN_LIMITS as L, type DayState, type Overview, type PlanQuestion } from './planner-plan';

export interface PlannerEnv {
  DB: D1Database;
  SESSION_SECRET?: string;
}
type Deps = { now?: () => Date };

const MIN = 60_000;
/** Test ka waqt khatam hone ke baad itni der tak jawab qabool (internet toot jaye) */
export const SUBMIT_GRACE_MS = 10 * MIN;

export const QUIZ_MSG = {
  invalid: 'Maloomat sahih shakal mein nahin.',
  key: 'Phone ya roll number sahih nahin, ya band hai. GVS Academy admin se rabta karein.',
  limited: 'Bohat dafa ghalat roll number likha gaya. 15 minute baad koshish karein.',
  no_day: 'Yeh quiz nahin mila. Page dobara kholein.',
  locked: 'Yeh quiz abhi nahin khula. Apni tareekh ko raat 12 baje khulega.',
  over: 'Aap ke exam ki tareekh guzar chuki hai, ab naya quiz shuru nahin ho sakta.',
  no_attempt: 'Yeh koshish nahin mili. Page dobara kholein.',
  late: 'Is koshish ka waqt guzar gaya, jawab jama nahin hue.',
  done: 'Aap yeh quiz mukammal kar chuke hain.',
  nothing: 'Pehle kam az kam ek dafa quiz jama karein.',
} as const;

const Id = v.pipe(v.number(), v.integer(), v.minValue(1));
const who = { phone: v.pipe(v.string(), v.maxLength(40)), roll: v.pipe(v.string(), v.maxLength(40)) };
/** day null: poora planner; day + begin false: us din ki halat; begin true: koshish shuru */
export const StartBody = v.object({ ...who, day: v.nullable(Id), begin: v.boolean() });
export const SubmitBody = v.object({
  ...who,
  attemptId: Id,
  answers: v.pipe(v.array(v.nullable(v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(L.maxOptions - 1)))), v.minLength(L.minMcqs), v.maxLength(L.maxMcqs)),
});
export const FinalizeBody = v.object({ ...who, day: Id });

/** F35-AC7: score sirf yahan banta hai; khali jawab = 0 */
export const scoreAnswers = (qs: PlanQuestion[], answers: (number | null)[]) => qs.reduce((n, q, i) => n + (answers[i] === q.correctIndex ? 1 : 0), 0);

interface Student {
  id: number;
  examDate: string;
  seconds: number;
  max: number;
}
interface DayRow {
  id: number;
  quiz_date: string;
  work: string;
  questions_json: string;
  question_count: number;
}
interface AttemptRow {
  id: number;
  attempt_number: number;
  score: number | null;
  answers_json: string | null;
  is_final: number;
  started_at: string;
  submitted_at: string | null;
}

const deadline = (s: Student, count: number, startedAt: string) => Date.parse(startedAt) + count * s.seconds * 1000 + SUBMIT_GRACE_MS;
const examOver = (s: Student, now: Date) => pkDate(now) > s.examDate;

/** Ek din ki halat. `review` sirf final par */
function viewOf(s: Student, d: DayRow, rows: AttemptRow[], now: Date): DayState {
  const final = rows.some((r) => r.is_final === 1);
  // Barabar score par pehli koshish
  const best = rows.filter((r) => r.score !== null).reduce<AttemptRow | null>((b, r) => (!b || r.score! > b.score! ? r : b), null);
  const over = examOver(s, now);
  const state: DayState = {
    id: d.id,
    date: d.quiz_date,
    work: d.work,
    total: d.question_count,
    seconds: s.seconds,
    maxAttempts: s.max,
    attempts: rows.map((r) => ({ n: r.attempt_number, score: r.score })),
    left: final || over ? 0 : Math.max(0, s.max - rows.length),
    best: best?.score ?? null,
    final,
    over,
  };
  if (final) {
    const picked = JSON.parse(best?.answers_json ?? '[]') as (number | null)[];
    state.review = (JSON.parse(d.questions_json) as PlanQuestion[]).map((x, i) => ({ ...x, picked: picked[i] ?? null }));
  }
  return state;
}

const attemptsOf = async (db: D1Database, dayId: number) =>
  (
    await db
      .prepare('SELECT id, attempt_number, score, answers_json, is_final, started_at, submitted_at FROM planner_attempts WHERE day_id = ?1 ORDER BY attempt_number')
      .bind(dayId)
      .all<AttemptRow>()
  ).results;

/** Sirf apna din (student_id ke sath) */
const dayOf = (db: D1Database, s: Student, dayId: number) =>
  db.prepare('SELECT id, quiz_date, work, questions_json, question_count FROM planner_days WHERE id = ?1 AND student_id = ?2').bind(dayId, s.id).first<DayRow>();

/** "gvs 101", "GVS101", "GVS-101" ek hi baat */
const bare = (roll: string) => normalizeRoll(roll).replaceAll('-', '');

/** F35-AC16: phone + roll. Anjaan number, ghalat roll, band student: ek hi jawab; sirf ghalat koshish ginti hai */
async function student(request: Request, env: PlannerEnv & { SESSION_SECRET: string }, phoneRaw: string, rollRaw: string, now: Date): Promise<Student | ApiResult> {
  const db = env.DB;
  const ip = clientIp(request);
  const phone = normalizeLocal(phoneRaw);
  const [byPhone, byIp] = await Promise.all([
    checkLimit(db, env.SESSION_SECRET, { scope: 'planner:phone', value: `${phone ?? ''}|${ip}`, max: 5, windowMs: 15 * MIN }, now),
    checkLimit(db, env.SESSION_SECRET, { scope: 'planner:ip', value: ip, max: 30, windowMs: 15 * MIN }, now),
  ]);
  if (!byPhone.allowed || !byIp.allowed) return fail(429, 'rate_limited', QUIZ_MSG.limited);
  // Ek phone par kai students (bhai/behen) ho sakte hain
  const rows = phone
    ? (
        await db
          .prepare('SELECT id, roll_number, exam_date, seconds_per_question, max_attempts, is_active FROM planner_students WHERE student_phone = ?1')
          .bind(phone)
          .all<{ id: number; roll_number: string; exam_date: string; seconds_per_question: number; max_attempts: number; is_active: number }>()
      ).results
    : [];
  for (const r of rows) {
    if ((await safeEqual(bare(rollRaw), bare(r.roll_number))) && r.is_active === 1) return { id: r.id, examDate: r.exam_date, seconds: r.seconds_per_question, max: r.max_attempts };
  }
  await db.batch([byPhone.increment, byIp.increment]);
  return fail(403, 'key', QUIZ_MSG.key);
}

const isStudent = (x: Student | ApiResult): x is Student => 'id' in x;

/** Teeno POST ka sanjha hissa: Origin, body, phone + roll; DB kharab ho to 503 */
async function withStudent<T extends { phone: string; roll: string }>(
  request: Request,
  env: PlannerEnv,
  schema: v.GenericSchema<unknown, T>,
  deps: Deps,
  run: (s: Student, body: T, now: Date) => Promise<ApiResult>,
): Promise<ApiResult> {
  if (!sameOrigin(request)) return fail(403, 'origin', API_MSG.origin);
  const body = await readJson(request, 4 * 1024);
  if (!body.ok) return body.res;
  const p = v.safeParse(schema, body.data);
  if (!p.success) return fail(400, 'invalid', QUIZ_MSG.invalid);
  if (!env.SESSION_SECRET) return fail(503, 'unavailable', API_MSG.unavailable);
  const now = (deps.now ?? (() => new Date()))();
  try {
    const s = await student(request, { DB: env.DB, SESSION_SECRET: env.SESSION_SECRET }, p.output.phone, p.output.roll, now);
    return isStudent(s) ? await run(s, p.output, now) : s;
  } catch {
    return fail(503, 'unavailable', API_MSG.unavailable);
  }
}

/** Khule hue din (aaj aur pehle), naye upar; aage ka sirf agli tareekh */
async function overview(db: D1Database, s: Student, now: Date): Promise<ApiResult> {
  const today = pkDate(now);
  const [open, next] = await Promise.all([
    db
      .prepare(
        `SELECT d.id, d.quiz_date, d.work, d.question_count, COUNT(a.id) AS tries, COUNT(a.submitted_at) AS sent, MAX(a.score) AS best, COALESCE(MAX(a.is_final), 0) AS final
         FROM planner_days d LEFT JOIN planner_attempts a ON a.day_id = d.id WHERE d.student_id = ?1 AND d.quiz_date <= ?2 GROUP BY d.id ORDER BY d.quiz_date DESC`,
      )
      .bind(s.id, today)
      .all<{ id: number; quiz_date: string; work: string; question_count: number; tries: number; sent: number; best: number | null; final: number }>(),
    db.prepare('SELECT quiz_date FROM planner_days WHERE student_id = ?1 AND quiz_date > ?2 ORDER BY quiz_date LIMIT 1').bind(s.id, today).first<{ quiz_date: string }>(),
  ]);
  const over = examOver(s, now);
  const o: Overview = {
    today,
    examDate: s.examDate,
    over,
    next: over ? null : (next?.quiz_date ?? null),
    done: open.results.filter((r) => r.sent > 0).length,
    days: open.results.map((r) => ({
      id: r.id,
      date: r.quiz_date,
      work: r.work,
      total: r.question_count,
      best: r.best,
      left: r.final || over ? 0 : Math.max(0, s.max - r.tries),
      final: r.final === 1,
    })),
  };
  return ok({ overview: o });
}

/** E42 start */
export function startQuiz(request: Request, env: PlannerEnv, deps: Deps = {}): Promise<ApiResult> {
  return withStudent(request, env, StartBody, deps, async (s, body, now) => {
    const db = env.DB;
    if (body.day === null) return overview(db, s, now);
    const d = await dayOf(db, s, body.day);
    if (!d) return fail(404, 'no_day', QUIZ_MSG.no_day);
    if (d.quiz_date > pkDate(now)) return fail(403, 'locked', QUIZ_MSG.locked);

    const over = examOver(s, now);
    if (body.begin && !over) {
      // Ek hi SQL: had aur final ki jaanch + agla number (do tab ek sath bhi had nahin torte)
      const made = await db
        .prepare(
          `INSERT INTO planner_attempts (day_id, attempt_number, total_marks, started_at)
           SELECT ?1, COUNT(*) + 1, CAST(?2 AS INTEGER), ?3 FROM planner_attempts WHERE day_id = ?1
           HAVING COUNT(*) < CAST(?4 AS INTEGER) AND COALESCE(MAX(is_final), 0) = 0
           RETURNING id, attempt_number`,
        )
        .bind(d.id, d.question_count, now.toISOString(), s.max)
        .first<{ id: number; attempt_number: number }>();
      if (made) {
        const questions = (JSON.parse(d.questions_json) as PlanQuestion[]).map(({ subject, question, options }) => ({ subject, question, options }));
        return ok({ state: viewOf(s, d, await attemptsOf(db, d.id), now), attempt: { id: made.id, n: made.attempt_number, questions } });
      }
    }

    let rows = await attemptsOf(db, d.id);
    const open = rows.some((r) => !r.submitted_at && now.getTime() <= deadline(s, d.question_count, r.started_at));
    // Saari koshishein lag chukin, aakhri beech mein chhori: ab final
    if (rows.length >= s.max && !open && !rows.some((r) => r.is_final === 1)) {
      await db.prepare('UPDATE planner_attempts SET is_final = 1 WHERE id = ?1').bind(rows[rows.length - 1].id).run();
      rows = await attemptsOf(db, d.id);
    }
    return ok({ state: viewOf(s, d, rows, now), ...(body.begin ? { message: over ? QUIZ_MSG.over : QUIZ_MSG.done } : {}) });
  });
}

/** E42 submit: apni khuli koshish ke jawab. Jawab raste mein gum ho to dobara bhejna mehfooz (pehla nateeja wapas) */
export function submitQuiz(request: Request, env: PlannerEnv, deps: Deps = {}): Promise<ApiResult> {
  return withStudent(request, env, SubmitBody, deps, async (s, body, now) => {
    const db = env.DB;
    const row = await db
      .prepare(
        `SELECT d.id, d.quiz_date, d.work, d.questions_json, d.question_count, a.started_at, a.submitted_at
         FROM planner_attempts a JOIN planner_days d ON d.id = a.day_id WHERE a.id = ?1 AND d.student_id = ?2`,
      )
      .bind(body.attemptId, s.id)
      .first<DayRow & { started_at: string; submitted_at: string | null }>();
    if (!row) return fail(404, 'no_attempt', QUIZ_MSG.no_attempt);
    if (body.answers.length !== row.question_count) return fail(400, 'invalid', QUIZ_MSG.invalid);
    if (!row.submitted_at) {
      if (now.getTime() > deadline(s, row.question_count, row.started_at)) return fail(409, 'late', QUIZ_MSG.late);
      const score = scoreAnswers(JSON.parse(row.questions_json) as PlanQuestion[], body.answers);
      const r = await db
        .prepare(
          `UPDATE planner_attempts SET score = CAST(?1 AS INTEGER), answers_json = ?2, submitted_at = ?3,
             is_final = CASE WHEN attempt_number >= CAST(?4 AS INTEGER) THEN 1 ELSE 0 END
           WHERE id = ?5 AND submitted_at IS NULL AND NOT EXISTS (SELECT 1 FROM planner_attempts WHERE day_id = ?6 AND is_final = 1)`,
        )
        .bind(score, JSON.stringify(body.answers), now.toISOString(), s.max, body.attemptId, row.id)
        .run();
      if (r.meta.changes !== 1) return fail(409, 'done', QUIZ_MSG.done);
    }
    return ok({ state: viewOf(s, row, await attemptsOf(db, row.id), now) });
  });
}

/** E42 finalize: aakhri jama shuda koshish par nishan; ab jawab aur tashreeh. Exam ke baad bhi (jawab dekhne ke liye) */
export function finalizeQuiz(request: Request, env: PlannerEnv, deps: Deps = {}): Promise<ApiResult> {
  return withStudent(request, env, FinalizeBody, deps, async (s, body, now) => {
    const db = env.DB;
    const d = await dayOf(db, s, body.day);
    if (!d) return fail(404, 'no_day', QUIZ_MSG.no_day);
    let rows = await attemptsOf(db, d.id);
    if (!rows.some((r) => r.is_final === 1)) {
      const last = rows.filter((r) => r.submitted_at).at(-1);
      if (!last) return fail(409, 'nothing', QUIZ_MSG.nothing);
      await db.prepare('UPDATE planner_attempts SET is_final = 1 WHERE id = ?1').bind(last.id).run();
      rows = await attemptsOf(db, d.id);
    }
    return ok({ state: viewOf(s, d, rows, now) });
  });
}
