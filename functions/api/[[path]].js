// Mọi đường /api/... chuyển cho server/api.js
import { handle } from '../../server/api.js';
export const onRequest = ctx => handle(ctx.request, ctx.env);
