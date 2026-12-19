import { z } from "zod";
import { resultDestinationHref } from "@/lib/competition-results";
import { getPublishedResult } from "@/lib/published-results";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const headers = { "Cache-Control": "no-store" };
  const id = z.string().uuid().safeParse((await params).id);
  if (!id.success) return new Response(null, { status: 404, headers });
  const result = await getPublishedResult(id.data);
  const href = result && resultDestinationHref(result.page?.slug, result.homepage_group_id);
  return href
    ? new Response(null, { status: 307, headers: { ...headers, Location: href } })
    : new Response(null, { status: 404, headers });
}
