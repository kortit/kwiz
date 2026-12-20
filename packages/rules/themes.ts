/** The 364 raw tags grouped into themes players can choose from. */
export const THEMES: Record<string, { name: string; tags: string[] }> = {
  cinema: { name: 'Cinéma', tags: ['cinéma', 'cinema', 'comedie', 'noir et blanc', 'drame', 'action', 'aventure', 'film historique', 'thriller', 'western', 'comedie musicale', 'cape et epee', 'peplum', 'horreur', 'muet', 'comedie dramatique', 'romance', 'comedie romantique', 'gangsters', 'espion', 'nanar', 'brad pitt'] },
  musique: { name: 'Musique', tags: ['musique', 'rock', 'variete francaise', 'chanson francophone', 'rap', 'pop', 'musique electronique', 'heavy metal', 'technique musicale', 'world music', 'musique francophone', 'rnb', 'chanson', 'jazz', 'variete', 'opera', 'hard rock', 'blues', 'guitare', 'hip hop', 'pop rock', 'metal', 'reggae', 'folk', 'dance', 'soul', 'punk', 'electro', 'funk', 'rock alternatif', 'boys band', 'new wave', 'disco', 'synthpop', 'solfege', 'nu metal', 'grunge', 'country', 'rai', 'musique francaise', 'neo metal', 'proto punk', 'velvet underground', 'eurodance', 'hymnes'] },
  tele: { name: 'Télé et séries', tags: ['télévision', 'television', 'series tv', 'serie tv', 'sitcom', 'tv realite', 'real tv', 'jeux tv', 'jeu tv', 'soap opera', 'serie dramatique', 'publicite', 'tf1'] },
  dessins: { name: 'BD et dessins animés', tags: ['dessin animé', 'dessin anime', 'bande dessinée', 'bande dessinee', 'manga', 'comics', 'disney', 'film d animation', 'tintin', 'anime', 'jeunesse'] },
  sport: { name: 'Sport', tags: ['sport', 'jeux olympiques', 'football', 'sport d hiver', 'sport d hivers', 'athletisme', 'athlétisme', 'cyclisme', 'sport de combat', 'tennis', 'rugby', 'sport mecanique', 'sport collectif', 'basket', 'sport d adresse', 'sport de glisse', 'natation', 'sport nautique', 'monde equestre', 'handball', 'hockey', 'gymnastique', 'tennis de table', 'sport extreme', 'boxe', 'alpinisme', 'sport aquatique', 'base ball', 'volley-ball', 'judo'] },
  geo: { name: 'Géographie', tags: ['géographie', 'geographie', 'regions', 'capitales', 'iles', 'hydrographie', 'montagne', 'montagnes', 'mers et oceans', 'mer et ocean', 'drapeaux', 'gentiles', 'bretagne', 'provence', 'outre mer', 'deserts', 'oceanie', 'explorateur'] },
  histoire: { name: 'Histoire', tags: ['histoire', 'guerre', 'epoque moderne', 'antiquite', 'antiquité', 'rois et reines', 'moyen age', 'revolution', 'guerre froide', 'nazisme', 'napoléon', 'napoleon', 'prehistoire', 'archeologie', 'egypte', 'renaissance', 'precolombiens', 'bataille', 'militaire', 'armee', 'armée', 'armes', 'pirates', 'grandes premieres'] },
  lettres: { name: 'Littérature', tags: ['littérature', 'litterature', 'theatre', 'théâtre', 'poesie', 'philosophie', 'conte', 'roman historique', 'policier', 'polar', 'fantasy', 'harry potter', 'shakespeare', 'light novel', 'citations'] },
  sciences: { name: 'Sciences et techniques', tags: ['sciences', 'medecine', 'médecine', 'mathematiques', 'chimie', 'physique', 'astronomie', 'espace', 'informatique', 'inventions', 'geologie', 'biologie', 'anatomie', 'energie', 'electricite', 'électricité', 'technologie', 'meteo', 'optique', 'logiciel', 'industrie', 'transports', 'aviation', 'auto', 'moto', 'train', 'marine'] },
  nature: { name: 'Animaux et nature', tags: ['animaux', 'botanique', 'zoologie', 'ecologie', 'nature', 'insectes', 'oiseaux', 'fruit', 'fruits', 'agriculture'] },
  cuisine: { name: 'Cuisine et boissons', tags: ['cuisine', 'patisserie', 'alcool', 'oenologie'] },
  geek: { name: 'Jeux et culture geek', tags: ['jeux video', 'culture geek', 'internet', 'science fiction', 'jeux de societe', 'nintendo', 'jeux de role', 'xbox', 'playstation', 'apple', 'saga audio', 'paranormal', 'extra terrestre'] },
  monde: { name: 'Politique et société', tags: ['politique', 'chefs d etat', 'president', 'economie', 'droit', 'droits de l homme', 'droit de l homme', 'scandales', 'affaires criminelles', 'presse', 'education', 'sociologie', 'monnaie', 'marques', 'media', 'medias', 'médias', 'journalisme', 'radio', 'people'] },
  arts: { name: 'Arts', tags: ['arts', 'peinture', 'architecture', 'sculpture', 'photographie', 'musee', 'danse', 'art moderne', 'art contemporain', 'surrealisme', 'mode', 'classique'] },
  mots: { name: 'Mots et expressions', tags: ['langues', 'etymologie', 'étymologie', 'sigles', 'sigle', 'acronyme', 'expressions', 'proverbes', 'linguistique', 'langue française', 'surnoms', 'métiers', 'couleurs'] },
  mythes: { name: 'Mythes et religions', tags: ['mythologie', 'mythologie grecque', 'mythologie romaine', 'mythologie égyptienne', 'mythologie nordique', 'religion', 'christianisme', 'judaisme', 'catholicisme', 'legendes', 'legende', 'légende', 'fantastique'] },
  divers: { name: 'Culture générale', tags: ['culture générale', 'culture generale'] },
};

const byTag = new Map<string, string>();
for (const [id, t] of Object.entries(THEMES)) for (const tag of t.tags) byTag.set(tag, id);

export const themesOf = (tags: string[]): string[] => {
  const out = new Set<string>();
  for (const t of tags) {
    const id = byTag.get(t.trim().toLowerCase());
    if (id) out.add(id);
  }
  return out.size ? [...out] : ['divers'];
};
