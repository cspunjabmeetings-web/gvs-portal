// spec: F35-AC1..AC4, E40, E41, 9.2 — Study Planner Quiz: quiz import/on-off/waqt/mitana, student keys (sirf admin, sirf server)
import * as v from 'valibot';
import { fail, ok, readJson, sameOrigin, API_MSG, type ApiResult } from './api';
import { adminPost, requireAdmin } from './admin-auth';
import type { ContentEnv } from './content-import';
import { isDateStr } from './pkdate';
import {
  checkStudent,
  isKey,
  isSeconds,
  KEY_MSG,
  parseStudents,
  PLANNER_BODY_LIMIT,
  PLANNER_LIMITS as L,
  SECONDS_MSG,
  type AdminQuiz,
  type AdminStudent,
  type PlannerQuestion,
} from './planner-rules';

type Deps = { now?: () => Date };
const nowIso = (d: Deps) => (d.now ?? (() => new Date()))().toISOString();
const unavailable = () => fail(503, 'unavailable', API_MSG.unavailable);

export const PLANNER_MSG = {
  invalid: 'Maloomat sahih shakal mein nahin.',
  no_quiz: 'Yeh quiz nahin mila (shayad mit chuka).',
  no_student: 'Yeh student nahin mila (shayad mit chuka).',
  quiz_used: 'Is quiz ko students shuru kar chuke hain, is liye mit nahin sakta. Band kar dein.',
  too_big: 'File 600 KB se bari hai. Kam din ke quizzes bhejein.',
} as const;

// ---- Quiz JSON ki shakal ----
const str = (max: number, min = 1) =>
  v.pipe(v.string('matn (text) hona chahiye'), v.trim(), v.minLength(min, 'khali hai'), v.maxLength(max, `${max} harf se lamba hai`));
const int = (min: number, max: number) => {
  const m = `${min} se ${max} tak poora number ho`;
  return v.pipe(v.number(m), v.integer(m), v.minValue(min, m), v.maxValue(max, m));
};
/** strictObject: khana ghaib, ya spec se bahar ka khana */
const keyMsg = (i: { expected: string | null }) => (i.expected === 'never' ? 'yeh khana nahin chalta, hata dein' : 'yeh khana nahin likha');

const Question = v.pipe(
  v.strictObject(
    {
      question: str(L.question),
      options: v.pipe(
        v.array(str(L.option), 'list honi chahiye'),
        v.minLength(L.minOptions, `kam se kam ${L.minOptions} options hon`),
        v.maxLength(L.maxOptions, `${L.maxOptions} se zyada options nahin`),
        v.check((o) => new Set(o.map((x) => x.toLowerCase())).size === o.length, 'do options ek jaise hain'),
      ),
      correctIndex: int(0, L.maxOptions - 1),
      explanation: str(L.explanation, 0),
    },
    keyMsg,
  ),
  v.forward(
    v.check((q) => q.correctIndex < q.options.length, 'is number ka option hai hi nahin (pehla option 0 hota hai)'),
    ['correctIndex'],
  ),
);

export const QuizSchema = v.strictObject(
  {
    day_number: int(1, L.day),
    quiz_date: v.pipe(v.string('matn (text) hona chahiye'), v.check(isDateStr, 'tareekh YYYY-MM-DD ho (maslan 2027-01-15)')),
    topic: str(L.topic),
    questions: v.pipe(
      v.array(Question, 'list honi chahiye'),
      v.length(L.mcqs, (i) => `poore ${L.mcqs} sawal hon (${i.received} hain)`),
      v.check((qs) => new Set(qs.map((q) => q.question.toLowerCase())).size === qs.length, 'ek hi sawal do dafa hai'),
    ),
    seconds_per_question: v.optional(int(L.minSeconds, L.maxSeconds)),
    max_attempts: v.optional(int(1, L.maxAttempts)),
  },
  keyMsg,
);
export type QuizInput = v.InferOutput<typeof QuizSchema>;

