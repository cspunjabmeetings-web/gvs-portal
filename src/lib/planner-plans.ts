// spec: F35-AC12..AC15, E44, 9.2 — har student ka planner: import, list, din, badalna, mitana (sirf admin, sirf server)
import * as v from 'valibot';
import { fail, ok, readJson, sameOrigin, API_MSG, type ApiResult } from './api';
import { adminPost, requireAdmin } from './admin-auth';
import type { ContentEnv } from './content-import';
import { pkDate } from './pkdate';
import { checkIdentity, checkPlan, isSeconds, PLAN_BODY_LIMIT, PLAN_LIMITS as L, SECONDS_MSG, type AdminPlan, type AdminPlanDay, type Plan, type PlanQuestion } from './planner-plan';

type Deps = { now?: () => Date };
const clock = (d: Deps) => (d.now ?? (() => new Date()))();
const unavailable = () => fail(503, 'unavailable', API_MSG.unavailable);

export const PLAN_MSG = {
  invalid: 'Maloomat sahih shakal mein nahin.',
  no_student: 'Yeh student nahin mila (shayad mit chuka).',
  no_day: 'Yeh din nahin mila (shayad mit chuka).',
  used: 'Student yeh quiz shuru kar chuka hai, is liye mit nahin sakta.',
  too_big: 'Is student ki file 2 MB se bari hai.',
  roll_taken: 'Yeh roll number kisi aur student ka hai.',
} as const;

const PAGE = 50;
/** D1 mein ek parameter 2 MB tak: din tukron mein */
const DAY_CHUNK = 10;
const isId = (s: string | null | undefined): s is string => !!s && /^[1-9]\d{0,9}$/.test(s);
const USED = 'EXISTS (SELECT 1 FROM planner_attempts a WHERE a.day_id = planner_days.id)';

type StudentRow = { id: number; roll_number: string; student_name: string; student_phone: string; exam_date: string; seconds_per_question: number; max_attempts: number; is_active: number };

/** GET: students (?q=, ?offset=); ?student= par us ke din; ?day= par us din ke sawal */
export async function listPlans(request: Request, env: ContentEnv, deps: Deps = {}): Promise<ApiResult> {
  const denied = await requireAdmin(request, env);
  if (denied) return denied;
  const p = new URL(request.url).searchParams;
  const db = env.DB;
  try {
    const day = p.get('day');
    if (day !== null) {
      const row = isId(day) ? await db.prepare('SELECT questions_json FROM planner_days WHERE id = ?1').bind(Number(day)).first<{ questions_json: string }>() : null;
      return row ? ok({ questions: JSON.parse(row.questions_json) as PlanQuestion[] }) : fail(404, 'not_found', PLAN_MSG.no_day);
    }
    const student = p.get('student');
    if (student !== null) {
      if (!isId(student)) return fail(404, 'not_found', PLAN_MSG.no_student);
      const { results } = await db
        .prepare(
          `SELECT d.id, d.quiz_date, d.work, d.question_count, COUNT(a.id) AS used, MAX(a.score) AS best,
                  (SELECT group_concat(x, ' · ') FROM (SELECT COALESCE(CAST(score AS TEXT), '—') AS x FROM planner_attempts WHERE day_id = d.id ORDER BY attempt_number)) AS scores
           FROM planner_days d LEFT JOIN planner_attempts a ON a.day_id = d.id WHERE d.student_id = ?1 GROUP BY d.id ORDER BY d.quiz_date`,
        )
        .bind(Number(student))
        .all<{ id: number; quiz_date: string; work: string; question_count: number; used: number; best: number | null; scores: string | null }>();
      const days: AdminPlanDay[] = results.map((r) => ({ id: r.id, date: r.quiz_date, work: r.work, count: r.question_count, used: r.used > 0, best: r.best, scores: r.scores ?? '' }));
      return ok({ days });
    }
    const q = (p.get('q') ?? '').trim().slice(0, 60);
    // Harf hon (maslan "BIO-7") to phone mein na dhoondo
    const digits = (/[a-z]/i.test(q) ? '' : q.replace(/\D/g, '')).replace(/^(?:0092|92|0)/, '');
    const offset = /^\d{1,5}$/.test(p.get('offset') ?? '') ? Number(p.get('offset')) : 0;
    const { results } = await db
      .prepare(
        `SELECT s.id, s.roll_number, s.student_name, s.student_phone, s.exam_date, s.seconds_per_question, s.max_attempts, s.is_active,
                (SELECT COUNT(*) FROM planner_days d WHERE d.student_id = s.id) AS days,
                (SELECT COUNT(*) FROM planner_days d WHERE d.student_id = s.id AND d.quiz_date <= ?3) AS due,
                (SELECT COUNT(DISTINCT a.day_id) FROM planner_days d JOIN planner_attempts a ON a.day_id = d.id WHERE d.student_id = s.id AND a.submitted_at IS NOT NULL) AS done
         FROM planner_students s
         WHERE ?1 = '' OR instr(lower(s.student_name), lower(?1)) > 0 OR instr(lower(s.roll_number), lower(?1)) > 0 OR (?2 <> '' AND instr(s.student_phone, ?2) > 0)
         ORDER BY s.id DESC LIMIT ${PAGE + 1} OFFSET CAST(?4 AS INTEGER)`,
      )
      .bind(q, digits, pkDate(clock(deps)), offset)
      .all<StudentRow & { days: number; due: number; done: number }>();
    const items: AdminPlan[] = results.slice(0, PAGE).map((r) => ({
      id: r.id,
      roll: r.roll_number,
      name: r.student_name,
      phone: r.student_phone,
      examDate: r.exam_date,
      seconds: r.seconds_per_question,
      maxAttempts: r.max_attempts,
      active: r.is_active === 1,
      days: r.days,
      due: r.due,
      done: r.done,
    }));
    return ok({ items, hasMore: results.length > PAGE });
  } catch {
    return unavailable();
  }
}

