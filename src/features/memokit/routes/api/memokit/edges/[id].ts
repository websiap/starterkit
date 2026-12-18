import type { Handler } from 'hono';
import type { Env } from '@/server/types';
import { database } from '@/server/db';
import { reply } from '@/features/memokit/http';

export const DELETE: Handler<Env> = async (c) => reply(c, await database(c.env).memokitDeleteEdge(c.get('user').id, Number(c.req.param('id'))));
