// Pages trouvables (audit bloc 5) : titre, description, adresse canonique et contenu lisible SANS JavaScript
// pour chaque adresse de l'appli. Utilisé par le serveur (HTML envoyé aux robots et aux visiteurs) et par
// l'appli (titre de l'onglet). Module pur, testé par scripts/seoPages.check.ts.
import { ALL_SEED_CHAPTERS, GRADE_LEVELS, SUBJECTS } from '../db/curriculumData.ts';
import { SUBJECT_SLUGS, parsePath, toPath } from './routes.ts';
import type { GradeLevel, SubjectId } from '../types/learning.ts';

export interface SeoPage {
  status: 200 | 404;
  title: string;
  description: string;
  canonicalPath: string;
  index: boolean; // false : page personnelle ou sans contenu propre (noindex)
  bodyHtml: string; // contenu de #root avant que React ne prenne le relais
}

const SITE = 'Euleria 3D';
const GRADE_ORDER: GradeLevel[] = ['6e', '5e', '4e', '3e', '2nde', '1ere', 'terminale'];

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

const subjectOf = (c: { subject?: SubjectId }) => c.subject ?? 'mathematics';
const subjectLabel = (id: SubjectId) => SUBJECTS.find((s) => s.id === id)?.shortLabel ?? id;
const subjectTagline = (id: SubjectId) => SUBJECTS.find((s) => s.id === id)?.tagline ?? '';
const gradeLabel = (g: GradeLevel) => GRADE_LEVELS.find((x) => x.id === g)?.label ?? g;
const chaptersOf = (subject: SubjectId, grade: GradeLevel) =>
  ALL_SEED_CHAPTERS.filter((c) => subjectOf(c as { subject?: SubjectId }) === subject && c.gradeLevel === grade).sort(
    (a, b) => a.orderIndex - b.orderIndex
  );

/** Coupe proprement une description pour les résultats de recherche (~155 caractères). */
function clip(s: string, max = 158): string {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length <= max ? t : `${t.slice(0, t.lastIndexOf(' ', max - 1))}…`;
}

function shell(inner: string): string {
  // Même habillage que la coquille d'index.html : le visiteur ne voit pas de saut quand React prend le relais
  return (
    '<div style="min-height:100vh;background:#f8fafc;font-family:system-ui,-apple-system,sans-serif;color:#0f172a">' +
    '<div style="height:64px;display:flex;align-items:center;padding:0 16px;background:#fff;border-bottom:1px solid #e2e8f0;font-weight:700;font-size:18px"><a href="/" style="color:inherit;text-decoration:none">Euleria 3D</a></div>' +
    `<main style="max-width:1280px;margin:0 auto;padding:40px 16px;line-height:1.55">${inner}</main></div>`
  );
}

const muted = (s: string) => `<p style="margin:0 0 8px;color:#475569;font-size:15px">${s}</p>`;
const loading = '<p style="margin:24px 0 0;color:#475569;font-size:15px">Chargement du modèle 3D et des exercices…</p>';
const link = (href: string, text: string) => `<a href="${escapeHtml(href)}" style="color:#4338ca">${escapeHtml(text)}</a>`;

const SECTIONS: Record<string, { title: string; description: string; index: boolean; h1: string }> = {
  quiz: {
    title: `Quiz et examens blancs, de la 6ᵉ à la Terminale | ${SITE}`,
    description: 'Quiz sur mesure, examens blancs notés sur 20 et préparation au Grand Oral, dans 6 matières. Correction immédiate, gratuit et sans publicité.',
    index: true,
    h1: 'Quiz et examens blancs',
  },
  studio3d: {
    title: `Atelier 3D : manipuler les modèles scientifiques | ${SITE}`,
    description: 'Tous les modèles 3D d’Euleria en accès libre : géométrie, molécules, ADN, cartes historiques… À régler, tourner et démonter soi-même.',
    index: true,
    h1: 'Atelier 3D',
  },
  leaderboard: {
    title: `Bilan, badges et classement | ${SITE}`,
    description: 'Plan de révision, carnet d’erreurs, badges et classement des élèves volontaires sous pseudonyme.',
    index: false,
    h1: 'Bilan et classement',
  },
  collaboration: {
    title: `Entraide entre élèves | ${SITE}`,
    description: 'Salons d’entraide modérés et duels entre élèves, sous pseudonyme.',
    index: false,
    h1: 'Entraide entre élèves',
  },
};

