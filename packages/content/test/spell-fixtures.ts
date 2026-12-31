import type { RawContentFile } from '../src';
import baneSpell from '../../../content/spells/bane.json';
import alterSelfSpell from '../../../content/spells/alter-self.json';
import orbSpell from '../../../content/spells/chromatic-orb.json';
import breathSpell from '../../../content/spells/dragons-breath.json';
import fearSpell from '../../../content/spells/fear.json';
import divineSmite from './divine-smite.json';
import steedSpell from './find-steed.json';
import protectionEvil from '../../../content/spells/protection-from-evil-and-good.json';
import detectEvil from '../../../content/spells/detect-evil-and-good.json';
import zoneTruth from '../../../content/spells/zone-of-truth.json';
import alarmSpell from '../../../content/spells/alarm.json';
import entangleSpell from '../../../content/spells/entangle.json';
import markSpell from './hunters-mark.json';
import charmPersonSpell from '../../../content/spells/charm-person.json';
import chillTouchSpell from '../../../content/spells/chill-touch.json';
import prestidigitationSpell from '../../../content/spells/prestidigitation.json';
import suggestionSpell from '../../../content/spells/suggestion.json';
import stinkingCloudSpell from '../../../content/spells/stinking-cloud.json';
import aidSpell from '../../../content/spells/aid.json';
import blessSpell from '../../../content/spells/bless.json';
import burningHandsSpell from '../../../content/spells/burning-hands.json';
import commandSpell from '../../../content/spells/command.json';
import counterspellSpell from '../../../content/spells/counterspell.json';
import cureWoundsSpell from '../../../content/spells/cure-wounds.json';
import detectMagicSpell from '../../../content/spells/detect-magic.json';
import dispelMagicSpell from '../../../content/spells/dispel-magic.json';
import druidcraftSpell from '../../../content/spells/druidcraft.json';
import featherFallSpell from '../../../content/spells/feather-fall.json';
import fireBoltSpell from '../../../content/spells/fire-bolt.json';
import fireballSpell from '../../../content/spells/fireball.json';
import flamingSphereSpell from '../../../content/spells/flaming-sphere.json';
import flySpell from '../../../content/spells/fly.json';
import goodberrySpell from '../../../content/spells/goodberry.json';
import guidanceSpell from '../../../content/spells/guidance.json';
import guidingBoltSpell from '../../../content/spells/guiding-bolt.json';
import healingWordSpell from '../../../content/spells/healing-word.json';
import blindnessSpell from '../../../content/spells/blindness-deafness.json';
import sicknessSpell from '../../../content/spells/ray-of-sickness.json';
import holdPersonSpell from '../../../content/spells/hold-person.json';
import inflictWoundsSpell from '../../../content/spells/inflict-wounds.json';
import invisibilitySpell from '../../../content/spells/invisibility.json';
import lesserRestorationSpell from '../../../content/spells/lesser-restoration.json';
import lightSpell from '../../../content/spells/light.json';
import lightningBoltSpell from '../../../content/spells/lightning-bolt.json';
import mageArmorSpell from '../../../content/spells/mage-armor.json';
import mageHandSpell from '../../../content/spells/mage-hand.json';
import magicMissileSpell from '../../../content/spells/magic-missile.json';
import massHealingWordSpell from '../../../content/spells/mass-healing-word.json';
import mirrorImageSpell from '../../../content/spells/mirror-image.json';
import mistyStepSpell from '../../../content/spells/misty-step.json';
import phantasmalForceSpell from '../../../content/spells/phantasmal-force.json';
import produceFlameSpell from '../../../content/spells/produce-flame.json';
import rayOfFrostSpell from '../../../content/spells/ray-of-frost.json';
import revivifySpell from '../../../content/spells/revivify.json';
import sacredFlameSpell from '../../../content/spells/sacred-flame.json';
import sanctuarySpell from '../../../content/spells/sanctuary.json';
import scorchingRaySpell from '../../../content/spells/scorching-ray.json';
import shatterSpell from '../../../content/spells/shatter.json';
import shieldSpell from '../../../content/spells/shield.json';
import shieldOfFaithSpell from '../../../content/spells/shield-of-faith.json';
import sleepSpell from '../../../content/spells/sleep.json';
import spareTheDyingSpell from '../../../content/spells/spare-the-dying.json';
import spiritGuardiansSpell from '../../../content/spells/spirit-guardians.json';
import spiritualWeaponSpell from '../../../content/spells/spiritual-weapon.json';
import thaumaturgySpell from '../../../content/spells/thaumaturgy.json';
import thunderwaveSpell from '../../../content/spells/thunderwave.json';
import webSpell from '../../../content/spells/web.json';

/**
 * The SRD spells the tests use (C3g), as raw files: enough for the Cleric, Wizard and Magic Initiate
 * fixtures and their failure cases. The real catalog test (apps/server) loads every spell.
 */
export function spellFiles(): RawContentFile[] {
  return [
    baneSpell,
    alterSelfSpell,
    orbSpell,
    breathSpell,
    fearSpell,
    divineSmite,
    steedSpell,
    protectionEvil,
    detectEvil,
    zoneTruth,
    alarmSpell,
    entangleSpell,
    markSpell,
    charmPersonSpell,
    chillTouchSpell,
    prestidigitationSpell,
    suggestionSpell,
    stinkingCloudSpell,
    aidSpell,
    blessSpell,
    burningHandsSpell,
    commandSpell,
    counterspellSpell,
    cureWoundsSpell,
    detectMagicSpell,
    dispelMagicSpell,
    druidcraftSpell,
    featherFallSpell,
    fireBoltSpell,
    fireballSpell,
    flamingSphereSpell,
    flySpell,
    goodberrySpell,
    guidanceSpell,
    guidingBoltSpell,
    healingWordSpell,
    sicknessSpell,
    blindnessSpell,
    holdPersonSpell,
    inflictWoundsSpell,
    invisibilitySpell,
    lesserRestorationSpell,
    lightSpell,
    lightningBoltSpell,
    mageArmorSpell,
    mageHandSpell,
    magicMissileSpell,
    massHealingWordSpell,
    mirrorImageSpell,
    mistyStepSpell,
    phantasmalForceSpell,
    produceFlameSpell,
    rayOfFrostSpell,
    revivifySpell,
    sacredFlameSpell,
    sanctuarySpell,
    scorchingRaySpell,
    shatterSpell,
    shieldSpell,
    shieldOfFaithSpell,
    sleepSpell,
    spareTheDyingSpell,
    spiritGuardiansSpell,
    spiritualWeaponSpell,
    thaumaturgySpell,
    thunderwaveSpell,
    webSpell,
  ].map((data) => ({ path: `spells/${data.id}.json`, data }));
}
