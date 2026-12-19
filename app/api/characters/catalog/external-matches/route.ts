import { z } from "zod";
import { NextResponse } from "next/server";
import { getActionUser } from "@/lib/auth";
import { CHARACTER_SOURCES } from "@/lib/character-search/types";
import { createRequiredServiceClient } from "@/lib/supabase/service";
import { nominationExternalRef } from "@/lib/validation/nomination-character";

export async function POST(request: Request) {
  const auth = await getActionUser();
  const headers = { "Cache-Control": "private, no-store" };
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: 401, headers });
  const input = z.array(nominationExternalRef).max(150).safeParse(await request.json().catch(() => null));
  if (!input.success) return NextResponse.json({ error: "外部角色条目无效。" }, { status: 400, headers });

  const db = createRequiredServiceClient();
  const results = await Promise.all(CHARACTER_SOURCES.map(async provider => {
    const ids = input.data.filter(ref => ref.provider === provider).map(ref => ref.external_id);
    if (!ids.length) return { data: [], error: null };
    return db.from("character_external_refs").select("provider,external_id").eq("provider", provider).in("external_id", ids);
  }));
  if (results.some(result => result.error)) {
    return NextResponse.json({ error: "无法核对本站角色，请稍后重试。" }, { status: 500, headers });
  }
  return NextResponse.json(results.flatMap(result => result.data ?? []), { headers });
}
