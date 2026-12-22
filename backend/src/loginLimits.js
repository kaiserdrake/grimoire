import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { accountIpKey, loginDelay } from './sessionPolicy.js';

const loginLimits = {
  windowMs: 15 * 60 * 1000,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many login attempts. Please try again later.' },
};
export const limitIp = rateLimit({ ...loginLimits, limit: 30, keyGenerator: (req) => ipKeyGenerator(req.ip) });
export const limitAccountIp = rateLimit({
  ...loginLimits,
  limit: 10,
  keyGenerator: (req) => accountIpKey(req.loginUser.id, ipKeyGenerator(req.ip)),
});
export const slowAccount = rateLimit({
  ...loginLimits,
  limit: 10,
  standardHeaders: false,
  keyGenerator: (req) => String(req.loginUser.id),
  handler: (req, res, next) => {
    setTimeout(() => {
      if (!res.destroyed) next();
    }, loginDelay(req.rateLimit.used));
  },
});
