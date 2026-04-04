import { useEffect, useRef, useState } from 'react';

const STEPS = [
  { id: 1, label: 'Input Validation' },
  { id: 2, label: 'Auth Check' },
  { id: 3, label: 'Policy Scan' },
  { id: 4, label: 'Safety Filter' },
  { id: 5, label: 'Output Guard' },
];

const STEP_DURATION_MS = 2800;
const PAUSE_AFTER_COMPLETE_MS = 3000;

export function GuardrailBar() {
  const [activeStep, setActiveStep] = useState(0); // 0 = not started, 1-5 = running, 6 = all done
  const [completedSteps, setCompletedSteps] = useState<Set<number>>(new Set());
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    function runStep(step: number) {
      if (step > 5) {
        // All done — pause then reset
        setActiveStep(6);
        timerRef.current = setTimeout(() => {
          setActiveStep(0);
          setCompletedSteps(new Set());
          // Start again after a beat
          timerRef.current = setTimeout(() => runStep(1), 800);
        }, PAUSE_AFTER_COMPLETE_MS);
        return;
      }

      setActiveStep(step);
      timerRef.current = setTimeout(() => {
        setCompletedSteps((prev) => new Set(prev).add(step));
        runStep(step + 1);
      }, STEP_DURATION_MS);
    }

    // Start the cycle
    timerRef.current = setTimeout(() => runStep(1), 1000);

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  return (
    <div
      style={{
        position: 'absolute',
        top: 10,
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 50,
        display: 'flex',
        alignItems: 'center',
        gap: 0,
        background: 'rgba(10, 10, 20, 0.88)',
        border: '2px solid #333348',
        padding: '8px 14px',
        boxShadow: '2px 2px 0px #0a0a14',
      }}
    >
      <span
        style={{
          fontSize: '16px',
          color: '#8080a0',
          marginRight: 12,
          fontWeight: 'bold',
          whiteSpace: 'nowrap',
        }}
      >
        GUARDRAIL
      </span>
      {STEPS.map((step, i) => {
        const isCompleted = completedSteps.has(step.id);
        const isActive = activeStep === step.id;
        const isPending = !isCompleted && !isActive;

        let borderColor = '#333348';
        let bgColor = 'rgba(30, 30, 50, 0.6)';
        let checkColor = '#555570';

        if (isActive) {
          borderColor = '#f0c040';
          bgColor = 'rgba(240, 192, 64, 0.1)';
          checkColor = '#f0c040';
        } else if (isCompleted) {
          borderColor = '#40e070';
          bgColor = 'rgba(64, 224, 112, 0.08)';
          checkColor = '#40e070';
        }

        return (
          <div key={step.id} style={{ display: 'flex', alignItems: 'center' }}>
            {/* Connector line */}
            {i > 0 && (
              <div
                style={{
                  width: 20,
                  height: 2,
                  background: completedSteps.has(STEPS[i - 1].id) ? '#40e070' : '#333348',
                  transition: 'background 0.3s',
                }}
              />
            )}
            {/* Step box */}
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 3,
                padding: '6px 10px',
                border: `2px solid ${borderColor}`,
                background: bgColor,
                minWidth: 80,
                transition: 'border-color 0.3s, background 0.3s',
                position: 'relative',
              }}
            >
              {/* Step number + check */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                  fontSize: '14px',
                  fontWeight: 'bold',
                  color: checkColor,
                  transition: 'color 0.3s',
                }}
              >
                {isCompleted ? (
                  <span style={{ fontSize: '16px' }}>&#10003;</span>
                ) : (
                  <span
                    style={{
                      width: 14,
                      height: 14,
                      border: `2px solid ${isPending ? '#444460' : checkColor}`,
                      display: 'inline-block',
                      background: isPending ? 'transparent' : 'rgba(255,255,255,0.05)',
                      transition: 'border-color 0.3s',
                    }}
                  />
                )}
                <span>Step {step.id}</span>
              </div>
              {/* Progress bar for active step */}
              {isActive && <ActiveProgress durationMs={STEP_DURATION_MS} />}
            </div>
          </div>
        );
      })}
      {/* Final status */}
      <div
        style={{
          marginLeft: 12,
          fontSize: '16px',
          fontWeight: 'bold',
          color: activeStep === 6 ? '#40e070' : '#555570',
          whiteSpace: 'nowrap',
          transition: 'color 0.3s',
        }}
      >
        {activeStep === 6 ? 'PASS' : activeStep === 0 ? 'IDLE' : `${completedSteps.size}/5`}
      </div>
    </div>
  );
}

/** A small progress bar that fills over durationMs then resets */
function ActiveProgress({ durationMs }: { durationMs: number }) {
  const [pct, setPct] = useState(0);
  const startRef = useRef(performance.now());

  useEffect(() => {
    startRef.current = performance.now();
    let rafId = 0;
    const tick = () => {
      const elapsed = performance.now() - startRef.current;
      setPct(Math.min(100, (elapsed / durationMs) * 100));
      if (elapsed < durationMs) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [durationMs]);

  return (
    <div
      style={{
        width: '100%',
        height: 3,
        background: '#1a1a2e',
        marginTop: 2,
      }}
    >
      <div
        style={{
          width: `${pct}%`,
          height: '100%',
          background: '#f0c040',
        }}
      />
    </div>
  );
}
