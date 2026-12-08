// Vérification minimale de la chaîne i18n : npx tsx scripts/i18n.check.ts
import assert from 'node:assert';
import { format, makeTextTranslator, requestLang, reverseDict, translateDeep } from '../src/i18n/core.ts';
import enDict from '../src/i18n/locales/en.json' with { type: 'json' };
import nlDict from '../src/i18n/locales/nl.json' with { type: 'json' };
import { evaluateExerciseAnswer } from '../src/services/predictionEngine.ts';

const en = { 'Le quartier des affaires': 'The business district', 'Une zone rurale': 'A rural area', 'Quel quartier ?': 'Which district?' };
const exercise = { slug: 'hg-metropole', prompt: 'Quel quartier ?', options: ['Le quartier des affaires', 'Une zone rurale'], correctAnswer: 'Le quartier des affaires', subject: 'history_geography' };

// 1. Affichage : contenu traduit, identifiants intacts
const shown = translateDeep(exercise, en);
assert.equal(shown.prompt, 'Which district?');
assert.deepEqual(shown.options, ['The business district', 'A rural area']);
assert.equal(shown.slug, 'hg-metropole');
assert.equal(shown.subject, 'history_geography');

// 2. Correction : l'élève clique l'option anglaise → reconvertie en FR → validée
const toFr = reverseDict(en);
assert.ok(evaluateExerciseAnswer('quiz', toFr['The business district'], exercise.correctAnswer));
assert.ok(!evaluateExerciseAnswer('quiz', toFr['A rural area'], exercise.correctAnswer));
// Réponses numériques : indépendantes de la langue
assert.ok(evaluateExerciseAnswer('practice', toFr['6000'] ?? '6000', '6000'));

// 3. Interface : variables et repli sur le français
assert.equal(format({ 'Bonjour {name}': 'Hello {name}' }, 'Bonjour {name}', { name: 'Ana' }), 'Hello Ana');
assert.equal(format({}, 'Texte non traduit'), 'Texte non traduit');
// 4. Interface affichée (traducteur DOM) : exact, gabarit `${x}`, variable elle-même traduite, inconnu ignoré
const tr = makeTextTranslator({
  Envoyer: 'Send',
  'Moyenne d’examen blanc {0}/20 en {1}': 'Mock exam average {0}/20 in {1}',
  Mathématiques: 'Mathematics',
});
assert.equal(tr('  Envoyer\n '), 'Send');
assert.equal(tr('Moyenne d’examen blanc 14.5/20 en Mathématiques'), 'Mock exam average 14.5/20 in Mathematics');
assert.equal(tr('Texte libre d’un élève'), null);
// Décimaux insérés dans un gabarit : point en anglais, virgule conservée en néerlandais
const days = { 'Relie l’Asie à l’Europe en {0} jours': 'Link Asia to Europe in {0} days' };
assert.equal(makeTextTranslator(days, 'en')('Relie l’Asie à l’Europe en 19,3 jours'), 'Link Asia to Europe in 19.3 days');
assert.equal(makeTextTranslator(days, 'nl')('Relie l’Asie à l’Europe en 19,3 jours'), 'Link Asia to Europe in 19,3 days');

// 5. Dictionnaires réels : chaque traduction garde les mêmes variables que la phrase source
for (const [lang, d] of Object.entries({ en: enDict, nl: nlDict }) as [string, Record<string, string>][])
  for (const [fr, t] of Object.entries(d)) {
    const v = (s: string) => (s.match(/\{\w+\}/g) || []).sort().join();
    assert.equal(v(t), v(fr), `${lang} : variables différentes pour « ${fr} »`);
  }
// Langue de la page côté serveur (préchargement du dictionnaire) : ?lang= > cookie > navigateur > français
assert.equal(requestLang('nl', 'euleria.lang=en', 'fr-FR'), 'nl');
assert.equal(requestLang(undefined, 'theme=dark; euleria.lang=en', 'nl-NL,nl;q=0.9'), 'en');
assert.equal(requestLang(undefined, '', 'de-DE,nl;q=0.8,en;q=0.5'), 'nl');
assert.equal(requestLang(undefined, 'xeuleria.lang=nl', 'de-DE'), 'fr');
assert.equal(requestLang(['nl'], '', ''), 'fr');
console.log('i18n OK');
