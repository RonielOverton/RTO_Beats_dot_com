import { NextRequest } from "next/server";
import { isAllowedSanityAssetUrl } from "@/lib/server-security";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const src = req.nextUrl.searchParams.get("src");

  if (!src || !isAllowedSanityAssetUrl(src)) {
    return Response.json({ error: "Invalid audio source" }, { status: 400 });
  }

  const upstream = await fetch(src, {
    headers: {
      // Forward range requests so browsers can seek efficiently.
      ...(req.headers.get("range") ? { Range: req.headers.get("range") as string } : {}),
    },
    cache: "no-store",
  });

  if (!upstream.ok) {
    return Response.json(
      { error: "Unable to load audio" },
      { status: upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502 },
    );
  }

  const headers = new Headers();
  const contentType = upstream.headers.get("content-type") ?? "audio/mpeg";
  headers.set("Content-Type", contentType);

  const contentLength = upstream.headers.get("content-length");
  if (contentLength) headers.set("Content-Length", contentLength);

  const contentRange = upstream.headers.get("content-range");
  if (contentRange) headers.set("Content-Range", contentRange);

  const acceptRanges = upstream.headers.get("accept-ranges") ?? "bytes";
  headers.set("Accept-Ranges", acceptRanges);
  headers.set("Cache-Control", "public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400");
  headers.set("Access-Control-Allow-Origin", "*");
  headers.set("Access-Control-Allow-Headers", "Range");
  headers.set("Access-Control-Expose-Headers", "Content-Range, Content-Length, Accept-Ranges");

  return new Response(upstream.body, {
    status: upstream.status,
    headers,
  });
}