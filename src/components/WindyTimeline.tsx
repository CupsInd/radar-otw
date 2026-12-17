'use client';

import { Pause, Play } from 'lucide-react';
import { formatWibTime } from '@/lib/rainviewer';
import type { RadarFrame } from '@/lib/types';

interface WindyTimelineProps {
  frames: RadarFrame[];
  activeIndex: number;
  liveIndex: number;
  isPlaying: boolean;
  onChangeIndex: (index: number) => void;
  onTogglePlay: () => void;
}

export default function WindyTimeline({
  frames,
  activeIndex,
  liveIndex,
  isPlaying,
  onChangeIndex,
  onTogglePlay,
}: WindyTimelineProps) {
  if (frames.length === 0) {
    return (
      <div className="windy-dock">
        <div className="windy-loading">Memuat timeline radar RainViewer...</div>
      </div>
    );
  }

  const maxIdx = Math.max(1, frames.length - 1);
  const clampedIdx = Math.min(maxIdx, Math.max(0, activeIndex));
  const current = frames[clampedIdx];

  const thumbPercent = (clampedIdx / maxIdx) * 100;
  const livePercent = (Math.min(maxIdx, Math.max(0, liveIndex)) / maxIdx) * 100;

  const capsuleText = current.isLive
    ? `LIVE · ${formatWibTime(current.time)}`
    : current.offsetMinutes > 0
      ? `+${current.offsetMinutes}m · ${formatWibTime(current.time)}`
      : `${current.offsetMinutes}m · ${formatWibTime(current.time)}`;

  return (
    <div className="windy-dock" role="region" aria-label="Timeline Radar Hujan">
      <div className="windy-main-row">
        <button
          id="btn-timeline-play"
          type="button"
          className={`windy-play-btn ${isPlaying ? 'is-playing' : ''}`}
          onClick={onTogglePlay}
          aria-label={isPlaying ? 'Jeda animasi radar' : 'Putar animasi radar'}
        >
          {isPlaying ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
        </button>

        <div className="windy-slider-wrap">
          {/* Floating yellow Windy-style time capsule */}
          <div
            className="windy-capsule"
            style={{
              left: `clamp(52px, ${thumbPercent}%, calc(100% - 52px))`,
            }}
          >
            {capsuleText}
          </div>

          {/* Track visual with history (left) + LIVE dot + nowcast forecast (right) */}
          <div className="windy-track-visual">
            <div className="windy-track-history" style={{ width: `${livePercent}%` }} />
            <div
              className="windy-track-nowcast"
              style={{ left: `${livePercent}%`, width: `${100 - livePercent}%` }}
            />
            <div
              className="windy-track-progress"
              style={{ width: `${thumbPercent}%` }}
            />

            {/* LIVE marker dot */}
            <button
              type="button"
              className="windy-live-dot"
              style={{ left: `${livePercent}%` }}
              onClick={() => onChangeIndex(liveIndex)}
              title="Kembali ke titik LIVE"
              aria-label="Kembali ke titik LIVE"
            />
          </div>

          {/* Native accessible range slider */}
          <input
            id="slider-radar-timeline"
            type="range"
            min={0}
            max={maxIdx}
            step={1}
            value={clampedIdx}
            onChange={(e) => onChangeIndex(Number(e.target.value))}
            className="windy-range-input"
            aria-label="Geser waktu radar hujan"
          />

          {/* Track axis labels */}
          <div className="windy-axis-labels">
            <span>{frames[0].offsetMinutes} mnt</span>
            {frames[maxIdx].offsetMinutes > 0 && (
              <span
                className="windy-axis-live"
                style={{ left: `${livePercent}%` }}
                onClick={() => onChangeIndex(liveIndex)}
              >
                LIVE
              </span>
            )}
            <span
              className={frames[maxIdx].offsetMinutes <= 0 ? 'windy-axis-live-right' : undefined}
              onClick={frames[maxIdx].offsetMinutes <= 0 ? () => onChangeIndex(liveIndex) : undefined}
            >
              {frames[maxIdx].offsetMinutes > 0
                ? `+${frames[maxIdx].offsetMinutes} mnt`
                : 'LIVE'}
            </span>
          </div>
        </div>
      </div>

      {/* Thin dBZ color legend bar */}
      <div className="dbz-legend-row" aria-label="Legenda intensitas hujan dBZ">
        <span className="dbz-legend-label">dBZ</span>
        <div className="dbz-legend-bar" />
        <div className="dbz-legend-ticks">
          <span>Ringan</span>
          <span>Sedang</span>
          <span>Lebat</span>
          <span>Badai</span>
        </div>
      </div>
    </div>
  );
}
