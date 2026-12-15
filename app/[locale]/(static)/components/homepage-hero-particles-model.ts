export type ParticleTarget = {
  x: number;
  y: number;
};

export type Particle = {
  accent: number;
  alpha: number;
  delay: number;
  dim: number;
  drift: number;
  ox: number;
  oy: number;
  phase: number;
  sea: boolean;
  size: number;
  speed: number;
  tx: number;
  ty: number;
  vx: number;
  vy: number;
  x: number;
  y: number;
};

// the text column (badge, claim, lede, actions, assurances) in canvas coordinates, already padded
export type ParticleClearing = {
  bottom: number;
  left: number;
  right: number;
  top: number;
};

export type ParticlePointer = {
  x: number;
  y: number;
};

export const PARTICLE_SAMPLE_DIVISOR = 220;
export const PARTICLE_MIN_STEP = 4;
export const PARTICLE_SIZE = 1.5;
export const PARTICLE_LARGE_SIZE = 2.3;
export const PARTICLE_LARGE_SHARE = 0.12;
export const PARTICLE_ACCENT_SHARE = 0.22;
export const PARTICLE_ACCENT_COUNT = 4;
export const PARTICLE_REPEL_RADIUS = 120;
export const PARTICLE_REPEL_FORCE = 3;
export const PARTICLE_SPRING = 0.018;
export const PARTICLE_DAMPING = 0.86;
export const PARTICLE_MARK_DRIFT = 1.1;
// the floating app tiles push the particles aside and leave a visible wake that closes in about a second
// (owner review 2026-12-15, same tuning on every site's hero)
export const TILE_REPEL_RADIUS = 150;
export const TILE_REPEL_FORCE = 1.2;
// a tile that is fading in or out does not push particles
export const TILE_REPEL_MIN_OPACITY = 0.2;
// a denser sea, so the sides read clearly and a drifting tile leaves a visible wake (owner review 2026-12-15)
export const SEA_AREA_PER_PARTICLE = 600;
export const SEA_MAX_PARTICLES = 3300;
export const SEA_ACCENT_SHARE = 0.4;
export const SEA_DRIFT_MIN = 10;
export const SEA_DRIFT_MAX = 28;
export const SEA_SPEED = 3.2;
// The field keeps its full shape through the centre; only the dots behind the text column are dimmed so the text reads
// easily (owner review 2026-12-15): TEXT_DIM of their alpha inside the padded column, rising to full over
// CLEARING_FALLOFF outside it. Dims are quantised into TEXT_DIM_LEVELS + 1 steps so the canvas draws in few batches.
export const CLEARING_FALLOFF = 72;
export const TEXT_DIM = 0.45;
export const TEXT_DIM_LEVELS = 4;
export const INTRO_DURATION_MS = 1600;
export const INTRO_MAX_DELAY_MS = 700;
export const INTRO_SCATTER_MIN = 80;
export const INTRO_SCATTER_MAX = 260;
export const NO_ACCENT = -1;
export const OFFSCREEN_POINTER: ParticlePointer = { x: -1e4, y: -1e4 };

export const LOGO_VIEWBOX = 256;
export const LOGO_PATHS = [
  "M201.697 178.505L175.67 168.424C169.43 166.007 162.039 168.153 156.544 171.971C149.591 176.802 137.646 182.809 118.247 186.566C81.5296 193.677 60.3846 153.139 60.3846 153.139C60.3846 153.139 64.84 196.282 114.909 210.505C164.978 224.727 201.697 178.505 201.697 178.505Z",
  "M161.754 53.5827C161.754 53.5827 98.2194 61.1686 91.5434 110.946C84.8675 160.724 134.937 178.502 134.937 178.502C134.937 178.502 115.366 188.683 95.3394 181.576C75.3116 174.468 64.8398 153.61 64.8398 153.61C64.8398 153.61 41.4738 114.502 74.8537 75.3907C108.233 36.2797 161.754 53.5827 161.754 53.5827Z",
  "M201.672 86.0414L181.054 96.11C172.525 100.275 159.267 88.6796 150.153 86.0293C147.272 85.1916 143.526 84.9392 138.683 85.555C110.719 89.1106 96.0384 103.819 96.0384 103.819C96.0384 103.819 100.233 77.3772 142.179 61.3915C184.124 45.4054 201.672 86.0414 201.672 86.0414Z",
] as const;

export const LOGO_CENTER = { x: 125 / LOGO_VIEWBOX, y: 131 / LOGO_VIEWBOX } as const;

export function sampleStep(size: number): number {
  return Math.max(PARTICLE_MIN_STEP, size / PARTICLE_SAMPLE_DIVISOR);
}

export function sampleAlphaPoints(
  data: Uint8ClampedArray,
  size: number,
  step: number,
  random?: () => number,
): ParticleTarget[] {
  const points: ParticleTarget[] = [];

  for (let row = 0; row < size; row += step) {
    for (let column = 0; column < size; column += step) {
      const x = random ? column + (random() - 0.5) * step : column;
      const y = random ? row + (random() - 0.5) * step : row;
      const pixelX = Math.min(size - 1, Math.max(0, Math.round(x)));
      const pixelY = Math.min(size - 1, Math.max(0, Math.round(y)));

      if (data[(pixelY * size + pixelX) * 4 + 3] > 128) points.push({ x, y });
    }
  }

  return points;
}

export function offsetTargets(points: readonly ParticleTarget[], dx: number, dy: number): ParticleTarget[] {
  return points.map((point) => ({ x: point.x + dx, y: point.y + dy }));
}

