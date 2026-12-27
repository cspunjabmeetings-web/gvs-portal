// spec: F35-AC6..AC8, AC16, AC17, E42, E44 (reset), 9.2, 9.3
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { startD1 } from './helpers/d1';
import { adminReq, SECRET, SITE } from './helpers/admin';
import { listPlans, savePlan } from '../src/lib/planner-plans';
import { finalizeQuiz, QUIZ_MSG, scoreAnswers, startQuiz, submitQuiz } from '../src/lib/planner-quiz';
import type { AdminPlanDay, DayState, Overview } from '../src/lib/planner-plan';

let d1: Awaited<ReturnType<typeof startD1>>;
const env = () => ({ DB: d1.db, SESSION_SECRET: SECRET });
/** 27 Dec, 3 PM Pakistan */
const NOW = new Date('2026-12-27T10:00:00Z');
const PHONE = '03001234567';
const SARA = { phone: '03111234567', roll: 'BIO-7' };
type Obj = Record<string, unknown>;

const mcqs = (n: number, tag: string) => Array.from({ length: n }, (_, i) => ({ subject: 'Bio', question: `${tag} ${i + 1}?`, options: ['a', 'b', 'c', 'd'], correct: 'ABCD'[i % 4], explanation: `RAAZ-${i}` }));
const day = (date: string, tag = 'ALI', n = 10) => ({ date, work: `Kaam ${date}`, mcqs: mcqs(n, tag) });
const ali = (x: Obj = {}) => ({ roll_number: 'GVS-101', name: 'Ali Raza', phone: PHONE, exam_date: '2026-12-30', days: [day('2026-12-26'), day('2026-12-27'), day('2026-12-28')], ...x });
/** n sahih, baqi khali */
const answers = (n: number, total = 10) => Array.from({ length: total }, (_, i) => (i < n ? i % 4 : null));

type Body = { ok: boolean; overview: Overview; state: DayState; attempt?: { id: number; n: number; questions: object[] }; message?: string; error?: { code: string; message: string } };
type O = { now?: Date; phone?: string; roll?: string; ip?: string; origin?: string };
async function call(fn: typeof startQuiz, body: Obj, o: O = {}) {
  const req = new Request(`${SITE}/x`, {
    method: 'POST',
    headers: { Origin: o.origin ?? SITE, 'Content-Type': 'application/json', 'CF-Connecting-IP': o.ip ?? '10.0.0.1' },
    body: JSON.stringify({ phone: o.phone ?? PHONE, roll: o.roll ?? 'GVS-101', ...body }),
  });
  const r = await fn(req, env(), { now: () => o.now ?? NOW });
  return { status: r.status, body: r.body as unknown as Body };
}
const home = (o?: O) => call(startQuiz, { day: null, begin: false }, o);
const look = (d: number, o?: O) => call(startQuiz, { day: d, begin: false }, o);
const begin = (d = 2, o?: O) => call(startQuiz, { day: d, begin: true }, o);
const submit = (attemptId: number, a: unknown, o?: O) => call(submitQuiz, { attemptId, answers: a }, o);
const finalize = (d = 2, o?: O) => call(finalizeQuiz, { day: d }, o);
async function take(n: number, d = 2, o?: O) {
  const b = await begin(d, o);
  return submit(b.body.attempt!.id, answers(n), o);
}
const admin = async (body: unknown) => (await savePlan(await adminReq('/x', { body }), env(), { now: () => NOW })).status;
const imp = (plan: unknown) => admin({ action: 'import', plan });
const count = async (t: string) => (await d1.db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).first<{ n: number }>())!.n;
const later = (min: number, from = NOW) => new Date(from.getTime() + min * 60_000);

beforeAll(async () => {
  d1 = await startD1();
}, 60_000);
afterAll(async () => d1?.dispose());
// Ali: din 1 (kal), 2 (aaj), 3 (kal aane wala). Sara: din 4 (aaj)
beforeEach(async () => {
  await d1.reset();
  await imp(ali());
  await imp({ roll_number: SARA.roll, name: 'Sara Khan', phone: SARA.phone, exam_date: '2027-01-10', days: [day('2026-12-27', 'SARA', 5)] });
});

