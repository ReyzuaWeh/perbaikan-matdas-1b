import { defineMiddleware } from 'astro:middleware';
import { ensureEmailSchedulerStarted } from './lib/email';

ensureEmailSchedulerStarted();

export const onRequest = defineMiddleware((_, next) => {
  ensureEmailSchedulerStarted();
  return next();
});
