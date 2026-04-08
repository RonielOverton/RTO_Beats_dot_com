"use client";

import Image from "next/image";
import { useEffect, useState } from "react";

interface YoutubeVideo {
  id: string;
  title: string;
  thumbnail: string;
  url: string;
}

const FALLBACK_THUMBNAIL = "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg";

const YOUTUBE_WATCH_URL = "https://www.youtube.com/watch?v=";

export function YoutubeSection() {
  const [videos, setVideos] = useState<YoutubeVideo[]>([]);

  useEffect(() => {
    fetch("/api/youtube")
      .then((res) => res.json())
      .then((data) => {
        const normalizedVideos = Array.isArray(data?.videos)
          ? data.videos
              .filter((video: YoutubeVideo) => video?.id && video?.url?.startsWith(YOUTUBE_WATCH_URL))
              .map((video: YoutubeVideo) => ({
                ...video,
                title: video.title || "Untitled video",
                thumbnail: video.thumbnail || FALLBACK_THUMBNAIL,
              }))
              .slice(0, 3)
          : [];

        if (normalizedVideos.length) {
          setVideos(normalizedVideos);
        }
      })
      .catch(() => {
        setVideos([]);
      });
  }, []);

  return (
    <section className="mx-auto w-full max-w-6xl px-6 py-16">
      <div className="rounded-3xl border border-white/10 bg-white/[0.02] px-8 py-12">
        <div className="mb-10 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="text-xs uppercase tracking-[0.35em] text-zinc-500">YouTube</p>
            <h2 className="mt-4 text-4xl font-semibold text-zinc-50">Latest from @RTOBeats</h2>
          </div>
          <a
            href="https://www.youtube.com/@RTOBeats"
            target="_blank"
            rel="noreferrer"
            className="rounded-full border border-white/20 px-5 py-2 text-xs uppercase tracking-[0.25em] text-zinc-300 transition hover:border-white/40"
          >
            Visit channel
          </a>
        </div>
        <div className="grid gap-8 md:grid-cols-3">
          {videos.map((video) => (
            <a
              key={video.id}
              href={video.url}
              target="_blank"
              rel="noreferrer"
              className="group rounded-2xl border border-white/10 bg-black p-4 transition hover:border-amber-200/30"
            >
              <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-white/10">
                <Image
                  src={video.thumbnail}
                  alt={video.title}
                  fill
                  className="object-cover transition-transform duration-500 group-hover:scale-105"
                />
              </div>
              <h3 className="mt-4 line-clamp-2 text-sm font-semibold text-zinc-100">{video.title}</h3>
            </a>
          ))}
        </div>
      </div>
    </section>
  );
}
