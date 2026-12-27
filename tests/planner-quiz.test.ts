// spec: F35-AC5..AC8, E42, E43, 9.2, 9.3
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { startD1 } from './helpers/d1';
import { adminReq, SECRET, SITE } from './helpers/admin';
import { saveQuizzes, saveStudents } from '../src/lib/planner-admin';
import { finalizeQuiz, listAttempts, QUIZ_MSG, resetAttempts, scoreAnswers, startQuiz, submitQuiz } from '../src/lib/planner-quiz';
import type { PlannerState, QuizAttempts } from '../src/lib/planner-rules';

let d1: Awaited<ReturnType<typeof startD1>>;
const env = () => ({ DB: d1.db, SESSION_SECRET: SECRET });
/** 27 Dec, 3 PM Pakistan */
const NOW = new Date('2026-12-27T10:00:00Z');
const PHONE = '03001234567';
const questions = Array.from({ length: 10 }, (_, i) => ({ question: `Sawal ${i + 1}?`, options: ['a', 'b', 'c', 'd'], correctIndex: i % 4, explanation: `RAAZ-${i}` }));
const quiz = (day: number, quiz_date: string, x = {}) => ({ day_number: day, quiz_date, topic: `Topic ${day}`, questions, ...x });
/** n sahih, baqi khali */
const answers = (n: number) => questions.map((q, i) => (i < n ? q.correctIndex : null));

type Body = { ok: boolean; state: PlannerState; attempt?: { id: number; n: number; questions: object[] }; message?: string; error?: { code: string; message: string } };
type O = { now?: Date; phone?: string; key?: string; ip?: string; origin?: string };
async function call(fn: typeof startQuiz, body: Record<string, unknown>, o: O = {}) {
  const req = new Request(`${SITE}/x`, {
    method: 'POST',
    headers: { Origin: o.origin ?? SITE, 'Content-Type': 'application/json', 'CF-Connecting-IP': o.ip ?? '10.0.0.1' },
    body: JSON.stringify({ phone: o.phone ?? PHONE, key: o.key ?? '4567', ...body }),
  });
  const r = await fn(req, env(), { now: () => o.now ?? NOW });
  return { status: r.status, body: r.body as unknown as Body };
}
const look = (o?: O) => call(startQuiz, { begin: false }, o);
const begin = (o?: O) => call(startQuiz, { begin: true }, o);
const submit = (attemptId: number, a: unknown, o?: O) => call(submitQuiz, { attemptId, answers: a }, o);
const finalize = (quizId: number, o?: O) => call(finalizeQuiz, { quizId }, o);
/** Shuru + jama */
async function take(n: number, o?: O) {
  const b = await begin(o);
  return submit(b.body.attempt!.id, answers(n), o);
}
const student = async (body: unknown) => (await saveStudents(await adminReq('/x', { body }), env())).status;
const quizAdmin = async (body: unknown) => (await saveQuizzes(await adminReq('/x', { body }), env())).status;
const count = async (t: string) => (await d1.db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).first<{ n: number }>())!.n;
const later = (min: number, from = NOW) => new Date(from.getTime() + min * 60_000);

beforeAll(async () => {
  d1 = await startD1();
}, 60_000);
afterAll(async () => d1?.dispose());
beforeEach(async () => {
  await d1.reset();
  await quizAdmin({ action: 'import', data: [quiz(1, '2026-12-27'), quiz(2, '2026-12-28')] });
  await student({ action: 'add', text: `Ali Raza,${PHONE}\nSara Khan,03111234567` });
});

