import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Vineyard3DStage, type StagePhase } from './components/Vineyard3DStage';
import { soundEngine } from './utils/sound';

const TOTAL_DAYS = 21;
const BASE_URL = import.meta.env.BASE_URL.endsWith('/')
  ? import.meta.env.BASE_URL
  : `${import.meta.env.BASE_URL}/`;
const WORDS_FILE_PATH = `${BASE_URL}assets/aistudio/words_c6d7bb1d.txt`;

export default function App() {
  const [phase, setPhase] = useState<StagePhase>('empty');
  const [daysPassed, setDaysPassed] = useState(0);
  const [spinCount, setSpinCount] = useState(0);
  const [glassFill, setGlassFill] = useState(0);
  const [isPouring, setIsPouring] = useState(false);
  const [maturationSettling, setMaturationSettling] = useState(false);
  const [confettiTrigger, setConfettiTrigger] = useState(0);
  const [showDayCounter, setShowDayCounter] = useState(true);

  const [words, setWords] = useState<string[]>([]);
  const [wordsLoaded, setWordsLoaded] = useState(false);
  const [wordsError, setWordsError] = useState(false);
  const [currentWord, setCurrentWord] = useState<string | null>(null);
  const [drawCount, setDrawCount] = useState(0);
  const [statusCue, setStatusCue] = useState<string | null>(null);

  const [reducedMotion, setReducedMotion] = useState(false);

  const timersRef = useRef<number[]>([]);

  const schedule = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    timersRef.current.push(id);
    return id;
  }, []);

  useEffect(() => {
    return () => {
      timersRef.current.forEach((id) => window.clearTimeout(id));
    };
  }, []);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(media.matches);
    const handler = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    media.addEventListener('change', handler);
    return () => media.removeEventListener('change', handler);
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch(WORDS_FILE_PATH)
      .then((res) => {
        if (!res.ok) throw new Error('Failed to load word list');
        return res.text();
      })
      .then((text) => {
        if (cancelled) return;
        const parsed = text
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean);
        setWords(parsed);
        setWordsLoaded(true);
      })
      .catch(() => {
        if (!cancelled) {
          setWordsError(true);
          setWordsLoaded(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const triggerPour = useCallback(() => {
    if (isPouring) return;
    if (glassFill > 0.05) {
      setStatusCue('Your glass is full — tap the glass to reveal a word!');
      return;
    }

    setStatusCue(null);
    setIsPouring(true);
    setPhase('pouring');
    soundEngine.playPour();

    schedule(() => {
      setGlassFill(0.82);
    }, reducedMotion ? 50 : 220);

    schedule(() => {
      setIsPouring(false);
      setPhase('matured');
    }, reducedMotion ? 260 : 1050);
  }, [glassFill, isPouring, reducedMotion, schedule]);

  const handleJarClick = useCallback(() => {
    if (phase === 'filling' || isPouring || maturationSettling) return;

    if (phase === 'empty') {
      setStatusCue(null);
      setPhase('filling');
      const dropCount = 12;
      for (let i = 0; i < dropCount; i++) {
        schedule(() => {
          soundEngine.playGrapeDrop(i);
        }, i * 85);
      }
      schedule(() => {
        setPhase('fermenting');
      }, reducedMotion ? 200 : 1350);
      return;
    }

    if (phase === 'fermenting' && daysPassed < TOTAL_DAYS) {
      setStatusCue(null);
      const nextDay = daysPassed + 1;
      setDaysPassed(nextDay);
      setSpinCount((c) => c + 1);
      soundEngine.playSpin(nextDay);

      if (nextDay === TOTAL_DAYS) {
        setMaturationSettling(true);
        schedule(() => {
          soundEngine.playMatured();
          setPhase('matured');
          setConfettiTrigger((n) => n + 1);
        }, 280);
        schedule(() => {
          setMaturationSettling(false);
        }, 650);
        schedule(() => {
          setShowDayCounter(false);
        }, 2200);
      }
      return;
    }

    if (daysPassed >= TOTAL_DAYS) {
      triggerPour();
    }
  }, [
    daysPassed,
    isPouring,
    maturationSettling,
    phase,
    reducedMotion,
    schedule,
    triggerPour,
  ]);

  const handleGlassClick = useCallback(() => {
    if (isPouring || daysPassed < TOTAL_DAYS) return;

    if (glassFill <= 0.05) {
      setStatusCue('Your glass is empty — tap the jar to refill it!');
      return;
    }

    if (!wordsLoaded || words.length === 0) {
      setStatusCue(
        wordsError
          ? 'Unable to read the word list file right now.'
          : 'Loading word list…'
      );
      return;
    }

    setStatusCue(null);
    soundEngine.playGlassWord();
    setConfettiTrigger((n) => n + 1);

    const uniqueCount = new Set(words).size;
    let picked = words[Math.floor(Math.random() * words.length)];
    if (uniqueCount > 1 && currentWord) {
      let guard = 0;
      while (picked === currentWord && guard < 10) {
        picked = words[Math.floor(Math.random() * words.length)];
        guard++;
      }
    }

    setCurrentWord(picked);
    setDrawCount((n) => n + 1);
    setGlassFill(0);
  }, [
    currentWord,
    daysPassed,
    glassFill,
    isPouring,
    words,
    wordsError,
    wordsLoaded,
  ]);

  let primaryInstruction = '';
  if (phase === 'empty') {
    primaryInstruction = 'Tap the jar in the center to fill it with juicy grapes!';
  } else if (phase === 'filling') {
    primaryInstruction = 'Filling the jar with fresh grapes…';
  } else if (phase === 'fermenting' && daysPassed === 0) {
    primaryInstruction = 'Give the jar a tap to spin it! Each spin passes a day.';
  } else if (phase === 'fermenting' && daysPassed < TOTAL_DAYS) {
    const left = TOTAL_DAYS - daysPassed;
    primaryInstruction = `Keep spinning! ${left} ${
      left === 1 ? 'day' : 'days'
    } left until wine time.`;
  } else if (isPouring) {
    primaryInstruction = 'Pouring sparkling grape wine into your glass…';
  } else if (glassFill > 0.05) {
    primaryInstruction = 'Tap the glass to sip and uncover a joyful word!';
  } else if (currentWord) {
    primaryInstruction = 'Glass is empty — tap the jar anytime to refill your glass!';
  } else {
    primaryInstruction = '21 days complete! Tap the jar to pour wine into the glass.';
  }

  return (
    <div
      className="min-h-screen flex flex-col text-[#2C1838]"
      style={{
        background:
          'linear-gradient(180deg, #CFE9FF 0%, #FFE7CC 34%, #FFF3DE 64%, #FCE7F3 100%)',
      }}
    >
      {/* Main Centered Playful 3D Stage */}
      <main className="flex-1 flex flex-col items-center justify-center py-6 w-full mx-auto">
        <h1 className="font-elegant text-3xl sm:text-5xl font-black tracking-[0.08em] text-[#DC2626] text-center mb-2 px-4 drop-shadow-[0_2px_0_rgba(255,255,255,0.8)]">
          SARVAM WINE
        </h1>

        {/* Day Counter strictly above the jar, visible ONLY after the 1st spin */}
        <div className="h-14 flex flex-col items-center justify-end mb-1 px-4">
          <AnimatePresence>
            {daysPassed >= 1 && showDayCounter && (
              <motion.div
                key="day-counter"
                initial={{ opacity: 0, y: 10, scale: 0.94 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0 }}
                transition={{
                  type: 'spring',
                  stiffness: 340,
                  damping: 22,
                }}
                className="flex items-center gap-2.5 text-center"
                aria-live="polite"
              >
                <span className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#7C3AED] tabular-nums">
                  {daysPassed} {daysPassed === 1 ? 'Day' : 'Days'} Passed
                </span>
                <span className="text-[#C4B2CD] font-semibold" aria-hidden="true">
                  ·
                </span>
                <span className="text-sm sm:text-base font-semibold text-[#6B5876] tabular-nums">
                  {daysPassed} of {TOTAL_DAYS}
                </span>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Full-Width Seamless 3D WebGL Jar & Day-21 Glass Stage */}
        <div className="relative w-full">
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-10 bg-gradient-to-b from-[#DFECFA] to-transparent z-10"
            aria-hidden="true"
          />
          <Vineyard3DStage
            phase={phase}
            daysPassed={daysPassed}
            spinCount={spinCount}
            glassFill={glassFill}
            isPouring={isPouring}
            confettiTrigger={confettiTrigger}
            reducedMotion={reducedMotion}
            onJarClick={handleJarClick}
            onGlassClick={handleGlassClick}
          />
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-[#FCE7F3] to-transparent z-10"
            aria-hidden="true"
          />
        </div>

        {/* Interactive Guidance */}
        <div className="mt-2 min-h-[44px] flex flex-col items-center justify-start text-center px-4">
          <p className="text-sm sm:text-base font-semibold text-[#3B2648]">
            {primaryInstruction}
          </p>
          {statusCue && (
            <p className="mt-1 text-xs sm:text-sm font-semibold text-[#E11D48]">
              {statusCue}
            </p>
          )}
        </div>

        {/* Playful Revealed Word Card */}
        <div className="mt-4 w-full max-w-[540px] min-h-[120px] flex items-center justify-center">
          <AnimatePresence mode="wait">
            {currentWord && (
              <motion.div
                key={`${drawCount}-${currentWord}`}
                initial={{ opacity: 0, y: 14, scale: 0.94 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.96 }}
                transition={{
                  type: 'spring',
                  stiffness: 320,
                  damping: 22,
                }}
                className="w-full px-8 py-6 rounded-2xl bg-[#FFFFFF] border-2 border-[#EADBC8] shadow-[0_14px_34px_rgba(124,58,237,0.08)] text-center"
              >
                <p className="text-sm sm:text-base font-medium text-[#6B5876] mb-1">
                  happiness is
                </p>
                <p
                  className="font-display text-2xl sm:text-4xl font-bold text-[#7C3AED] leading-snug"
                  style={{ textWrap: 'balance' }}
                >
                  {currentWord}
                </p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </main>
    </div>
  );
}
