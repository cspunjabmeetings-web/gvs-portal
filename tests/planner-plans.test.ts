// spec: F35-AC12..AC15, E44, 9.2
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { startD1 } from './helpers/d1';
import { adminReq, adminCookie, SECRET, SITE } from './helpers/admin';
import { deletePlan, listPlans, savePlan } from '../src/lib/planner-plans';
import { checkPlan, isRoll, normalizeRoll, splitPlans, type AdminPlan, type AdminPlanDay } from '../src/lib/planner-plan';

let d1: Awaited<ReturnType<typeof startD1>>;
const env = () => ({ DB: d1.db, SESSION_SECRET: SECRET });
const NOW = new Date('2027-01-02T10:00:00Z');
const deps = { now: () => NOW };
type Obj = Record<string, unknown>;

const mcq = (i: number, x: Obj = {}) => ({ subject: 'Bio', question: `Sawal ${i}?`, options: ['a', 'b', 'c', 'd'], correct: 'ABCD'[i % 4], explanation: 'Wajah', ...x });
const mcqs = (n = 5, tag = '') => Array.from({ length: n }, (_, i) => mcq(i, { question: `${tag} Sawal ${i}?` }));
const day = (n: number, x: Obj = {}) => ({ date: `2027-01-${String(n).padStart(2, '0')}`, work: `Kaam ${n}`, mcqs: mcqs(), ...x });
const plan = (x: Obj = {}) => ({ roll_number: 'GVS-101', name: 'Ali Khan', phone: '03001234567', exam_date: '2027-02-15', days: [day(1), day(2), day(3)], ...x });

type Body = { roll?: string; created?: boolean; added?: number; updated?: number; kept?: number; pruned?: number; extra?: number; error?: { code: string; message: string } };
async function post(body: unknown, o: { cookie?: string | null; origin?: string } = {}) {
  const r = await savePlan(await adminReq('/x', { body, ...o }), env(), deps);
  return { status: r.status, body: r.body as Body };
}
const imp = (p: unknown, prune = false) => post({ action: 'import', plan: p, prune });
const get = async (qs = '') => (await listPlans(await adminReq(`/x${qs}`), env(), deps)).body as unknown as { items: AdminPlan[]; days: AdminPlanDay[]; hasMore: boolean; questions: Obj[] };
const daysOf = async (id: number) => (await get(`?student=${id}`)).days;
const attempt = (dayId: number, score: number | null) =>
  d1.db.prepare("INSERT INTO planner_attempts (day_id, attempt_number, score, total_marks, started_at, submitted_at) VALUES (?1, 1, ?2, 5, 't', ?3)").bind(dayId, score, score === null ? null : 't').run();
async function del(id: string, o: { cookie?: null; origin?: string } = {}) {
  const headers: Record<string, string> = { Origin: o.origin ?? SITE };
  if (o.cookie !== null) headers.Cookie = await adminCookie();
  return (await deletePlan(new Request(`${SITE}/x`, { method: 'DELETE', headers }), env(), id)).status;
}
const errors = (p: unknown) => {
  const r = checkPlan(p);
  return r.ok ? '' : r.errors.join('\n');
};

beforeAll(async () => {
  d1 = await startD1();
}, 60_000);
afterAll(async () => d1?.dispose());
beforeEach(async () => d1.reset());

