import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { computeHeadpatZone, hitTestHeadpatZone, type HeadpatSpecLike } from '../src/engine/headpat';
import { MotionDriver } from '../src/engine/motion';

const FLANDRE_SPEC = 'models/flandre/spec/parts.json';
const hasFlandre = existsSync(FLANDRE_SPEC);

describe('headpat zone geometry (headpat.ts)', () => {
  it('computes a valid fallback zone when no ROIs or anchors are supplied', () => {
    const zone = computeHeadpatZone(null, 2000, 3000);
    expect(zone.rx).toBeGreaterThan(200);
    expect(zone.ry).toBeGreaterThan(100);
    expect(hitTestHeadpatZone(zone, zone.cx, zone.cy).inZone).toBe(true);
    expect(hitTestHeadpatZone(zone, zone.cx, 2500).inZone).toBe(false);
  });

  it.skipIf(!hasFlandre)('matches Flandre hat/crown above eyes and excludes face/torso', () => {
    const spec = JSON.parse(readFileSync(FLANDRE_SPEC, 'utf8')) as HeadpatSpecLike;
    const zone = computeHeadpatZone(spec, 2496, 1872);

    // Hat center & bangs root should be comfortably inside the petting zone.
    const hatCenter = spec.anchorPoints?.hat_center!;
    expect(hitTestHeadpatZone(zone, hatCenter[0], hatCenter[1]).inZone).toBe(true);

    // Eyes, mouth, and torso should be outside the petting zone.
    const eyeL = spec.anchorPoints?.eye_center_L!;
    const mouth = spec.anchorPoints?.mouth_center!;
    const waist = spec.anchorPoints?.waist_center!;
    expect(hitTestHeadpatZone(zone, eyeL[0], eyeL[1]).inZone).toBe(false);
    expect(hitTestHeadpatZone(zone, mouth[0], mouth[1]).inZone).toBe(false);
    expect(hitTestHeadpatZone(zone, waist[0], waist[1]).inZone).toBe(false);

    // Left / right normalized localX sign matches side of head.
    expect(hitTestHeadpatZone(zone, hatCenter[0] - 120, hatCenter[1]).localX).toBeLessThan(0);
    expect(hitTestHeadpatZone(zone, hatCenter[0] + 120, hatCenter[1]).localX).toBeGreaterThan(0);
  });
});

describe('MotionDriver headpat spring & physics feedback', () => {
  it('drives nuzzle tilt, gentle press, happy squint, blush, wing flap, and hair physics', () => {
    const d = new MotionDriver(42);
    d.toggles = { breath: false, head: false, blink: false, gaze: false, physics: true, pointer: true };

    // Simulate rubbing back and forth on the head for ~1.5s.
    let maxWingFlap = 0;
    let maxHairSwing = 0;
    for (let i = 0; i < 90; i++) {
      const rubX = Math.sin((i / 90) * Math.PI * 3);
      d.setHeadpat(0.9, rubX, 0.65);
      const out = d.step(1 / 60);
      maxWingFlap = Math.max(maxWingFlap, Math.abs(out.wingFlap));
      maxHairSwing = Math.max(maxHairSwing, Math.abs(out['hairBack#5'] ?? 0));
    }

    expect(d.headpatActive).toBe(true);
    expect(d.out.eyeLSmile).toBeGreaterThan(0.7);
    expect(d.out.eyeRSmile).toBeGreaterThan(0.7);
    expect(d.out.eyeLOpen).toBeLessThan(0.55);
    expect(d.out.blush).toBeGreaterThan(0.6);
    expect(d.out.angleY).toBeLessThan(-5);
    expect(d.out.bodyY).toBeLessThanOrEqual(0);
    expect(maxWingFlap).toBeGreaterThan(0.2);
    expect(maxHairSwing).toBeGreaterThan(0.02);

    // Clearing headpat relaxes all springs and bliss back to neutral.
    d.clearHeadpat();
    for (let i = 0; i < 240; i++) d.step(1 / 60);
    expect(d.headpatActive).toBe(false);
    expect(d.out.blush).toBeLessThan(1e-3);
    expect(d.out.eyeLSmile).toBeLessThan(1e-3);
    expect(Math.abs(d.out.angleZ)).toBeLessThan(1e-2);
    expect(Math.abs(d.out.bodyY)).toBeLessThan(1e-2);
  });

  it('supports single-tap headpat pulse and settles cleanly', () => {
    const d = new MotionDriver(99);
    d.toggles = { breath: false, head: false, blink: false, gaze: false, physics: false, pointer: true };

    d.triggerHeadpatPulse(0.6);
    let peakSmile = 0;
    let minAngleY = 0;
    for (let i = 0; i < 45; i++) {
      const out = d.step(1 / 60);
      peakSmile = Math.max(peakSmile, out.eyeLSmile);
      minAngleY = Math.min(minAngleY, out.angleY);
    }
    expect(peakSmile).toBeGreaterThan(0.35);
    expect(minAngleY).toBeLessThan(-3);

    for (let i = 0; i < 180; i++) d.step(1 / 60);
    expect(d.headpatActive).toBe(false);
    expect(d.out.eyeLSmile).toBeLessThan(1e-3);
  });

  it('resets headpat immediately when pointer toggle is disabled', () => {
    const d = new MotionDriver(7);
    d.toggles = { breath: false, head: false, blink: false, gaze: false, physics: false, pointer: true };
    d.setHeadpat(1, 0.8, 0.7);
    for (let i = 0; i < 30; i++) d.step(1 / 60);
    expect(d.out.blush).toBeGreaterThan(0.3);

    d.toggles.pointer = false;
    d.step(1 / 60);
    expect(d.out.blush).toBe(0);
    expect(d.out.angleZ).toBe(0);
    expect(d.out.eyeLSmile).toBe(0);
  });
});
