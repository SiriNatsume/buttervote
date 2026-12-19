import { NextResponse } from "next/server";
import { getActionUser } from "@/lib/auth";
import { getVndbVoiceActors } from "@/lib/character-search/providers";
import { normalizeExternalCharacterId } from "@/lib/validation/character";

export async function GET(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  const auth = await getActionUser();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: 401, headers });

  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (id.length > 32 || !normalizeExternalCharacterId("vndb", id)) {
    return NextResponse.json({ error: "请输入有效的 VNDB 角色 ID。" }, { status: 400, headers });
  }

  try {
    const items = await getVndbVoiceActors(id.trim(), { signal: request.signal });
    return NextResponse.json({ items }, { headers });
  } catch (error) {
    if (!request.signal.aborted) {
      console.warn("VNDB voice actor lookup failed", {
        kind: error instanceof Error && "kind" in error ? error.kind : error instanceof Error ? error.name : undefined,
        status: error instanceof Error && "status" in error ? error.status : undefined,
      });
    }
    return NextResponse.json({ error: "暂时无法获取 VNDB 配音资料。" }, { status: 502, headers });
  }
}
