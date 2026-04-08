import { NextRequest, NextResponse } from "next/server";
import { enforceRateLimit } from "@/lib/rate-limit";

type YouTubeVideo = {
  id: string;
  title: string;
  thumbnail: string;
  publishedAt: string;
  url: string;
};

type YouTubePlaylistItem = {
  snippet?: {
    title?: string;
    publishedAt?: string;
    resourceId?: {
      videoId?: string;
    };
    thumbnails?: {
      high?: { url?: string };
      medium?: { url?: string };
      default?: { url?: string };
    };
  };
};

const CHANNEL_HANDLE = "RTOBeats";
const CHANNEL_URL = `https://www.youtube.com/@${CHANNEL_HANDLE}`;
const API_BASE = "https://www.googleapis.com/youtube/v3";
const FALLBACK_THUMBNAIL = "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg";

const fallbackVideos: YouTubeVideo[] = [
  {
    id: "LJYKmAA4ADw",
    title: "MPC X Beat Making \"Be Mine\"",
    thumbnail: "https://i.ytimg.com/vi/LJYKmAA4ADw/hqdefault.jpg",
    publishedAt: "2026-03-22T20:52:32+00:00",
    url: "https://www.youtube.com/watch?v=LJYKmAA4ADw",
  },
  {
    id: "MLf0D82ZgtE",
    title: "Hip Hop In Ableton 8/24/25",
    thumbnail: "https://i.ytimg.com/vi/MLf0D82ZgtE/hqdefault.jpg",
    publishedAt: "2025-08-25T08:43:18+00:00",
    url: "https://www.youtube.com/watch?v=MLf0D82ZgtE",
  },
  {
    id: "-QcKch1-944",
    title: "Working on this Sp404 Beat Tape",
    thumbnail: "https://i.ytimg.com/vi/-QcKch1-944/hqdefault.jpg",
    publishedAt: "2025-08-21T13:33:43+00:00",
    url: "https://www.youtube.com/watch?v=-QcKch1-944",
  },
];

const CHANNEL_VIDEOS_URL = `${CHANNEL_URL}/videos`;

