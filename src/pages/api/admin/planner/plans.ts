// spec: E44 GET/POST /api/admin/planner/plans (F35-AC12..AC15)
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { toResponse } from '../../../../lib/api';
import { listPlans, savePlan } from '../../../../lib/planner-plans';

export const prerender = false;

export const GET: APIRoute = async ({ request }) => toResponse(await listPlans(request, env));
export const POST: APIRoute = async ({ request }) => toResponse(await savePlan(request, env));