describe('F35-AC5: phone + key', () => {
  it('sahih: aaj ka topic, sawal nahin, koshish nahin gini', async () => {
    const r = await look({ phone: '+92 300 1234567' });
    expect(r.status).toBe(200);
    expect(r.body.state).toEqual({ quiz: { id: 1, day: 1, date: '2026-12-27', topic: 'Topic 1', seconds: 15, total: 10, maxAttempts: 3 }, attempts: [], left: 3, best: null, final: false });
    expect(await count('daily_quiz_attempts')).toBe(0);
  });
  it('ghalat key, anjaan number, kharab number, band student: bilkul ek hi jawab', async () => {
    await student({ action: 'active', id: 2, active: false });
    const all = [await look({ key: '0000' }), await look({ phone: '03009999999' }), await look({ phone: 'abc' }), await look({ phone: '03111234567', key: '4567' })];
    for (const r of all) expect(r).toEqual({ status: 403, body: { ok: false, error: { code: 'key', message: QUIZ_MSG.key } } });
  });
  it('admin key badle to purani foran band; band student chalta test jama nahin kar sakta', async () => {
    const a = (await begin()).body.attempt!;
    await student({ action: 'update', id: 1, name: 'Ali Raza', key: '9001' });
    expect((await look()).status).toBe(403);
    expect((await look({ key: '9001' })).status).toBe(200);
    await student({ action: 'active', id: 1, active: false });
    expect((await submit(a.id, answers(10), { key: '9001' })).status).toBe(403);
  });
  it('5 ghalat ke baad rok (sahih key par bhi), 15 minute baad khulti hai; sahih koshish ginti nahin', async () => {
    for (let i = 0; i < 8; i++) expect((await look()).status).toBe(200);
    expect(await count('rate_limits')).toBe(0);
    for (let i = 0; i < 5; i++) expect((await look({ key: '1111' })).status).toBe(403);
    expect((await look()).status).toBe(429);
    expect((await look({ phone: '03111234567' })).status).toBe(200);
    expect((await look({ now: later(16) })).status).toBe(200);
  });
  it('din raat 12 baje Pakistan par badalta hai; band quiz aur khali din', async () => {
    expect((await look({ now: new Date('2026-12-27T18:59:00Z') })).body.state.quiz.day).toBe(1);
    expect((await look({ now: new Date('2026-12-27T19:00:00Z') })).body.state.quiz.day).toBe(2);
    expect((await look({ now: new Date('2026-12-29T10:00:00Z') })).body.error?.code).toBe('no_quiz');
    await quizAdmin({ action: 'active', id: 1, active: false });
    expect((await begin()).body.error?.code).toBe('no_quiz');
  });
  it('doosri site 403; ghalat body 400', async () => {
    expect((await look({ origin: 'https://evil.test' })).status).toBe(403);
    expect((await call(startQuiz, {})).status).toBe(400);
    const id = (await begin()).body.attempt!.id;
    for (const a of [[], answers(3).slice(1), [...answers(0), null], answers(0).map(() => 5), answers(0).map(() => '1'), 'x']) expect((await submit(id, a)).status).toBe(400);
    expect((await submit(id, answers(3))).body.state.best).toBe(3);
  });
});

describe('F35-AC6, AC7: koshishein, score, final', () => {
  it('scoreAnswers: khali aur ghalat = 0', () => {
    expect(scoreAnswers(questions, answers(7))).toBe(7);
    expect(scoreAnswers(questions, questions.map((q) => (q.correctIndex + 1) % 4))).toBe(0);
    expect(scoreAnswers(questions, answers(10))).toBe(10);
  });
  it('shuru karte hi ginti: refresh par agli koshish, 4thi nahin', async () => {
    expect((await begin()).body.attempt?.n).toBe(1);
    expect((await look()).body.state).toMatchObject({ left: 2, attempts: [{ n: 1, score: null }] });
    expect((await begin()).body.attempt?.n).toBe(2);
    expect((await begin()).body.attempt?.n).toBe(3);
    const r = await begin();
    expect(r.body.attempt).toBeUndefined();
    expect(r.body.state).toMatchObject({ left: 0, final: false });
  });
  it('ek sath 6 tab: sirf 3 koshishein', async () => {
    const rs = await Promise.all(Array.from({ length: 6 }, () => begin()));
    expect(rs.filter((r) => r.body.attempt).map((r) => r.body.attempt!.n).sort()).toEqual([1, 2, 3]);
    expect(await count('daily_quiz_attempts')).toBe(3);
  });
  it('8 phir 5: behtar 8; Final submit; phir band', async () => {
    expect((await take(8)).body.state).toMatchObject({ left: 2, best: 8, final: false });
    expect((await take(5)).body.state).toMatchObject({ left: 1, best: 8, attempts: [{ n: 1, score: 8 }, { n: 2, score: 5 }] });
    const f = (await finalize(1)).body.state;
    expect(f).toMatchObject({ final: true, left: 0, best: 8 });
    // Review behtar koshish ke jawab par
    expect(f.review!.map((r) => r.picked)).toEqual(answers(8));
    const again = await begin();
    expect(again.body).toMatchObject({ message: QUIZ_MSG.done, state: { final: true } });
    expect(again.body.attempt).toBeUndefined();
    expect((await finalize(1)).status).toBe(200);
    expect(await count('daily_quiz_attempts')).toBe(2);
  });
  it('teesri koshish khud final; max_attempts 1 par pehli', async () => {
    await take(1);
    await take(2);
    expect((await take(9)).body.state).toMatchObject({ final: true, best: 9 });
    await quizAdmin({ action: 'import', data: [quiz(2, '2026-12-28', { max_attempts: 1 })] });
    expect((await take(4, { now: later(24 * 60) })).body.state).toMatchObject({ final: true, best: 4 });
  });
  it('final ke baad doosri tab ki khuli koshish jama nahin hoti', async () => {
    const open = (await begin()).body.attempt!;
    await take(3);
    await finalize(1);
    expect((await submit(open.id, answers(10))).body.error?.code).toBe('done');
    expect((await look()).body.state.best).toBe(3);
  });
  it('dohra submit: pehla nateeja hi', async () => {
    const id = (await begin()).body.attempt!.id;
    await submit(id, answers(4));
    const r = await submit(id, answers(10));
    expect(r.status).toBe(200);
    expect(r.body.state.attempts).toEqual([{ n: 1, score: 4 }]);
  });
  it('waqt: 11:59 PM wala test 12 ke baad jama aur final; bohat der baad rad', async () => {
    const at = new Date('2026-12-27T18:59:00Z');
    const a = (await begin({ now: at })).body.attempt!;
    expect((await submit(a.id, answers(6), { now: later(3, at) })).body.state).toMatchObject({ best: 6, quiz: { day: 1 } });
    expect((await finalize(1, { now: later(4, at) })).body.state.final).toBe(true);
    const b = (await begin({ now: later(5, at) })).body;
    expect(b.state.quiz.day).toBe(2);
    // 10 × 15 s + 10 minute
    expect((await submit(b.attempt!.id, answers(10), { now: later(5 + 13, at) })).body.error?.code).toBe('late');
  });
  it('teeno beech mein chhorin: waqt ke baad final, score 0', async () => {
    for (let i = 0; i < 3; i++) await begin();
    const s = (await look({ now: later(20) })).body.state;
    expect(s).toMatchObject({ final: true, best: null, left: 0 });
    expect(s.review).toHaveLength(10);
  });
  it('kuch jama nahin: final nahin; doosre student ki koshish jama nahin ho sakti', async () => {
    const a = (await begin()).body.attempt!;
    expect((await finalize(1)).body.error?.code).toBe('nothing');
    expect((await submit(a.id, answers(10), { phone: '03111234567' })).status).toBe(404);
    expect((await finalize(99)).status).toBe(404);
  });
});

