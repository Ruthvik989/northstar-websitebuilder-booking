import { useEffect, useRef } from 'react';
import { useReducedMotion } from 'framer-motion';

export default function HeroCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;

    let width = 0;
    let height = 0;
    let frame = 0;
    let visible = true;
    let pointer: { x: number; y: number; time: number } | null = null;
    const spacing = window.matchMedia('(max-width: 600px)').matches ? 29 : 23;
    const resize = () => {
      const bounds = canvas.getBoundingClientRect();
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      width = bounds.width;
      height = bounds.height;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      draw();
    };
    const draw = () => {
      if (!visible) return;
      context.clearRect(0, 0, width, height);
      const elapsed = pointer ? (performance.now() - pointer.time) / 1000 : 99;
      const strength = pointer && !reduceMotion ? Math.max(0, 1 - elapsed / 0.75) : 0;
      for (let y = spacing / 2; y < height; y += spacing) {
        for (let x = spacing / 2; x < width; x += spacing) {
          let dx = 0;
          let dy = 0;
          let size = 1.15;
          if (pointer && strength) {
            const vx = x - pointer.x;
            const vy = y - pointer.y;
            const distance = Math.hypot(vx, vy);
            const influence = Math.max(0, 1 - distance / 170) * strength;
            const wave = Math.sin(distance * 0.055 - elapsed * 8) * influence;
            dx = distance ? (vx / distance) * wave * 10 : 0;
            dy = distance ? (vy / distance) * wave * 10 : 0;
            size += influence * 1.7;
          }
          context.beginPath();
          context.arc(x + dx, y + dy, size, 0, Math.PI * 2);
          context.fillStyle = `rgba(14, 14, 14, ${0.19 + strength * 0.28})`;
          context.fill();
        }
      }
      if (strength) frame = requestAnimationFrame(draw);
    };
    const onPointerMove = (event: PointerEvent) => {
      if (reduceMotion || event.pointerType !== 'mouse') return;
      const bounds = canvas.getBoundingClientRect();
      pointer = { x: event.clientX - bounds.left, y: event.clientY - bounds.top, time: performance.now() };
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(draw);
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) draw();
      else cancelAnimationFrame(frame);
    });
    observer.observe(canvas);
    canvas.addEventListener('pointermove', onPointerMove);
    window.addEventListener('resize', resize);
    resize();

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      canvas.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('resize', resize);
    };
  }, [reduceMotion]);

  return <canvas className="hero-canvas" ref={canvasRef} aria-hidden="true" />;
}
