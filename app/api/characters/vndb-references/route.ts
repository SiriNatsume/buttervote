import { NextResponse } from "next/server";
import { z } from "zod";
import { getActionUser } from "@/lib/auth";

const querySchema = z.object({
  kind: z.enum(["work", "voice"]),
  query: z.string().trim().min(1).max(100),
});

const resultSchema = z.object({ results: z.array(z.object({
  id: z.string(), title: z.string().optional(), name: z.string().optional(),
  original: z.string().nullable().optional(), alttitle: z.string().nullable().optional(),
})) });

export async function GET(request: Request) {
  const auth = await getActionUser();
  const headers = { "Cache-Control": "private, no-store" };
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: 401, headers });

  const params = new URL(request.url).searchParams;
  const parsed = querySchema.safeParse({ kind: params.get("kind"), query: params.get("q") });
  if (!parsed.success) return NextResponse.json({ error: "请输入有效的作品名、声优名或 VNDB ID。" }, { status: 400, headers });

  const { kind, query } = parsed.data;
  const isWork = kind === "work";
  const id = (isWork ? /^v[1-9][0-9]*$/i : /^s[1-9][0-9]*$/i).test(query) ? query.toLowerCase() : null;
  const match = id ? ["id", "=", id] : ["search", "=", query];
  const filters = isWork ? match : id ? ["and", match, ["ismain", "=", 1]] : ["and", match, ["role", "=", "seiyuu"]];

  try {
    const response = await fetch(`https://api.vndb.org/kana/${isWork ? "vn" : "staff"}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filters, fields: isWork ? "title,alttitle" : "name,original", results: 15,
        ...(id ? {} : { sort: "searchrank" }) }),
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(6000)]),
    });
    if (!response.ok) throw new Error(`VNDB returned ${response.status}`);
    const data = resultSchema.parse(await response.json());
    const items = new Map<string, { name: string; vndb_id: string; alternate?: string }>();
    for (const row of data.results) {
      const alternate = isWork ? row.alttitle : row.original;
      const primary = isWork ? row.title : row.name;
      if (primary && !items.has(row.id)) {
        items.set(row.id, { name: alternate || primary, vndb_id: row.id, alternate: alternate ? primary : undefined });
      }
    }
    return NextResponse.json({ items: [...items.values()] }, { headers });
  } catch {
    return NextResponse.json({ error: "暂时无法搜索 VNDB，仍可手工填写。" }, { status: 502, headers });
  }
}
