import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { gsap } from 'gsap';
import { useTheme } from './theme-provider';
import { useGSAP } from '@gsap/react';

gsap.registerPlugin(useGSAP);
const BookPaperGpu = lazy(() =>
  import('./book-paper-gpu').catch(() => ({ default: () => null })),
);

export function BookScene() {
  const { resolved } = useTheme();
  const night = resolved === 'dark';
  const scope = useRef<HTMLDivElement>(null);
  const [moving, setMoving] = useState(false);
  const [gpu, setGpu] = useState(false);
  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)');
    let inView = true;
    const update = () =>
      setMoving(!media.matches && !document.hidden && inView);
    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      update();
    });
    if (scope.current) observer.observe(scope.current);
    media.addEventListener('change', update);
    document.addEventListener('visibilitychange', update);
    update();
    setGpu('gpu' in navigator && !!navigator.gpu);
    return () => {
      observer.disconnect();
      media.removeEventListener('change', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  useGSAP(
    () => {
      if (!moving) return;
      gsap
        .timeline({ repeat: -1, repeatDelay: 1.3 })
        .fromTo(
          '[data-book-leaf]',
          { rotationY: 0 },
          { rotationY: -165, duration: 1.8, ease: 'power1.inOut' },
        )
        .to('[data-book-leaf]', {
          rotationY: 0,
          duration: 1.3,
          ease: 'power1.inOut',
        });
    },
    { scope, dependencies: [moving], revertOnUpdate: true },
  );
  return (
    <div
      ref={scope}
      className="book-scene"
      data-book-scene
      data-motion={moving ? 'playing' : 'static'}
      aria-hidden="true"
    >
      <div className="scene-art">
        <img alt="" src={night ? '/images/moon.svg' : '/images/forest.svg'} />
        <div className="book-binding">
          <div className="book-leaf" data-book-leaf>
            {moving && gpu && (
              <Suspense fallback={null}>
                <BookPaperGpu />
              </Suspense>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