const Id = v.pipe(v.number(), v.integer(), v.minValue(1));
const Txt = v.pipe(v.string(), v.maxLength(200));
const Body = v.variant('action', [
  v.object({ action: v.literal('import'), plan: v.unknown(), prune: v.optional(v.boolean(), false) }),
  v.object({ action: v.literal('update'), id: Id, roll: Txt, name: Txt, phone: Txt, examDate: Txt, seconds: v.number() }),
  v.object({ action: v.literal('active'), id: Id, active: v.boolean() }),
  v.object({ action: v.literal('delete-day'), id: Id }),
  v.object({ action: v.literal('reset-day'), id: Id }),
]);

export async function savePlan(request: Request, env: ContentEnv, deps: Deps = {}): Promise<ApiResult> {
  const denied = (await requireAdmin(request, env)) ?? adminPost(request);
  if (denied) return denied;
  const body = await readJson(request, PLAN_BODY_LIMIT);
  if (!body.ok) return body.res.status === 413 ? fail(413, 'too_large', PLAN_MSG.too_big) : body.res;
  const p = v.safeParse(Body, body.data);
  if (!p.success) return fail(400, 'invalid', PLAN_MSG.invalid);
  const b = p.output;
  const db = env.DB;
  const at = clock(deps).toISOString();
  try {
    if (b.action === 'import') {
      const c = checkPlan(b.plan);
      return c.ok ? await importPlan(db, c.plan, b.prune, at) : fail(400, 'invalid', c.errors.join('\n'));
    }
    if (b.action === 'update') {
      const c = checkIdentity(b);
      if (!c.roll) c.errors.push('roll_number: khali nahin ho sakta.');
      if (!isSeconds(b.seconds)) c.errors.push(SECONDS_MSG);
      if (c.errors.length) return fail(400, 'invalid', c.errors.join('\n'));
      const taken = await db.prepare('SELECT id FROM planner_students WHERE roll_number = ?1 AND id <> ?2').bind(c.roll, b.id).first();
      if (taken) return fail(409, 'conflict', PLAN_MSG.roll_taken);
      const r = await db
        .prepare('UPDATE planner_students SET roll_number = ?1, student_name = ?2, student_phone = ?3, exam_date = ?4, seconds_per_question = CAST(?5 AS INTEGER), updated_at = ?6 WHERE id = ?7')
        .bind(c.roll, c.name, c.phone, b.examDate, b.seconds, at, b.id)
        .run();
      return r.meta.changes === 1 ? ok({ id: b.id }) : fail(404, 'not_found', PLAN_MSG.no_student);
    }
    if (b.action === 'active') {
      const r = await db.prepare('UPDATE planner_students SET is_active = CAST(?1 AS INTEGER), updated_at = ?2 WHERE id = ?3').bind(b.active ? 1 : 0, at, b.id).run();
      return r.meta.changes === 1 ? ok({ id: b.id }) : fail(404, 'not_found', PLAN_MSG.no_student);
    }
    if (b.action === 'reset-day') {
      // F35-AC6: us din ki saari koshishein; student naye sire se de
      const r = await db.prepare('DELETE FROM planner_attempts WHERE day_id = ?1').bind(b.id).run();
      return r.meta.changes > 0 ? ok({ id: b.id }) : fail(404, 'not_found', 'Is din ki koi koshish nahin mili.');
    }
    const r = await db.prepare(`DELETE FROM planner_days WHERE id = ?1 AND NOT ${USED}`).bind(b.id).run();
    if (r.meta.changes === 1) return ok({ id: b.id });
    const row = await db.prepare('SELECT id FROM planner_days WHERE id = ?1').bind(b.id).first();
    return row ? fail(409, 'used', PLAN_MSG.used) : fail(404, 'not_found', PLAN_MSG.no_day);
  } catch {
    return unavailable();
  }
}

