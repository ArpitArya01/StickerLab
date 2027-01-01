"use client";

import { useEffect, useRef } from "react";

const COLS = 25;
const ROWS = 25;
const TOTAL = COLS * ROWS;
const CELL = 5;
const GAP = 0.4;
const SIZE = COLS * (CELL + GAP) + GAP;

const COLORS = {
  empty: "#171c26",
  wall: "#414754",
  explored: "#8993a3",
  route: "#e5e7eb",
  current: "#3985ff",
  start: "#a78bfa",
  end: "#4ade80",
};

const xy = (i: number) => [i % COLS, Math.floor(i / COLS)] as const;

function heuristic(a: number, b: number) {
  const [ax, ay] = xy(a);
  const [bx, by] = xy(b);
  return Math.abs(ax - bx) + Math.abs(ay - by);
}

function neighbors(i: number) {
  const [x, y] = xy(i);
  const out: number[] = [];
  if (x > 0) out.push(i - 1);
  if (x < COLS - 1) out.push(i + 1);
  if (y > 0) out.push(i - COLS);
  if (y < ROWS - 1) out.push(i + COLS);
  return out;
}

function randomPositions() {
  const start = Math.floor(Math.random() * TOTAL);
  let end: number;
  do {
    end = Math.floor(Math.random() * TOTAL);
  } while (end === start || heuristic(start, end) < 8);
  return { start, end };
}

function createWalls(start: number, end: number) {
  const walls = new Set<number>();
  for (let i = 0; i < TOTAL; i++) {
    if (i !== start && i !== end && Math.random() < 0.25) walls.add(i);
  }
  return walls;
}

function findPath(walls: Set<number>, start: number, end: number) {
  const open = [start];
  const cameFrom = new Map<number, number>();
  const g = new Array<number>(TOTAL).fill(Infinity);
  const f = new Array<number>(TOTAL).fill(Infinity);
  const explored: number[] = [];
  const visited = new Set<number>();
  g[start] = 0;
  f[start] = heuristic(start, end);

  while (open.length > 0) {
    open.sort((a, b) => f[a] - f[b]);
    const current = open.shift() as number;
    if (visited.has(current)) continue;
    visited.add(current);

    if (current === end) {
      const path: number[] = [];
      let node: number | undefined = end;
      while (node !== undefined) {
        path.unshift(node);
        node = cameFrom.get(node);
      }
      return { explored, path };
    }

    explored.push(current);
    for (const next of neighbors(current)) {
      if (walls.has(next) || visited.has(next)) continue;
      const tentative = g[current] + 1;
      if (tentative < g[next]) {
        cameFrom.set(next, current);
        g[next] = tentative;
        f[next] = tentative + heuristic(next, end);
        if (!open.includes(next)) open.push(next);
      }
    }
  }
  return null;
}

function buildMaze() {
  for (;;) {
    const { start, end } = randomPositions();
    const walls = createWalls(start, end);
    const result = findPath(walls, start, end);
    if (result) return { start, end, walls, ...result };
  }
}

export default function PathfinderLoader({ label = "Finding path" }: { label?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    // SIZE can be fractional (135.4); round up so the last column is not cut off.
    canvas.width = Math.ceil(SIZE * dpr);
    canvas.height = Math.ceil(SIZE * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;

    const paint = (i: number, color: string, glow = false) => {
      const [x, y] = xy(i);
      // Clear half the gap around the cell too, but never into the next cell.
      ctx.clearRect(GAP / 2 + x * (CELL + GAP), GAP / 2 + y * (CELL + GAP), CELL + GAP, CELL + GAP);
      ctx.shadowBlur = glow ? 7 : 0;
      ctx.shadowColor = color;
      ctx.fillStyle = color;
      ctx.fillRect(GAP + x * (CELL + GAP), GAP + y * (CELL + GAP), CELL, CELL);
      ctx.shadowBlur = 0;
    };

    const run = () => {
      if (cancelled) return;
      const { start, end, walls, explored, path } = buildMaze();

      ctx.clearRect(0, 0, SIZE, SIZE);
      for (let i = 0; i < TOTAL; i++) paint(i, walls.has(i) ? COLORS.wall : COLORS.empty);
      paint(start, COLORS.start, true);
      paint(end, COLORS.end, true);

      const isEnd = (i: number) => i === start || i === end;

      if (reduceMotion) {
        explored.forEach((i) => !isEnd(i) && paint(i, COLORS.explored));
        path.forEach((i) => !isEnd(i) && paint(i, COLORS.route));
        return;
      }

      let e = 0;
      let p = 0;

      const stepPath = () => {
        if (cancelled) return;
        if (p >= path.length) {
          timer = setTimeout(run, 800);
          return;
        }
        const index = path[p++];
        if (!isEnd(index)) paint(index, COLORS.current, true);
        const prev = path[p - 2];
        if (prev !== undefined && !isEnd(prev)) paint(prev, COLORS.route);
        timer = setTimeout(stepPath, 35);
      };

      const stepExplore = () => {
        if (cancelled) return;
        if (e >= explored.length) {
          stepPath();
          return;
        }
        const index = explored[e++];
        if (!isEnd(index)) paint(index, COLORS.explored);
        timer = setTimeout(stepExplore, 14);
      };

      stepExplore();
    };

    run();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="pathfinder-loader"
      role="img"
      aria-label={label}
      style={{ width: "100%", height: "100%", display: "block" }}
    />
  );
}
