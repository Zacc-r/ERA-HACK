import { useEffect, useRef, useState } from 'react';

import { CHARACTER_SITTING_OFFSET_PX } from '../../constants.js';
import type { OfficeState } from '../engine/officeState.js';
import { CharacterState, TILE_SIZE } from '../types.js';

export interface PokemonSubAgent {
  /** Unique ID */
  id: string;
  /** Parent agent ID (must match a character in officeState) */
  parentAgentId: number;
  /** Pokemon name (matches sprite filename) */
  pokemon: string;
  /** Display name */
  label: string;
  /** Sprite image URL */
  spriteUrl: string;
  /** Offset from parent: -1 = left, 1 = right */
  side: -1 | 1;
  /** Current activity text */
  activity?: string;
  /** Progress 0-100, or undefined if none */
  progress?: number;
  /** Thought bubble text (dreaming/thinking) */
  thought?: string;
}

interface PokemonOverlayProps {
  officeState: OfficeState;
  pokemonSubAgents: PokemonSubAgent[];
  containerRef: React.RefObject<HTMLDivElement | null>;
  zoom: number;
  panRef: React.RefObject<{ x: number; y: number }>;
}

const POKEMON_OFFSET_X = 20;
const POKEMON_OFFSET_Y = 4;

/** Thought bubble with trailing dots, like a comic dream bubble */
function ThoughtBubble({ text }: { text: string }) {
  return (
    <div
      style={{
        position: 'absolute',
        bottom: '100%',
        left: '50%',
        transform: 'translateX(-30%)',
        marginBottom: 6,
        pointerEvents: 'none',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-start',
      }}
    >
      {/* Main bubble */}
      <div
        style={{
          background: '#fff',
          color: '#1a1a2e',
          fontSize: '13px',
          fontWeight: 'bold',
          padding: '4px 10px',
          borderRadius: 12,
          border: '2px solid #aaa',
          boxShadow: '1px 1px 0px #888',
          maxWidth: 150,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}
      >
        {text}
      </div>
      {/* Trailing dots (thought trail) */}
      <div style={{ display: 'flex', gap: 3, marginLeft: 6, marginTop: 2 }}>
        <div
          style={{
            width: 6,
            height: 6,
            borderRadius: '50%',
            background: '#fff',
            border: '1px solid #aaa',
          }}
        />
        <div
          style={{
            width: 4,
            height: 4,
            borderRadius: '50%',
            background: '#fff',
            border: '1px solid #aaa',
            marginTop: 2,
          }}
        />
      </div>
    </div>
  );
}

function PokemonItem({
  sub,
  screenX,
  screenY,
  spriteSize,
}: {
  sub: PokemonSubAgent;
  screenX: number;
  screenY: number;
  spriteSize: number;
}) {
  const [hovered, setHovered] = useState(false);

  const progressPct = sub.progress ?? 0;
  const hasProgress = sub.progress !== undefined && sub.progress > 0;
  const progressColor =
    progressPct < 50 ? '#f0c040' : progressPct < 85 ? '#80d040' : '#40e070';

  return (
    <div
      style={{
        position: 'absolute',
        left: screenX,
        top: screenY,
        // Hovered items get max z-index so tooltip is never blocked
        zIndex: hovered ? 9999 : 45,
        pointerEvents: 'auto',
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {/* Thought bubble — always visible when thinking */}
      {!hovered && sub.thought && <ThoughtBubble text={sub.thought} />}

      {/* Tooltip — only on hover, top layer */}
      {hovered && (
        <div
          style={{
            position: 'absolute',
            bottom: '100%',
            left: '50%',
            transform: 'translateX(-50%)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 3,
            marginBottom: 3,
            pointerEvents: 'none',
            zIndex: 9999,
          }}
        >
          <div
            style={{
              fontSize: '18px',
              fontWeight: 'bold',
              color: '#d0b0ff',
              background: 'rgba(10, 10, 20, 0.95)',
              border: `2px solid ${sub.activity ? '#7c4dff' : '#444460'}`,
              padding: '2px 10px',
              whiteSpace: 'nowrap',
              borderRadius: 0,
              textAlign: 'center',
              boxShadow: '2px 2px 0px #0a0a14',
            }}
          >
            {sub.label}
          </div>
          {hasProgress && (
            <div
              style={{
                width: spriteSize,
                height: 5,
                background: '#1a1a2e',
                border: '1px solid #444460',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${progressPct}%`,
                  height: '100%',
                  background: progressColor,
                  transition: 'width 0.3s',
                }}
              />
            </div>
          )}
          {sub.activity && (
            <div
              style={{
                fontSize: '14px',
                color: '#b0b0c0',
                background: 'rgba(10, 10, 20, 0.95)',
                border: '1px solid #444460',
                padding: '1px 8px',
                whiteSpace: 'nowrap',
                maxWidth: 160,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                borderRadius: 0,
                boxShadow: '2px 2px 0px #0a0a14',
              }}
            >
              {sub.activity}
            </div>
          )}
          {sub.thought && (
            <div
              style={{
                fontSize: '13px',
                color: '#e0d0ff',
                background: 'rgba(60, 40, 100, 0.95)',
                border: '1px solid #7c4dff',
                padding: '2px 8px',
                whiteSpace: 'nowrap',
                maxWidth: 180,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                borderRadius: 0,
                fontStyle: 'italic',
                boxShadow: '2px 2px 0px #0a0a14',
              }}
            >
              {sub.thought}
            </div>
          )}
        </div>
      )}
      {/* Sprite */}
      <img
        src={sub.spriteUrl}
        alt={sub.pokemon}
        width={spriteSize}
        height={spriteSize}
        style={{
          imageRendering: 'pixelated',
          filter: sub.activity ? 'drop-shadow(0 0 3px #40e070)' : 'brightness(0.7)',
          transition: 'filter 0.3s',
        }}
      />
    </div>
  );
}

export function PokemonOverlay({
  officeState,
  pokemonSubAgents,
  containerRef,
  zoom,
  panRef,
}: PokemonOverlayProps) {
  const [, setTick] = useState(0);
  const bobTimerRef = useRef(0);

  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    const tick = () => {
      const now = performance.now();
      bobTimerRef.current += (now - lastTime) / 1000;
      lastTime = now;
      setTick((n) => n + 1);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const el = containerRef.current;
  if (!el) return null;

  const rect = el.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const canvasW = Math.round(rect.width * dpr);
  const canvasH = Math.round(rect.height * dpr);
  const layout = officeState.getLayout();
  const mapW = layout.cols * TILE_SIZE * zoom;
  const mapH = layout.rows * TILE_SIZE * zoom;
  const deviceOffsetX = Math.floor((canvasW - mapW) / 2) + Math.round(panRef.current.x);
  const deviceOffsetY = Math.floor((canvasH - mapH) / 2) + Math.round(panRef.current.y);

  const spriteSize = Math.max(40, Math.round((32 * zoom) / dpr));

  const byParent = new Map<number, PokemonSubAgent[]>();
  for (const sub of pokemonSubAgents) {
    const list = byParent.get(sub.parentAgentId) ?? [];
    list.push(sub);
    byParent.set(sub.parentAgentId, list);
  }

  const elements: React.ReactNode[] = [];

  for (const [parentId, subs] of byParent) {
    const parentCh = officeState.characters.get(parentId);
    if (!parentCh) continue;
    if (parentCh.matrixEffect === 'despawn') continue;

    const sittingOffset = parentCh.state === CharacterState.TYPE ? CHARACTER_SITTING_OFFSET_PX : 0;
    const parentScreenX = (deviceOffsetX + parentCh.x * zoom) / dpr;
    const parentScreenY =
      (deviceOffsetY + (parentCh.y + sittingOffset + POKEMON_OFFSET_Y) * zoom) / dpr;
    const radius = ((POKEMON_OFFSET_X * zoom) / dpr) * (1 + subs.length * 0.12);

    subs.forEach((sub, i) => {
      const angleStart = -Math.PI * 0.8;
      const angleEnd = Math.PI * 0.8;
      const angle =
        subs.length === 1 ? 0 : angleStart + (angleEnd - angleStart) * (i / (subs.length - 1));
      const bobOffset = Math.sin(bobTimerRef.current * 2.5 + i * 1.2) * 2.5;
      const screenX = parentScreenX + Math.sin(angle) * radius - spriteSize / 2;
      const screenY = parentScreenY + Math.cos(angle) * radius * 0.6 - spriteSize + bobOffset;

      elements.push(
        <PokemonItem
          key={sub.id}
          sub={sub}
          screenX={screenX}
          screenY={screenY}
          spriteSize={spriteSize}
        />,
      );
    });
  }

  return <>{elements}</>;
}
