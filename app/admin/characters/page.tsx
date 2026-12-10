import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { VoteImage } from "@/components/vote-image";
import { requireAdmin } from "@/lib/auth";
import { searchCharacterCatalog } from "@/lib/characters";
import { getPublicImageUrl } from "@/lib/image/image-url";
import { characterCatalogQuery } from "@/lib/validation/character";

export default async function CharacterAdminPage({ searchParams }: {
  searchParams: Promise<{ q?: string | string[]; page?: string | string[] }>;
}) {
  await requireAdmin();
  const params = await searchParams;
  const parsed = characterCatalogQuery.safeParse({ query: params.q ?? "", page: params.page });
  const { query, page } = parsed.success ? parsed.data : { query: "", page: 1 };
  const { items, hasMore } = await searchCharacterCatalog(query, page);
  const pageHref = (next: number) => `/admin/characters?${new URLSearchParams({ q: query, page: String(next) })}`;

  return (
    <div className="mx-auto w-full max-w-4xl space-y-5 px-4 py-6 sm:px-6 sm:py-10">
      <Button asChild variant="ghost">
        <Link href="/admin"><ArrowLeft className="size-4" /> 返回后台</Link>
      </Button>
      <h1 className="text-3xl font-semibold tracking-normal">角色档案</h1>
      <form action="/admin/characters" className="flex gap-2">
        <Input name="q" defaultValue={query} maxLength={100} aria-label="搜索角色名称" placeholder="搜索角色名称" />
        <Button type="submit">搜索</Button>
      </form>
      {items.length === 0 ? (
        <p className="text-muted-foreground">{query ? "未找到匹配的角色。" : "尚无角色档案。"}</p>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {items.map(item => {
            const avatar = getPublicImageUrl(item.avatar_path);
            return (
              <li key={item.id}>
                <Link href={`/admin/characters/${item.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/50">
                  {avatar && <VoteImage src={avatar} alt="" width={48} height={48}
                    maxWidth={128} sizes="48px" className="size-12 rounded-md object-cover" />}
                  <div className="min-w-0">
                    <p className="font-semibold">{item.name_zh}</p>
                    <p className="text-sm text-muted-foreground">{item.metadata.works.map(work => work.name).join("、")}</p>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {(page > 1 || hasMore) && (
        <nav aria-label="角色档案分页" className="flex items-center gap-3">
          {page > 1 && <Button asChild variant="outline"><Link href={pageHref(page - 1)}>上一页</Link></Button>}
          <span className="text-sm text-muted-foreground">第 {page} 页</span>
          {hasMore && <Button asChild variant="outline"><Link href={pageHref(page + 1)}>下一页</Link></Button>}
        </nav>
      )}
    </div>
  );
}
