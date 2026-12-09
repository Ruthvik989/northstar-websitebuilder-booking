import { motion, useReducedMotion } from 'framer-motion';
import { ArrowDown, ArrowUpRight, MoveUpRight } from 'lucide-react';
import HeroCanvas from './HeroCanvas';
import Ticker from './Ticker';

interface HeroProps {
  headline?: string;
  supportingCopy?: string;
}

export default function Hero({ headline = 'Make good\nthings feel\ninevitable.', supportingCopy }: HeroProps) {
  const reduceMotion = useReducedMotion();
  const rise = reduceMotion ? {} : { initial: { opacity: 0, y: 34 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.8, ease: [0.22, 1, 0.36, 1] as const } };
  const headlineLines = headline.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(0, 3);
  const copyLines = (supportingCopy || 'Independent by nature. Thoughtful by design.\nWe make digital homes for people with a point of view.').split(/\r?\n/);

  return (
    <section className="hero-section" id="home" aria-labelledby="hero-heading">
      <div className="hero-grid-line hero-grid-line--one" aria-hidden="true" />
      <div className="hero-grid-line hero-grid-line--two" aria-hidden="true" />
      <div className="hero-grid-line hero-grid-line--three" aria-hidden="true" />
      <HeroCanvas />
      <div className="hero-content">
        <motion.div className="hero-kicker" {...rise} transition={{ ...rise.transition, delay: 0.06 }}>
          <span>[ 01 ]</span> INDEPENDENT STUDIO <span className="kicker-divider">—</span> EST. 2019
        </motion.div>
        <motion.h1 id="hero-heading" {...rise} transition={{ ...rise.transition, delay: 0.12 }}>
          {headlineLines.map((line, index) => (
            <span className="headline-line" key={`${index}-${line}`}>
              <span>{index === headlineLines.length - 1
                ? <><em>{line}</em><i className="headline-marker">✳</i></>
                : line}</span>
            </span>
          ))}
        </motion.h1>
        <motion.div className="hero-bottom" {...rise} transition={{ ...rise.transition, delay: 0.24 }}>
          <p>{copyLines.map((line, index) => <span key={index}>{index > 0 && <br />}{line}</span>)}</p>
          <div className="hero-actions">
            <a className="button button--lime" href="#booking" data-cursor="Book">Book a free consultation <ArrowUpRight size={16} /></a>
            <a className="button button--quiet" href="#work" data-cursor="View">See selected work <MoveUpRight size={15} /></a>
          </div>
        </motion.div>
        <motion.div className="hero-proof" {...rise} transition={{ ...rise.transition, delay: 0.3 }} aria-label="Studio highlights">
          <div className="proof-metrics">
            <span><strong>120+</strong><small>PROJECTS</small></span>
            <span><strong>4.9<small className="proof-star">★</small></strong><small>RATING</small></span>
            <span><strong>48 HR</strong><small>RESPONSE</small></span>
          </div>
        </motion.div>
      </div>
      <div className="hero-bottomline">
        <div className="trust-line"><span className="trust-avatars" aria-hidden="true"><b>A</b><b>M</b><b>J</b></span><span>Good people, great partnerships</span></div>
        <a href="#work" className="scroll-cue"><span>SCROLL TO EXPLORE</span><ArrowDown size={14} /></a>
        <span className="hero-index">19°04′ N / 72°52′ E</span>
      </div>
      <Ticker />
    </section>
  );
}
