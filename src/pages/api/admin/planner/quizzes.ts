// spec: E40 GET/POST /api/admin/planner/quizzes (F35-AC1, AC2)
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { toResponse } from '../../../../lib/api';
import { listQuizzes, saveQuizzes } from '../../../../lib/planner-admin';

export const prerender = false;

export const GET: APIRoute = async ({ request }) => toResponse(await listQuizzes(request, env));
export const POST: APIRoute = async ({ request }) => toResponse(await saveQuizzes(request, env));
