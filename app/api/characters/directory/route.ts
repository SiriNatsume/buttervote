import { NextResponse } from "next/server";
import { searchCharacters } from "@/lib/characters";
import { characterCatalogQuery, characterListPage } from "@/lib/validation/character";

export async function GET(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  const params = new URL(request.url).searchParams;
  const query = characterCatalogQuery.shape.query.safeParse(params.get("search_text") ?? "");
  if (!query.success || params.getAll("search_text").length > 1) {
    return NextResponse.json({ error: "请输入最多 100 字的搜索关键词。" }, { status: 400, headers });
  }

  try {
    return NextResponse.json(await searchCharacters(query.data, characterListPage.parse(params.get("page"))), { headers });
  } catch (error) {
    console.error("Character directory search failed", error);
    return NextResponse.json({ error: "查询角色失败，请稍后重试。" }, { status: 500, headers });
  }
}
