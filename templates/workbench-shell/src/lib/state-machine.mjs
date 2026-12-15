import { WbError } from '../http/errors.mjs';

export const ALLOWED_TRANSITIONS = Object.freeze({
  idea: new Set(['drafting']),
  drafting: new Set(['ready', 'idea']),
  ready: new Set(['awaiting_publish', 'drafting', 'published']),
  awaiting_publish: new Set(['scheduled', 'published', 'ready']),
  scheduled: new Set(['published', 'awaiting_publish']),
  published: new Set(['restricted', 'ready', 'awaiting_publish']),
  restricted: new Set(['published', 'ready', 'awaiting_publish']),
});

export function assertTransition(fromStatus, toStatus) {
  if (fromStatus === toStatus) return;
  const allowed = ALLOWED_TRANSITIONS[fromStatus];
  if (!allowed || !allowed.has(toStatus)) {
    throw new WbError(
      'INVALID_TRANSITION',
      409,
      `Transition ${fromStatus} -> ${toStatus} is not allowed`
    );
  }
}
