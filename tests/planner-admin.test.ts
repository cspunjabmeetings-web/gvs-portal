// spec: F35-AC1..AC4, E40, E41, 9.2
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { startD1 } from './helpers/d1';
import { adminReq, adminCookie, SECRET, SITE } from './helpers/admin';
import { checkQuizzes, deleteQuiz, deleteStudent, listQuizzes, listStudents, saveQuizzes, saveStudents } from '../src/lib/planner-admin';
import { checkStudent, defaultKey, parseStudents, type AdminQuiz, type AdminStudent } from '../src/lib/planner-rules';

let d1: Awaited<ReturnType<typeof startD1>>;
const env = () => ({ DB: d1.db, SESSION_SECRET: SECRET });
type Opts = { cookie?: string | null; origin?: string };
type Body = { added?: number; updated?: number; existing?: string[]; error?: { code: string; message: string } };

const mcq = (i: number, x: Record<string, unknown> = {}) => ({ question: `Sawal ${i}?`, options: ['a', 'b', 'c', 'd'], correctIndex: i % 4, explanation: 'Wajah', ...x });
const tenMcqs = () => Array.from({ length: 10 }, (_, i) => mcq(i + 1));
const quiz = (day: number, x: Record<string, unknown> = {}) => ({ day_number: day, quiz_date: `2027-01-${String(day).padStart(2, '0')}`, topic: `Topic ${day}`, questions: tenMcqs(), ...x });

async function quizPost(body: unknown, o: Opts = {}) {
  const r = await saveQuizzes(await adminReq('/x', { body, ...o }), env());
  return { status: r.status, body: r.body as Body };
}
const importQ = (data: unknown, o?: Opts) => quizPost({ action: 'import', data }, o);
const quizzes = async () => ((await listQuizzes(await adminReq('/x'), env())).body as unknown as { items: AdminQuiz[] }).items;
async function stPost(body: unknown, o: Opts = {}) {
  const r = await saveStudents(await adminReq('/x', { body, ...o }), env());
  return { status: r.status, body: r.body as Body };
}
const addSt = (text: string) => stPost({ action: 'add', text });
const students = async () => ((await listStudents(await adminReq('/x'), env())).body as unknown as { items: AdminStudent[] }).items;
async function del(fn: typeof deleteQuiz, id: string, o: Opts = {}) {
  const headers: Record<string, string> = { Origin: o.origin ?? SITE };
  if (o.cookie !== null) headers.Cookie = await adminCookie();
  return (await fn(new Request(`${SITE}/x`, { method: 'DELETE', headers }), env(), id)).status;
}
const attempt = (quizId: number, keyId: number) =>
  d1.db.prepare("INSERT INTO daily_quiz_attempts (quiz_id, access_key_id, student_name, attempt_number, started_at) VALUES (?1, ?2, 'Ali', 1, 't')").bind(quizId, keyId).run();

beforeAll(async () => {
  d1 = await startD1();
}, 60_000);
afterAll(async () => d1?.dispose());
beforeEach(async () => d1.reset());

describe('F35-AC1: quiz JSON ki jaanch', () => {
  const errors = (data: unknown) => {
    const r = checkQuizzes(data);
    return r.ok ? '' : r.errors.join('\n');
  };
  it('sahih file; { quizzes: [...] } bhi', () => {
    expect(checkQuizzes([quiz(1), quiz(2)]).ok).toBe(true);
    expect(checkQuizzes({ quizzes: [quiz(1)] }).ok).toBe(true);
  });
  it('ghaltiyan apni jagah ke sath', () => {
    expect(errors([quiz(1, { questions: tenMcqs().slice(0, 9) })])).toMatch(/Quiz 1, questions: poore 10 sawal/);
    expect(errors([quiz(1, { questions: [...tenMcqs(), mcq(11)] })])).toContain('11 hain');
    const swap = (x: Record<string, unknown>) => [quiz(1), quiz(2, { questions: [...tenMcqs().slice(0, 9), mcq(10, x)] })];
    expect(errors(swap({ correctIndex: 4 }))).toMatch(/Quiz 2, sawal 10, correctIndex/);
    expect(errors(swap({ correctIndex: 1.5 }))).toContain('correctIndex');
    expect(errors(swap({ correctIndex: '1' }))).toContain('correctIndex');
    expect(errors(swap({ options: ['a'] }))).toContain('sawal 10, options');
    expect(errors(swap({ options: ['Lahore', 'lahore'], correctIndex: 0 }))).toContain('ek jaise');
    expect(errors(swap({ question: ' ' }))).toContain('khali');
    expect(errors(swap({ question: 'Sawal 1?' }))).toContain('do dafa');
    expect(errors(swap({ answer: 1 }))).toMatch(/answer: yeh khana nahin chalta/);
    const { topic: _t, ...noTopic } = quiz(1);
    expect(errors([noTopic])).toMatch(/topic: yeh khana nahin likha/);
    expect(errors([quiz(1, { subject: 'English' })])).toContain('subject');
  });
  it('tareekh, dohri tareekh/din, khali aur ghalat shakal', () => {
    for (const quiz_date of ['01-01-2027', '2027-02-30', '2027-1-1', 5]) expect(errors([quiz(1, { quiz_date })]), String(quiz_date)).toContain('quiz_date');
    expect(errors([quiz(1), quiz(2, { quiz_date: '2027-01-01' })])).toContain('quiz 1 mein bhi');
    expect(errors([quiz(1), quiz(2, { day_number: 1 })])).toContain('day_number 1');
    for (const bad of [[], {}, null, 'x', [null], [5]]) expect(errors(bad), JSON.stringify(bad)).not.toBe('');
    expect(errors([quiz(1, { seconds_per_question: 4 })])).toContain('seconds_per_question');
    expect(errors([quiz(1, { max_attempts: 4 })])).toContain('max_attempts');
  });
});

