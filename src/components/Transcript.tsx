import { useEffect, useRef } from 'react';
import { motion } from 'motion/react';
import { TranscriptLine } from '../types';

interface TranscriptProps {
  transcript: TranscriptLine[];
  currentTime: number;
  onSeek: (time: number) => void;
}

export function Transcript({ transcript, currentTime, onSeek }: TranscriptProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const activeLineRef = useRef<HTMLDivElement>(null);

  const activeIndex = transcript.findIndex(line => currentTime >= line.start && currentTime < line.end);
  const lastIndexRef = useRef<number>(-1);

  useEffect(() => {
    if (activeIndex !== lastIndexRef.current && activeIndex !== -1) {
      const isJump = Math.abs(activeIndex - lastIndexRef.current) > 1;
      lastIndexRef.current = activeIndex;

      const container = containerRef.current;
      const element = document.getElementById(`transcript-line-${activeIndex}`);

      if (container && element) {
        let targetScrollTop = 0;
        const prevElement = document.getElementById(`transcript-line-${activeIndex - 1}`);

        if (prevElement) {
          targetScrollTop = prevElement.offsetTop - 80;
        }

        container.scrollTo({
          top: Math.max(0, targetScrollTop),
          behavior: isJump ? 'auto' : 'smooth',
        });
      }
    }
  }, [activeIndex]);

  return (
    <div
      ref={containerRef}
      className="relative h-full overflow-y-auto scrollbar-hide px-6 md:px-8 pt-20 pb-80"
    >
      <div className="flex flex-col gap-10">
        {transcript.map((line, index) => {
          const isActive = currentTime >= line.start && currentTime < line.end;

          return (
            <motion.div
              key={`${line.start}-${index}`}
              id={`transcript-line-${index}`}
              ref={isActive ? activeLineRef : null}
              initial={{ opacity: 0.25 }}
              animate={{ opacity: 1 }}
              onClick={() => onSeek(line.start)}
              className="relative cursor-pointer transition-colors duration-200 group pl-8 md:pl-12"
            >
              {isActive && (
                <motion.div
                  layoutId="activeBar"
                  className="absolute left-0 top-1 bottom-1 w-1 rounded-full"
                  style={{ background: 'var(--accent-bar-gradient)' }}
                />
              )}

              <div className="flex gap-6 md:gap-12 items-start">
                <span
                  className={`font-mono tabular-nums text-xs pt-1 tracking-wider w-12 shrink-0 transition-colors ${
                    isActive
                      ? 'text-[var(--accent-primary)] font-bold'
                      : 'text-[var(--text-dim)] font-semibold group-hover:text-[var(--text-muted)]'
                  }`}
                >
                  {formatTime(line.start)}
                </span>
                <div className="flex flex-col gap-2">
                  {line.speaker && (
                    <span
                      className={`text-xs tracking-wider font-bold ${
                        isActive
                          ? 'text-[var(--accent-secondary)]'
                          : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {line.speaker}
                    </span>
                  )}
                  <p
                    className={`leading-relaxed transition-colors duration-200 text-base md:text-lg font-medium tracking-tight ${
                      isActive
                        ? 'text-[var(--text-primary)]'
                        : 'text-[var(--text-muted)] group-hover:text-[var(--text-secondary)]'
                    }`}
                  >
                    {line.text}
                  </p>
                </div>
              </div>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}

function formatTime(seconds: number) {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}
