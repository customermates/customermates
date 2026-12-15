import type { Particle, TextColumn } from "./homepage-hero-particles-model";

import {
  assignTargets,
  createParticles,
  INTRO_DURATION_MS,
  INTRO_MAX_DELAY_MS,
  LOGO_CENTER,
  LOGO_PATHS,
  LOGO_VIEWBOX,
  NO_ACCENT,
  OFFSCREEN_POINTER,
  offsetTargets,
  PARTICLE_ACCENT_COUNT,
  placeForIntro,
  repelParticle,
  sampleAlphaPoints,
  sampleStep,
  scatterForIntro,
  seaCount,
  seaTargets,
  settleParticles,
  stepParticle,
  textDimFactor,
  textDimLevel,
  TILE_REPEL_MIN_OPACITY,
} from "./homepage-hero-particles-model";

export const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

const PALETTE_TOKENS = ["--mk-particle-teal", "--mk-particle-blue", "--mk-particle-amber", "--mk-particle-clay"];
const INK_TOKEN = "--mk-particle-ink";
const HERO_AREA_SELECTOR = "[data-homepage-hero], [data-marketing-hero], [data-page-hero]";
const TILE_SELECTOR = "[data-homepage-drift-tile]";
const TILES_SHOWN_QUERY = "(min-width: 80rem)";
const MARK_ALPHA = { ink: 0.3, accent: 0.66 };
const SEA_ALPHA = { ink: 0.2, accent: 0.48 };
const MARK_WIDTH_SCALE = 1.05;
const MARK_HEIGHT_SCALE = 1.36;
const MARK_CENTER_Y = 0.56;
const MARK_MIN_HEIGHT = 480;
// padding around the text column whose dots are dimmed, in CSS pixels (owner review 2026-12-15)
const TEXT_COLUMN_PADDING_X = 24;
const TEXT_COLUMN_PADDING_Y = 16;
const MAX_DEVICE_PIXEL_RATIO = 2;

type Palette = {
  colors: string[];
};

function readPalette(canvas: HTMLCanvasElement): Palette {
  const style = getComputedStyle(canvas);
  const ink = style.getPropertyValue(INK_TOKEN).trim() || style.color;

  return { colors: [ink, ...PALETTE_TOKENS.map((token) => style.getPropertyValue(token).trim() || ink)] };
}

function colorIndex(particle: Particle): number {
  return particle.accent === NO_ACCENT ? 0 : 1 + (particle.accent % PARTICLE_ACCENT_COUNT);
}

function baseAlpha(particle: Particle): number {
  const alphas = particle.sea ? SEA_ALPHA : MARK_ALPHA;
  return (particle.accent === NO_ACCENT ? alphas.ink : alphas.accent) * textDimFactor(particle.dim);
}

type Batch = { alpha: number; color: number; particles: Particle[] };

// one batch per colour, kind and text-dim step, so a frame sets fillStyle and globalAlpha only a few dozen times
function batchParticles(particles: readonly Particle[]): Batch[] {
  const batches = new Map<string, Batch>();
  for (const particle of particles) {
    const color = colorIndex(particle);
    const key = `${color}:${particle.sea ? 1 : 0}:${particle.dim}`;
    const batch = batches.get(key) ?? { alpha: baseAlpha(particle), color, particles: [] };
    batch.particles.push(particle);
    batches.set(key, batch);
  }
  return [...batches.values()].sort((a, b) => a.color - b.color);
}

function logoPoints(size: number, step: number, random: () => number) {
  const offscreen = document.createElement("canvas");
  offscreen.width = size;
  offscreen.height = size;
  const context = offscreen.getContext("2d", { willReadFrequently: true });
  if (!context) return [];

  context.scale(size / LOGO_VIEWBOX, size / LOGO_VIEWBOX);
  for (const path of LOGO_PATHS) context.fill(new Path2D(path));

  return sampleAlphaPoints(context.getImageData(0, 0, size, size).data, size, step, random);
}

