// Matières, classes et thème de chaque classe : petites listes des menus, sans le contenu des chapitres
// (curriculumData.ts les ré-exporte ; l'appli les importe d'ici pour ne pas charger les chapitres au démarrage).

export type SubjectKey =
  | 'mathematics'
  | 'physics_chemistry'
  | 'svt'
  | 'history_geography'
  | 'french_philosophy'
  | 'english_lv1';

export const SUBJECTS: Array<{
  id: SubjectKey;
  label: string;
  shortLabel: string;
  tagline: string;
}> = [
  {
    id: 'mathematics',
    label: 'Mathématiques',
    shortLabel: 'Mathématiques',
    tagline: 'Géométrie, calcul, fonctions et probabilités en 3D',
  },
  {
    id: 'physics_chemistry',
    label: 'Physique-Chimie',
    shortLabel: 'Physique-Chimie',
    tagline: 'Matière, molécules, circuits, optique, mécanique et nucléaire',
  },
  {
    id: 'svt',
    label: 'Sciences de la Vie et de la Terre (SVT)',
    shortLabel: 'SVT',
    tagline: 'Cellules, ADN, tectonique, écosystèmes, immunologie, neurosciences & climat',
  },
  {
    id: 'history_geography',
    label: 'Histoire-Géographie',
    shortLabel: 'Histoire-Géo',
    tagline: 'Antiquité, Moyen Âge, 1789, Guerres mondiales, métropolisation & géopolitique',
  },
  {
    id: 'french_philosophy',
    label: 'Français, Littérature & Philosophie',
    shortLabel: 'Français & Philo',
    tagline: 'Grammaire, versification, théâtre, mouvements littéraires, dissertation & philosophie',
  },
  {
    id: 'english_lv1',
    label: 'Anglais (LV1)',
    shortLabel: 'Anglais',
    tagline: 'Temps verbaux, syntaxe, modaux, culture UK/US, linking words & axes du Bac B2',
  },
];

export const GRADE_LEVELS: Array<{
  id: '6e' | '5e' | '4e' | '3e' | '2nde' | '1ere' | 'terminale';
  label: string;
  cycle: string;
  focus: string;
}> = [
  { id: '6e', label: '6ᵉ', cycle: 'Cycle 3 · Collège', focus: 'Fractions, symétrie axiale et volumes élémentaires' },
  { id: '5e', label: '5ᵉ', cycle: 'Cycle 4 · Collège', focus: 'Proportionnalité, angles, prismes et cylindres' },
  { id: '4e', label: '4ᵉ', cycle: 'Cycle 4 · Collège', focus: 'Pythagore, pyramides, cônes et calcul littéral' },
  { id: '3e', label: '3ᵉ', cycle: 'Cycle 4 · Brevet', focus: 'Thalès, trigonométrie et sections sphériques' },
  { id: '2nde', label: '2nde', cycle: 'Lycée · Général', focus: 'Vecteurs, fonctions du 2nd degré et statistiques' },
  { id: '1ere', label: '1ʳᵉ', cycle: 'Lycée · Spécialité', focus: 'Dérivation, produit scalaire et probabilités conditionnelles' },
  { id: 'terminale', label: 'Terminale', cycle: 'Lycée · Baccalauréat', focus: 'Intégration, géométrie 3D et algorithmes de prédiction' },
];

export const PHYSICS_GRADE_FOCUS: Record<
  '6e' | '5e' | '4e' | '3e' | '2nde' | '1ere' | 'terminale',
  string
> = {
  '6e': 'États de la matière, vitesse moyenne et circuits simples',
  '5e': 'Changements d’état, circuits en dérivation et propagation de la lumière',
  '4e': 'Atomes, molécules, loi d’Ohm et propagation du son',
  '3e': 'Structure atomique, ions, gravitation universelle et énergie cinétique',
  '2nde': 'Quantité de matière (mole), lois de Snell-Descartes et principe d’inertie',
  '1ere': 'Géométrie moléculaire VSEPR, ondes progressives et travail des forces',
  terminale: 'Acides-bases et pH, balistique de Newton et décroissance radioactive',
};

export const SVT_GRADE_FOCUS: Record<
  '6e' | '5e' | '4e' | '3e' | '2nde' | '1ere' | 'terminale',
  string
> = {
  '6e': 'Cellule unité du vivant, biodiversité, chaînes alimentaires et Terre dans le Système solaire',
  '5e': 'Respiration, circulation sanguine, photosynthèse végétale et météorologie/climats',
  '4e': 'Séismes, volcanisme, tectonique des plaques et transmission nerveuse synaptique',
  '3e': 'ADN, chromosomes, allèles, système immunitaire, vaccination et évolution des espèces',
  '2nde': 'Organisation cellulaire, métabolisme énergétique, mutations de l’ADN et érosion',
  '1ere': 'Mitose, réplication de l’ADN, expression génétique, enzymes et géodynamique interne',
  terminale: 'Méiose, brassages génétiques, réflexe myotatique, climats passés et cycle du carbone',
};

export const HG_GRADE_FOCUS: Record<
  '6e' | '5e' | '4e' | '3e' | '2nde' | '1ere' | 'terminale',
  string
> = {
  '6e': 'Premiers États & écriture, cités grecques & Rome antique, habiter les métropoles et espaces ruraux',
  '5e': 'Moyen Âge, Grandes Découvertes, Renaissance, croissance démographique et ressources mondiales',
  '4e': 'Lumières & Révolution française (1789), Révolution industrielle et mondialisation maritime',
  '3e': 'Guerres mondiales, régimes totalitaires, Guerre froide, France et Union européenne (Brevet)',
  '2nde': 'Ouverture atlantique, humanisme, État monarchique, transitions démographiques et risques',
  '1ere': 'Républiques françaises (1848–1914), métropolisation, espaces productifs et mobilités mondiales',
  terminale: 'Crises & totalitarismes, monde bipolaire puis multipolaire, mers, océans et mondialisation (Bac)',
};

export const FRENCH_GRADE_FOCUS: Record<
  '6e' | '5e' | '4e' | '3e' | '2nde' | '1ere' | 'terminale',
  string
> = {
  '6e': 'Classes grammaticales, contes merveilleux et conjugaison de l’indicatif',
  '5e': 'Héros de chevalerie, phrases complexes et comédie classique (Molière)',
  '4e': 'Poésie lyrique, versification, réalisme, fantastique et figures de style',
  '3e': 'Autobiographie, littérature engagée et argumentation (Brevet)',
  '2nde': 'Roman du XIXᵉ siècle, tragédie classique et commentaire littéraire',
  '1ere': 'Poésie moderne, théâtre, littérature d’idées et Bac de Français',
  terminale: 'Philosophie : conscience, liberté, raison, vérité, État et justice',
};

export const ENGLISH_GRADE_FOCUS: Record<
  '6e' | '5e' | '4e' | '3e' | '2nde' | '1ere' | 'terminale',
  string
> = {
  '6e': 'To be / have got, présent simple, routine quotidienne et WH-questions (A1)',
  '5e': 'Present Simple vs BE + V-ing, prétérit irrégulier et culture britannique (A1→A2)',
  '4e': 'Comparatifs, modaux (can, must, should) et découverte des États-Unis (A2)',
  '3e': 'Present Perfect (for/since), voix passive et futur (Brevet A2→B1)',
  '2nde': 'Conditionnels (If-clauses), discours indirect et enjeux écologiques (B1)',
  '1ere': 'Identités et échanges, linking words, Past Perfect et essai (B1→B2)',
  terminale: 'Innovations scientifiques, citoyenneté numérique et synthèse B2 (Bac)',
};
