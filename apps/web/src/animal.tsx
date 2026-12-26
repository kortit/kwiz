/** A player's animal: pictures of the coat, the pattern and each accessory, stacked. Drawn by art/ferme. */
import { COATS, EXTRAS, read, spare, type Look } from '../../../packages/rules/look.ts';

/** Each kind has one sheet of 4 × 4 pictures: six coats, spots and belt in two colours, five accessories, mud. */
const MUD = 15;
const cell = (i: number) => `${(i % 4) * 100 / 3}% ${Math.floor(i / 4) * 100 / 3}%`;
/** Painted in this order: the hat goes over everything else. */
const ORDER = ['bottes', 'lunettes', 'foulard', 'cloche', 'chapeau'] as const;

export function Animal({ look, muddy = false, big = false }: { look: string | Look; muddy?: boolean; big?: boolean }) {
  const l = typeof look === 'string' ? read(look) ?? read(spare(0))! : look, light = l.coat === 'creme' || l.coat === 'miel';
  const sheet = `url(/img/animals/${l.kind}.webp)`, img = big ? `url(/img/animals/${l.kind}-big.webp),${sheet}` : sheet;
  const layer = (i: number, cls = '') => <i key={i} class={cls} style={{ backgroundImage: img, backgroundPosition: cell(i) }} />;
  return <span class={`animal ${muddy ? 'muddy' : ''}`} aria-hidden="true"><b class="puddle" /><span>
    {layer(COATS.indexOf(l.coat))}
    {l.pattern !== 'uni' && layer((l.pattern === 'taches' ? 6 : 8) + (light ? 0 : 1))}
    {layer(MUD, 'mud')}
    {ORDER.filter(x => l.extras.includes(x)).map(x => layer(10 + EXTRAS.indexOf(x)))}</span></span>;
}
