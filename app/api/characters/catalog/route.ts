import { NextResponse } from "next/server";
import { getActionUser } from "@/lib/auth";
import { searchCharacterCatalog } from "@/lib/characters";
import { characterCatalogQuery } from "@/lib/validation/character";

export async function GET(request: Request) {
  const auth = await getActionUser();
  const headers = { "Cache-Control": "private, no-store" };
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: 401, headers });

  const params = new URL(request.url).searchParams;
  const parsed = characterCatalogQuery.safeParse({
    query: params.get("q") ?? "",
    page: params.get("page") ?? undefined,
  });
  if (!parsed.success || !parsed.data.query) {
    return NextResponse.json({ error: "请输入 1–100 字的角色名称和有效的页码。" }, { status: 400, headers });
  }

  try {
    return NextResponse.json(await searchCharacterCatalog(parsed.data.query, parsed.data.page, params.get("withSources") === "1"), { headers });
  } catch (error) {
    console.error("Character catalog search failed", error);
    return NextResponse.json({ error: "读取本站角色失败，请稍后重试。" }, { status: 500, headers });
  }
}
