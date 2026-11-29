/**
 * Scroll reveal that can never strand content invisible.
 *
 * framer-motion's `whileInView` relies on IntersectionObserver transitions, so an element the
 * user jumps past (End key, hash link, fast fling, restored scroll) never reveals until it is
 * scrolled back into view. Here every pending element is revealed as soon as its top edge is
 * *at or above* the bottom of the viewport (+ a small lead), whether it is on screen or already
 * scrolled past. One shared rAF-throttled scroll listener serves every element on the page.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { useReducedMotion, type MotionProps } from 'framer-motion';
import { pageHidden } from '@/lib/utils';

const LEAD_PX = 48; // start just before the element enters, so it is settled by the time it is read
const pending = new Set<{ el: Element; show: () => void }>();
let frame = 0;
let attached = false;

function check() {
  frame = 0;
  const limit = window.innerHeight + LEAD_PX;
  for (const p of pending) {
    if (p.el.getBoundingClientRect().top < limit) {
      pending.delete(p);
      p.show();
    }
  }
  if (!pending.size) detach();
}
const schedule = () => {
  if (!frame) frame = requestAnimationFrame(check);
};
function attach() {
  if (attached) return;
  attached = true;
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
}
function detach() {
  if (!attached) return;
  attached = false;
  window.removeEventListener('scroll', schedule);
  window.removeEventListener('resize', schedule);
}

export interface RevealOptions {
  /** stagger delay in seconds (capped at 0.3s) */
  delay?: number;
  /** rise distance in px (brief: 4-8px) */
  y?: number;
}

/** Returns a ref + framer-motion props for a subtle fade/rise (150-250 ms, ease-out). */
export function useReveal<T extends Element = HTMLElement>({ delay = 0, y = 8 }: RevealOptions = {}) {
  const reduce = useReducedMotion();
  const ref = useRef<T>(null);
  const [shown, setShown] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (reduce || !el || typeof window === 'undefined' || pageHidden()) {
      setShown(true);
      return;
    }
    if (el.getBoundingClientRect().top < window.innerHeight + LEAD_PX) {
      setShown(true);
      return;
    }
    const entry = { el, show: () => setShown(true) };
    pending.add(entry);
    attach();
    return () => {
      pending.delete(entry);
      if (!pending.size) detach();
    };
  }, [reduce]);

  const motionProps: MotionProps = reduce
    ? { initial: false }
    : {
        initial: { opacity: 0, y },
        animate: shown ? { opacity: 1, y: 0 } : undefined,
        transition: { duration: 0.24, ease: 'easeOut', delay: Math.min(delay, 0.3) },
      };
  return { ref, motionProps, shown };
}
