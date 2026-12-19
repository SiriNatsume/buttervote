import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { z } from "zod";
import { CharacterProfileForm } from "@/components/character-profile-form";
import { Button } from "@/components/ui/button";
import { requireAdmin } from "@/lib/auth";
import { getCharacterProfile } from "@/lib/characters";

export default async function CharacterEditPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const id = z.string().uuid().safeParse((await params).id);
  if (!id.success) notFound();

  const character = await getCharacterProfile(id.data);
  if (!character) notFound();

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 px-4 py-6 sm:px-6 sm:py-10">
      <Button asChild variant="ghost">
        <Link href="/admin/characters"><ArrowLeft className="size-4" /> 返回角色档案</Link>
      </Button>
      <h1 className="text-3xl font-semibold tracking-normal">{character.name_zh}</h1>
      <CharacterProfileForm key={character.updated_at} character={character}
        uploadPath={`characters/${character.id}/${randomUUID()}/image.jpg`} />
    </div>
  );
}