/** Andaze se na mile: 4 hindse random, jo kisi ke paas na ho */
async function freshRoll(db: D1Database): Promise<string> {
  const { results } = await db.prepare('SELECT roll_number FROM planner_students').all<{ roll_number: string }>();
  const have = new Set(results.map((r) => r.roll_number));
  for (;;) {
    const roll = `GVS-${1000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 9000)}`;
    if (!have.has(roll)) return roll;
  }
}

/**
 * Ek student, ek batch (sab ya kuch nahin). Pehchan: roll number; file mein roll na ho to phone + naam.
 * Jo din student shuru kar chuka woh nahin badalta. prune: jo din file mein nahin (aur shuru nahin hue) woh hat jate hain.
 */
async function importPlan(db: D1Database, plan: Plan, prune: boolean, at: string): Promise<ApiResult> {
  const old = plan.roll
    ? await db.prepare('SELECT id, roll_number, student_name, student_phone FROM planner_students WHERE roll_number = ?1').bind(plan.roll).first<StudentRow>()
    : await db.prepare('SELECT id, roll_number, student_name, student_phone FROM planner_students WHERE student_phone = ?1 AND lower(student_name) = lower(?2) ORDER BY id LIMIT 1').bind(plan.phone, plan.name).first<StudentRow>();
  // Naam aur number dono alag: ghaliban roll number ghalti se dohra likha gaya
  if (old && old.student_phone !== plan.phone && old.student_name.toLowerCase() !== plan.name.toLowerCase())
    return fail(409, 'conflict', `Roll number ${old.roll_number} pehle se ${old.student_name} ka hai. File mein roll number theek karein.`);
  if (!old) {
    const n = await db.prepare('SELECT COUNT(*) AS n FROM planner_students').first<{ n: number }>();
    if ((n?.n ?? 0) >= L.students) return fail(400, 'full', `Kul ${L.students} students tak. Jin ka exam ho chuka unhein mita dein.`);
  }
  const roll = old?.roll_number ?? plan.roll ?? (await freshRoll(db));
  const before = old
    ? (await db.prepare(`SELECT quiz_date, ${USED} AS used FROM planner_days WHERE student_id = ?1`).bind(old.id).all<{ quiz_date: string; used: number }>()).results
    : [];
  const was = new Map(before.map((r) => [r.quiz_date, r.used === 1]));
  const dates = new Set(plan.days.map((d) => d.date));
  const extra = before.filter((r) => !dates.has(r.quiz_date));
  const pruned = prune ? extra.filter((r) => r.used !== 1).length : 0;
  if (was.size - pruned + plan.days.filter((d) => !was.has(d.date)).length > L.days) return fail(400, 'full', `Ek student ke ${L.days} din tak. Purane din hata dein.`);

  const rows = plan.days.map((d) => ({ date: d.date, work: d.work, n: d.questions.length, questions: JSON.stringify(d.questions) }));
  const batch = [
    db
      .prepare(
        `INSERT INTO planner_students (roll_number, student_name, student_phone, exam_date, seconds_per_question, max_attempts, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, CAST(COALESCE(?5, 15) AS INTEGER), CAST(COALESCE(?6, 3) AS INTEGER), ?7, ?7)
         ON CONFLICT (roll_number) DO UPDATE SET student_name = excluded.student_name, student_phone = excluded.student_phone, exam_date = excluded.exam_date,
           seconds_per_question = CAST(COALESCE(?5, seconds_per_question) AS INTEGER), max_attempts = CAST(COALESCE(?6, max_attempts) AS INTEGER), updated_at = ?7`,
      )
      .bind(roll, plan.name, plan.phone, plan.examDate, plan.seconds ?? null, plan.maxAttempts ?? null, at),
  ];
  for (let i = 0; i < rows.length; i += DAY_CHUNK) {
    batch.push(
      db
        .prepare(
          `INSERT INTO planner_days (student_id, quiz_date, work, questions_json, question_count, created_at)
           SELECT (SELECT id FROM planner_students WHERE roll_number = ?2), value ->> 'date', value ->> 'work', value ->> 'questions', value ->> 'n', ?3
           FROM json_each(?1) WHERE true
           ON CONFLICT (student_id, quiz_date) DO UPDATE SET work = excluded.work, questions_json = excluded.questions_json, question_count = excluded.question_count
           WHERE NOT ${USED}`,
        )
        .bind(JSON.stringify(rows.slice(i, i + DAY_CHUNK)), roll, at),
    );
  }
  if (prune && old) {
    batch.push(db.prepare(`DELETE FROM planner_days WHERE student_id = ?1 AND quiz_date NOT IN (SELECT value FROM json_each(?2)) AND NOT ${USED}`).bind(old.id, JSON.stringify([...dates])));
  }
  await db.batch(batch);
  const kept = plan.days.filter((d) => was.get(d.date)).length;
  const added = plan.days.filter((d) => !was.has(d.date)).length;
  return ok({ roll, name: plan.name, created: !old, added, updated: plan.days.length - added - kept, kept, pruned, extra: extra.length - pruned });
}

/** DELETE: student, us ke din aur nateeje (number mitwane ki darkhwast) */
export async function deletePlan(request: Request, env: ContentEnv, raw: string | undefined): Promise<ApiResult> {
  const denied = (await requireAdmin(request, env)) ?? (sameOrigin(request) ? null : fail(403, 'origin', API_MSG.origin));
  if (denied) return denied;
  if (!isId(raw)) return fail(404, 'not_found', PLAN_MSG.no_student);
  const id = Number(raw);
  try {
    const res = await env.DB.batch([
      env.DB.prepare('DELETE FROM planner_attempts WHERE day_id IN (SELECT id FROM planner_days WHERE student_id = ?1)').bind(id),
      env.DB.prepare('DELETE FROM planner_days WHERE student_id = ?1').bind(id),
      env.DB.prepare('DELETE FROM planner_students WHERE id = ?1').bind(id),
    ]);
    return res[2].meta.changes === 1 ? ok({ id }) : fail(404, 'not_found', PLAN_MSG.no_student);
  } catch {
    return unavailable();
  }
}