describe('F35-AC12: planner JSON ki jaanch', () => {
  it('sahih; din tareekh se tarteeb; chhota harf aur roll ki safai', () => {
    const r = checkPlan(plan({ roll_number: ' gvs 101 ', days: [day(2), day(1, { mcqs: [mcq(0, { correct: 'd' }), ...mcqs(4, 'x')] })] }));
    expect(r.ok && r.plan).toMatchObject({ roll: 'GVS-101', phone: '03001234567', days: [{ date: '2027-01-01', questions: [{ correctIndex: 3 }, {}, {}, {}, {}] }, { date: '2027-01-02' }] });
  });
  it('5 se 30 sawal', () => {
    expect(errors(plan({ days: [day(1, { mcqs: mcqs(30) })] }))).toBe('');
    expect(errors(plan({ days: [day(1, { mcqs: mcqs(4) })] }))).toContain('Din 1 (2027-01-01): 5 se 30 sawal hon (4 hain)');
    expect(errors(plan({ days: [day(1, { mcqs: mcqs(31) })] }))).toContain('31 hain');
  });
  it('ghaltiyan din aur sawal ke sath', () => {
    const q = (x: Obj) => errors(plan({ days: [day(1), day(2, { mcqs: [...mcqs(4), mcq(9, x)] })] }));
    expect(q({ correct: 'E' })).toMatch(/Din 2 \(2027-01-02\), sawal 5: "correct"/);
    for (const correct of ['', 'AB', 1, undefined]) expect(q({ correct }), String(correct)).toContain('"correct"');
    expect(q({ options: ['a'] })).toContain('options');
    expect(q({ options: ['Lahore', 'lahore'], correct: 'A' })).toContain('ek jaise');
    expect(q({ options: ['a', ''], correct: 'A' })).toContain('har option');
    expect(q({ question: '' })).toContain('"question"');
    expect(q({ question: 'x'.repeat(501) })).toContain('500');
    expect(q({ question: ' Sawal 1?' })).toContain('do dafa');
    expect(q({ answer: 'A' })).toContain('"answer"');
    expect(q({ subject: undefined, explanation: undefined })).toBe('');
  });
  it('tareekhein aur student ki maloomat', () => {
    expect(errors(plan({ days: [day(1), day(1)] }))).toContain('din 1 par bhi');
    expect(errors(plan({ days: [day(1, { date: '2027-02-30' })] }))).toContain('YYYY-MM-DD');
    expect(errors(plan({ exam_date: '2027-01-02' }))).toContain('Din 3 (2027-01-03): exam (2027-01-02) ke baad');
    expect(errors(plan({ phone: '0300' }))).toContain('phone');
    expect(errors(plan({ name: '' }))).toContain('name');
    expect(errors(plan({ roll_number: 'a' }))).toContain('roll_number');
    expect(errors(plan({ exam: 'x' }))).toContain('"exam"');
    expect(errors(plan({ seconds_per_question: 4 }))).toContain('seconds_per_question');
    expect(errors(plan({ max_attempts: 4 }))).toContain('max_attempts');
    for (const days of [undefined, [], 'x', [null]]) expect(errors(plan({ days })), String(days)).not.toBe('');
    for (const bad of [null, [], 'x', 5]) expect(errors(bad)).not.toBe('');
    expect(errors(plan({ days: Array.from({ length: 25 }, () => ({})) }))).toMatch(/aur \d+ ghaltiyan$/);
  });
  it('splitPlans aur roll', () => {
    expect(splitPlans(String.fromCharCode(0xfeff) + '{"a":1}')).toEqual({ ok: true, items: [{ a: 1 }] });
    expect(splitPlans('[{},{}]')).toMatchObject({ items: [{}, {}] });
    for (const bad of ['', '{', '[]']) expect(splitPlans(bad).ok).toBe(false);
    expect(['GVS-101', 'A12', '1001'].every(isRoll)).toBe(true);
    expect(['AB', '-A1', 'A1-', 'A_1', 'X'.repeat(21)].some(isRoll)).toBe(false);
    expect(normalizeRoll(' bio 12 ')).toBe('BIO-12');
  });
});