describe('F35-AC16: phone + roll, apna planner', () => {
  it('sirf khule din, agli tareekh; sawal nahin, koshish nahin gini', async () => {
    const r = await home({ phone: '+92 300 1234567' });
    expect(r.body.overview).toEqual({
      today: '2026-12-27',
      examDate: '2026-12-30',
      over: false,
      next: '2026-12-28',
      done: 0,
      days: [
        { id: 2, date: '2026-12-27', work: 'Kaam 2026-12-27', total: 10, best: null, left: 3, final: false },
        { id: 1, date: '2026-12-26', work: 'Kaam 2026-12-26', total: 10, best: null, left: 3, final: false },
      ],
    });
    expect(JSON.stringify(r.body)).not.toMatch(/3001234567|101|Ali|2026-12-28"?,"work/);
    expect(await count('planner_attempts')).toBe(0);
  });
  it('roll likhne ke tareeqe; do bhai ek phone par', async () => {
    for (const roll of ['gvs-101', 'GVS 101', ' gvs101 ']) expect((await home({ roll })).status, roll).toBe(200);
    await imp(ali({ roll_number: 'GVS-102', name: 'Hina Raza', days: [day('2026-12-27', 'HINA')] }));
    expect((await home({ roll: 'GVS-102' })).body.overview.days).toHaveLength(1);
    expect((await home()).body.overview.days).toHaveLength(2);
  });
  it('do students, ek hi din: apne alag sawal; doosre ka din nahin khulta', async () => {
    const a = (await begin(2)).body.attempt!;
    const s = (await begin(4, SARA)).body.attempt!;
    expect(a.questions[0]).toMatchObject({ question: 'ALI 1?' });
    expect(s.questions).toHaveLength(5);
    expect(s.questions[0]).toMatchObject({ question: 'SARA 1?' });
    expect((await look(4)).body.error?.code).toBe('no_day');
    expect((await begin(4)).status).toBe(404);
    expect((await finalize(4)).status).toBe(404);
    expect((await submit(s.id, answers(5, 5))).status).toBe(404);
  });
  it('agla quiz raat 12 (Pakistan) se pehle server bhi nahin deta', async () => {
    const at = (iso: string) => ({ now: new Date(iso) });
    for (const fn of [look, begin]) {
      const r = await fn(3, at('2026-12-27T18:59:59Z'));
      expect(r).toEqual({ status: 403, body: { ok: false, error: { code: 'locked', message: QUIZ_MSG.locked } } });
    }
    expect((await begin(3, at('2026-12-27T19:00:00Z'))).body.attempt?.n).toBe(1);
  });
  it('chhoota hua quiz baad mein; exam ke din bhi; exam ke baad naya nahin, nateeja haan', async () => {
    expect((await take(7, 1)).body.state).toMatchObject({ best: 7, date: '2026-12-26' });
    expect((await home()).body.overview).toMatchObject({ done: 1 });
    expect((await take(4, 2, { now: new Date('2026-12-30T18:00:00Z') })).body.state.best).toBe(4);
    const after = { now: new Date('2026-12-30T19:00:00Z') };
    const h = (await home(after)).body.overview;
    expect(h).toMatchObject({ over: true, next: null });
    expect(h.days.every((d) => d.left === 0)).toBe(true);
    const b = await begin(3, after);
    expect(b.body.attempt).toBeUndefined();
    expect(b.body).toMatchObject({ message: QUIZ_MSG.over, state: { over: true, final: false, left: 0 } });
    expect((await finalize(1, after)).body.state).toMatchObject({ final: true, best: 7 });
    expect(await count('planner_attempts')).toBe(2);
  });
  it('ghalat roll, anjaan number, band student: bilkul ek hi jawab', async () => {
    await admin({ action: 'active', id: 2, active: false });
    for (const r of [await home({ roll: 'GVS-999' }), await home({ phone: '03009999999' }), await home({ phone: 'abc' }), await home({ roll: SARA.roll }), await home(SARA)])
      expect(r).toEqual({ status: 403, body: { ok: false, error: { code: 'key', message: QUIZ_MSG.key } } });
  });
  it('chalte test mein band kiya: jama nahin', async () => {
    const a = (await begin()).body.attempt!;
    await admin({ action: 'active', id: 1, active: false });
    expect((await submit(a.id, answers(10))).status).toBe(403);
  });
  it('5 ghalat ke baad rok (sahih par bhi), 15 minute baad khulti hai; sahih ginti nahin', async () => {
    for (let i = 0; i < 8; i++) expect((await home()).status).toBe(200);
    expect(await count('rate_limits')).toBe(0);
    for (let i = 0; i < 5; i++) expect((await home({ roll: 'GVS-111' })).status).toBe(403);
    expect((await home()).status).toBe(429);
    expect((await home(SARA)).status).toBe(200);
    expect((await home({ now: later(16) })).status).toBe(200);
  });
  it('doosri site 403; ghalat body 400', async () => {
    expect((await home({ origin: 'https://evil.test' })).status).toBe(403);
    expect((await call(startQuiz, {})).status).toBe(400);
    const id = (await begin()).body.attempt!.id;
    for (const a of [[], answers(3).slice(1), [...answers(0), null], answers(0).map(() => 5), answers(0).map(() => '1'), 'x']) expect((await submit(id, a)).status).toBe(400);
    expect((await submit(id, answers(3))).body.state.best).toBe(3);
  });
});

