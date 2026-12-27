// spec: E46 GET /api/admin/planner/export (F35-AC11)
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { exportResults } from '../../../../lib/planner-report';

export const prerender = false;

export const GET: APIRoute = async ({ request }) => exportResults(request, env);
