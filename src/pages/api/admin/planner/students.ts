// spec: E41 GET/POST /api/admin/planner/students (F35-AC3, AC4)
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { toResponse } from '../../../../lib/api';
import { listStudents, saveStudents } from '../../../../lib/planner-admin';

export const prerender = false;

export const GET: APIRoute = async ({ request }) => toResponse(await listStudents(request, env));
export const POST: APIRoute = async ({ request }) => toResponse(await saveStudents(request, env));
