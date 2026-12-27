// spec: F35-AC10, AC11, E45, E46, 9.2
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { startD1 } from './helpers/d1';
import { adminReq, SECRET } from './helpers/admin';
import { exportResults, plannerReport, RESULTS_HEADER } from '../src/lib/planner-report';
import { byAttention, eachDay, validRange, type PlannerReport } from '../src/lib/planner-report-rules';

let d1: Awaited<ReturnType<typeof startD1>>;
const env = () => ({ DB: d1.db, SESSION_SECRET: SECRET });
/** 10 Jan 2027, 3 PM Pakistan */
const deps = { now: () => new Date('2027-01-10T10:00:00Z') };
const rep = async (from: string, to: string) => ((await plannerReport(await adminReq(`/x?from=${from}&to=${to}`), env(), deps)).body as unknown as { report: PlannerReport }).report;
const csv = async (from: string, to: string) => exportResults(await adminReq(`/x?from=${from}&to=${to}`), env(), deps);

const run = (sql: string, ...a: unknown[]) => d1.db.prepare(sql).bind(...a).run();
const student = (id: number, name: string, active = 1) => run("INSERT INTO planner_students (id, roll_number, student_name, student_phone, exam_date, is_active, created_at, updated_at) VALUES (?1, 'GVS-90' || CAST(?1 AS INTEGER), ?2, '03001234567', '2027-02-01', ?3, 't', 't')", id, name, active);
/** scores: null = shuru ki, jama nahin */
async function day(id: number, sid: number, date: string, total: number, scores: (number | null)[] = [], work = 'Kaam') {
  await run("INSERT INTO planner_days (id, student_id, quiz_date, work, questions_json, question_count, created_at) VALUES (?1, ?2, ?3, ?4, '[]', ?5, 't')", id, sid, date, work, total);
  for (const [i, s] of scores.entries())
    await run("INSERT INTO planner_attempts (day_id, attempt_number, score, total_marks, started_at, submitted_at) VALUES (?1, ?2, ?3, ?4, 't', ?5)", id, i + 1, s, total, s === null ? null : `2027-01-09T0${i + 1}:00:00Z`);
}

beforeAll(async () => {
  d1 = await startD1();
}, 60_000);
afterAll(async () => d1?.dispose());
beforeEach(async () => {
  await d1.reset();
  await student(1, 'Ali');
  await student(2, 'Sara');
  await student(3, 'Band', 0);
  await day(1, 1, '2027-01-08', 10, [5, 8, null]); // 80%
  await day(2, 1, '2027-01-09', 5, [2]); // 40%
  await day(3, 1, '2027-01-10', 10);
  await day(4, 1, '2027-01-11', 10); // kal: nahin ginna
  await day(5, 2, '2027-01-08', 30, [15]); // 50%
  await day(6, 2, '2027-01-10', 10, [null]); // shuru ki, jama nahin
  await day(7, 3, '2027-01-08', 10, [10]); // band student
});

