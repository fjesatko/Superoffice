'use client';

import { useEffect, useRef } from 'react';

interface Star {
  x: number;
  y: number;
  r: number;
  baseAlpha: number;
  twinkleSpeed: number;
  phase: number;
  depth: number;
  color: string;
}

interface ShootingStar {
  x: number;
  y: number;
  vx: number;
  vy: number;
  len: number;
  life: number;
  maxLife: number;
}

const STAR_COLORS = ['#ffffff', '#dbeafe', '#fef3c7', '#e0e7ff', '#bae6fd'];

export function StarryNightCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    let rafId = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let pointerX = 0;
    let pointerY = 0;
    let targetX = 0;
    let targetY = 0;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    function resize() {
      width = window.innerWidth;
      height = window.innerHeight;
      if (!canvas || !ctx) return;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    resize();

    const starCount = Math.min(280, Math.max(140, Math.floor((width * height) / 6500)));
    const stars: Star[] = Array.from({ length: starCount }, () => {
      const depth = 0.2 + Math.random() * 0.8;
      return {
        x: Math.random() * width,
        y: Math.random() * height,
        r: depth * 1.65 + (Math.random() > 0.94 ? 1.1 : 0.2),
        baseAlpha: 0.35 + Math.random() * 0.65,
        twinkleSpeed: 0.4 + Math.random() * 1.6,
        phase: Math.random() * Math.PI * 2,
        depth,
        color: STAR_COLORS[Math.floor(Math.random() * STAR_COLORS.length)],
      };
    });

    const meteors: ShootingStar[] = [];
    let nextMeteorAt = performance.now() + 2600 + Math.random() * 3500;

    function spawnMeteor() {
      const startX = Math.random() * width * 0.85;
      const startY = Math.random() * height * 0.4;
      const speed = 7 + Math.random() * 5;
      const angle = Math.PI / 5 + (Math.random() - 0.5) * 0.2;
      meteors.push({
        x: startX,
        y: startY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        len: 90 + Math.random() * 90,
        life: 0,
        maxLife: 42 + Math.random() * 25,
      });
    }

    function onMove(e: PointerEvent) {
      targetX = (e.clientX / width - 0.5) * 28;
      targetY = (e.clientY / height - 0.5) * 20;
    }

    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', onMove, { passive: true });

    function drawFrame(now: number) {
      if (!ctx) return;
      ctx.clearRect(0, 0, width, height);

      // Smooth pointer parallax
      pointerX += (targetX - pointerX) * 0.04;
      pointerY += (targetY - pointerY) * 0.04;

      // Deep midnight gradient sky
      const bg = ctx.createLinearGradient(0, 0, 0, height);
      bg.addColorStop(0, '#020617');
      bg.addColorStop(0.55, '#07112b');
      bg.addColorStop(1, '#111a3a');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      // Soft nebula glows
      const g1 = ctx.createRadialGradient(
        width * 0.22 - pointerX * 0.4,
        height * 0.28 - pointerY * 0.4,
        20,
        width * 0.22 - pointerX * 0.4,
        height * 0.28 - pointerY * 0.4,
        Math.max(width, height) * 0.48
      );
      g1.addColorStop(0, 'rgba(56, 189, 248, 0.14)');
      g1.addColorStop(0.5, 'rgba(59, 130, 246, 0.05)');
      g1.addColorStop(1, 'rgba(2, 6, 23, 0)');
      ctx.fillStyle = g1;
      ctx.fillRect(0, 0, width, height);

      const g2 = ctx.createRadialGradient(
        width * 0.78 + pointerX * 0.35,
        height * 0.72 + pointerY * 0.35,
        20,
        width * 0.78 + pointerX * 0.35,
        height * 0.72 + pointerY * 0.35,
        Math.max(width, height) * 0.45
      );
      g2.addColorStop(0, 'rgba(139, 92, 246, 0.16)');
      g2.addColorStop(0.55, 'rgba(79, 70, 229, 0.06)');
      g2.addColorStop(1, 'rgba(2, 6, 23, 0)');
      ctx.fillStyle = g2;
      ctx.fillRect(0, 0, width, height);

      // Twinkling stars
      const t = now * 0.001;
      for (const s of stars) {
        const twinkle = prefersReduced
          ? 0.85
          : 0.48 + 0.52 * Math.sin(t * s.twinkleSpeed + s.phase);
        const alpha = s.baseAlpha * twinkle;
        const px = (s.x - pointerX * s.depth + width) % width;
        const py = (s.y - pointerY * s.depth + height) % height;

        ctx.globalAlpha = alpha;
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(px, py, s.r, 0, Math.PI * 2);
        ctx.fill();

        // Subtle cross-glint on brightest stars
        if (s.r > 2.0 && alpha > 0.65) {
          ctx.globalAlpha = alpha * 0.45;
          ctx.strokeStyle = s.color;
          ctx.lineWidth = 0.7;
          ctx.beginPath();
          ctx.moveTo(px - s.r * 3.2, py);
          ctx.lineTo(px + s.r * 3.2, py);
          ctx.moveTo(px, py - s.r * 3.2);
          ctx.lineTo(px, py + s.r * 3.2);
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;

      // Shooting stars
      if (!prefersReduced) {
        if (now >= nextMeteorAt) {
          spawnMeteor();
          nextMeteorAt = now + 3500 + Math.random() * 5000;
        }
        for (let i = meteors.length - 1; i >= 0; i--) {
          const m = meteors[i];
          m.x += m.vx;
          m.y += m.vy;
          m.life += 1;
          const progress = m.life / m.maxLife;
          const opacity = Math.sin(progress * Math.PI);
          const norm = Math.hypot(m.vx, m.vy) || 1;
          const tx = m.x - (m.vx / norm) * m.len;
          const ty = m.y - (m.vy / norm) * m.len;

          const grad = ctx.createLinearGradient(m.x, m.y, tx, ty);
          grad.addColorStop(0, `rgba(255, 255, 255, ${opacity})`);
          grad.addColorStop(0.3, `rgba(186, 230, 253, ${opacity * 0.6})`);
          grad.addColorStop(1, 'rgba(186, 230, 253, 0)');
          ctx.strokeStyle = grad;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(m.x, m.y);
          ctx.lineTo(tx, ty);
          ctx.stroke();

          ctx.fillStyle = `rgba(255, 255, 255, ${opacity})`;
          ctx.beginPath();
          ctx.arc(m.x, m.y, 1.8, 0, Math.PI * 2);
          ctx.fill();

          if (m.life >= m.maxLife) {
            meteors.splice(i, 1);
          }
        }
        rafId = window.requestAnimationFrame(drawFrame);
      }
    }

    drawFrame(performance.now());

    return () => {
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onMove);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 h-full w-full pointer-events-none select-none"
    />
  );
}
