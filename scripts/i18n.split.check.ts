// Vérifie le découpage interface / cours des dictionnaires EN et NL, et affiche les tailles réelles.
import assert from 'node:assert/strict';
import path from 'node:path';
import zlib from 'node:zlib';
import { dictSplitInputs, splitDict } from './dictSplit.ts';

const root = path.resolve(import.meta.dirname, '..');
const kb = (o: object) => {
  const s = JSON.stringify(o);
  return `${(Buffer.byteLength(s) / 1024).toFixed(0)} Ko brut / ${(zlib.gzipSync(s, { level: 9 }).length / 1024).toFixed(0)} Ko gzip`;
};

// Cas minimal : seule une phrase de cours absente du code part dans « cours »
const mini = splitDict({
  dict: { Théorie: 'Theory', Titre: 'Title', Bouton: 'Button', '{0} points': '{0} points', Cité: 'Quoted' },
  courseTexts: ['Théorie', 'Titre', '{0} points', 'Cité'],
  keepTexts: ['Titre'],
  codeSources: ["t('Bouton'); t('Cité')"],
});
assert.deepEqual(Object.keys(mini.cours), ['Théorie']);

for (const lang of ['en', 'nl'] as const) {
  const input = dictSplitInputs(root, lang);
  const { ui, cours } = splitDict(input);
  const keys = Object.keys(input.dict);
  assert.equal(Object.keys(ui).length + Object.keys(cours).length, keys.length, `${lang} : clés perdues`);
  for (const k of keys) assert.ok((k in ui) !== (k in cours), `${lang} : « ${k} » dans les deux morceaux ou aucun`);
  for (const k of Object.keys(cours)) assert.ok(!input.codeSources.some((s) => s.includes(k)), `${lang} : « ${k} » est cité dans le code`);
  const uiGzip = zlib.gzipSync(JSON.stringify(ui), { level: 9 }).length;
  assert.ok(uiGzip < 110 * 1024, `${lang} : interface trop lourde (${uiGzip} o gzip)`);
  console.log(`${lang} complet ${kb(input.dict)} | interface ${Object.keys(ui).length} clés, ${kb(ui)} | cours ${Object.keys(cours).length} clés, ${kb(cours)}`);
}
console.log('i18n split OK');