describe('F35-AC6, AC7, AC17: koshishein, score, final', () => {
  it('scoreAnswers: khali aur ghalat = 0; 5 aur 30 sawal', async () => {
    const qs = Array.from({ length: 10 }, (_, i) => ({ subject: '', question: '', options: [], explanation: '', correctIndex: i % 4 }));
    expect(scoreAnswers(qs, answers(7))).toBe(7);
    expect(scoreAnswers(qs, qs.map((q) => (q.correctIndex + 1) % 4))).toBe(0);
    await imp(ali({ days: [day('2026-12-27', 'ALI', 30)] }));
    const b = (await begin(2)).body.attempt!;
    expect(b.questions).toHaveLength(30);
    expect((await submit(b.id, answers(30, 30))).body.state).toMatchObject({ best: 30, total: 30 });
    const s = (await begin(4, SARA)).body.attempt!;
    expect((await submit(s.id, answers(4, 5), SARA)).body.state).toMatchObject({ best: 4, total: 5 });
  });
  it('shuru karte hi ginti; 4thi nahin; har din ki apni 3', async () => {
    expect((await begin()).body.attempt?.n).toBe(1);
    expect((await look(2)).body.state).toMatchObject({ left: 2, attempts: [{ n: 1, score: null }] });
    await begin();
    expect((await begin()).body.attempt?.n).toBe(3);
    const r = await begin();
    expect(r.body.attempt).toBeUndefined();
    expect(r.body.state).toMatchObject({ left: 0, final: false });
    expect((await begin(1)).body.attempt?.n).toBe(1);
  });
  it('ek sath 6 tab: sirf 3 koshishein', async () => {
    const rs = await Promise.all(Array.from({ length: 6 }, () => begin()));
    expect(rs.filter((r) => r.body.attempt).map((r) => r.body.attempt!.n).sort()).toEqual([1, 2, 3]);
    expect(await count('planner_attempts')).toBe(3);
  });
  it('8 phir 5: behtar 8; Final submit; phir band', async () => {
    expect((await take(8)).body.state).toMatchObject({ left: 2, best: 8, final: false });
    expect((await take(5)).body.state).toMatchObject({ left: 1, best: 8, attempts: [{ n: 1, score: 8 }, { n: 2, score: 5 }] });
    const f = (await finalize()).body.state;
    expect(f).toMatchObject({ final: true, left: 0, best: 8 });
    expect(f.review!.map((r) => r.picked)).toEqual(answers(8));
    const again = await begin();
    expect(again.body).toMatchObject({ message: QUIZ_MSG.done, state: { final: true } });
    expect(again.body.attempt).toBeUndefined();
    expect((await finalize()).status).toBe(200);
    expect((await home()).body.overview.days[0]).toMatchObject({ final: true, left: 0, best: 8 });
  });
  it('teesri koshish khud final; max_attempts 1 par pehli', async () => {
    await take(1);
    await take(2);
    expect((await take(9)).body.state).toMatchObject({ final: true, best: 9 });
    await imp(ali({ max_attempts: 1 }));
    expect((await take(4, 1)).body.state).toMatchObject({ final: true, best: 4 });
  });
  it('final ke baad doosri tab ki khuli koshish jama nahin hoti; dohra submit = pehla nateeja', async () => {
    const open = (await begin()).body.attempt!;
    const id = (await begin()).body.attempt!.id;
    await submit(id, answers(3));
    expect((await submit(id, answers(10))).body.state.best).toBe(3);
    await finalize();
    expect((await submit(open.id, answers(10))).body.error?.code).toBe('done');
    expect((await look(2)).body.state.best).toBe(3);
  });
  it('waqt: 11:59 PM wala test 12 ke baad jama; bohat der baad rad', async () => {
    const at = new Date('2026-12-27T18:59:00Z');
    const a = (await begin(2, { now: at })).body.attempt!;
    expect((await submit(a.id, answers(6), { now: later(3, at) })).body.state).toMatchObject({ best: 6, date: '2026-12-27' });
    const b = (await begin(2, { now: later(5, at) })).body;
    // 10 × 15 s + 10 minute
    expect((await submit(b.attempt!.id, answers(10), { now: later(5 + 13, at) })).body.error?.code).toBe('late');
  });
  it('teeno beech mein chhorin: waqt ke baad final, score 0; kuch jama nahin to final nahin', async () => {
    await begin();
    expect((await finalize()).body.error?.code).toBe('nothing');
    await begin();
    await begin();
    const s = (await look(2, { now: later(20) })).body.state;
    expect(s).toMatchObject({ final: true, best: null, left: 0 });
    expect(s.review).toHaveLength(10);
  });
});

