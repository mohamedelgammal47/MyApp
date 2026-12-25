import { useEffect, useRef, useState } from 'react';
import { useSettings, useAudio } from '../store';
import { MEDIA } from '../appData';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  shape: 'rect' | 'circle' | 'star' | 'ribbon';
  rotation: number;
  rotationSpeed: number;
  opacity: number;
  decay: number;
  gravity: number;
  airResistance: number;
  ribbonLength?: number;
}

const COLORS = [
  '#FF1744', '#FF5252', '#FF9100', '#FFEA00',
  '#00E676', '#00B0FF', '#7C4DFF', '#E040FB',
  '#FFD700', '#FFFFFF', '#00F5D4', '#FF007F',
];

export default function Confetti({
  trigger,
  playAudio = false,
}: {
  trigger: number;
  playAudio?: boolean;
}) {
  const { settings } = useSettings();
  const { playSfx } = useAudio();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const particlesRef = useRef<Particle[]>([]);
  const flashOpacityRef = useRef<number>(0);
  const lastTriggerRef = useRef<number>(0);
  const [active, setActive] = useState(false);

  useEffect(() => {
    if (!trigger || trigger === lastTriggerRef.current) return;
    lastTriggerRef.current = trigger;

    if (playAudio) {
      playSfx(MEDIA.applause);
    }
    if (settings.reduceMotion) return;

    setActive(true);
  }, [trigger, playAudio, playSfx, settings.reduceMotion]);

  useEffect(() => {
    if (!active) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const width = window.innerWidth;
    const height = window.innerHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    flashOpacityRef.current = 0.55;

    const newParticles: Particle[] = [];

    const spawnParticle = (
      originX: number,
      originY: number,
      speed: number,
      angleRad: number,
      spreadRad: number,
      isExplosion = false
    ) => {
      const finalAngle = angleRad + (Math.random() - 0.5) * spreadRad;
      const actualSpeed = speed * (0.6 + Math.random() * 0.8);
      const color = COLORS[Math.floor(Math.random() * COLORS.length)];
      const shapes: ('rect' | 'circle' | 'star' | 'ribbon')[] = ['rect', 'rect', 'circle', 'star', 'ribbon'];
      const shape = shapes[Math.floor(Math.random() * shapes.length)];

      newParticles.push({
        x: originX,
        y: originY,
        vx: Math.cos(finalAngle) * actualSpeed,
        vy: Math.sin(finalAngle) * actualSpeed,
        size: shape === 'star' ? 9 + Math.random() * 10 : 7 + Math.random() * 8,
        color,
        shape,
        rotation: Math.random() * Math.PI * 2,
        rotationSpeed: (Math.random() - 0.5) * 0.25,
        opacity: 1,
        decay: isExplosion ? 0.013 + Math.random() * 0.007 : 0.011 + Math.random() * 0.006,
        gravity: isExplosion ? 0.16 : 0.24,
        airResistance: 0.98,
        ribbonLength: shape === 'ribbon' ? 13 + Math.random() * 12 : undefined,
      });
    };

    // ~68 lightweight particles for crisp 60fps on smartboards & phones
    for (let i = 0; i < 18; i++) {
      spawnParticle(width * 0.02, height * 0.98, 18 + Math.random() * 12, -Math.PI / 3.4, Math.PI / 3.2, false);
      spawnParticle(width * 0.98, height * 0.98, 18 + Math.random() * 12, -(Math.PI - Math.PI / 3.4), Math.PI / 3.2, false);
    }
    for (let i = 0; i < 24; i++) {
      spawnParticle(width * 0.5, height * 0.45, 13 + Math.random() * 13, Math.random() * Math.PI * 2, 0.1, true);
    }
    for (let i = 0; i < 4; i++) {
      spawnParticle(width * 0.2, height * 0.05, 10 + Math.random() * 8, Math.PI / 3, Math.PI / 2, true);
      spawnParticle(width * 0.8, height * 0.05, 10 + Math.random() * 8, (2 * Math.PI) / 3, Math.PI / 2, true);
    }

    particlesRef.current = newParticles;

    const drawStar = (outerRadius: number, innerRadius: number) => {
      let rot = (Math.PI / 2) * 3;
      const step = Math.PI / 5;
      ctx.beginPath();
      ctx.moveTo(0, -outerRadius);
      for (let i = 0; i < 5; i++) {
        ctx.lineTo(Math.cos(rot) * outerRadius, Math.sin(rot) * outerRadius);
        rot += step;
        ctx.lineTo(Math.cos(rot) * innerRadius, Math.sin(rot) * innerRadius);
        rot += step;
      }
      ctx.closePath();
      ctx.fill();
    };

    const render = () => {
      ctx.clearRect(0, 0, width, height);

      if (flashOpacityRef.current > 0.02) {
        ctx.globalAlpha = flashOpacityRef.current * 0.2;
        ctx.fillStyle = '#FFD700';
        ctx.fillRect(0, 0, width, height);
        ctx.globalAlpha = 1;
        flashOpacityRef.current *= 0.86;
      }

      const activeParticles: Particle[] = [];
      const list = particlesRef.current;

      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        p.x += p.vx;
        p.y += p.vy;
        p.vx *= p.airResistance;
        p.vy = p.vy * p.airResistance + p.gravity;
        p.rotation += p.rotationSpeed;
        p.opacity -= p.decay;

        if (p.opacity > 0.02 && p.y < height + 60 && p.x > -60 && p.x < width + 60) {
          const cos = Math.cos(p.rotation);
          const sin = Math.sin(p.rotation);
          ctx.setTransform(dpr * cos, dpr * sin, -dpr * sin, dpr * cos, dpr * p.x, dpr * p.y);
          ctx.globalAlpha = Math.max(0, p.opacity);
          ctx.fillStyle = p.color;

          if (p.shape === 'rect') {
            ctx.fillRect(-p.size / 2, -p.size * 0.7, p.size, p.size * 1.4);
          } else if (p.shape === 'circle') {
            ctx.beginPath();
            ctx.arc(0, 0, p.size / 2, 0, Math.PI * 2);
            ctx.fill();
          } else if (p.shape === 'star') {
            drawStar(p.size / 1.5, p.size / 3.2);
          } else if (p.shape === 'ribbon') {
            const rl = p.ribbonLength || 16;
            ctx.fillRect(-p.size / 3, -rl / 2, p.size / 1.5, rl);
          }

          activeParticles.push(p);
        }
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
      particlesRef.current = activeParticles;

      if (activeParticles.length > 0 || flashOpacityRef.current > 0.02) {
        animFrameRef.current = requestAnimationFrame(render);
      } else {
        ctx.clearRect(0, 0, width, height);
        setActive(false);
      }
    };

    if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    animFrameRef.current = requestAnimationFrame(render);

    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, [active, trigger]);

  if (!active) return null;

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 z-50 pointer-events-none w-screen h-screen"
      style={{ width: '100vw', height: '100vh' }}
    />
  );
}
