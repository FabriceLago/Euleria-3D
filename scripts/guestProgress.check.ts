// Progression sans compte (audit 4.4) : npx tsx scripts/guestProgress.check.ts
import assert from 'node:assert';
import { EMPTY_GUEST_PROGRESS, GUEST_IMPORT_MAX_XP, awardGuest, currentStreak, dayKey, guestImportXp, parseGuestProgress } from '../src/lib/guestProgress.ts';

// Jours d'affilée : aujourd'hui ou hier compte, un trou casse la série, le passage de mois/année aussi
assert.equal(currentStreak(['2026-11-27', '2026-11-28', '2026-11-29'], '2026-11-29'), 3);
assert.equal(currentStreak(['2026-11-27', '2026-11-28'], '2026-11-29'), 2, 'pas encore révisé aujourd’hui : série gardée');
assert.equal(currentStreak(['2026-11-26', '2026-11-28'], '2026-11-29'), 1, 'trou : série repartie');
assert.equal(currentStreak(['2026-11-20'], '2026-11-29'), 0);
assert.equal(currentStreak(['2026-12-31', '2027-01-01'], '2027-01-01'), 2, 'changement d’année');
assert.equal(currentStreak(['2027-02-28', '2027-03-01'], '2027-03-01'), 2, 'fin février');
assert.equal(dayKey(new Date(2026, 0, 5)), '2026-01-05');

// Gains et badges
let r = awardGuest({ ...EMPTY_GUEST_PROGRESS }, { xp: 50, correct: true }, '2026-11-27');
assert.equal(r.state.xp, 50);
assert.deepEqual(r.newBadges.map((b) => b.id), ['premier-pas']);
r = awardGuest(r.state, { xp: 60, correct: true }, '2026-11-28');
assert.deepEqual(r.newBadges.map((b) => b.id), ['cent-xp'], 'badge 100 XP une seule fois');
r = awardGuest(r.state, { xp: 0, correct: false }, '2026-11-29');
assert.equal(r.state.days.length, 2, 'une mauvaise réponse sans XP ne compte pas comme jour actif');
r = awardGuest(r.state, { xp: 20, mission: true }, '2026-11-29');
assert.deepEqual(r.newBadges.map((b) => b.id).sort(), ['premiere-mission', 'trois-jours']);
assert.equal(r.state.badges.length, 4);
r = awardGuest(r.state, { xp: -500 }, '2026-11-29');
assert.equal(r.state.xp, 130, 'XP négatifs ignorés');

// Relecture : données abîmées ou trafiquées → valeurs sûres
assert.deepEqual(parseGuestProgress(null), EMPTY_GUEST_PROGRESS);
assert.deepEqual(parseGuestProgress({ v: 2, xp: 10 }), EMPTY_GUEST_PROGRESS, 'version inconnue');
const p = parseGuestProgress({ v: 1, xp: -3, correct: 'x', missions: 2.7, days: ['2026-11-29', 'nope', 3], badges: ['cent-xp', 'inventé', '<script>'] });
assert.deepEqual(p, { v: 1, xp: 0, correct: 0, missions: 2, days: ['2026-11-29'], badges: ['cent-xp'] });

// Transfert vers le compte : plafonné, refusé si absurde
assert.equal(guestImportXp(130), 130);
assert.equal(guestImportXp(99999), GUEST_IMPORT_MAX_XP, 'plafond');
assert.equal(guestImportXp(12.9), 12);
for (const bad of [0, -5, NaN, Infinity, '500', null, undefined]) assert.equal(guestImportXp(bad), null, String(bad));
console.log('guestProgress OK');
