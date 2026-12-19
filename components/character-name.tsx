import Link from "next/link";
import { cn } from "@/lib/utils";

export function CharacterName({ name, characterId, className, tabIndex }: {
  name: string;
  characterId?: string | null;
  className?: string;
  tabIndex?: number;
}) {
  return characterId ? (
    <Link href={`/characters/${characterId}`} prefetch={false} tabIndex={tabIndex}
      className={cn("pointer-events-auto underline decoration-primary/40 underline-offset-2 hover:text-primary", className)}>
      {name}
    </Link>
  ) : <span className={className}>{name}</span>;
}