describe('F35-AC1, AC2: import, on/off, waqt, mitana (E40)', () => {
  it('default 15 second, 3 koshishein, active; list mein sawal nahin, ?id= par hain', async () => {
    expect((await importQ([quiz(2), quiz(1)])).body).toMatchObject({ added: 2, updated: 0 });
    const list = await quizzes();
    expect(list.map((q) => q.day)).toEqual([1, 2]);
    expect(list[0]).toMatchObject({ date: '2027-01-01', topic: 'Topic 1', seconds: 15, maxAttempts: 3, active: true, hasAttempts: false });
    expect(JSON.stringify(list)).not.toContain('correctIndex');
    const one = await listQuizzes(await adminReq(`/x?id=${list[0].id}`), env());
    expect((one.body as { questions: unknown[] }).questions).toEqual(tenMcqs());
    expect((await listQuizzes(await adminReq('/x?id=999'), env())).status).toBe(404);
  });
  it('ek ghalat quiz: kuch bhi save nahin', async () => {
    expect((await importQ([quiz(1), quiz(2, { topic: '' })])).status).toBe(400);
    expect(await quizzes()).toEqual([]);
  });
  it('wohi tareekh dobara: badalta hai; id, band, waqt wahi', async () => {
    await importQ([quiz(1)]);
    const { id } = (await quizzes())[0];
    await quizPost({ action: 'active', id, active: false });
    await quizPost({ action: 'seconds', id, seconds: 30 });
    expect((await importQ([quiz(1, { topic: 'Naya' }), quiz(2)])).body).toMatchObject({ added: 1, updated: 1 });
    expect((await quizzes())[0]).toMatchObject({ id, topic: 'Naya', active: false, seconds: 30 });
    // Wohi din number doosri tareekh par
    expect((await importQ([quiz(1, { quiz_date: '2027-02-01' })])).status).toBe(409);
    // File mein dono ke din aapas mein badle hon to theek
    expect((await importQ([quiz(1, { day_number: 2 }), quiz(2, { day_number: 1 })])).status).toBe(200);
  });
  it('student shuru kar chuka: badalna aur mitana band', async () => {
    await importQ([quiz(1), quiz(2)]);
    await addSt('Ali Raza,03001234567');
    const [q1, q2] = await quizzes();
    await attempt(q1.id, (await students())[0].id);
    expect((await importQ([quiz(1, { topic: 'Naya' })])).body.error?.message).toContain('shuru kar chuke');
    expect(await del(deleteQuiz, String(q1.id))).toBe(409);
    expect(await del(deleteQuiz, String(q2.id))).toBe(200);
    expect(await del(deleteQuiz, String(q2.id))).toBe(404);
    expect(await quizzes()).toMatchObject([{ id: q1.id, topic: 'Topic 1', hasAttempts: true }]);
  });
  it('ghalat waqt, na mila quiz', async () => {
    await importQ([quiz(1)]);
    const { id } = (await quizzes())[0];
    for (const seconds of [4, 121, 10.5]) expect((await quizPost({ action: 'seconds', id, seconds })).status).toBe(400);
    expect((await quizPost({ action: 'active', id: 999, active: true })).status).toBe(404);
  });
});

describe('F35-AC3: access key', () => {
  it('default = number ke aakhri 4; shuru ka 0 bhi mehfooz', () => {
    expect(defaultKey('03001234567')).toBe('4567');
    expect(defaultKey('+92 300 1230067')).toBe('0067');
    expect(defaultKey('0300123')).toBe('');
    expect(checkStudent({ name: 'Ali', phone: '0300-1234567', key: '' })).toMatchObject({ ok: true, value: { phone: '03001234567', key: '4567' } });
    expect(checkStudent({ name: 'Ali', phone: '03001234567', key: '0012' })).toMatchObject({ value: { key: '0012' } });
    for (const key of ['123', '12345', '12a4']) expect(checkStudent({ name: 'Ali', phone: '03001234567', key }).ok, key).toBe(false);
  });
  it('badalna aur on/off foran save; naam bhi; ghalat key rad', async () => {
    await addSt('Ali Raza,03001230067');
    const s = (await students())[0];
    expect(s).toMatchObject({ name: 'Ali Raza', phone: '03001230067', key: '0067', active: true });
    expect((await stPost({ action: 'update', id: s.id, name: 'Ali R', key: '9001' })).status).toBe(200);
    expect((await stPost({ action: 'active', id: s.id, active: false })).status).toBe(200);
    expect((await students())[0]).toMatchObject({ name: 'Ali R', key: '9001', active: false });
    expect((await stPost({ action: 'update', id: s.id, name: 'Ali', key: '12' })).status).toBe(400);
    expect((await stPost({ action: 'update', id: 999, name: 'Ali', key: '1234' })).status).toBe(404);
  });
});