function unescapeJsonValue(value: string) {
  return value.replace(/\\u0026/g, "&").replace(/\\\//g, "/");
}

function decodeHtmlEntities(value: string) {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function normalizeYoutubeThumbnail(url: string) {
  if (!url) return FALLBACK_THUMBNAIL;
  return url.replace(/^https:\/\/i\d+\.ytimg\.com\//, "https://i.ytimg.com/");
}

function isWatchVideoUrl(url: string) {
  return /^https:\/\/www\.youtube\.com\/watch\?v=/.test(url);
}

async function fetchWithApiKey(apiKey: string): Promise<YouTubeVideo[]> {
  const channelRes = await fetch(
    `${API_BASE}/channels?part=contentDetails,snippet&forHandle=${CHANNEL_HANDLE}&key=${apiKey}`
  );

  if (!channelRes.ok) {
    throw new Error(`channels API failed: ${channelRes.status}`);
  }

  const channelData = await channelRes.json();
  const channel = channelData.items?.[0];
  const uploadsPlaylistId = channel?.contentDetails?.relatedPlaylists?.uploads;

  if (!uploadsPlaylistId) {
    return [];
  }

  const playlistRes = await fetch(
    `${API_BASE}/playlistItems?part=snippet&maxResults=6&playlistId=${uploadsPlaylistId}&key=${apiKey}`
  );

  if (!playlistRes.ok) {
    throw new Error(`playlistItems API failed: ${playlistRes.status}`);
  }

  const playlistData = await playlistRes.json();
  const items = playlistData.items ?? [];

  return items
    .map((item: YouTubePlaylistItem) => {
      const videoId = item?.snippet?.resourceId?.videoId;
      if (!videoId) return null;

      const title = item?.snippet?.title ?? "Untitled video";
      const thumbnail =
        item?.snippet?.thumbnails?.high?.url ??
        item?.snippet?.thumbnails?.medium?.url ??
        item?.snippet?.thumbnails?.default?.url ??
        "";
      const publishedAt = item?.snippet?.publishedAt ?? new Date().toISOString();

      return {
        id: videoId,
        title: decodeHtmlEntities(title),
        thumbnail: normalizeYoutubeThumbnail(thumbnail),
        publishedAt,
        url: `https://www.youtube.com/watch?v=${videoId}`,
      };
    })
    .filter((video: YouTubeVideo | null): video is YouTubeVideo => {
      if (video === null) return false;
      return isWatchVideoUrl(video.url);
    });
}

async function fetchFromRss(): Promise<YouTubeVideo[]> {
  const channelPageRes = await fetch(CHANNEL_VIDEOS_URL, {
    headers: {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
      "Accept-Language": "en-US,en;q=0.9",
    },
  });

  if (!channelPageRes.ok) {
    return [];
  }

  const channelPage = await channelPageRes.text();
  const rssUrlFromMetadata = channelPage.match(/"rssUrl":"([^"]+)"/)?.[1];
  const externalId = channelPage.match(/"externalId":"(UC[^"]+)"/)?.[1];
  const channelId = channelPage.match(/"channelId":"(UC[^"]+)"/)?.[1] ?? externalId;

  const rssUrl = rssUrlFromMetadata
    ? unescapeJsonValue(rssUrlFromMetadata)
    : channelId
      ? `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`
      : "";

  if (!rssUrl) {
    return [];
  }

  const response = await fetch(rssUrl);

  if (!response.ok) {
    return [];
  }

  const xml = await response.text();
  const entries = xml.match(/<entry>[\s\S]*?<\/entry>/g) ?? [];

  return entries.slice(0, 6).map((entry) => {
    const id = entry.match(/<yt:videoId>(.*?)<\/yt:videoId>/)?.[1] ?? "";
    const title = entry.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? "Untitled video";
    const publishedAt = entry.match(/<published>(.*?)<\/published>/)?.[1] ?? new Date().toISOString();
    const thumbnail = entry.match(/<media:thumbnail url="(.*?)"/)?.[1] ?? "";

    return {
      id: id || title,
      title: decodeHtmlEntities(title),
      thumbnail: normalizeYoutubeThumbnail(thumbnail),
      publishedAt,
      url: id ? `https://www.youtube.com/watch?v=${id}` : CHANNEL_URL,
    };
  }).filter((video) => isWatchVideoUrl(video.url));
}

export async function GET(req: NextRequest) {
  const rateLimit = enforceRateLimit(req, {
    key: "youtube-feed",
    limit: 30,
    windowMs: 60_000,
  });

  if (!rateLimit.allowed) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: { "Retry-After": String(rateLimit.retryAfterSeconds) } });
  }

  try {
    const apiKey = process.env.YOUTUBE_API_KEY;

    let videos: YouTubeVideo[] = [];

    if (apiKey) {
      videos = await fetchWithApiKey(apiKey);
    }

    if (!videos.length) {
      videos = await fetchFromRss();
    }

    if (!videos.length) {
      videos = fallbackVideos;
    }

    return NextResponse.json(
      {
        channel: {
          handle: `@${CHANNEL_HANDLE}`,
          url: CHANNEL_URL,
        },
        videos,
      },
      {
        headers: {
          "Cache-Control": "public, s-maxage=300, stale-while-revalidate=3600",
        },
      }
    );
  } catch (error) {
    console.error("Failed to fetch YouTube videos:", error);

    return NextResponse.json(
      {
        channel: {
          handle: `@${CHANNEL_HANDLE}`,
          url: CHANNEL_URL,
        },
        videos: fallbackVideos,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "public, s-maxage=300, stale-while-revalidate=3600",
        },
      }
    );
  }
}
