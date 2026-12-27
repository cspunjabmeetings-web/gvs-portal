// spec: F35-AC5..AC8, E42 (start, submit, finalize), E43 (admin: koshishein, reset), 9.2, 9.3 — sirf server
// Sahih jawab aur tashreeh sirf final ke baad (viewOf). Phone, key, naam kisi public jawab mein nahin.
import * as v from 'valibot';
import { clientIp, fail, ok, readJson, sameOrigin, API_MSG, type ApiResult } from './api';
import { adminPost, requireAdmin, safeEqual } from './admin-auth';
import { checkLimit } from './ratelimit';
import { normalizeLocal } from './phone';
import { pkDate } from './pkdate';
import { PLANNER_LIMITS as L, type AttemptScore, type PlannerQuestion, type PlannerState, type QuizAttempts } from './planner-rules';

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
  key: 'Access key ghalat ya band hai. GVS Academy admin se rabta karein.',
  limited: 'Bohat dafa ghalat key likhi gayi. 15 minute baad koshish karein.',
  no_quiz: 'Aaj koi quiz nahin hai.',
  no_attempt: 'Yeh koshish nahin mili. Page dobara kholein.',
  late: 'Is koshish ka waqt guzar gaya, jawab jama nahin hue.',
  done: 'Aap aaj ka quiz mukammal kar chuke hain.',
  nothing: 'Pehle kam az kam ek dafa quiz jama karein.',
} as const;

const Id = v.pipe(v.number(), v.integer(), v.minValue(1));
const who = { phone: v.pipe(v.string(), v.maxLength(40)), key: v.pipe(v.string(), v.maxLength(20)) };
export const StartBody = v.object({ ...who, begin: v.boolean() });
export const SubmitBody = v.object({
  ...who,
  attemptId: Id,
  answers: v.pipe(v.array(v.nullable(v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(L.maxOptions - 1)))), v.length(L.mcqs)),
});
export const FinalizeBody = v.object({ ...who, quizId: Id });

/** F35-AC7: score sirf yahan banta hai; khali jawab = 0 */
export const scoreAnswers = (qs: PlannerQuestion[], answers: (number | null)[]) => qs.reduce((n, q, i) => n + (answers[i] === q.correctIndex ? 1 : 0), 0);

interface QuizRow {
  id: number;
  day_number: number;
  quiz_date: string;
  topic: string;
  questions_json: string;
  seconds_per_question: number;
  max_attempts: number;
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
const QUIZ_COLS = 'id, day_number, quiz_date, topic, questions_json, seconds_per_question, max_attempts';

const deadline = (q: QuizRow, startedAt: string) => Date.parse(startedAt) + L.mcqs * q.seconds_per_question * 1000 + SUBMIT_GRACE_MS;

/** Student ko dikhne wali halat. `review` sirf final par */
function viewOf(q: QuizRow, rows: AttemptRow[]): PlannerState {
  const attempts: AttemptScore[] = rows.map((r) => ({ n: r.attempt_number, score: r.score }));
  const final = rows.some((r) => r.is_final === 1);
  // Barabar score par pehli koshish
  const best = rows.filter((r) => r.score !== null).reduce<AttemptRow | null>((b, r) => (!b || r.score! > b.score! ? r : b), null);
  const state: PlannerState = {
    quiz: { id: q.id, day: q.day_number, date: q.quiz_date, topic: q.topic, seconds: q.seconds_per_question, total: L.mcqs, maxAttempts: q.max_attempts },
    attempts,
    left: final ? 0 : Math.max(0, q.max_attempts - rows.length),
    best: best?.score ?? null,
    final,
  };
  if (final) {
    const picked = JSON.parse(best?.answers_json ?? '[]') as (number | null)[];
    state.review = (JSON.parse(q.questions_json) as PlannerQuestion[]).map((x, i) => ({ ...x, picked: picked[i] ?? null }));
  }
  return state;
}

const attemptsOf = async (db: D1Database, quizId: number, keyId: number) =>
  (
    await db
      .prepare('SELECT id, attempt_number, score, answers_json, is_final, started_at, submitted_at FROM daily_quiz_attempts WHERE quiz_id = ?1 AND access_key_id = ?2 ORDER BY attempt_number')
      .bind(quizId, keyId)
      .all<AttemptRow>()
  ).results;

type Student = { id: number; name: string };

/** F35-AC5: phone + key. Anjaan number, ghalat key, band student: ek hi jawab; sirf ghalat koshish ginti hai */
async function student(request: Request, env: PlannerEnv & { SESSION_SECRET: string }, phoneRaw: string, keyRaw: string, now: Date): Promise<Student | ApiResult> {
  const db = env.DB;
  const ip = clientIp(request);
  const phone = normalizeLocal(phoneRaw);
  const [byPhone, byIp] = await Promise.all([
    checkLimit(db, env.SESSION_SECRET, { scope: 'planner:phone', value: `${phone ?? ''}|${ip}`, max: 5, windowMs: 15 * MIN }, now),
    checkLimit(db, env.SESSION_SECRET, { scope: 'planner:ip', value: ip, max: 30, windowMs: 15 * MIN }, now),
  ]);
  if (!byPhone.allowed || !byIp.allowed) return fail(429, 'rate_limited', QUIZ_MSG.limited);
  const row = phone
    ? await db
        .prepare('SELECT id, student_name, access_key, is_active FROM quiz_access_keys WHERE student_phone = ?1')
        .bind(phone)
        .first<{ id: number; student_name: string; access_key: string; is_active: number }>()
    : null;
  const same = await safeEqual(keyRaw.trim(), row?.access_key ?? '-');
  if (row && same && row.is_active === 1) return { id: row.id, name: row.student_name };
  await db.batch([byPhone.increment, byIp.increment]);
  return fail(403, 'key', QUIZ_MSG.key);
}

const isStudent = (x: Student | ApiResult): x is Student => 'id' in x;

/** Teeno POST ka sanjha hissa: Origin, body, phone + key; DB kharab ho to 503 */
async function withStudent<T extends { phone: string; key: string }>(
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
    const s = await student(request, { DB: env.DB, SESSION_SECRET: env.SESSION_SECRET }, p.output.phone, p.output.key, now);
    return isStudent(s) ? await run(s, p.output, now) : s;
  } catch {
    return fail(503, 'unavailable', API_MSG.unavailable);
  }
}