describe('F35-AC4: students ki list', () => {
  it('CSV, header, quotes, tab, JSON', () => {
    const names = (t: string) => parseStudents(t).rows.map((r) => [r.name, r.phone, r.key]);
    const ali = [['Ali', '03001234567', '4567']];
    expect(names('Ali,03001234567')).toEqual(ali);
    expect(names('student_phone,student_name\r\n3001234567,Ali\r\n\r\n')).toEqual(ali);
    expect(names('Ali\t0300 1234567\t')).toEqual(ali);
    expect(names('Ali;03001234567')).toEqual(ali);
    expect(names('"Khan, Ali",03001234567,1111')).toEqual([['Khan, Ali', '03001234567', '1111']]);
    expect(names('[{"student_name":"Ali","student_phone":"03001234567"}]')).toEqual(ali);
    expect(names(String.fromCharCode(0xfeff) + 'name,phone\nAli,03001234567')).toEqual(ali);
  });
  it('ghaltiyan line ke sath; file mein dohra number', () => {
    expect(parseStudents('Ali,03001234567\nSara,0300').errors[0]).toMatch(/^Line 2:/);
    expect(parseStudents('Ali,3.00123E+09').errors).toHaveLength(1);
    expect(parseStudents('Ali,03001234567\nSara,+923001234567').errors[0]).toContain('Line 1 par bhi');
    for (const bad of ['', '[{', '[]', '[null]', 'name,phone']) expect(parseStudents(bad).errors.length, bad).toBeGreaterThan(0);
    expect(parseStudents(Array.from({ length: 501 }, (_, i) => `Ali,0300${1000000 + i}`).join('\n')).errors).toHaveLength(1);
  });
  it('ek number ek dafa: pehle wala nahin badalta; ek ghalti par kuch save nahin; 500 ek sath', async () => {
    await addSt('Ali,03001234567,1111');
    expect((await addSt('Doosra,03001234567\nSara,03007654321')).body).toMatchObject({ added: 1, existing: ['Doosra'] });
    expect((await students()).map((s) => [s.name, s.key])).toEqual([
      ['Sara', '4321'],
      ['Ali', '1111'],
    ]);
    expect((await addSt('Naya,03111111111\nGhalat,123')).status).toBe(400);
    expect(await students()).toHaveLength(2);
    expect((await addSt(Array.from({ length: 500 }, (_, i) => `S${i} x,0333${1000000 + i}`).join('\n'))).body.added).toBe(500);
  });
  it('do students ki key ek jaisi ho sakti hai (number alag)', async () => {
    expect((await addSt('Ali,03001234567\nSara,03111234567')).body.added).toBe(2);
  });
  it('mitana: nateeje bhi', async () => {
    await importQ([quiz(1)]);
    await addSt('Ali,03001234567');
    const s = (await students())[0];
    await attempt((await quizzes())[0].id, s.id);
    expect(await del(deleteStudent, String(s.id))).toBe(200);
    expect(await students()).toEqual([]);
    expect((await d1.db.prepare('SELECT COUNT(*) AS n FROM daily_quiz_attempts').first<{ n: number }>())?.n).toBe(0);
    expect(await del(deleteStudent, String(s.id))).toBe(404);
  });
});

describe('9.2: hifazat', () => {
  it('login ke baghair 401, doosri site 403, ghalat body 400', async () => {
    const out = { cookie: null };
    expect((await listQuizzes(await adminReq('/x', out), env())).status).toBe(401);
    expect((await listStudents(await adminReq('/x', out), env())).status).toBe(401);
    expect((await importQ([quiz(1)], out)).status).toBe(401);
    expect((await stPost({ action: 'add', text: 'Ali,03001234567' }, out)).status).toBe(401);
    expect(await del(deleteQuiz, '1', out)).toBe(401);
    expect(await del(deleteStudent, '1', out)).toBe(401);
    const evil = { origin: 'https://evil.test' };
    expect((await importQ([quiz(1)], evil)).status).toBe(403);
    expect((await stPost({ action: 'add', text: 'Ali,03001234567' }, evil)).status).toBe(403);
    expect(await del(deleteStudent, '1', evil)).toBe(403);
    expect((await quizPost({ action: 'drop' })).status).toBe(400);
    expect((await stPost({})).status).toBe(400);
    expect(await quizzes()).toEqual([]);
    expect(await students()).toEqual([]);
  });
});
