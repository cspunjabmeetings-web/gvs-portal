// spec: E42 POST /api/daily-quiz/finalize (F35-AC6..AC8, AC16, AC17)
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { toResponse } from '../../../lib/api';
import { finalizeQuiz } from '../../../lib/planner-quiz';

export const prerender = false;

export const POST: APIRoute = async ({ request }) => toResponse(await finalizeQuiz(request, env));