export function createParticles(
  count: number,
  width: number,
  height: number,
  random: () => number,
  sea = false,
): Particle[] {
  const accentShare = sea ? SEA_ACCENT_SHARE : PARTICLE_ACCENT_SHARE;
  return Array.from({ length: count }, (_, index) => {
    const x = random() * width;
    const y = random() * height;
    return {
      accent: random() < accentShare ? index % PARTICLE_ACCENT_COUNT : NO_ACCENT,
      alpha: 1,
      delay: 0,
      dim: TEXT_DIM_LEVELS,
      drift: sea ? SEA_DRIFT_MIN + random() * (SEA_DRIFT_MAX - SEA_DRIFT_MIN) : PARTICLE_MARK_DRIFT,
      ox: x,
      oy: y,
      phase: random() * Math.PI * 2,
      sea,
      size: random() < PARTICLE_LARGE_SHARE ? PARTICLE_LARGE_SIZE : PARTICLE_SIZE,
      speed: sea ? SEA_SPEED : 1,
      tx: 0,
      ty: 0,
      vx: 0,
      vy: 0,
      x,
      y,
    };
  });
}

export function assignTargets(particles: Particle[], targets: readonly ParticleTarget[]): void {
  if (targets.length === 0) return;

  particles.forEach((particle, index) => {
    const target = targets[index % targets.length];
    particle.tx = target.x;
    particle.ty = target.y;
  });
}

export function settleParticles(particles: Particle[]): void {
  for (const particle of particles) {
    particle.x = particle.tx;
    particle.y = particle.ty;
    particle.vx = 0;
    particle.vy = 0;
    particle.alpha = 1;
  }
}

// 0 inside the padded text column, rising linearly to 1 at CLEARING_FALLOFF outside it (larger overshoot of x or y)
export function clearingWeight(clearing: ParticleClearing | null, x: number, y: number): number {
  if (!clearing || clearing.right <= clearing.left || clearing.bottom <= clearing.top) return 1;
  const dx = Math.max(clearing.left - x, 0, x - clearing.right);
  const dy = Math.max(clearing.top - y, 0, y - clearing.bottom);
  return Math.min(1, Math.max(dx, dy) / CLEARING_FALLOFF);
}

// the alpha step of a dot resting at x, y: 0 is TEXT_DIM (behind the text), TEXT_DIM_LEVELS is full
export function textDimLevel(clearing: ParticleClearing | null, x: number, y: number): number {
  return Math.round(clearingWeight(clearing, x, y) * TEXT_DIM_LEVELS);
}

export function textDimFactor(level: number): number {
  return TEXT_DIM + ((1 - TEXT_DIM) * level) / TEXT_DIM_LEVELS;
}

export function seaCount(width: number, height: number): number {
  return Math.min(SEA_MAX_PARTICLES, Math.round((width * height) / SEA_AREA_PER_PARTICLE));
}

export function seaTargets(width: number, height: number, count: number, random: () => number): ParticleTarget[] {
  return Array.from({ length: count }, () => ({ x: random() * width, y: random() * height }));
}

export function scatterForIntro(particles: Particle[], random: () => number): void {
  for (const particle of particles) {
    const angle = random() * Math.PI * 2;
    const radius = INTRO_SCATTER_MIN + random() * (INTRO_SCATTER_MAX - INTRO_SCATTER_MIN);
    particle.ox = particle.tx + Math.cos(angle) * radius;
    particle.oy = particle.ty + Math.sin(angle) * radius;
    particle.delay = random() * INTRO_MAX_DELAY_MS;
    particle.x = particle.ox;
    particle.y = particle.oy;
    particle.vx = 0;
    particle.vy = 0;
    particle.alpha = 0;
  }
}

export function introProgress(elapsed: number, delay: number): number {
  const linear = Math.min(1, Math.max(0, (elapsed - delay) / INTRO_DURATION_MS));
  return 1 - (1 - linear) ** 3;
}

export function placeForIntro(particle: Particle, elapsed: number): void {
  const progress = introProgress(elapsed, particle.delay);
  particle.x = particle.ox + (particle.tx - particle.ox) * progress;
  particle.y = particle.oy + (particle.ty - particle.oy) * progress;
  particle.alpha = progress;
}

export function repelParticle(particle: Particle, x: number, y: number): void {
  const dx = particle.x - x;
  const dy = particle.y - y;
  const distanceSquared = dx * dx + dy * dy;
  if (distanceSquared >= TILE_REPEL_RADIUS * TILE_REPEL_RADIUS) return;

  const distance = Math.sqrt(distanceSquared) + 0.001;
  const force = (1 - distance / TILE_REPEL_RADIUS) * TILE_REPEL_FORCE;
  particle.vx += (dx / distance) * force;
  particle.vy += (dy / distance) * force;
}

export function stepParticle(particle: Particle, pointer: ParticlePointer, time: number): void {
  const dx = particle.x - pointer.x;
  const dy = particle.y - pointer.y;
  const distanceSquared = dx * dx + dy * dy;

  if (distanceSquared < PARTICLE_REPEL_RADIUS * PARTICLE_REPEL_RADIUS) {
    const distance = Math.sqrt(distanceSquared) + 0.001;
    const force = (1 - distance / PARTICLE_REPEL_RADIUS) * PARTICLE_REPEL_FORCE;
    particle.vx += (dx / distance) * force;
    particle.vy += (dy / distance) * force;
  }

  const wave = time / particle.speed;
  particle.vx += (particle.tx + Math.sin(wave / 900 + particle.phase) * particle.drift - particle.x) * PARTICLE_SPRING;
  particle.vy += (particle.ty + Math.cos(wave / 1100 + particle.phase) * particle.drift - particle.y) * PARTICLE_SPRING;
  particle.vx *= PARTICLE_DAMPING;
  particle.vy *= PARTICLE_DAMPING;
  particle.x += particle.vx;
  particle.y += particle.vy;
}
