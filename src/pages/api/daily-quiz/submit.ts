// spec: E42 POST /api/daily-quiz/submit (F35-AC6..AC8, AC16, AC17)
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { toResponse } from '../../../lib/api';
import { submitQuiz } from '../../../lib/planner-quiz';

export const prerender = false;

export const POST: APIRoute = async ({ request }) => toResponse(await submitQuiz(request, env));
