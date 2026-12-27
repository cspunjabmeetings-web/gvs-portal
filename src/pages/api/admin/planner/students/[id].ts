// spec: E41 DELETE /api/admin/planner/students/:id (F35-AC4)
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { toResponse } from '../../../../../lib/api';
import { deleteStudent } from '../../../../../lib/planner-admin';

export const prerender = false;

export const DELETE: APIRoute = async ({ request, params }) => toResponse(await deleteStudent(request, env, params.id));
