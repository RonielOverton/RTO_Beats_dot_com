"use client";

import { useEffect, useRef, useState } from "react";
import type { SanityTrack } from "@/sanity/lib/types";

interface AlbumTrackPlayerProps {
  tracks: SanityTrack[];
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
}

function toAudioProxyUrl(url: string): string {
  return `/api/audio?src=${encodeURIComponent(url)}`;
}

const WAVEFORM_BARS = 120;

export function AlbumTrackPlayer({ tracks }: AlbumTrackPlayerProps) {
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.9);
  const [waveformLoading, setWaveformLoading] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const peaksRef = useRef<Float32Array | null>(null);
  const rafRef = useRef<number | null>(null);
  const currentTimeRef = useRef(0);
  const durationRef = useRef(0);
  const isPlayingRef = useRef(false);

  const lastNonZeroVolumeRef = useRef(0.9);
  const activeKeyRef = useRef(activeKey);
  const tracksRef = useRef(tracks);
  const volumeRef = useRef(volume);

  useEffect(() => { activeKeyRef.current = activeKey; }, [activeKey]);
  useEffect(() => { tracksRef.current = tracks; }, [tracks]);
  useEffect(() => {
    volumeRef.current = volume;
    if (volume > 0) lastNonZeroVolumeRef.current = volume;
  }, [volume]);
  useEffect(() => { currentTimeRef.current = currentTime; }, [currentTime]);
  useEffect(() => { durationRef.current = duration; }, [duration]);
  useEffect(() => { isPlayingRef.current = isPlaying; }, [isPlaying]);

  const drawCanvas = () => {
    const canvas = canvasRef.current;
    const peaks = peaksRef.current;
    if (!canvas) return;

    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, w, h);

    const progress = durationRef.current > 0
      ? Math.max(0, Math.min(1, currentTimeRef.current / durationRef.current))
      : 0;

    if (!peaks || peaks.length === 0) {
      ctx.fillStyle = "rgba(255,255,255,0.06)";
      ctx.fillRect(0, Math.floor(h / 2) - 1, w, 2);
      return;
    }

    const barCount = peaks.length;
      const barW = Math.max(1, Math.floor((w / barCount) * 0.22));
    const gap = (w - barW * barCount) / Math.max(1, barCount - 1);
    const maxBarH = h * 0.82;
    const minBarH = Math.max(2 * dpr, 3);
    const playedX = progress * w;

    for (let i = 0; i < barCount; i++) {
      const x = i * (barW + gap);
      const barH = Math.max(minBarH, peaks[i] * maxBarH);
      const y = (h - barH) / 2;

      const played = x + barW < playedX;
      const current = x <= playedX && x + barW >= playedX;

      if (played) {
        ctx.fillStyle = "rgba(251,191,36,0.90)";
      } else if (current) {
        ctx.fillStyle = "rgba(251,191,36,1)";
      } else {
        ctx.fillStyle = "rgba(255,255,255,0.18)";
      }

      ctx.beginPath();
      const r = Math.min(barW / 2, 2 * dpr);
      ctx.roundRect(x, y, barW, barH, r);
      ctx.fill();
    }

    if (progress > 0 && progress < 1) {
      ctx.fillStyle = "rgba(251,191,36,0.95)";
      ctx.fillRect(Math.floor(playedX) - Math.max(1, dpr), 0, Math.max(1, Math.round(dpr * 1.5)), h);
    }
  };

  const startRaf = () => {
    const tick = () => {
      drawCanvas();
      if (isPlayingRef.current) {
        rafRef.current = requestAnimationFrame(tick);
      }
    };
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(tick);
  };

  const stopRaf = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  };

  const loadWaveform = async (url: string) => {
    setWaveformLoading(true);
    peaksRef.current = null;
    drawCanvas();
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error("fetch failed");
      const arrayBuffer = await res.arrayBuffer();
      const audioCtx = new AudioContext();
      const buffer = await audioCtx.decodeAudioData(arrayBuffer);
      await audioCtx.close();

      const channelData = buffer.getChannelData(0);
      const blockSize = Math.floor(channelData.length / WAVEFORM_BARS);
      const peaks = new Float32Array(WAVEFORM_BARS);
      let globalMax = 0;

      for (let i = 0; i < WAVEFORM_BARS; i++) {
        let peak = 0;
        const start = i * blockSize;
        for (let j = 0; j < blockSize; j++) {
          const abs = Math.abs(channelData[start + j] ?? 0);
          if (abs > peak) peak = abs;
        }
        peaks[i] = peak;
        if (peak > globalMax) globalMax = peak;
      }

      if (globalMax > 0) {
        for (let i = 0; i < WAVEFORM_BARS; i++) peaks[i] /= globalMax;
      }

      peaksRef.current = peaks;
      drawCanvas();
    } catch {
      // silent
    } finally {
      setWaveformLoading(false);
    }
  };

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const handlePlay = () => {
      setIsPlaying(true);
      isPlayingRef.current = true;
      startRaf();
    };

    const handlePause = () => {
      setIsPlaying(false);
      isPlayingRef.current = false;
      stopRaf();
      drawCanvas();
    };

    const handleTimeUpdate = () => {
      const t = audio.currentTime || 0;
      setCurrentTime(t);
      currentTimeRef.current = t;
    };

    const handleMetadata = () => {
      const d = Number.isFinite(audio.duration) ? audio.duration : 0;
      setDuration(d);
      durationRef.current = d;
    };

    const handleEnded = async () => {
      const playable = tracksRef.current.filter((t) => t.audioUrl);
      const idx = playable.findIndex(
        (t) => (t._key ?? t.title) === activeKeyRef.current,
      );
      const next = playable[idx + 1];

      if (!next?.audioUrl) {
        setIsPlaying(false);
        isPlayingRef.current = false;
        setCurrentTime(0);
        return;
      }

      const nextKey = next._key ?? next.title;
      const nextUrl = toAudioProxyUrl(next.audioUrl);

      setActiveKey(nextKey);
      setCurrentTime(0);
      currentTimeRef.current = 0;
      setDuration(0);
      durationRef.current = 0;

      audio.src = nextUrl;
      audio.currentTime = 0;
      audio.volume = volumeRef.current;
      void audio.play().catch(() => {});
      void loadWaveform(nextUrl);
    };

    const handleError = () => {
      setIsPlaying(false);
      isPlayingRef.current = false;
      setCurrentTime(0);
      setDuration(0);
      stopRaf();
    };

    audio.addEventListener("play", handlePlay);
    audio.addEventListener("pause", handlePause);
    audio.addEventListener("timeupdate", handleTimeUpdate);
    audio.addEventListener("loadedmetadata", handleMetadata);
    audio.addEventListener("durationchange", handleMetadata);
    audio.addEventListener("ended", handleEnded);
    audio.addEventListener("error", handleError);

    return () => {
      audio.removeEventListener("play", handlePlay);
      audio.removeEventListener("pause", handlePause);
      audio.removeEventListener("timeupdate", handleTimeUpdate);
      audio.removeEventListener("loadedmetadata", handleMetadata);
      audio.removeEventListener("durationchange", handleMetadata);
      audio.removeEventListener("ended", handleEnded);
      audio.removeEventListener("error", handleError);
      stopRaf();
    };
  }, []);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = volume;
  }, [volume]);

  useEffect(() => {
    if (!isPlaying) drawCanvas();
  }, [currentTime]);

  const selectTrack = async (track: SanityTrack, playbackUrl: string | null) => {
    if (!playbackUrl) return;
    const audio = audioRef.current;
    if (!audio) return;

    const key = track._key ?? track.title;

    if (activeKeyRef.current === key) {
      if (audio.paused) {
        void audio.play().catch(() => {});
      } else {
        audio.pause();
      }
      return;
    }

    setActiveKey(key);
    setCurrentTime(0);
    currentTimeRef.current = 0;
    setDuration(0);
    durationRef.current = 0;

    audio.src = playbackUrl;
    audio.currentTime = 0;
    audio.volume = volumeRef.current;
    void audio.play().catch(() => {});
    void loadWaveform(playbackUrl);
  };

  const seekFromWaveform = (event: React.MouseEvent<HTMLDivElement>) => {
    const audio = audioRef.current;
    const target = event.currentTarget;
    const playableDuration = durationRef.current || audio?.duration || 0;

    if (!audio || !Number.isFinite(playableDuration) || playableDuration <= 0) {
      return;
    }

    const bounds = target.getBoundingClientRect();
    if (bounds.width <= 0) return;

    const offsetX = event.clientX - bounds.left;
    const progress = Math.max(0, Math.min(1, offsetX / bounds.width));
    const nextTime = playableDuration * progress;

    audio.currentTime = nextTime;
    currentTimeRef.current = nextTime;
    setCurrentTime(nextTime);
    drawCanvas();
  };

  const toggleMute = () => {
    setVolume((prev) => {
      if (prev <= 0.001) return Math.max(0.2, lastNonZeroVolumeRef.current);
      return 0;
    });
  };

  return (
    <section
      className="mt-12 rounded-2xl border border-white/10 bg-zinc-950/70 p-6 md:p-8"
      aria-labelledby="album-tracklist-heading"
    >
      <h2
        id="album-tracklist-heading"
        className="mb-5 text-xs uppercase tracking-[0.3em] text-zinc-500"
      >
        Tracklist
      </h2>

      <ol className="divide-y divide-white/5">
        {tracks.map((track, index) => {
          const key = track._key ?? track.title;
          const rawAudioUrl = track.audioUrl;
          const playbackUrl = rawAudioUrl ? toAudioProxyUrl(rawAudioUrl) : null;
          const isActive = activeKey === key;
          const hasAudio = Boolean(playbackUrl);

          return (
            <li
              key={key}
              className={`group rounded-lg transition-colors ${hasAudio ? "cursor-pointer" : ""} ${
                isActive ? "bg-amber-200/5" : "hover:bg-white/5"
              }`}
            >
              <div
                role={hasAudio ? "button" : undefined}
                tabIndex={hasAudio ? 0 : undefined}
                aria-label={
                  hasAudio
                    ? `${isActive && isPlaying ? "Pause" : "Play"} ${track.title}`
                    : undefined
                }
                onClick={() => { void selectTrack(track, playbackUrl); }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    void selectTrack(track, playbackUrl);
                  }
                }}
                className="flex items-center justify-between gap-4 px-3 py-3.5"
              >
                <div className="flex min-w-0 items-center gap-4">
                  <span className="flex w-6 shrink-0 items-center justify-center">
                    {hasAudio ? (
                      <span className="text-zinc-600 transition group-hover:text-amber-300" aria-hidden="true">
                        {isActive && isPlaying ? (
                          <svg className="h-3 w-3" viewBox="0 0 16 16" fill="currentColor">
                            <path d="M4 2.5h3v11H4v-11zm5 0h3v11H9v-11z" />
                          </svg>
                        ) : (
                          <svg className="h-3 w-3" viewBox="0 0 16 16" fill="currentColor">
                            <path d="M3 2.5l10 5.5-10 5.5V2.5z" />
                          </svg>
                        )}
                      </span>
                    ) : (
                      <span className="text-right text-xs tabular-nums text-zinc-600">
                        {track.trackNumber ?? index + 1}
                      </span>
                    )}
                  </span>
                  <div className="min-w-0">
                    <p className={`truncate font-medium ${isActive ? "text-amber-100" : "text-zinc-100"}`}>
                      {track.title}
                    </p>
                    {track.featuring && track.featuring.length > 0 && (
                      <p className="text-xs text-zinc-500">ft. {track.featuring.join(", ")}</p>
                    )}
                  </div>
                </div>
                <span className="shrink-0 text-xs tabular-nums text-zinc-500">
                  {isActive && duration > 0 ? formatTime(duration) : (track.duration ?? "")}
                </span>
              </div>

              {isActive && playbackUrl && (
                <div
                  className="space-y-3 px-3 pb-4"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div
                    className="relative h-16 w-full cursor-pointer overflow-hidden rounded-lg border border-white/10 bg-zinc-900/70"
                    onClick={seekFromWaveform}
                    role="slider"
                    aria-label="Seek track position"
                    aria-valuemin={0}
                    aria-valuemax={Math.round(duration)}
                    aria-valuenow={Math.round(currentTime)}
                    aria-valuetext={`${formatTime(currentTime)} of ${formatTime(duration)}`}
                  >
                    <canvas ref={canvasRef} className="h-full w-full" aria-label="Track waveform" />
                    {waveformLoading && (
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                        <span className="text-[10px] uppercase tracking-widest text-zinc-600">Loading waveform</span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-3 text-[11px] text-zinc-400">
                    <span className="tabular-nums">{formatTime(currentTime)}</span>
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => { const a = audioRef.current; if (a) void a.play().catch(() => {}); }}
                        className={`inline-flex h-8 w-8 items-center justify-center rounded-full border transition ${
                          isPlaying
                            ? "border-white/15 bg-zinc-900/70 text-zinc-400 hover:border-white/30"
                            : "border-amber-200/45 bg-amber-200/12 text-amber-100 hover:border-amber-100/70"
                        }`}
                        aria-label="Play"
                      >
                        <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                          <path d="M3 2.5l10 5.5-10 5.5V2.5z" />
                        </svg>
                      </button>
                      <button
                        type="button"
                        onClick={() => { const a = audioRef.current; if (a) a.pause(); }}
                        className={`inline-flex h-8 w-8 items-center justify-center rounded-full border transition ${
                          isPlaying
                            ? "border-amber-200/45 bg-amber-200/12 text-amber-100 hover:border-amber-100/70"
                            : "border-white/15 bg-zinc-900/70 text-zinc-400 hover:border-white/30"
                        }`}
                        aria-label="Pause"
                      >
                        <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                          <path d="M4 2.5h3v11H4v-11zm5 0h3v11H9v-11z" />
                        </svg>
                      </button>
                    </div>
                    <span className="tabular-nums">{formatTime(duration)}</span>
                  </div>

                  <div className="flex justify-end">
                    <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-zinc-900/90 px-2 py-1.5 shadow-lg shadow-black/25">
                      <button
                        type="button"
                        onClick={toggleMute}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-full text-zinc-300 transition hover:bg-white/10 hover:text-amber-200"
                        aria-label={volume <= 0.001 ? "Unmute" : "Mute"}
                      >
                        {volume <= 0.001 ? (
                          <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M11 5 6 9H3v6h3l5 4V5zM22 9l-6 6M16 9l6 6" />
                          </svg>
                        ) : volume < 0.5 ? (
                          <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M11 5 6 9H3v6h3l5 4V5zM15.5 12c0-1.2-.5-2.3-1.4-3.1" />
                          </svg>
                        ) : (
                          <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M11 5 6 9H3v6h3l5 4V5zM15.5 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" />
                          </svg>
                        )}
                      </button>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.01}
                        value={volume}
                        onChange={(e) => setVolume(Number(e.target.value))}
                        aria-label="Volume"
                        className="media-progress h-1.5 w-24 cursor-pointer appearance-none rounded-full bg-zinc-800 md:w-32"
                        style={{
                          backgroundImage: `linear-gradient(90deg, rgba(251,191,36,0.98) ${volume * 100}%, rgba(39,39,42,0.95) ${volume * 100}%)`,
                        }}
                      />
                      <span className="w-9 text-right text-[10px] tabular-nums text-zinc-400">
                        {Math.round(volume * 100)}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ol>

      <audio
        ref={audioRef}
        preload="metadata"
        crossOrigin="anonymous"
        className="hidden"
        aria-hidden="true"
      />
    </section>
  );
}