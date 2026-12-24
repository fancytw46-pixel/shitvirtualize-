/**
 * Custom animated Discord emojis bundled in assets/emojis/:
 *   - assets/emojis/sv_loading.webp (original ID: 1530485612354998293)
 *   - assets/emojis/sv_done.webp    (original ID: 1530485613856423988)
 *
 * Run `npm run upload-emojis` to upload these files to your own Discord
 * application so the bot always has permission to render them everywhere.
 */
export const EMOJIS = {
  loading: process.env.EMOJI_LOADING?.trim() || '<a:sv_loading:1530485612354998293>',
  done: process.env.EMOJI_DONE?.trim() || '<a:sv_done:1530485613856423988>',
  error: process.env.EMOJI_ERROR?.trim() || '❌',
  pending: process.env.EMOJI_STEP_PENDING?.trim() || '▫',
  complete: '✓',
};

export function renderStepLine(label, state) {
  if (state === 'active') return `${EMOJIS.loading} **${label}**`;
  if (state === 'done') return `${EMOJIS.done} ${label}`;
  if (state === 'error') return `${EMOJIS.error} ${label}`;
  return `${EMOJIS.pending} ${label}`;
}