/** Poori file ki jaanch. Array, ya { "quizzes": [...] }. Ghaltiyan jagah ke sath (≤ 20). */
export function checkQuizzes(data: unknown): { ok: true; quizzes: QuizInput[] } | { ok: false; errors: string[] } {
  const list: unknown = data && typeof data === 'object' && !Array.isArray(data) && 'quizzes' in data ? data.quizzes : data;
  if (!Array.isArray(list) || !list.length) return { ok: false, errors: ['File mein quizzes ki list nahin mili.'] };
  if (list.length > L.importQuizzes) return { ok: false, errors: [`Ek dafa mein ${L.importQuizzes} quizzes tak (${list.length} hain).`] };
  const errors: string[] = [];
  const quizzes: QuizInput[] = [];
  const dates = new Map<string, number>();
  const days = new Map<number, number>();
  list.forEach((item: unknown, i) => {
    const r = v.safeParse(QuizSchema, item);
    if (!r.success) {
      for (const issue of r.issues) {
        const path = (issue.path ?? []).map((p) => p.key);
        const where = path[0] === 'questions' && typeof path[1] === 'number' ? [`sawal ${path[1] + 1}`, ...path.slice(2).map((k) => (typeof k === 'number' ? `option ${k + 1}` : String(k)))] : path.map(String);
        errors.push(`Quiz ${i + 1}${where.length ? `, ${where.join(', ')}` : ''}: ${path.length ? issue.message : 'shakal sahih nahin'}`);
      }
      return;
    }
    const q = r.output;
    const d = dates.get(q.quiz_date);
    const n = days.get(q.day_number);
    if (d) errors.push(`Quiz ${i + 1}: tareekh ${q.quiz_date} quiz ${d} mein bhi hai.`);
    if (n) errors.push(`Quiz ${i + 1}: day_number ${q.day_number} quiz ${n} mein bhi hai.`);
    dates.set(q.quiz_date, i + 1);
    days.set(q.day_number, i + 1);
    quizzes.push(q);
  });
  if (!errors.length) return { ok: true, quizzes };
  return { ok: false, errors: errors.length > 20 ? [...errors.slice(0, 20), `… aur ${errors.length - 20} ghaltiyan`] : errors };
}

// ---- E40 quizzes ----
type QuizRow = { id: number; day_number: number; quiz_date: string; topic: string; seconds_per_question: number; max_attempts: number; is_active: number; used: number };

/** GET: saare quizzes (sawal ke baghair); ?id= par ek quiz ke sawal */
export async function listQuizzes(request: Request, env: ContentEnv): Promise<ApiResult> {
  const denied = await requireAdmin(request, env);
  if (denied) return denied;
  const id = new URL(request.url).searchParams.get('id');
  try {
    if (id !== null) {
      const row = /^[1-9]\d{0,9}$/.test(id) ? await env.DB.prepare('SELECT questions_json FROM daily_quizzes WHERE id = ?1').bind(Number(id)).first<{ questions_json: string }>() : null;
      return row ? ok({ questions: JSON.parse(row.questions_json) as PlannerQuestion[] }) : fail(404, 'not_found', PLANNER_MSG.no_quiz);
    }
    const { results } = await env.DB.prepare(
      `SELECT id, day_number, quiz_date, topic, seconds_per_question, max_attempts, is_active,
              EXISTS (SELECT 1 FROM daily_quiz_attempts a WHERE a.quiz_id = q.id) AS used
       FROM daily_quizzes q ORDER BY quiz_date LIMIT ${L.quizzes}`,
    ).all<QuizRow>();
    const items: AdminQuiz[] = results.map((r) => ({
      id: r.id,
      day: r.day_number,
      date: r.quiz_date,
      topic: r.topic,
      seconds: r.seconds_per_question,
      maxAttempts: r.max_attempts,
      active: r.is_active === 1,
      hasAttempts: r.used === 1,
    }));
    return ok({ items });
  } catch {
    return unavailable();
  }
}

const Id = v.pipe(v.number(), v.integer(), v.minValue(1));
const QuizBody = v.variant('action', [
  v.object({ action: v.literal('import'), data: v.unknown() }),
  v.object({ action: v.literal('active'), id: Id, active: v.boolean() }),
  v.object({ action: v.literal('seconds'), id: Id, seconds: v.number() }),
]);

export async function saveQuizzes(request: Request, env: ContentEnv, deps: Deps = {}): Promise<ApiResult> {
  const denied = (await requireAdmin(request, env)) ?? adminPost(request);
  if (denied) return denied;
  const body = await readJson(request, PLANNER_BODY_LIMIT);
  if (!body.ok) return body.res.status === 413 ? fail(413, 'too_large', PLANNER_MSG.too_big) : body.res;
  const p = v.safeParse(QuizBody, body.data);
  if (!p.success) return fail(400, 'invalid', PLANNER_MSG.invalid);
  const b = p.output;
  try {
    if (b.action === 'import') return await importQuizzes(env.DB, b.data, nowIso(deps));
    if (b.action === 'seconds' && !isSeconds(b.seconds)) return fail(400, 'invalid', SECONDS_MSG);
    const stmt =
      b.action === 'active'
        ? env.DB.prepare('UPDATE daily_quizzes SET is_active = CAST(?1 AS INTEGER) WHERE id = ?2').bind(b.active ? 1 : 0, b.id)
        : env.DB.prepare('UPDATE daily_quizzes SET seconds_per_question = CAST(?1 AS INTEGER) WHERE id = ?2').bind(b.seconds, b.id);
    const r = await stmt.run();
    return r.meta.changes === 1 ? ok({ id: b.id }) : fail(404, 'not_found', PLANNER_MSG.no_quiz);
  } catch {
    return unavailable();
  }
}

