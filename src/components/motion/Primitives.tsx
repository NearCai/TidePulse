'use client';

import React, { useEffect, useRef } from 'react';
import {
  motion,
  useMotionTemplate,
  useMotionValue,
  useSpring,
  useTransform,
  HTMLMotionProps,
} from 'motion/react';

/* -------------------------------------------------------------------------- */
/* 1. SlidingNumber — Motion Primitives / Animate UI odometer digit rollers   */
/* -------------------------------------------------------------------------- */

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const DIGIT_CELL_HEIGHT = '1.2em';

function SlidingDigit({ digit }: { digit: number }) {
  const spring = useSpring(digit, {
    stiffness: 280,
    damping: 28,
    mass: 0.7,
  });

  useEffect(() => {
    spring.set(digit);
  }, [digit, spring]);

  // Move by exact percentage of the 10-cell track height (1 cell = 10%) so every digit aligns perfectly
  const y = useTransform(spring, (v) => `${-v * 10}%`);

  return (
    <span
      className="relative inline-block overflow-hidden"
      style={{ height: DIGIT_CELL_HEIGHT, lineHeight: DIGIT_CELL_HEIGHT, width: '0.62em' }}
      aria-hidden="true"
    >
      <motion.span
        style={{ y, willChange: 'transform' }}
        className="flex flex-col items-center justify-start"
      >
        {DIGITS.map((n) => (
          <span
            key={n}
            className="flex items-center justify-center shrink-0 w-full"
            style={{ height: DIGIT_CELL_HEIGHT, lineHeight: DIGIT_CELL_HEIGHT }}
          >
            {n}
          </span>
        ))}
      </motion.span>
    </span>
  );
}

interface SlidingNumberProps {
  value: number;
  decimals?: number;
  useGrouping?: boolean;
  padStart?: number;
  prefix?: string;
  suffix?: string;
  className?: string;
}

export function SlidingNumber({
  value,
  decimals = 0,
  useGrouping = true,
  padStart = 0,
  prefix = '',
  suffix = '',
  className = '',
}: SlidingNumberProps) {
  const safeVal = Number.isFinite(value) ? value : 0;
  const isNegative = safeVal < 0;
  const absVal = Math.abs(safeVal);

  let formatted = decimals > 0 ? absVal.toFixed(decimals) : String(Math.round(absVal));
  if (padStart > 0 && decimals === 0) {
    formatted = formatted.padStart(padStart, '0');
  } else if (useGrouping) {
    const [intPart, fracPart] = formatted.split('.');
    const groupedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    formatted = fracPart !== undefined ? `${groupedInt}.${fracPart}` : groupedInt;
  }

  const displayStr = `${isNegative ? '-' : ''}${formatted}`;
  const staticStyle = { height: DIGIT_CELL_HEIGHT, lineHeight: DIGIT_CELL_HEIGHT };

  return (
    <span
      className={`inline-flex items-center font-mono-num ${className}`}
      aria-label={`${prefix}${displayStr}${suffix}`}
    >
      {prefix && <span className="sr-only">{prefix}</span>}
      {prefix && (
        <span aria-hidden="true" className="inline-flex items-center" style={staticStyle}>
          {prefix}
        </span>
      )}
      {displayStr.split('').map((ch, i) => {
        const code = ch.charCodeAt(0);
        if (code >= 48 && code <= 57) {
          // Key by position from right so digits keep stable rollers when values grow
          const keyFromRight = displayStr.length - i;
          return <SlidingDigit key={`d-${keyFromRight}`} digit={code - 48} />;
        }
        return (
          <span
            key={`s-${displayStr.length - i}-${ch}`}
            aria-hidden="true"
            className="inline-flex items-center"
            style={staticStyle}
          >
            {ch}
          </span>
        );
      })}
      {suffix && (
        <span aria-hidden="true" className="inline-flex items-center" style={staticStyle}>
          {suffix}
        </span>
      )}
      <span className="sr-only">{suffix}</span>
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* 2. SpotlightCard — React Bits / Aceternity cursor-following spotlight card */
/* -------------------------------------------------------------------------- */

interface SpotlightCardProps extends HTMLMotionProps<'div'> {
  spotlightColor?: string;
  borderGlowColor?: string;
  children: React.ReactNode;
}

export function SpotlightCard({
  spotlightColor = 'rgba(56, 189, 248, 0.14)',
  borderGlowColor = 'rgba(56, 189, 248, 0.35)',
  className = '',
  children,
  onMouseMove,
  onMouseEnter,
  onMouseLeave,
  ...rest
}: SpotlightCardProps) {
  const mouseX = useMotionValue(-300);
  const mouseY = useMotionValue(-300);
  const opacity = useMotionValue(0);

  const smoothOpacity = useSpring(opacity, { stiffness: 260, damping: 28 });

  const surfaceBg = useMotionTemplate`radial-gradient(260px circle at ${mouseX}px ${mouseY}px, ${spotlightColor}, transparent 72%)`;
  const borderBg = useMotionTemplate`radial-gradient(180px circle at ${mouseX}px ${mouseY}px, ${borderGlowColor}, transparent 70%)`;

  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    mouseX.set(e.clientX - rect.left);
    mouseY.set(e.clientY - rect.top);
    onMouseMove?.(e);
  };

  const handleEnter = (e: React.MouseEvent<HTMLDivElement>) => {
    opacity.set(1);
    onMouseEnter?.(e);
  };

  const handleLeave = (e: React.MouseEvent<HTMLDivElement>) => {
    opacity.set(0);
    onMouseLeave?.(e);
  };

  return (
    <motion.div
      onMouseMove={handleMove}
      onMouseEnter={handleEnter}
      onMouseLeave={handleLeave}
      className={`relative overflow-hidden ${className}`}
      {...rest}
    >
      {/* Surface radial spotlight */}
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] z-0"
        style={{ background: surfaceBg, opacity: smoothOpacity }}
      />
      {/* Crisp hairline edge highlight following cursor */}
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] z-0 p-px"
        style={{
          background: borderBg,
          opacity: smoothOpacity,
          WebkitMask:
            'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
          WebkitMaskComposite: 'xor',
          maskComposite: 'exclude',
        }}
      />
      <div className="relative z-10">{children}</div>
    </motion.div>
  );
}

