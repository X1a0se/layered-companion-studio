// Headpat (摸头) hitbox geometry and stroke-energy tracking.
// Works across all models using parts.json anchors and optional canvas ROIs.

export interface HeadpatZone {
  /** Ellipse center in model canvas coordinates. */
  cx: number;
  cy: number;
  /** Ellipse radii in model canvas coordinates. */
  rx: number;
  ry: number;
}

export interface HeadpatSpecLike {
  anchorPoints?: Record<string, [number, number] | null | undefined>;
  canvas?: {
    rois?: Record<string, [number, number, number, number] | undefined>;
  };
}

export interface HeadpatHit {
  inZone: boolean;
  /** Normalized horizontal offset inside the headpat zone [-1, 1]. */
  localX: number;
  /** Normalized vertical offset inside the headpat zone [-1, 1] (+1 = lower/press). */
  localY: number;
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/**
 * Computes the elliptical head-top petting zone in model canvas coordinates.
 * Covers the crown / hat / upper bangs above the eyes so petting never conflicts
 * with general face gazing or lower-body interactions.
 */
export function computeHeadpatZone(
  spec: HeadpatSpecLike | null | undefined,
  canvasWidth: number,
  canvasHeight: number,
): HeadpatZone {
  const W = Math.max(1, canvasWidth);
  const H = Math.max(1, canvasHeight);
  const anchors = spec?.anchorPoints ?? {};
  const rois = spec?.canvas?.rois;

  const head = anchors.head_center ?? [W / 2, H * 0.22];
  const hat = anchors.hat_center ?? null;
  const hairBack = anchors.hair_root_back ?? null;
  const bangs = anchors.bangs_root ?? null;
  const eyeL = anchors.eye_center_L ?? null;
  const eyeR = anchors.eye_center_R ?? null;

  const eyeY =
    eyeL && eyeR
      ? (eyeL[1] + eyeR[1]) / 2
      : eyeL
        ? eyeL[1]
        : eyeR
          ? eyeR[1]
          : head[1] + H * 0.01;

  const eyeSpan = eyeL && eyeR ? Math.abs(eyeR[0] - eyeL[0]) : W * 0.09;

  const hatRoi = rois?.hat;
  const headRoi = rois?.head;

  const cx = hat ? hat[0] : head[0];

  // Upper bound: slightly above the hat/crown so approaching from the top feels generous.
  let topY: number;
  if (hatRoi) {
    topY = hatRoi[1] - hatRoi[3] * 0.08;
  } else if (hairBack) {
    topY = hairBack[1] - H * 0.07;
  } else if (headRoi) {
    topY = headRoi[1];
  } else {
    topY = head[1] - H * 0.20;
  }

  // Lower bound: just above the eyebrows / eyes (bangs region).
  const bottomY = Math.max(
    topY + H * 0.08,
    Math.min(
      eyeY - H * 0.02,
      bangs ? bangs[1] + H * 0.13 : eyeY - H * 0.02,
    ),
  );

  const rx = hatRoi
    ? Math.max(hatRoi[2] * 0.48, eyeSpan * 1.45)
    : headRoi
      ? Math.max(headRoi[2] * 0.36, eyeSpan * 1.45)
      : Math.max(W * 0.16, eyeSpan * 1.8);

  const cy = (topY + bottomY) / 2;
  const ry = Math.max(H * 0.055, (bottomY - topY) / 2);

  return { cx, cy, rx, ry };
}

/** Tests whether a model-canvas point lies inside the elliptical headpat zone. */
export function hitTestHeadpatZone(zone: HeadpatZone, canvasX: number, canvasY: number): HeadpatHit {
  const dx = (canvasX - zone.cx) / Math.max(1, zone.rx);
  const dy = (canvasY - zone.cy) / Math.max(1, zone.ry);
  const distSq = dx * dx + dy * dy;
  return {
    inZone: distSq <= 1,
    localX: clamp(dx, -1, 1),
    localY: clamp(dy, -1, 1),
  };
}