/** Sab ya kuch nahin. Wohi tareekh dobara = quiz badal jata hai (id, on/off wahi), jab tak kisi ne shuru na kiya ho */
async function importQuizzes(db: D1Database, data: unknown, at: string): Promise<ApiResult> {
  const c = checkQuizzes(data);
  if (!c.ok) return fail(400, 'invalid', c.errors.join('\n'));
  const { results } = await db
    .prepare(
      `SELECT quiz_date, day_number, seconds_per_question, max_attempts, EXISTS (SELECT 1 FROM daily_quiz_attempts a WHERE a.quiz_id = q.id) AS used
       FROM daily_quizzes q`,
    )
    .all<Omit<QuizRow, 'id' | 'topic' | 'is_active'>>();
  const old = new Map(results.map((r) => [r.quiz_date, r]));
  const inFile = new Set(c.quizzes.map((q) => q.quiz_date));
  const dayOf = new Map(results.filter((r) => !inFile.has(r.quiz_date)).map((r) => [r.day_number, r.quiz_date]));
  const errors: string[] = [];
  for (const q of c.quizzes) {
    if (old.get(q.quiz_date)?.used) errors.push(`${q.quiz_date}: is quiz ko students shuru kar chuke hain, ab badal nahin sakta. File se hata dein.`);
    const other = dayOf.get(q.day_number);
    if (other) errors.push(`${q.quiz_date}: day_number ${q.day_number} pehle se ${other} par hai.`);
  }
  const updated = c.quizzes.filter((q) => old.has(q.quiz_date)).length;
  const added = c.quizzes.length - updated;
  if (old.size + added > L.quizzes) errors.push(`Kul ${L.quizzes} quizzes tak. Purane mita dein.`);
  if (errors.length) return fail(409, 'conflict', errors.slice(0, 20).join('\n'));
  const rows = c.quizzes.map((q) => ({
    day: q.day_number,
    date: q.quiz_date,
    topic: q.topic,
    questions: JSON.stringify(q.questions),
    // File mein na likha ho to admin ka pehle wala waqt/koshishein wahi rahein
    seconds: q.seconds_per_question ?? old.get(q.quiz_date)?.seconds_per_question ?? L.defaultSeconds,
    max: q.max_attempts ?? old.get(q.quiz_date)?.max_attempts ?? L.maxAttempts,
  }));
  await db
    .prepare(
      `INSERT INTO daily_quizzes (day_number, quiz_date, topic, questions_json, seconds_per_question, max_attempts, created_at)
       SELECT value ->> 'day', value ->> 'date', value ->> 'topic', value ->> 'questions', value ->> 'seconds', value ->> 'max', ?2
       FROM json_each(?1) WHERE true
       ON CONFLICT (quiz_date) DO UPDATE SET
         day_number = excluded.day_number, topic = excluded.topic, questions_json = excluded.questions_json,
         seconds_per_question = excluded.seconds_per_question, max_attempts = excluded.max_attempts
       WHERE NOT EXISTS (SELECT 1 FROM daily_quiz_attempts a WHERE a.quiz_id = daily_quizzes.id)`,
    )
    .bind(JSON.stringify(rows), at)
    .run();
  return ok({ added, updated });
}

/** DELETE ki sanjhi jaanch: login, Origin, id */
async function deleteGuard(request: Request, env: ContentEnv, raw: string | undefined, missing: string): Promise<ApiResult | number> {
  const denied = (await requireAdmin(request, env)) ?? (sameOrigin(request) ? null : fail(403, 'origin', API_MSG.origin));
  if (denied) return denied;
  return raw && /^[1-9]\d{0,9}$/.test(raw) ? Number(raw) : fail(404, 'not_found', missing);
}

export async function deleteQuiz(request: Request, env: ContentEnv, raw: string | undefined): Promise<ApiResult> {
  const id = await deleteGuard(request, env, raw, PLANNER_MSG.no_quiz);
  if (typeof id !== 'number') return id;
  try {
    const r = await env.DB.prepare('DELETE FROM daily_quizzes WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM daily_quiz_attempts WHERE quiz_id = ?1)').bind(id).run();
    if (r.meta.changes === 1) return ok({ id });
    const row = await env.DB.prepare('SELECT id FROM daily_quizzes WHERE id = ?1').bind(id).first();
    return row ? fail(409, 'used', PLANNER_MSG.quiz_used) : fail(404, 'not_found', PLANNER_MSG.no_quiz);
  } catch {
    return unavailable();
  }
}

