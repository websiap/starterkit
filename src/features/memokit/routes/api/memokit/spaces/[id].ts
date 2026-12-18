import type { Handler } from 'hono';
import type { Env } from '@/server/types';
import { database } from '@/server/db';
import { body, reply } from '@/features/memokit/http';

export const PATCH: Handler<Env> = async (c) => reply(c, await database(c.env).memokitSaveSpace(c.get('user').id, await body(c), Number(c.req.param('id'))));
export const DELETE: Handler<Env> = async (c) => reply(c, await database(c.env).memokitDeleteSpace(c.get('user').id, Number(c.req.param('id'))));
