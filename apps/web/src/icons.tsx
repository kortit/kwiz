/** Small drawings. They repeat what the words next to them say, so screen readers skip them. */
import type { ComponentChildren } from 'preact';

const Line = ({ name, children }: { name: string; children: ComponentChildren }) => <svg class={`icon ${name}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{children}</svg>;
export const Tick = () => <Line name="tick"><path pathLength={1} d="M4 13l5.5 5.5L20 6.5" /></Line>;
export const Cross = () => <Line name="cross"><path pathLength={1} d="M5.5 5.5l13 13" /><path pathLength={1} d="M18.5 5.5l-13 13" /></Line>;
export const Nothing = () => <Line name="nothing"><path pathLength={1} d="M6 12h12" /></Line>;
export const Pen = () => <Line name="pen"><path stroke-width="2" d="M5 19l1-4L16 5l3 3L9 18z" /></Line>;

/** A jester's cap with three bells. */
export const Joker = () => <svg class="icon jester" viewBox="0 0 48 48" aria-hidden="true">
  <path fill="#8a6a30" d="M12 34C13 25 11 19 5 17c7-5 14-1 16 8l-2 9z" />
  <path fill="#8a6a30" d="M36 34c-1-9 1-15 7-17-7-5-14-1-16 8l2 9z" />
  <path fill="#f3e9d2" d="M15 34c0-12 3-20 9-25 6 5 9 13 9 25z" />
  <path fill="#e0b562" d="M10 33h28a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2z" />
  <g fill="#e0b562" stroke="#3a2a10" stroke-width="1"><circle cx="5" cy="18" r="3.4" /><circle cx="43" cy="18" r="3.4" /><circle cx="24" cy="8" r="3.4" /></g></svg>;

/** The bell a bistro rings for the last round. */
export const Bell = () => <svg class="icon" viewBox="0 0 48 48" aria-hidden="true">
  <circle cx="24" cy="40" r="4.5" fill="#8a6a30" /><path fill="#e0b562" stroke="#8a6a30" stroke-width="1.5" stroke-linejoin="round" d="M24 6c-8 0-12 6-12 14 0 9-3 12-6 16h36c-3-4-6-7-6-16 0-8-4-14-12-14z" />
  <circle cx="24" cy="6" r="3" fill="#8a6a30" /></svg>;

export const Google = () => <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true">
  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" /></svg>;

/** What players send each other while they wait. */
const Face = ({ children }: { children: ComponentChildren }) => <svg class="icon" viewBox="0 0 48 48" fill="none" stroke="#3a2a10" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <circle cx="24" cy="24" r="20" fill="#e0b562" stroke="#8a6a30" stroke-width="2" />{children}</svg>;
export const REACTION_ICONS = {
  sante: () => <svg class="icon" viewBox="0 0 48 48" aria-hidden="true"><path fill="none" stroke="#8a6a30" stroke-width="4" d="M33 20h5a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4h-5" />
    <path fill="#e0b562" stroke="#8a6a30" stroke-width="2" d="M9 15h25v25a4 4 0 0 1-4 4H13a4 4 0 0 1-4-4z" /><path stroke="#8a6a30" stroke-width="2.5" stroke-linecap="round" d="M16 25v11M21.5 25v11M27 25v11" />
    <path fill="#f3e9d2" stroke="#b7ae9b" stroke-width="2" d="M8 18a6 6 0 0 1 3-11 7 7 0 0 1 12-2 7 7 0 0 1 11 4 5.5 5.5 0 0 1 0 10c-3 1-4-1-6-1s-3 3-6 3-3-3-6-3-5 2-8 0z" /></svg>,
  rire: () => <Face><path d="M12 20q3.5-5 7 0M29 20q3.5-5 7 0" /><path fill="#3a2a10" d="M13 27h22c0 7-5 11-11 11s-11-4-11-11z" /></Face>,
  hmm: () => <Face><path d="M12 15l7-2M29 12q4-1 7 2M17 34q7-4 14-1" /><g fill="#3a2a10" stroke="none"><circle cx="18" cy="21" r="2.8" /><circle cx="33" cy="21" r="2.8" /></g></Face>,
  vite: () => <svg class="icon" viewBox="0 0 48 48" aria-hidden="true"><path fill="#f3e9d2" stroke="#8a6a30" stroke-width="2.5" d="M13 7h22c0 9-8 12-8 17s8 8 8 17H13c0-9 8-12 8-17s-8-8-8-17z" />
    <path fill="#e0b562" d="M17.5 14h13c-1.5 4-5 6-6.5 9-1.5-3-5-5-6.5-9zM16 39c1-4 5-6 8-6s7 2 8 6z" /><path stroke="#8a6a30" stroke-width="4.5" stroke-linecap="round" d="M11 6h26M11 42h26" /></svg>,
};
