import { randomUUID } from "node:crypto";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { CharacterProfileForm } from "@/components/character-profile-form";
import { Button } from "@/components/ui/button";
import { requireAdmin } from "@/lib/auth";

export default async function NewCharacterPage() {
  await requireAdmin();
  const id = randomUUID();

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 px-4 py-6 sm:px-6 sm:py-10">
      <Button asChild variant="ghost">
        <Link href="/admin/characters"><ArrowLeft className="size-4" /> 返回角色档案</Link>
      </Button>
      <h1 className="text-3xl font-semibold tracking-normal">新增角色</h1>
      <CharacterProfileForm uploadPath={`characters/${id}/${randomUUID()}/image.jpg`} character={{
        id,
        name_zh: "",
        name_original: null,
        name_variants: [],
        avatar_path: null,
        metadata: { works: [], voice_actors: [] },
        character_external_refs: [],
      }} />
    </div>
  );
}