// ---- E41 students ----
export async function listStudents(request: Request, env: ContentEnv): Promise<ApiResult> {
  const denied = await requireAdmin(request, env);
  if (denied) return denied;
  try {
    const { results } = await env.DB.prepare(
      `SELECT id, student_name, student_phone, access_key, is_active FROM quiz_access_keys ORDER BY id DESC LIMIT ${L.students}`,
    ).all<{ id: number; student_name: string; student_phone: string; access_key: string; is_active: number }>();
    const items: AdminStudent[] = results.map((r) => ({ id: r.id, name: r.student_name, phone: r.student_phone, key: r.access_key, active: r.is_active === 1 }));
    return ok({ items });
  } catch {
    return unavailable();
  }
}

const StudentBody = v.variant('action', [
  v.object({ action: v.literal('add'), text: v.pipe(v.string(), v.maxLength(100_000)) }),
  v.object({ action: v.literal('update'), id: Id, name: v.pipe(v.string(), v.maxLength(200)), key: v.pipe(v.string(), v.maxLength(20)) }),
  v.object({ action: v.literal('active'), id: Id, active: v.boolean() }),
]);

export async function saveStudents(request: Request, env: ContentEnv, deps: Deps = {}): Promise<ApiResult> {
  const denied = (await requireAdmin(request, env)) ?? adminPost(request);
  if (denied) return denied;
  const body = await readJson(request, 256 * 1024);
  if (!body.ok) return body.res;
  const p = v.safeParse(StudentBody, body.data);
  if (!p.success) return fail(400, 'invalid', PLANNER_MSG.invalid);
  const b = p.output;
  const db = env.DB;
  try {
    if (b.action === 'add') {
      const r = parseStudents(b.text);
      if (r.errors.length) return fail(400, 'invalid', [...r.errors.slice(0, 20), ...(r.errors.length > 20 ? [`… aur ${r.errors.length - 20} ghaltiyan`] : [])].join('\n'));
      const { results } = await db.prepare('SELECT student_phone FROM quiz_access_keys').all<{ student_phone: string }>();
      const have = new Set(results.map((x) => x.student_phone));
      const fresh = r.rows.filter((x) => !have.has(x.phone));
      if (have.size + fresh.length > L.students) return fail(400, 'full', `Kul ${L.students} students tak.`);
      if (fresh.length) {
        await db
          .prepare(
            `INSERT OR IGNORE INTO quiz_access_keys (student_name, student_phone, access_key, created_at)
             SELECT value ->> 'name', value ->> 'phone', value ->> 'key', ?2 FROM json_each(?1) ORDER BY key`,
          )
          .bind(JSON.stringify(fresh), nowIso(deps))
          .run();
      }
      return ok({ added: fresh.length, existing: r.rows.filter((x) => have.has(x.phone)).map((x) => x.name) });
    }
    if (b.action === 'update') {
      const key = b.key.trim();
      if (!isKey(key)) return fail(400, 'invalid', KEY_MSG);
      // Naam ka wahi qaida jo naye student par (number yahan nahin badalta)
      const c = checkStudent({ name: b.name, phone: '03000000000', key });
      if (!c.ok) return fail(400, 'invalid', c.message);
      const r = await db.prepare('UPDATE quiz_access_keys SET student_name = ?1, access_key = ?2 WHERE id = ?3').bind(c.value.name, key, b.id).run();
      return r.meta.changes === 1 ? ok({ id: b.id }) : fail(404, 'not_found', PLANNER_MSG.no_student);
    }
    const r = await db.prepare('UPDATE quiz_access_keys SET is_active = CAST(?1 AS INTEGER) WHERE id = ?2').bind(b.active ? 1 : 0, b.id).run();
    return r.meta.changes === 1 ? ok({ id: b.id }) : fail(404, 'not_found', PLANNER_MSG.no_student);
  } catch {
    return unavailable();
  }
}

/** Student aur us ke saare nateeje (number mitwane ki darkhwast) */
export async function deleteStudent(request: Request, env: ContentEnv, raw: string | undefined): Promise<ApiResult> {
  const id = await deleteGuard(request, env, raw, PLANNER_MSG.no_student);
  if (typeof id !== 'number') return id;
  try {
    const res = await env.DB.batch([
      env.DB.prepare('DELETE FROM daily_quiz_attempts WHERE access_key_id = ?1').bind(id),
      env.DB.prepare('DELETE FROM quiz_access_keys WHERE id = ?1').bind(id),
    ]);
    return res[1].meta.changes === 1 ? ok({ id }) : fail(404, 'not_found', PLANNER_MSG.no_student);
  } catch {
    return unavailable();
  }
}