/** Page correspondant à une adresse de l'appli ; null si l'adresse n'en est pas une (la page d'accueil est statique). */
/** `t` traduit le titre (onglet du navigateur côté client) ; le serveur garde le français. */
export function seoForPath(pathname: string, t: (s: string) => string = (s) => s): SeoPage | null {
  const route = parsePath(pathname);
  if (!route || pathname === '/') return null;

  if (route.section !== 'curriculum') {
    const s = SECTIONS[route.section];
    return {
      status: 200,
      title: t(s.title),
      description: s.description,
      canonicalPath: toPath({ section: route.section }),
      index: s.index,
      bodyHtml: shell(`<h1 style="margin:0;font-size:28px">${escapeHtml(s.h1)}</h1>${muted(escapeHtml(s.description))}${loading}`),
    };
  }

  const subject = route.subject ?? 'mathematics';
  const grade = route.grade ?? '6e';
  const list = chaptersOf(subject, grade);
  const crumbs = `${escapeHtml(subjectLabel(subject))} · ${escapeHtml(gradeLabel(grade))}`;
  const others = (exceptSlug?: string) =>
    `<ul>${list
      .filter((c) => c.slug !== exceptSlug)
      .map((c) => `<li>${link(toPath({ section: 'curriculum', subject, grade, chapterSlug: c.slug }), c.title)} — ${escapeHtml(c.subtitle)}</li>`)
      .join('')}</ul>`;

  if (route.chapterSlug) {
    const ch = list.find((c) => c.slug === route.chapterSlug);
    if (!ch) return { status: 404, title: t(`Page introuvable | ${SITE}`), description: '', canonicalPath: pathname, index: false, bodyHtml: '' };
    return {
      status: 200,
      title: `${t(ch.title)} — ${t(subjectLabel(subject))} ${t(gradeLabel(grade))} | ${SITE}`,
      description: clip(`${ch.summary} Modèle 3D interactif et exercices corrigés, gratuit.`),
      canonicalPath: toPath({ section: 'curriculum', subject, grade, chapterSlug: ch.slug }),
      index: true,
      bodyHtml: shell(
        muted(crumbs) +
          `<h1 style="margin:0;font-size:28px">${escapeHtml(ch.title)}</h1>` +
          `<p style="font-size:18px;color:#334155">${escapeHtml(ch.subtitle)}</p>` +
          `<p>${escapeHtml(ch.summary)}</p><p>${escapeHtml(ch.theoryContent)}</p>` +
          (ch.formulaDisplay ? `<p><strong>À retenir :</strong> ${escapeHtml(ch.formulaDisplay)}</p>` : '') +
          `<p>${ch.exercises.length} exercices corrigés · environ ${ch.estimatedMinutes} min · ${ch.xpReward} XP</p>` +
          (list.length > 1 ? `<h2 style="font-size:20px">Les autres chapitres de ${crumbs}</h2>${others(ch.slug)}` : '') +
          loading
      ),
    };
  }

  const titles = list.map((c) => c.title).join(', ');
  return {
    status: 200,
    title: t(`${subjectLabel(subject)} ${gradeLabel(grade)} : ${list.length} chapitres en 3D | ${SITE}`),
    description: clip(`${subjectLabel(subject)} en ${gradeLabel(grade)} : ${titles}. Modèles 3D interactifs et exercices corrigés, gratuit.`),
    canonicalPath: toPath({ section: 'curriculum', subject, grade }),
    index: true,
    bodyHtml: shell(
      muted(crumbs) +
        `<h1 style="margin:0;font-size:28px">${escapeHtml(subjectLabel(subject))} en ${escapeHtml(gradeLabel(grade))}</h1>` +
        `<p style="font-size:18px;color:#334155">${escapeHtml(subjectTagline(subject))}</p>` +
        others() +
        loading
    ),
  };
}

/** Insère titre, description, canonique et contenu dans le gabarit index.html (valeurs échappées). */
export function renderAppHtml(template: string, page: SeoPage, origin: string): string {
  const url = `${origin}${page.canonicalPath}`;
  const head =
    `<link rel="canonical" href="${escapeHtml(url)}" />` +
    `<meta property="og:url" content="${escapeHtml(url)}" />` +
    (page.index ? '' : '<meta name="robots" content="noindex" />');
  return template
    .replace(/<title>[\s\S]*?<\/title>/, () => `<title>${escapeHtml(page.title)}</title>`)
    .replace(/(<meta name="description" content=")[^"]*(")/, (_m, a, b) => `${a}${escapeHtml(page.description)}${b}`)
    .replace(/(<meta property="og:title" content=")[^"]*(")/, (_m, a, b) => `${a}${escapeHtml(page.title)}${b}`)
    .replace(/(<meta property="og:description" content=")[^"]*(")/, (_m, a, b) => `${a}${escapeHtml(page.description)}${b}`)
    .replace('</head>', () => `    ${head}\n  </head>`)
    .replace(/<!--shell-->[\s\S]*?<!--\/shell-->/, () => page.bodyHtml);
}

/** Adresses à déclarer dans sitemap.xml : accueil, 42 pages matière/classe, 126 chapitres, sections ouvertes, pages légales. */
export function sitemapPaths(): string[] {
  const paths = ['/', toPath({ section: 'quiz' }), toPath({ section: 'studio3d' })];
  for (const subject of Object.keys(SUBJECT_SLUGS) as SubjectId[]) {
    for (const grade of GRADE_ORDER) {
      paths.push(toPath({ section: 'curriculum', subject, grade }));
      for (const c of chaptersOf(subject, grade)) paths.push(toPath({ section: 'curriculum', subject, grade, chapterSlug: c.slug }));
    }
  }
  return [...paths, '/mentions-legales.html', '/confidentialite.html', '/cookies.html'];
}

export function renderSitemap(origin: string): string {
  const urls = sitemapPaths()
    .map((p) => `  <url><loc>${escapeHtml(origin + p)}</loc></url>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}
