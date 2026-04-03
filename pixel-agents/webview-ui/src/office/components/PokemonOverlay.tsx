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

  // Group sub-agents by parent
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

      const progressPct = sub.progress ?? 0;
      const hasProgress = sub.progress !== undefined && sub.progress > 0;
      const progressColor =
        progressPct < 50 ? '#f0c040' : progressPct < 85 ? '#80d040' : '#40e070';

      elements.push(
        <div
          key={sub.id}
          style={{
            position: 'absolute',
            left: screenX,
            top: screenY,
            zIndex: 45,
            pointerEvents: 'auto',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 0,
          }}
          title={`${sub.label}: ${sub.activity || 'Idle'}`}
        >
          {/* Name tag + progress bar ABOVE sprite */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 2,
              marginBottom: 2,
            }}
          >
            <div
              style={{
                fontSize: '12px',
                fontWeight: 'bold',
                color: '#d0b0ff',
                background: 'rgba(10, 10, 20, 0.9)',
                border: `1px solid ${sub.activity ? '#7c4dff' : '#333348'}`,
                padding: '1px 6px',
                whiteSpace: 'nowrap',
                borderRadius: 0,
                textAlign: 'center',
              }}
            >
              {sub.label}
            </div>
            {hasProgress && (
              <div
                style={{
                  width: spriteSize * 0.8,
                  height: 4,
                  background: '#1a1a2e',
                  border: '1px solid #333348',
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
                  fontSize: '10px',
                  color: '#a0a0b0',
                  background: 'rgba(10, 10, 20, 0.85)',
                  padding: '0px 4px',
                  whiteSpace: 'nowrap',
                  maxWidth: 100,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  borderRadius: 0,
                }}
              >
                {sub.activity}
              </div>
            )}
          </div>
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
        </div>,
      );
    });
  }

  return <>{elements}</>;
}
