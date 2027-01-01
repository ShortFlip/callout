'use client';

import { useEffect, useRef } from 'react';

const PIECES = 150;

/**
 * Confetti that stays inside the banner: it falls behind the words, lands on
 * the banner's bottom edge and lies there. Full-screen bursts covered the board
 * while second place was still being played for.
 *
 * Columns behind [data-clear] text are wiped every frame so nothing sits on
 * the words. Reduced motion gets the landed pile and no fall.
 */
export function WinConfetti() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const box = canvas?.parentElement;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !box || !ctx) return;

    const css = getComputedStyle(box);
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const other = box.classList.contains('is-theirs') ? '--primary' : '--theirs';
    const colors = ['--ink', other, '--card'].map((name) => css.getPropertyValue(name).trim());
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Every position is a share of the banner, so a resize keeps the pile.
    const pieces = Array.from({ length: PIECES }, (_, i) => ({
      x: Math.random(),
      y: -Math.random() * 2.4,
      speed: 4 + Math.random() * 3,
      turn: Math.random() * 3,
      spin: Math.random() * 4 - 2,
      sink: Math.random() * 0.4,
      color: colors[i % colors.length],
    }));
    const start = performance.now();
    let frame = 0;

    const draw = (now: number) => {
      const width = (canvas.width = box.clientWidth);
      const height = (canvas.height = box.clientHeight);
      const seconds = still ? Infinity : Math.max(0, now - start) / 1000;
      let falling = false;
      for (const piece of pieces) {
        const floor = height - piece.sink * rem;
        const y = Math.min(floor, piece.y * height + piece.speed * rem * seconds);
        const landed = y === floor;
        falling ||= !landed;
        ctx.setTransform(1, 0, 0, 1, piece.x * width, y);
        if (!landed) ctx.rotate(piece.turn + piece.spin * seconds);
        ctx.fillStyle = piece.color;
        ctx.fillRect(-0.3 * rem, -0.2 * rem, 0.6 * rem, 0.36 * rem);
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const origin = box.getBoundingClientRect();
      for (const words of box.querySelectorAll('[data-clear]')) {
        const rect = words.getBoundingClientRect();
        ctx.clearRect(rect.x - origin.x - 12, 0, rect.width + 24, height);
      }
      if (falling) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);

    const resize = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(draw);
    });
    resize.observe(box);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden className="absolute inset-0 size-full" />;
}