describe('F35-AC12, AC13: save', () => {
  it('do students, ek hi din, alag sawal', async () => {
    expect((await imp(plan({ days: [day(1, { mcqs: mcqs(5, 'ALI') })] }))).body).toMatchObject({ roll: 'GVS-101', created: true, added: 1 });
    await imp(plan({ roll_number: 'GVS-102', name: 'Sara', phone: '03111234567', days: [day(1, { mcqs: mcqs(7, 'SARA') })] }));
    const { items } = await get();
    expect(items.map((s) => s.roll)).toEqual(['GVS-102', 'GVS-101']);
    for (const [s, tag, n] of [[items[1], 'ALI', 5], [items[0], 'SARA', 7]] as const) {
      const [d] = await daysOf(s.id);
      expect(d).toMatchObject({ date: '2027-01-01', count: n, used: false, best: null });
      const { questions } = await get(`?day=${d.id}`);
      expect(questions).toHaveLength(n);
      expect(questions.every((q) => String(q.question).startsWith(tag))).toBe(true);
    }
  });
  it('default 15 second aur 3; ghalti par kuch save nahin', async () => {
    expect((await imp(plan({ days: [day(1), day(2, { work: '' })] }))).status).toBe(400);
    expect((await get()).items).toEqual([]);
    await imp(plan());
    expect((await get()).items[0]).toMatchObject({ seconds: 15, maxAttempts: 3, active: true, days: 3, due: 2, done: 0, examDate: '2027-02-15' });
  });
  it('roll na ho: khud unique; dobara wohi student', async () => {
    const a = await imp(plan({ roll_number: undefined }));
    expect(a.body.roll).toMatch(/^GVS-[1-9]\d{3}$/);
    expect((await imp(plan({ roll_number: '', name: 'ali khan' }))).body).toMatchObject({ roll: a.body.roll, created: false, updated: 3 });
    // Ek phone par bhai/behen
    const b = await imp(plan({ roll_number: undefined, name: 'Hina Khan' }));
    expect(b.body.created).toBe(true);
    expect(b.body.roll).not.toBe(a.body.roll);
  });
  it('roll kisi aur ka: rad; sirf number ya sirf naam badla: theek', async () => {
    await imp(plan());
    expect((await imp(plan({ name: 'Bilal', phone: '03111234567' }))).body.error?.message).toContain('Ali Khan ka hai');
    expect((await imp(plan({ phone: '03111234567' }))).status).toBe(200);
    expect((await get()).items).toMatchObject([{ name: 'Ali Khan', phone: '03111234567' }]);
  });
  it('bara planner: 120 din × 30 sawal', async () => {
    const days = Array.from({ length: 120 }, (_, i) => day(1, { date: new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10), mcqs: mcqs(30) }));
    expect((await imp(plan({ exam_date: '2027-06-01', days }))).body.added).toBe(120);
    expect((await get()).items[0].days).toBe(120);
  });
});

describe('F35-AC14: dobara daalna', () => {
  it('shuru kiya hua din aur nateeja wahi; baqi badle; ghaib din sirf prune par hate', async () => {
    await imp(plan({ seconds_per_question: 20 }));
    const { id } = (await get()).items[0];
    const before = await daysOf(id);
    await attempt(before[0].id, 4);
    const next = plan({ days: [day(1, { work: 'NAYA' }), day(2, { work: 'NAYA' }), day(4)] });
    expect((await imp(next)).body).toMatchObject({ created: false, added: 1, updated: 1, kept: 1, extra: 1, pruned: 0 });
    let after = await daysOf(id);
    expect(after.map((d) => d.work)).toEqual(['Kaam 1', 'NAYA', 'Kaam 3', 'Kaam 4']);
    expect(after[0]).toMatchObject({ id: before[0].id, best: 4, used: true });
    expect((await get()).items[0].seconds).toBe(20);
    expect((await imp(plan({ days: [day(4)] }), true)).body).toMatchObject({ pruned: 2, extra: 1 });
    after = await daysOf(id);
    expect(after.map((d) => d.date)).toEqual(['2027-01-01', '2027-01-04']);
    expect((await get()).items[0]).toMatchObject({ days: 2, done: 1 });
  });
});

