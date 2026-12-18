import type { Handler } from 'hono';
import type { Env } from '@/server/types';
import { database } from '@/server/db';
import { body, reply } from '@/features/memokit/http';

export const GET: Handler<Env> = async (c) => {
  const value = new URL(c.req.url).searchParams.get('id');
  const id = value === null ? undefined : Number(value);
  return reply(c, await database(c.env).memokitGetGraph(c.get('user').id, id));
};
export const POST: Handler<Env> = async (c) => reply(c, await database(c.env).memokitCreateEdge(c.get('user').id, await body(c)), 201);
