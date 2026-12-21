import { getDisplayWorkNames } from "@/lib/character-display-works";
import Link from "next/link";
import { ArrowLeft, Plus, UserRound } from "lucide-react";
import { TablePagination } from "@/components/table-pagination";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { VoteImage } from "@/components/vote-image";
import { requireAdmin } from "@/lib/auth";
import { CHARACTER_SOURCE_LABELS, CHARACTER_SOURCE_URLS } from "@/lib/character-search/types";
import { listAdminCharacterProfiles } from "@/lib/characters";
import { getPublicImageUrl } from "@/lib/image/image-url";
import { characterCatalogQuery, characterListPage } from "@/lib/validation/character";

export default async function CharacterAdminPage({ searchParams }: {
  searchParams: Promise<{ q?: string | string[]; page?: string | string[] }>;
}) {
  await requireAdmin();
  const params = await searchParams;
  const query = characterCatalogQuery.shape.query.catch("").parse(params.q ?? "");
  const { items, page, totalCount, totalPages } = await listAdminCharacterProfiles(query, characterListPage.parse(params.page));
  function pageHref(target: number) {
    const params = new URLSearchParams();
    if (query) params.set("q", query);
    if (target > 1) params.set("page", String(target));
    return params.size ? `/admin/characters?${params}` : "/admin/characters";
  }

  return (
    <div className="mx-auto w-full max-w-4xl space-y-5 px-4 py-6 sm:px-6 sm:py-10">
      <Button asChild variant="ghost">
        <Link href="/admin"><ArrowLeft className="size-4" /> 返回后台</Link>
      </Button>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-normal">角色档案</h1>
        <Button asChild>
          <Link href="/admin/characters/new"><Plus className="size-4" aria-hidden="true" /> 新增角色</Link>
        </Button>
      </div>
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
              <li key={item.id} className="flex items-start gap-3 px-4 py-4">
                {avatar ? <VoteImage src={avatar} alt="" width={48} height={48} loading="lazy"
                  maxWidth={128} sizes="48px" className="size-12 shrink-0 rounded-md object-cover" />
                  : <span className="flex size-12 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
                    <UserRound className="size-5" aria-hidden="true" />
                  </span>}
                <div className="min-w-0 flex-1 space-y-2 break-words">
                  <div>
                    <Link href={`/admin/characters/${item.id}`} prefetch={false}
                      className="font-semibold text-primary underline-offset-4 hover:underline">{item.name_zh}</Link>
                    {item.name_original && item.name_original !== item.name_zh && (
                      <span className="ml-2 text-sm text-muted-foreground">{item.name_original}</span>
                    )}
                    <p className="break-all font-mono text-xs text-muted-foreground">{item.id}</p>
                  </div>
                  <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
                    <dt className="text-muted-foreground">主显示作品</dt>
                    <dd>{getDisplayWorkNames(item.metadata).join("、")}</dd>
                    <dt className="text-muted-foreground">角色来源</dt>
                    <dd className="flex flex-wrap gap-x-3 gap-y-1">
                      {item.character_external_refs.length ? [...item.character_external_refs]
                        .sort((a, b) => a.provider.localeCompare(b.provider) || a.external_id.localeCompare(b.external_id, "en", { numeric: true }))
                        .map(ref => (
                          <a key={`${ref.provider}:${ref.external_id}`} target="_blank" rel="noreferrer"
                            href={`${CHARACTER_SOURCE_URLS[ref.provider]}${encodeURIComponent(ref.external_id)}`}
                            className="underline decoration-primary/40 underline-offset-4 hover:text-primary">
                            {CHARACTER_SOURCE_LABELS[ref.provider]} {ref.external_id}
                          </a>
                        )) : "未关联"}
                    </dd>
                    {item.name_variants.length > 0 && <><dt className="text-muted-foreground">翻译变体</dt><dd>{item.name_variants.join("、")}</dd></>}
                    {item.metadata.voice_actors.length > 0 && <><dt className="text-muted-foreground">配音声优</dt><dd>{item.metadata.voice_actors.map(actor => actor.name).join("、")}</dd></>}
                  </dl>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {totalCount > 0 && (
        <TablePagination label="角色档案分页" totalCount={totalCount} itemCount={items.length}
          pageLabel={`第 ${page} / ${totalPages} 页`}
          previousHref={page > 1 ? pageHref(page - 1) : null} nextHref={page < totalPages ? pageHref(page + 1) : null} />
      )}
    </div>
  );
}