/* -------------------------------------------------------------------------- */
/* 3. BorderTrail — Motion Primitives / Aceternity moving perimeter beam      */
/* -------------------------------------------------------------------------- */

interface BorderTrailProps {
  color?: string;
  size?: number;
  duration?: number;
  radius?: number;
  className?: string;
}

export function BorderTrail({
  color = '#38bdf8',
  size = 64,
  duration = 5.2,
  radius = 12,
  className = '',
}: BorderTrailProps) {
  return (
    <div
      aria-hidden="true"
      className={`border-trail-mask pointer-events-none absolute inset-0 rounded-[inherit] border border-transparent ${className}`}
    >
      <motion.div
        className="border-trail-beam absolute aspect-square"
        style={{
          width: size,
          offsetPath: `rect(0 auto auto 0 round ${radius}px)`,
          background: `radial-gradient(circle, ${color} 0%, ${color}88 38%, transparent 72%)`,
          filter: 'blur(0.5px)',
        }}
        animate={{ offsetDistance: ['0%', '100%'] }}
        transition={{
          repeat: Infinity,
          duration,
          ease: 'linear',
        }}
      />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 4. TextShimmer — Motion Primitives / React Bits ShinyText                  */
/* -------------------------------------------------------------------------- */

interface TextShimmerProps {
  children: React.ReactNode;
  className?: string;
  duration?: number;
}

export function TextShimmer({
  children,
  className = '',
  duration = 4.2,
}: TextShimmerProps) {
  return (
    <span
      className={`text-shimmer inline-block ${className}`}
      style={{ '--shimmer-duration': `${duration}s` } as React.CSSProperties}
    >
      {children}
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* 5. MagneticButton — React Bits / Motion Primitives restrained magnetic CTA */
/* -------------------------------------------------------------------------- */

interface MagneticButtonProps extends HTMLMotionProps<'button'> {
  strength?: number;
  children: React.ReactNode;
}

export function MagneticButton({
  strength = 4,
  children,
  className = '',
  onMouseMove,
  onMouseLeave,
  disabled,
  ...rest
}: MagneticButtonProps) {
  const ref = useRef<HTMLButtonElement>(null);
  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const x = useSpring(rawX, { stiffness: 280, damping: 20, mass: 0.4 });
  const y = useSpring(rawY, { stiffness: 280, damping: 20, mass: 0.4 });

  const handleMove = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!disabled && ref.current) {
      const rect = ref.current.getBoundingClientRect();
      const relX = (e.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
      const relY = (e.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
      rawX.set(Math.max(-1, Math.min(1, relX)) * strength);
      rawY.set(Math.max(-1, Math.min(1, relY)) * strength);
    }
    onMouseMove?.(e);
  };

  const handleLeave = (e: React.MouseEvent<HTMLButtonElement>) => {
    rawX.set(0);
    rawY.set(0);
    onMouseLeave?.(e);
  };

  return (
    <motion.button
      ref={ref}
      disabled={disabled}
      style={{ x, y }}
      whileTap={disabled ? undefined : { scale: 0.96 }}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      className={className}
      {...rest}
    >
      {children}
    </motion.button>
  );
}

/* -------------------------------------------------------------------------- */
/* 6. SpringPill — AnimatedBackground / Aceternity shared-element layoutId    */
/* -------------------------------------------------------------------------- */

interface SpringPillProps {
  layoutId: string;
  className?: string;
}

export function SpringPill({ layoutId, className = '' }: SpringPillProps) {
  return (
    <motion.span
      layoutId={layoutId}
      aria-hidden="true"
      transition={{
        type: 'spring',
        stiffness: 420,
        damping: 34,
        mass: 0.8,
      }}
      className={`pointer-events-none absolute inset-0 rounded-[inherit] z-0 ${className}`}
    />
  );
}
