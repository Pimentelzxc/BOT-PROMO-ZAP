import { Router, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import type { Config } from './config.js';
import { safeUrl } from './domain.js';
import type { SupabaseClient } from '@supabase/supabase-js';
import { mercadoLivreSession } from './mercado-livre-session.js';
type AuthRequest = Request & { db: SupabaseClient; userId: string };
export function mercadoLivreRouter(config: Config, service = mercadoLivreSession(config)) {
  const router = Router();
  const route = (handler: (req: AuthRequest, res: Response) => Promise<unknown>) =>
    (req: Request, res: Response) => handler(req as AuthRequest, res);
  router.use(rateLimit({ windowMs: 60000, limit: 15, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: 'Aguarde um minuto antes de consultar o Mercado Livre novamente.' } }));
  router.get('/session', route(async (req, res) => res.json(await service.state(req.userId))));
  router.put('/session', route(async (req, res) => res.json(await service.save(req.userId, req.body))));
  router.delete('/session', route(async (req, res) => res.json(await service.remove(req.userId))));
  router.post('/affiliate-link', route(async (req, res) => {
    const { url } = z.object({ url: safeUrl }).strict().parse(req.body);
    res.json(await service.generate(req.userId, url));
  }));
  return router;
}
