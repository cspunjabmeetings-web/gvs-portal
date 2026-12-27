// spec: E42 POST /api/daily-quiz/start (F35-AC5..AC8)
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { toResponse } from '../../../lib/api';
import { startQuiz } from '../../../lib/planner-quiz';

export const prerender = false;

export const POST: APIRoute = async ({ request }) => toResponse(await startQuiz(request, env));