describe('F35-AC8: raaz', () => {
  it('final se pehle sahih jawab/tashreeh nahin; phone, key, naam kabhi nahin', async () => {
    const before = [await look(), await begin()];
    before.push(await submit(before[1].body.attempt!.id, answers(2)));
    expect(before[1].body.attempt!.questions[0]).toEqual({ question: 'Sawal 1?', options: ['a', 'b', 'c', 'd'] });
    for (const r of before) expect(JSON.stringify(r.body)).not.toMatch(/correctIndex|RAAZ|explanation|review/);
    const after = await finalize(1);
    expect(after.body.state.review![1]).toMatchObject({ correctIndex: 1, explanation: 'RAAZ-1', picked: 1 });
    for (const r of [...before, after]) expect(JSON.stringify(r.body)).not.toMatch(/3001234567|4567|Ali/);
  });
});

describe('E43: admin koshishein aur reset', () => {
  const list = async (q = '1') => ((await listAttempts(await adminReq(`/x?quiz=${q}`), env())).body as unknown as { items: QuizAttempts[] }).items;
  const reset = async (body: unknown, o: Parameters<typeof adminReq>[1] = {}) => (await resetAttempts(await adminReq('/x', { body, ...o }), env())).status;
  it('list; reset sirf us student ka, phir naye sire se', async () => {
    await take(8);
    await take(5);
    await finalize(1);
    await begin({ phone: '03111234567' });
    expect(await list()).toEqual([
      { studentId: 1, name: 'Ali Raza', attempts: [{ n: 1, score: 8 }, { n: 2, score: 5 }], best: 8, final: true },
      { studentId: 2, name: 'Sara Khan', attempts: [{ n: 1, score: null }], best: null, final: false },
    ]);
    expect(await reset({ quizId: 1, studentId: 1 })).toBe(200);
    expect((await list()).map((x) => x.studentId)).toEqual([2]);
    expect((await begin()).body.attempt?.n).toBe(1);
    expect(await reset({ quizId: 2, studentId: 1 })).toBe(404);
  });
  it('401, 403, 400', async () => {
    expect((await listAttempts(await adminReq('/x?quiz=1', { cookie: null }), env())).status).toBe(401);
    expect((await listAttempts(await adminReq('/x?quiz=abc'), env())).status).toBe(400);
    expect(await reset({ quizId: 1, studentId: 1 }, { cookie: null })).toBe(401);
    expect(await reset({ quizId: 1, studentId: 1 }, { origin: 'https://evil.test' })).toBe(403);
    expect(await reset({ quizId: 1 })).toBe(400);
  });
});
