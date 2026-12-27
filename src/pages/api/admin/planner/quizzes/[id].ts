// spec: E40 DELETE /api/admin/planner/quizzes/:id (F35-AC2)
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { toResponse } from '../../../../../lib/api';
import { deleteQuiz } from '../../../../../lib/planner-admin';

export const prerender = false;

export const DELETE: APIRoute = async ({ request, params }) => toResponse(await deleteQuiz(request, env, params.id));
