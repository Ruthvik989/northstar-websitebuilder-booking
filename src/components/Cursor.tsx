import { useEffect, useRef } from 'react';

export default function Cursor() {
  const cursorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const cursor = cursorRef.current;
    const finePointer = window.matchMedia('(pointer: fine)');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (!cursor) return;

    const move = (event: PointerEvent) => {
      cursor.style.transform = `translate3d(${event.clientX}px, ${event.clientY}px, 0)`;
      const target = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-cursor]') : null;
      cursor.dataset.label = target?.dataset.cursor ?? '';
      cursor.classList.toggle('is-active', Boolean(target));
    };
    const update = () => {
      const enabled = finePointer.matches && !reducedMotion.matches;
      document.documentElement.classList.toggle('has-custom-cursor', enabled);
      if (enabled) window.addEventListener('pointermove', move);
      else window.removeEventListener('pointermove', move);
    };
    update();
    finePointer.addEventListener('change', update);
    reducedMotion.addEventListener('change', update);
    return () => {
      window.removeEventListener('pointermove', move);
      finePointer.removeEventListener('change', update);
      reducedMotion.removeEventListener('change', update);
      document.documentElement.classList.remove('has-custom-cursor');
    };
  }, []);

  return <div className="custom-cursor" ref={cursorRef} aria-hidden="true" />;
}