describe('F35-AC10: report', () => {
  it('cards, din, taqseem: haath ke hisab se', async () => {
    const r = await rep('2027-01-08', '2027-01-10');
    // (80 + 40 + 50) / 3 = 56.67
    expect(r).toMatchObject({ from: '2027-01-08', to: '2027-01-10', students: 2, due: 5, given: 3, avg: 57, high: 1, mid: 1, low: 1 });
    expect(r.days).toEqual([
      { date: '2027-01-08', due: 2, given: 2, avg: 65 },
      { date: '2027-01-09', due: 1, given: 1, avg: 40 },
      { date: '2027-01-10', due: 2, given: 0, avg: null },
    ]);
    // Dono ka 1 baqi: kam ausat wala upar
    expect(r.list).toEqual([
      { id: 2, name: 'Sara', roll: 'GVS-902', due: 2, given: 1, avg: 50 },
      { id: 1, name: 'Ali', roll: 'GVS-901', due: 3, given: 2, avg: 60 },
    ]);
  });
  it('filter badle to number badlen; aage ki tareekh aaj par rukti hai; khali din', async () => {
    expect(await rep('2027-01-09', '2027-01-09')).toMatchObject({ due: 1, given: 1, avg: 40, low: 1, high: 0, mid: 0, students: 2 });
    expect(await rep('2027-01-09', '2027-01-20')).toMatchObject({ to: '2027-01-10', due: 3 });
    expect(await rep('2027-01-01', '2027-01-07')).toMatchObject({ due: 0, given: 0, avg: null, days: [], list: [] });
    expect(await rep('2027-01-11', '2027-01-12')).toMatchObject({ due: 0 });
  });
  it('sarhad: 80% upar mein, 79% aur 50% darmiyan, 49% neeche; score 0 = diya hua', async () => {
    for (const [i, [s, n]] of ([[24, 30], [23, 30], [15, 30], [14, 30], [0, 30]] as const).entries()) await day(20 + i, 1, `2027-01-0${i + 1}`, n, [s]);
    expect(await rep('2027-01-01', '2027-01-05')).toMatchObject({ given: 5, due: 5, high: 1, mid: 2, low: 2 });
  });
  it('ghalat tareekhein 400; login ke baghair 401', async () => {
    const st = async (qs: string, cookie?: null) => {
      const o = cookie === null ? { cookie } : {};
      return [(await plannerReport(await adminReq(`/x${qs}`, o), env(), deps)).status, (await exportResults(await adminReq(`/x${qs}`, o), env(), deps)).status];
    };
    for (const qs of ['', '?from=2027-01-01', '?from=2027-01-05&to=2027-01-01', '?from=2027-02-30&to=2027-03-01', '?from=2026-01-01&to=2027-01-01']) expect(await st(qs), qs).toEqual([400, 400]);
    expect(await st('?from=2027-01-01&to=2027-01-05', null)).toEqual([401, 401]);
  });
  it('validRange 92 din, eachDay, tarteeb', () => {
    expect(validRange('2027-01-01', '2027-04-02')).toBe(true);
    expect(validRange('2027-01-01', '2027-04-03')).toBe(false);
    expect(eachDay('2027-01-30', '2027-02-02')).toEqual(['2027-01-30', '2027-01-31', '2027-02-01', '2027-02-02']);
    const s = (name: string, due: number, given: number, avg: number | null) => ({ id: 1, roll: '', name, due, given, avg });
    expect([s('a', 5, 5, 10), s('b', 5, 1, 90), s('c', 5, 0, null), s('d', 5, 5, 5)].sort(byAttention).map((x) => x.name)).toEqual(['c', 'b', 'd', 'a']);
  });
});

describe('F35-AC11: CSV', () => {
  it('har din ek line, behtar score, na diya hua khali; phone aur roll nahin', async () => {
    const res = await csv('2027-01-08', '2027-01-10');
    expect(res.headers.get('Content-Disposition')).toContain('gvs-planner-2027-01-08-se-2027-01-10.csv');
    const bytes = new Uint8Array(await res.clone().arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const text = await res.text();
    const lines = text.replace(/^\uFEFF/, '').trimEnd().split('\r\n');
    expect(lines).toEqual([
      RESULTS_HEADER.map((h) => `"${h}"`).join(','),
      '"Ali","2027-01-08","Kaam","3","8","10","80","2027-01-09 07:00"',
      '"Ali","2027-01-09","Kaam","1","2","5","40","2027-01-09 06:00"',
      '"Ali","2027-01-10","Kaam","0","","10","",""',
      '"Sara","2027-01-08","Kaam","1","15","30","50","2027-01-09 06:00"',
      '"Sara","2027-01-10","Kaam","1","","10","",""',
    ]);
    expect(text).not.toMatch(/1234567|GVS|Band/);
  });
  it('formula se bachao (naam aur kaam)', async () => {
    await student(4, '=HYPERLINK("x")');
    await day(30, 4, '2027-01-05', 5, [1], '+cmd');
    const text = await (await csv('2027-01-05', '2027-01-05')).text();
    expect(text).toContain(`"'=HYPERLINK(""x"")"`);
    expect(text).toContain(`"'+cmd"`);
  });
});
