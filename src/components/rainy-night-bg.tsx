"use client";

import { useEffect, useRef } from "react";

interface RainyNightBgProps {
  dimness: number;
  rainActive: boolean;
  isSleeping: boolean;
}

interface RainStreak {
  x: number;
  y: number;
  length: number;
  speed: number;
  opacity: number;
  width: number;
}

interface WindowDroplet {
  x: number;
  y: number;
  radius: number;
  opacity: number;
  slideSpeed: number;
  pauseTimer: number;
  wobblePhase: number;
}

export function RainyNightBg({
  dimness,
  rainActive,
  isSleeping,
}: RainyNightBgProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rainActiveRef = useRef(rainActive);

  useEffect(() => {
    rainActiveRef.current = rainActive;
  }, [rainActive]);

  useEffect(() => {
    if (isSleeping) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let streaks: RainStreak[] = [];
    let droplets: WindowDroplet[] = [];

    const seedParticles = () => {
      const streakCount = Math.min(85, Math.max(38, Math.floor((width * height) / 11000)));
      streaks = Array.from({ length: streakCount }, () => ({
        x: Math.random() * (width + 120) - 60,
        y: Math.random() * height,
        length: 18 + Math.random() * 44,
        speed: 190 + Math.random() * 240,
        opacity: 0.045 + Math.random() * 0.095,
        width: 0.6 + Math.random() * 0.75,
      }));

      const dropletCount = Math.min(44, Math.max(20, Math.floor((width * height) / 22000)));
      droplets = Array.from({ length: dropletCount }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        radius: 1.1 + Math.random() * 2.4,
        opacity: 0.06 + Math.random() * 0.13,
        slideSpeed: 6 + Math.random() * 18,
        pauseTimer: Math.random() * 5.5,
        wobblePhase: Math.random() * Math.PI * 2,
      }));
    };

    const resize = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      seedParticles();
    };

    resize();
    window.addEventListener("resize", resize);

    const drawFrame = (dt: number) => {
      ctx.clearRect(0, 0, width, height);

      const boost = rainActiveRef.current ? 1.32 : 1.0;
      const windSlope = -0.14;

      // Falling rain streaks catching distant warm parchment/amber nightlight
      ctx.lineCap = "round";
      for (const s of streaks) {
        if (dt > 0) {
          s.y += s.speed * boost * dt;
          s.x += s.speed * boost * windSlope * dt;
          if (s.y - s.length > height) {
            s.y = -s.length - Math.random() * 60;
            s.x = Math.random() * (width + 140) - 40;
          }
          if (s.x < -80) {
            s.x = width + 40;
          }
        }

        const dx = s.length * windSlope;
        const grad = ctx.createLinearGradient(s.x, s.y, s.x + dx, s.y + s.length);
        grad.addColorStop(0, "rgba(217, 203, 184, 0)");
        grad.addColorStop(0.7, `rgba(217, 203, 184, ${(s.opacity * boost).toFixed(3)})`);
        grad.addColorStop(1, `rgba(200, 165, 130, ${(s.opacity * boost * 1.15).toFixed(3)})`);

        ctx.strokeStyle = grad;
        ctx.lineWidth = s.width;
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(s.x + dx, s.y + s.length);
        ctx.stroke();
      }

      // Cozy windowpane rain droplets beading and occasionally gliding downward
      for (const d of droplets) {
        if (dt > 0) {
          if (d.pauseTimer > 0) {
            d.pauseTimer -= dt * boost;
          } else {
            d.y += d.slideSpeed * boost * dt;
            d.wobblePhase += dt * 3.2;
            d.x += Math.sin(d.wobblePhase) * 0.14;
            if (Math.random() < 0.012) {
              d.pauseTimer = 1.5 + Math.random() * 4.5;
            }
          }
          if (d.y - d.radius > height + 10) {
            d.y = -10 - Math.random() * 40;
            d.x = Math.random() * width;
            d.pauseTimer = Math.random() * 4;
          }
        }

        // Faint wet condensation trail above moving droplets
        if (d.pauseTimer <= 0) {
          const trailGrad = ctx.createLinearGradient(d.x, d.y - 24, d.x, d.y);
          trailGrad.addColorStop(0, "rgba(217, 203, 184, 0)");
          trailGrad.addColorStop(1, `rgba(217, 203, 184, ${(d.opacity * 0.35).toFixed(3)})`);
          ctx.strokeStyle = trailGrad;
          ctx.lineWidth = Math.max(0.7, d.radius * 0.45);
          ctx.beginPath();
          ctx.moveTo(d.x, d.y - 24);
          ctx.lineTo(d.x, d.y);
          ctx.stroke();
        }

        // Soft glass droplet bead with warm bottom crescent highlight
        ctx.fillStyle = `rgba(217, 203, 184, ${(d.opacity * 0.55).toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(d.x, d.y, d.radius * 0.85, d.radius * 1.15, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = `rgba(235, 205, 170, ${(d.opacity * 0.85).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(d.x - d.radius * 0.18, d.y + d.radius * 0.32, Math.max(0.45, d.radius * 0.32), 0, Math.PI * 2);
        ctx.fill();
      }
    };

    if (reducedMotion) {
      drawFrame(0);
      return () => {
        window.removeEventListener("resize", resize);
      };
    }

    let rafId = 0;
    let lastTime = performance.now();

    const loop = (now: number) => {
      rafId = requestAnimationFrame(loop);
      if (document.hidden) {
        lastTime = now;
        return;
      }
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      if (dt < 0.028) return; // Cap smoothly around ~35fps for battery-friendly calm motion
      lastTime = now;
      drawFrame(dt);
    };

    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
    };
  }, [isSleeping]);

  const atmosphereOpacity = isSleeping ? 0 : Math.max(0.18, 1 - dimness * 0.72);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden transition-opacity duration-1000"
      style={{ opacity: atmosphereOpacity }}
    >
      {/* Rainy night sky & warm distant window mist */}
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse 90% 55% at 50% -10%, rgba(44, 52, 62, 0.42) 0%, rgba(20, 17, 15, 0) 70%), radial-gradient(circle at 18% 82%, rgba(200, 138, 82, 0.075) 0%, transparent 45%), radial-gradient(circle at 84% 24%, rgba(110, 128, 141, 0.085) 0%, transparent 42%)",
        }}
      />

      {/* Out-of-focus distant rain-blurred nightlight bokeh */}
      <div
        className="absolute -left-10 bottom-[18%] h-40 w-40 rounded-full blur-3xl"
        style={{ backgroundColor: "rgba(200, 138, 82, 0.055)" }}
      />
      <div
        className="absolute right-[8%] top-[14%] h-32 w-32 rounded-full blur-3xl"
        style={{ backgroundColor: "rgba(130, 148, 162, 0.06)" }}
      />
      <div
        className="absolute right-[20%] bottom-[26%] h-24 w-24 rounded-full blur-2xl"
        style={{ backgroundColor: "rgba(217, 203, 184, 0.04)" }}
      />

      {/* Falling rain streaks & windowpane droplets */}
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />

      {/* Subtle glass vignette so center ceramic board always reads cleanly */}
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(circle at 50% 48%, rgba(20, 17, 15, 0.12) 0%, rgba(8, 7, 7, 0.52) 100%)",
        }}
      />
    </div>
  );
}
