// Pages trouvables (audit bloc 5) : npx tsx scripts/seoPages.check.ts
import assert from 'node:assert';
import { escapeHtml, renderAppHtml, renderSitemap, seoForPath, sitemapPaths } from '../src/lib/seoPages.ts';

// Types de pages
const ch = seoForPath('/cours/maths/6e/6e-fractions-partage')!;
assert.equal(ch.status, 200);
assert.equal(ch.title, 'Fractions et partage géométrique — Mathématiques 6ᵉ | Euleria 3D');
assert.ok(ch.index && ch.bodyHtml.includes('<h1') && ch.bodyHtml.includes('Fractions et partage géométrique'));
assert.ok(ch.bodyHtml.includes('href="/cours/maths/6e/'), 'liens vers les autres chapitres');
assert.equal(seoForPath('/cours/maths/6e/6e-fractions-partage/')!.canonicalPath, '/cours/maths/6e/6e-fractions-partage', 'barre finale : même canonique');
assert.equal(seoForPath('/cours/svt/terminale')!.title, 'SVT Terminale : 3 chapitres en 3D | Euleria 3D');
assert.equal(seoForPath('/cours/maths/6e/chapitre-inexistant')!.status, 404);
assert.equal(seoForPath('/quiz')!.index, true);
assert.equal(seoForPath('/bilan')!.index, false, 'page personnelle : noindex');
assert.equal(seoForPath('/entraide')!.index, false);
assert.equal(seoForPath('/'), null, 'accueil statique');
assert.equal(seoForPath('/nimporte-quoi'), null);

// Toutes les pages de l'appli déclarées : titres et descriptions uniques, descriptions courtes
const appPaths = sitemapPaths().filter((p) => p.startsWith('/cours/') || p === '/quiz' || p === '/atelier-3d');
const pages = appPaths.map((p) => seoForPath(p)!);
assert.equal(sitemapPaths().length, 1 + 2 + 42 + 126 + 3, 'accueil + 2 sections + 42 matière/classe + 126 chapitres + 3 pages légales');
assert.ok(pages.every((p) => p.status === 200), 'aucune adresse du sitemap en 404');
assert.equal(new Set(pages.map((p) => p.title)).size, pages.length, 'titres uniques');
assert.equal(new Set(pages.map((p) => p.description)).size, pages.length, 'descriptions uniques');
const long = pages.filter((p) => p.description.length > 160);
assert.equal(long.length, 0, `descriptions trop longues : ${long.map((p) => p.canonicalPath).join(', ')}`);

// Échappement et gabarit
assert.equal(escapeHtml(`<a href="x">'&`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;');
const tpl =
  '<head><title>Ancien</title><meta name="description" content="old" /><meta property="og:title" content="old" />' +
  '<meta property="og:description" content="old" /></head><body><div id="root"><!--shell-->coquille<!--/shell--></div></body>';
const html = renderAppHtml(tpl, { ...ch, title: 'Prix 5 $ & <b>' }, 'https://exemple.test');
assert.ok(html.includes('<title>Prix 5 $ &amp; &lt;b&gt;</title>'), '« $ » et balises sans effet');
assert.ok(html.includes('<link rel="canonical" href="https://exemple.test/cours/maths/6e/6e-fractions-partage" />'));
assert.ok(!html.includes('coquille') && html.includes('<h1'), 'coquille remplacée par le contenu');
assert.ok(!html.includes('noindex'));
assert.ok(renderAppHtml(tpl, seoForPath('/bilan')!, 'https://exemple.test').includes('<meta name="robots" content="noindex" />'));
const xml = renderSitemap('https://exemple.test');
assert.equal((xml.match(/<loc>/g) || []).length, 174);
assert.ok(xml.includes('<loc>https://exemple.test/cours/anglais/terminale</loc>'));
console.log(`seoPages OK — ${pages.length} pages de l'appli, titres et descriptions uniques`);

// Titre d'onglet traduit côté client (dictionnaire réel) ; sans traducteur, le serveur garde le français.
{
  const { makeTextTranslator } = await import('../src/i18n/core.ts');
  const { default: en } = await import('../src/i18n/locales/en.json', { with: { type: 'json' } });
  const tr = makeTextTranslator(en as Record<string, string>, 'en');
  const title = (p: string) => seoForPath(p, (s) => tr(s) ?? s)!.title;
  for (const p of ['/cours/maths/6e/6e-fractions-partage', '/cours/svt/terminale', '/quiz', '/cours/maths/6e/chapitre-inexistant'])
    assert.notEqual(title(p), seoForPath(p)!.title, `titre traduit en anglais : ${p}`);
  console.log('titres EN :', ['/cours/maths/6e/6e-fractions-partage', '/cours/svt/terminale', '/quiz', '/atelier-3d'].map(title).join(' / '));
}
