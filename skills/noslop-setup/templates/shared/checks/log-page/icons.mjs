import { Html } from './html.mjs';

const CIRCLE = '<circle cx="8" cy="8" r="7" fill="currentColor"/>';
const SIGN = 'fill="none" stroke="#0b0c0e" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"';
const RING = '<circle cx="8" cy="8" r="6.1" fill="none" stroke="currentColor" stroke-width="1.6"';
const SHAPES = {
  passed: `${CIRCLE}<path d="m5 8.2 2.1 2.1L11 6.2" ${SIGN}/>`,
  failed: `${CIRCLE}<path d="m5.7 5.7 4.6 4.6m0-4.6-4.6 4.6" ${SIGN}/>`,
  warned: `${CIRCLE}<path d="M8 4.6v4m0 2.6v.1" ${SIGN}/>`,
  running: `${RING} stroke-dasharray="24 15"/>`,
  waiting: `${RING}/>`,
  skipped: `${RING}/><path d="M5.4 8h5.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>`,
};
const SAME = { green: 'passed', red: 'failed' };

export function icon(state, label) {
  const name = SAME[state] ?? state;
  return new Html(
    `<svg class="icon ${name}" viewBox="0 0 16 16" width="16" height="16" ${label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"'}>${SHAPES[name] ?? SHAPES.waiting}</svg>`,
  );
}