/** E42 start. begin=false: sirf aaj ki halat (sawal nahin). begin=true: koshish gin li jati hai, phir sawal (jawab ke baghair) */
export function startQuiz(request: Request, env: PlannerEnv, deps: Deps = {}): Promise<ApiResult> {
  return withStudent(request, env, StartBody, deps, async (s, body, now) => {
    const db = env.DB;
    const quiz = await db.prepare(`SELECT ${QUIZ_COLS} FROM daily_quizzes WHERE quiz_date = ?1 AND is_active = 1`).bind(pkDate(now)).first<QuizRow>();
    if (!quiz) return fail(404, 'no_quiz', QUIZ_MSG.no_quiz);

    if (body.begin) {
      // Ek hi SQL: had aur final ki jaanch + agla number (do tab ek sath bhi had nahin torte)
      const made = await db
        .prepare(
          `INSERT INTO daily_quiz_attempts (quiz_id, access_key_id, student_name, attempt_number, total_marks, started_at)
           SELECT ?1, ?2, ?3, COUNT(*) + 1, ${L.mcqs}, ?4 FROM daily_quiz_attempts WHERE quiz_id = ?1 AND access_key_id = ?2
           HAVING COUNT(*) < CAST(?5 AS INTEGER) AND COALESCE(MAX(is_final), 0) = 0
           RETURNING id, attempt_number`,
        )
        .bind(quiz.id, s.id, s.name, now.toISOString(), quiz.max_attempts)
        .first<{ id: number; attempt_number: number }>();
      if (made) {
        const questions = (JSON.parse(quiz.questions_json) as PlannerQuestion[]).map(({ question, options }) => ({ question, options }));
        return ok({ state: viewOf(quiz, await attemptsOf(db, quiz.id, s.id)), attempt: { id: made.id, n: made.attempt_number, questions } });
      }
    }

    let rows = await attemptsOf(db, quiz.id, s.id);
    const open = rows.some((r) => !r.submitted_at && now.getTime() <= deadline(quiz, r.started_at));
    // Saari koshishein lag chukin, aakhri beech mein chhori: ab final
    if (rows.length >= quiz.max_attempts && !open && !rows.some((r) => r.is_final === 1)) {
      await db.prepare('UPDATE daily_quiz_attempts SET is_final = 1 WHERE id = ?1').bind(rows[rows.length - 1].id).run();
      rows = await attemptsOf(db, quiz.id, s.id);
    }
    return ok({ state: viewOf(quiz, rows), ...(body.begin ? { message: QUIZ_MSG.done } : {}) });
  });
}

