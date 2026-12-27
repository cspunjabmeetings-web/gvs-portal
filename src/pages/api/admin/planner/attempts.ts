// spec: E43 GET/POST /api/admin/planner/attempts (F35-AC6: koshishein, reset)
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { toResponse } from '../../../../lib/api';
import { listAttempts, resetAttempts } from '../../../../lib/planner-quiz';

export const prerender = false;

export const GET: APIRoute = async ({ request }) => toResponse(await listAttempts(request, env));
export const POST: APIRoute = async ({ request }) => toResponse(await resetAttempts(request, env));
