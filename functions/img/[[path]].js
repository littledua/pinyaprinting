// Ảnh sản phẩm lưu trong kho R2: /img/p/<tên>
import { serveImage } from '../../server/api.js';
export const onRequest = ctx => serveImage(ctx.request, ctx.env);