describe('F35-AC15: list, badalna, mitana', () => {
  it('search: naam, roll, phone; 50 + aur', async () => {
    await imp(plan());
    await imp(plan({ roll_number: 'BIO-7', name: 'Sara', phone: '03217654321' }));
    const find = async (q: string) => (await get(`?q=${encodeURIComponent(q)}`)).items.map((s) => s.name);
    expect(await find('sar')).toEqual(['Sara']);
    expect(await find('bio-7')).toEqual(['Sara']);
    expect(await find('+92 321 7654321')).toEqual(['Sara']);
    expect(await find('%')).toEqual([]);
    await d1.db.prepare("INSERT INTO planner_students (roll_number, student_name, student_phone, exam_date, created_at, updated_at) SELECT 'R-' || value, 'S', '0', '2027-01-01', 't', 't' FROM json_each(?1)").bind(JSON.stringify(Array.from({ length: 60 }, (_, i) => i + 100))).run();
    const p1 = await get();
    expect([p1.items.length, p1.hasMore]).toEqual([50, true]);
    const p2 = await get('?offset=50');
    expect([p2.items.length, p2.hasMore]).toEqual([12, false]);
  });
  it('500 students ki had; purana student phir bhi badal sakta hai', async () => {
    await imp(plan());
    await d1.db.prepare("INSERT INTO planner_students (roll_number, student_name, student_phone, exam_date, created_at, updated_at) SELECT 'R-' || value, 'S', '0', '2027-01-01', 't', 't' FROM json_each(?1)").bind(JSON.stringify(Array.from({ length: 499 }, (_, i) => i + 100))).run();
    expect((await imp(plan({ roll_number: 'NAYA-1' }))).body.error?.code).toBe('full');
    expect((await imp(plan())).status).toBe(200);
  });
  it('badalna; roll dohra nahin; on/off', async () => {
    await imp(plan());
    await imp(plan({ roll_number: 'GVS-102', name: 'Sara' }));
    const id = (await get('?q=GVS-101')).items[0].id;
    const up = (x: Obj = {}) => post({ action: 'update', id, roll: 'gvs-200', name: 'Ali K', phone: '0321 7654321', examDate: '2027-03-01', seconds: 30, ...x });
    expect((await up()).status).toBe(200);
    expect((await get('?q=GVS-200')).items[0]).toMatchObject({ id, name: 'Ali K', phone: '03217654321', examDate: '2027-03-01', seconds: 30, days: 3 });
    expect((await up({ roll: 'GVS-102' })).status).toBe(409);
    for (const x of [{ roll: '' }, { roll: 'a' }, { phone: '1' }, { seconds: 3 }, { examDate: 'kal' }]) expect((await up(x)).status, JSON.stringify(x)).toBe(400);
    expect((await up({ id: 999, roll: 'GVS-999' })).status).toBe(404);
    await post({ action: 'active', id, active: false });
    expect((await get('?q=GVS-200')).items[0].active).toBe(false);
  });
  it('din mitana sirf agar shuru na hua; student mitana sab samet, doosre ka nahin', async () => {
    await imp(plan());
    await imp(plan({ roll_number: 'GVS-102', name: 'Sara' }));
    const [sara, ali] = (await get()).items;
    const [a1, a2] = await daysOf(ali.id);
    await attempt(a1.id, null);
    expect((await daysOf(ali.id))[0]).toMatchObject({ used: true, best: null });
    expect((await post({ action: 'delete-day', id: a1.id })).status).toBe(409);
    expect((await post({ action: 'delete-day', id: a2.id })).status).toBe(200);
    expect((await post({ action: 'delete-day', id: a2.id })).status).toBe(404);
    expect(await del(String(ali.id))).toBe(200);
    expect(await del(String(ali.id))).toBe(404);
    expect((await get()).items.map((s) => s.name)).toEqual(['Sara']);
    expect(await daysOf(sara.id)).toHaveLength(3);
    for (const [t, n] of [['planner_attempts', 0], ['planner_days', 3]] as const) expect((await d1.db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).first<{ n: number }>())?.n, t).toBe(n);
  });
});

describe('9.2: hifazat', () => {
  it('401, 403, 400', async () => {
    const body = { action: 'import', plan: plan() };
    expect((await listPlans(await adminReq('/x', { cookie: null }), env())).status).toBe(401);
    expect((await post(body, { cookie: null })).status).toBe(401);
    expect((await post(body, { origin: 'https://evil.test' })).status).toBe(403);
    expect(await del('1', { cookie: null })).toBe(401);
    expect(await del('1', { origin: 'https://evil.test' })).toBe(403);
    expect((await post({ action: 'drop' })).status).toBe(400);
    expect((await get()).items).toEqual([]);
  });
});
