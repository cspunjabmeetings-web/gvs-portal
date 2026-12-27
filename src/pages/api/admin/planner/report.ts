// spec: E45 GET /api/admin/planner/report (F35-AC10)
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { toResponse } from '../../../../lib/api';
import { plannerReport } from '../../../../lib/planner-report';

export const prerender = false;

export const GET: APIRoute = async ({ request }) => toResponse(await plannerReport(request, env));