function readTextColumn(area: HTMLElement, canvasRect: DOMRect): TextColumn | null {
  const rects = [
    area.querySelector(".homepage-hero-badge"),
    area.querySelector("h1"),
    area.querySelector(".mk-lede"),
    area.querySelector("[data-homepage-hero-actions]"),
    area.querySelector("[data-homepage-assurances]"),
  ]
    .filter((element): element is Element => element !== null)
    .map((element) => element.getBoundingClientRect())
    .filter((rect) => rect.width > 0 && rect.height > 0);
  if (rects.length === 0) return null;

  const left = Math.min(...rects.map((rect) => rect.left));
  const right = Math.max(...rects.map((rect) => rect.right));
  const top = Math.min(...rects.map((rect) => rect.top));
  const bottom = Math.max(...rects.map((rect) => rect.bottom));

  return {
    bottom: bottom + TEXT_COLUMN_PADDING_Y - canvasRect.top,
    left: left - TEXT_COLUMN_PADDING_X - canvasRect.left,
    right: right + TEXT_COLUMN_PADDING_X - canvasRect.left,
    top: top - TEXT_COLUMN_PADDING_Y - canvasRect.top,
  };
}

export function startHeroParticles(canvas: HTMLCanvasElement): () => void {
  const renderingContext = canvas.getContext("2d");
  if (!renderingContext) return () => undefined;
  const context: CanvasRenderingContext2D = renderingContext;

  const reducedMotion = window.matchMedia(REDUCED_MOTION_QUERY);
  const random = Math.random;
  const pointer = { ...OFFSCREEN_POINTER };
  const area = canvas.closest<HTMLElement>(HERO_AREA_SELECTOR) ?? canvas.parentElement ?? canvas;
  const drawsMark = canvas.dataset.particleMark !== "off";
  const tiles = Array.from(area.querySelectorAll<HTMLElement>(TILE_SELECTOR));
  // the tiles are display: none below 80rem (globals.css), so narrower screens skip the per-frame reads
  const tilesShown = window.matchMedia(TILES_SHOWN_QUERY);

  let palette = readPalette(canvas);
  let particles: Particle[] = [];
  let batches: Batch[] = [];
  let width = 0;
  let height = 0;
  let frame = 0;
  let running = false;
  let visible = false;
  let introStart: number | null = null;
  let introDone = false;

  function layout(): boolean {
    const rect = canvas.getBoundingClientRect();
    width = rect.width;
    height = rect.height;
    if (width === 0 || height === 0) return false;

    const ratio = Math.min(MAX_DEVICE_PIXEL_RATIO, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);

    const textColumn = readTextColumn(area, rect);
    const size = Math.round(Math.min(width * MARK_WIDTH_SCALE, height * MARK_HEIGHT_SCALE));
    const dx = width / 2 - size * LOGO_CENTER.x;
    const dy = height * MARK_CENTER_Y - size * LOGO_CENTER.y;
    const markTargets =
      drawsMark && height >= MARK_MIN_HEIGHT ? offsetTargets(logoPoints(size, sampleStep(size), random), dx, dy) : [];
    const waterTargets = seaTargets(width, height, seaCount(width, height), random);

    const mark = createParticles(markTargets.length, width, height, random);
    const sea = createParticles(waterTargets.length, width, height, random, true);
    assignTargets(mark, markTargets);
    assignTargets(sea, waterTargets);
    particles = [...sea, ...mark];
    for (const particle of particles) particle.dim = textDimLevel(textColumn, particle.tx, particle.ty);
    batches = batchParticles(particles);

    if (introDone || reducedMotion.matches) settleParticles(particles);
    else scatterForIntro(particles, random);

    return true;
  }

  function drawBatched() {
    for (const batch of batches) {
      context.fillStyle = palette.colors[batch.color];
      context.globalAlpha = batch.alpha;
      for (const particle of batch.particles) context.fillRect(particle.x, particle.y, particle.size, particle.size);
    }
    context.globalAlpha = 1;
  }

  function drawFading() {
    for (const particle of particles) {
      if (particle.alpha <= 0) continue;
      context.globalAlpha = baseAlpha(particle) * particle.alpha;
      context.fillStyle = palette.colors[colorIndex(particle)];
      context.fillRect(particle.x, particle.y, particle.size, particle.size);
    }
    context.globalAlpha = 1;
  }

  // centres of the visible drifting app tiles in canvas coordinates; hidden tiles (below 80rem) have no box
  function tileCentres(): { x: number; y: number }[] {
    if (tiles.length === 0 || !tilesShown.matches) return [];
    const box = canvas.getBoundingClientRect();
    const centres: { x: number; y: number }[] = [];
    for (const tile of tiles) {
      const rect = tile.getBoundingClientRect();
      if (rect.width === 0 || Number(getComputedStyle(tile).opacity) < TILE_REPEL_MIN_OPACITY) continue;
      centres.push({ x: rect.left + rect.width / 2 - box.left, y: rect.top + rect.height / 2 - box.top });
    }
    return centres;
  }

  function draw(time: number, animate: boolean) {
    context.clearRect(0, 0, width, height);

    if (animate && !introDone) {
      introStart ??= time;
      const elapsed = time - introStart;
      for (const particle of particles) placeForIntro(particle, elapsed);
      if (elapsed >= INTRO_DURATION_MS + INTRO_MAX_DELAY_MS) introDone = true;
      drawFading();
      return;
    }

    if (animate) {
      const centres = tileCentres();
      for (const particle of particles) {
        stepParticle(particle, pointer, time);
        for (const centre of centres) repelParticle(particle, centre.x, centre.y);
      }
    }
    drawBatched();
  }

  function loop(time: number) {
    draw(time, true);
    if (running) frame = window.requestAnimationFrame(loop);
  }

  function drawStill() {
    if (!layout()) return;
    settleParticles(particles);
    draw(0, false);
  }

  function update() {
    const shouldRun = visible && document.visibilityState === "visible" && !reducedMotion.matches;

    if (shouldRun && !running) {
      running = true;
      frame = window.requestAnimationFrame(loop);
    } else if (!shouldRun && running) {
      running = false;
      window.cancelAnimationFrame(frame);
    }
  }

  function refresh() {
    const rect = canvas.getBoundingClientRect();
    if (particles.length > 0 && rect.width === width && rect.height === height && !reducedMotion.matches) {
      update();
      return;
    }
    if (reducedMotion.matches) {
      introDone = true;
      drawStill();
    } else {
      if (introStart !== null) introDone = true;
      layout();
    }
    update();
  }

  function onPointerMove(event: PointerEvent) {
    if (reducedMotion.matches) return;
    const rect = canvas.getBoundingClientRect();
    pointer.x = event.clientX - rect.left;
    pointer.y = event.clientY - rect.top;
  }

  function onPointerLeave() {
    pointer.x = OFFSCREEN_POINTER.x;
    pointer.y = OFFSCREEN_POINTER.y;
  }

  function onThemeChange() {
    palette = readPalette(canvas);
    if (!running) drawStill();
  }

  const intersection = new IntersectionObserver(([entry]) => {
    visible = entry?.isIntersecting ?? false;
    update();
  });
  const resize = new ResizeObserver(() => refresh());
  const theme = new MutationObserver(onThemeChange);

  intersection.observe(canvas);
  resize.observe(canvas);
  theme.observe(document.documentElement, { attributeFilter: ["class", "data-theme", "style"], attributes: true });
  area.addEventListener("pointermove", onPointerMove);
  area.addEventListener("pointerleave", onPointerLeave);
  area.addEventListener("pointerup", onPointerLeave);
  document.addEventListener("visibilitychange", update);
  reducedMotion.addEventListener("change", refresh);
  refresh();

  return () => {
    running = false;
    window.cancelAnimationFrame(frame);
    intersection.disconnect();
    resize.disconnect();
    theme.disconnect();
    area.removeEventListener("pointermove", onPointerMove);
    area.removeEventListener("pointerleave", onPointerLeave);
    area.removeEventListener("pointerup", onPointerLeave);
    document.removeEventListener("visibilitychange", update);
    reducedMotion.removeEventListener("change", refresh);
  };
}
