'use client';

import { useEffect, useState } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  CloudDrizzle,
  CloudLightning,
  CloudRain,
  Sun,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { BookmarkItem, RouteAnalysis, RouteData } from '@/lib/types';

interface VerdictCardProps {
  route: RouteData;
  analysis: RouteAnalysis | null;
  isAnalyzing: boolean;
  matchedBookmark: BookmarkItem | null;
  onToggleSaveBookmark: () => void;
  onCloseRoute: () => void;
}

export default function VerdictCard({
  route,
  analysis,
  isAnalyzing,
  matchedBookmark,
  onToggleSaveBookmark,
  onCloseRoute,
}: VerdictCardProps) {
  const [isSpeaking, setIsSpeaking] = useState(false);

  // Stop speech when unmounting or route closes
  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [route.destinationLabel]);

  const handleVoiceBriefing = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || !analysis) return;

    if (isSpeaking) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
      return;
    }

    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(analysis.voiceText);
    utter.lang = 'id-ID';
    utter.rate = 1.03;
    utter.pitch = 1.0;

    // Prefer Indonesian voice if available
    const voices = window.speechSynthesis.getVoices();
    const idVoice = voices.find((v) => v.lang.toLowerCase().startsWith('id'));
    if (idVoice) utter.voice = idVoice;

    utter.onstart = () => setIsSpeaking(true);
    utter.onend = () => setIsSpeaking(false);
    utter.onerror = () => setIsSpeaking(false);

    window.speechSynthesis.speak(utter);
  };

  const verdict = analysis?.verdict ?? 'clear';

  const VerdictIcon =
    verdict === 'heavy'
      ? CloudLightning
      : verdict === 'moderate'
        ? CloudRain
        : verdict === 'drizzle'
          ? CloudDrizzle
          : Sun;

  return (
    <section
      className={`verdict-card verdict-${verdict}`}
      aria-label="Kesimpulan Kondisi Rute"
    >
      <div className="verdict-top">
        <div className="verdict-title-group">
          <div className={`verdict-icon-box verdict-${verdict}`}>
            <VerdictIcon size={19} />
          </div>
          <div className="verdict-heading">
            <div className="verdict-headline-row">
              <strong className="verdict-headline">
                {isAnalyzing && !analysis ? 'Membaca piksel radar...' : analysis?.headline || 'Menganalisis...'}
              </strong>
              {analysis && (
                <span className="verdict-dbz-pill">
                  {analysis.maxDbz} dBZ{analysis.dataSource === 'hybrid' ? ' · Hybrid' : ''}
                </span>
              )}
            </div>
            <span className="verdict-dest">Ke {route.destinationLabel}</span>
          </div>
        </div>

        <button
          type="button"
          className="btn-ghost-icon"
          onClick={onCloseRoute}
          aria-label="Tutup rute"
        >
          <X size={16} />
        </button>
      </div>

      {analysis && (
        <>
          <p className="verdict-summary">{analysis.summary}</p>

          <div className="verdict-footer">
            <div className="verdict-metrics">
              <span>{analysis.distanceKm} km</span>
              <span className="metric-sep">·</span>
              <span>{analysis.durationMin} mnt</span>
              <span className="metric-sep">·</span>
              <span>Hujan {analysis.rainPercent}%</span>
            </div>

            <div className="verdict-actions">
              <button
                id="btn-save-bookmark"
                type="button"
                className={`verdict-btn ${matchedBookmark?.is_pinned ? 'is-pinned' : ''}`}
                onClick={onToggleSaveBookmark}
                title={matchedBookmark?.is_pinned ? 'Tersimpan (Disematkan)' : 'Simpan & sematkan tujuan'}
              >
                {matchedBookmark?.is_pinned ? <BookmarkCheck size={14} /> : <Bookmark size={14} />}
                <span>{matchedBookmark?.is_pinned ? 'Disimpan' : 'Simpan'}</span>
              </button>

              <button
                id="btn-voice-briefing"
                type="button"
                className={`verdict-btn verdict-btn-voice ${isSpeaking ? 'is-speaking' : ''}`}
                onClick={handleVoiceBriefing}
                title="Bacakan kondisi rute (Bahasa Indonesia)"
              >
                {isSpeaking ? <VolumeX size={14} /> : <Volume2 size={14} />}
                <span>{isSpeaking ? 'Stop' : 'Bacakan'}</span>
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
