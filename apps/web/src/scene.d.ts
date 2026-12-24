export type Mood = '' | 'happy' | 'sad' | 'write';
export function layout(): void;
export function play(on: boolean): void;
export function feel(seat: number, mood: Mood): void;
export function spot(seat: number): DOMRect;
export function write(seat: number, who: string, text: string, cls?: string): void;
export function light(day: boolean): void;
export const wide: MediaQueryList;