/** E42 submit: apni khuli koshish ke jawab. Jawab raste mein gum ho to dobara bhejna mehfooz (pehla nateeja wapas) */
export function submitQuiz(request: Request, env: PlannerEnv, deps: Deps = {}): Promise<ApiResult> {
  return withStudent(request, env, SubmitBody, deps, async (s, body, now) => {
    const db = env.DB;
    const row = await db
      .prepare(`SELECT q.id, q.day_number, q.quiz_date, q.topic, q.questions_json, q.seconds_per_question, q.max_attempts, a.started_at, a.submitted_at
                FROM daily_quiz_attempts a JOIN daily_quizzes q ON q.id = a.quiz_id WHERE a.id = ?1 AND a.access_key_id = ?2`)
      .bind(body.attemptId, s.id)
      .first<QuizRow & { started_at: string; submitted_at: string | null }>();
    if (!row) return fail(404, 'no_attempt', QUIZ_MSG.no_attempt);
    if (!row.submitted_at) {
      if (now.getTime() > deadline(row, row.started_at)) return fail(409, 'late', QUIZ_MSG.late);
      const score = scoreAnswers(JSON.parse(row.questions_json) as PlannerQuestion[], body.answers);
      const r = await db
        .prepare(
          `UPDATE daily_quiz_attempts SET score = CAST(?1 AS INTEGER), answers_json = ?2, submitted_at = ?3,
             is_final = CASE WHEN attempt_number >= CAST(?4 AS INTEGER) THEN 1 ELSE 0 END
           WHERE id = ?5 AND submitted_at IS NULL
             AND NOT EXISTS (SELECT 1 FROM daily_quiz_attempts WHERE quiz_id = ?6 AND access_key_id = ?7 AND is_final = 1)`,
        )
        .bind(score, JSON.stringify(body.answers), now.toISOString(), row.max_attempts, body.attemptId, row.id, s.id)
        .run();
      if (r.meta.changes !== 1) return fail(409, 'done', QUIZ_MSG.done);
    }
    return ok({ state: viewOf(row, await attemptsOf(db, row.id, s.id)) });
  });
}

/** E42 finalize: aakhri jama shuda koshish par nishan; ab jawab aur tashreeh. Raat 12 ke baad bhi (quizId se) */
export function finalizeQuiz(request: Request, env: PlannerEnv, deps: Deps = {}): Promise<ApiResult> {
  return withStudent(request, env, FinalizeBody, deps, async (s, body) => {
    const db = env.DB;
    const quiz = await db.prepare(`SELECT ${QUIZ_COLS} FROM daily_quizzes WHERE id = ?1`).bind(body.quizId).first<QuizRow>();
    if (!quiz) return fail(404, 'no_quiz', QUIZ_MSG.no_attempt);
    let rows = await attemptsOf(db, quiz.id, s.id);
    if (!rows.some((r) => r.is_final === 1)) {
      const last = rows.filter((r) => r.submitted_at).at(-1);
      if (!last) return fail(409, 'nothing', QUIZ_MSG.nothing);
      await db.prepare('UPDATE daily_quiz_attempts SET is_final = 1 WHERE id = ?1').bind(last.id).run();
      rows = await attemptsOf(db, quiz.id, s.id);
    }
    return ok({ state: viewOf(quiz, rows) });
  });
}

// ---- E43 admin ----
export async function listAttempts(request: Request, env: PlannerEnv): Promise<ApiResult> {
  const denied = await requireAdmin(request, env);
  if (denied) return denied;
  const quiz = new URL(request.url).searchParams.get('quiz') ?? '';
  if (!/^[1-9]\d{0,9}$/.test(quiz)) return fail(400, 'invalid', QUIZ_MSG.invalid);
  try {
    const { results } = await env.DB.prepare(
      `SELECT k.id, k.student_name, a.attempt_number, a.score, a.is_final FROM daily_quiz_attempts a
       JOIN quiz_access_keys k ON k.id = a.access_key_id WHERE a.quiz_id = ?1 ORDER BY k.student_name, k.id, a.attempt_number`,
    )
      .bind(Number(quiz))
      .all<{ id: number; student_name: string; attempt_number: number; score: number | null; is_final: number }>();
    const byStudent = new Map<number, QuizAttempts>();
    for (const r of results) {
      const x = byStudent.get(r.id) ?? { studentId: r.id, name: r.student_name, attempts: [], best: null, final: false };
      x.attempts.push({ n: r.attempt_number, score: r.score });
      if (r.score !== null) x.best = Math.max(x.best ?? 0, r.score);
      x.final ||= r.is_final === 1;
      byStudent.set(r.id, x);
    }
    return ok({ items: [...byStudent.values()] });
  } catch {
    return fail(503, 'unavailable', API_MSG.unavailable);
  }
}

const ResetBody = v.object({ quizId: Id, studentId: Id });

/** Ek student ki ek din ki saari koshishein mitana (F35-AC6) */
export async function resetAttempts(request: Request, env: PlannerEnv): Promise<ApiResult> {
  const denied = (await requireAdmin(request, env)) ?? adminPost(request);
  if (denied) return denied;
  const body = await readJson(request, 1024);
  if (!body.ok) return body.res;
  const p = v.safeParse(ResetBody, body.data);
  if (!p.success) return fail(400, 'invalid', QUIZ_MSG.invalid);
  try {
    const r = await env.DB.prepare('DELETE FROM daily_quiz_attempts WHERE quiz_id = ?1 AND access_key_id = ?2').bind(p.output.quizId, p.output.studentId).run();
    return r.meta.changes > 0 ? ok() : fail(404, 'not_found', 'Is student ki koi koshish nahin mili.');
  } catch {
    return fail(503, 'unavailable', API_MSG.unavailable);
  }
}
