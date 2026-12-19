import { NextResponse } from "next/server";
import { z } from "zod";
import { getPublishedResult } from "@/lib/published-results";

const headers = { "Cache-Control": "no-store" };

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = z.string().uuid().safeParse((await params).id);
  if (!id.success) return NextResponse.json(null, { status: 404, headers });
  try {
    const result = await getPublishedResult(id.data);
    return NextResponse.json(result, { status: result ? 200 : 404, headers });
  } catch (error) {
    console.error("[result-embed] lookup failed", error);
    return NextResponse.json(null, { status: 500, headers });
  }
}