describe('F35-AC8: raaz', () => {
  it('final se pehle sahih jawab/tashreeh nahin; phone, roll, naam kabhi nahin', async () => {
    const before = [await home(), await look(2), await begin()];
    before.push(await submit(before[2].body.attempt!.id, answers(2)));
    expect(before[2].body.attempt!.questions[0]).toEqual({ subject: 'Bio', question: 'ALI 1?', options: ['a', 'b', 'c', 'd'] });
    for (const r of before) expect(JSON.stringify(r.body)).not.toMatch(/correctIndex|RAAZ|explanation|review/);
    const after = await finalize();
    expect(after.body.state.review![1]).toMatchObject({ correctIndex: 1, explanation: 'RAAZ-1', picked: 1 });
    for (const r of [...before, after]) expect(JSON.stringify(r.body)).not.toMatch(/3001234567|GVS|Ali Raza/);
  });
});

describe('E44: admin ko koshishein aur reset', () => {
  const days = async (id: number) => ((await listPlans(await adminReq(`/x?student=${id}`), env())).body as unknown as { days: AdminPlanDay[] }).days;
  it('scores; reset sirf us din ka, phir naye sire se', async () => {
    await take(8);
    await begin();
    await take(5, 1);
    expect((await days(1)).map((d) => [d.best, d.scores, d.used])).toEqual([[5, '5', true], [8, '8 · —', true], [null, '', false]]);
    expect(await admin({ action: 'reset-day', id: 2 })).toBe(200);
    expect(await admin({ action: 'reset-day', id: 2 })).toBe(404);
    expect((await days(1)).map((d) => d.best)).toEqual([5, null, null]);
    expect((await begin()).body.attempt?.n).toBe(1);
  });
});
