/** Small drawings. They repeat what the words next to them say, so screen readers skip them. */
import type { ComponentChildren } from 'preact';

const Line = ({ name, children }: { name: string; children: ComponentChildren }) => <svg class={`icon ${name}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{children}</svg>;
export const Tick = () => <Line name="tick"><path pathLength={1} d="M4 13l5.5 5.5L20 6.5" /></Line>;
export const Cross = () => <Line name="cross"><path pathLength={1} d="M5.5 5.5l13 13" /><path pathLength={1} d="M18.5 5.5l-13 13" /></Line>;
export const Nothing = () => <Line name="nothing"><path pathLength={1} d="M6 12h12" /></Line>;
export const Pen = () => <Line name="pen"><path stroke-width="2" d="M5 19l1-4L16 5l3 3L9 18z" /></Line>;
export const Sun = () => <Line name="sun"><g stroke-width="2"><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4" /></g></Line>;
export const Moon = () => <Line name="moon"><path stroke-width="2" d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z" /></Line>;

/** A jester's cap with three bells. */
export const Joker = () => <svg class="icon jester" viewBox="0 0 48 48" aria-hidden="true">
  <path fill="#8a1f38" d="M12 34C13 25 11 19 5 17c7-5 14-1 16 8l-2 9z" />
  <path fill="#1f5b4e" d="M36 34c-1-9 1-15 7-17-7-5-14-1-16 8l2 9z" />
  <path fill="#d0431f" d="M15 34c0-12 3-20 9-25 6 5 9 13 9 25z" />
  <path fill="#f4b63f" d="M10 33h28a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2z" />
  <g fill="#f4b63f" stroke="#7a4a08" stroke-width="1"><circle cx="5" cy="18" r="3.4" /><circle cx="43" cy="18" r="3.4" /><circle cx="24" cy="8" r="3.4" /></g></svg>;

/** The bell a bistro rings for the last round. */
export const Bell = () => <svg class="icon" viewBox="0 0 48 48" aria-hidden="true">
  <circle cx="24" cy="40" r="4.5" fill="#7a4a08" /><path fill="#f4b63f" stroke="#7a4a08" stroke-width="1.5" stroke-linejoin="round" d="M24 6c-8 0-12 6-12 14 0 9-3 12-6 16h36c-3-4-6-7-6-16 0-8-4-14-12-14z" />
  <circle cx="24" cy="6" r="3" fill="#7a4a08" /></svg>;

export const Google = () => <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true">
  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" /></svg>;
