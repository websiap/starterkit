import type { Handler } from 'hono';
import type { Env } from '@/server/types';
import { database } from '@/server/db';
import { body, reply } from '@/features/memokit/http';

export const GET: Handler<Env> = async (c) => reply(c, await database(c.env).memokitListSpaces(c.get('user').id));
export const POST: Handler<Env> = async (c) => reply(c, await database(c.env).memokitSaveSpace(c.get('user').id, await body(c)), 201);
