// spec: E44 DELETE /api/admin/planner/plans/:id (F35-AC15)
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { toResponse } from '../../../../../lib/api';
import { deletePlan } from '../../../../../lib/planner-plans';

export const prerender = false;

export const DELETE: APIRoute = async ({ request, params }) => toResponse(await deletePlan(request, env, params.id));
