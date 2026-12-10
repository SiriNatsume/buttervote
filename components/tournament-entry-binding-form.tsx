"use client";

import { useState } from "react";
import { FormSubmitButton } from "@/components/form-submit-button";
import { SiteCharacterPicker } from "@/components/nomination-character-fields";
import { TransitionActionForm } from "@/components/transition-action-form";
import { Button } from "@/components/ui/button";
import { rebindTournamentEntry } from "@/lib/actions/admin-actions";

export function TournamentEntryBindingForm({ event, entry, name }: { event: string; entry: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<{ id: string; name: string }>();
  return (
    <TransitionActionForm action={rebindTournamentEntry} className="flex flex-wrap items-center gap-2"
      onSuccess={() => setSelected(undefined)}>
      <input type="hidden" name="event" value={event} />
      <input type="hidden" name="entry" value={entry} />
      <input type="hidden" name="character" value={selected?.id ?? ""} />
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>
        {selected?.name ?? "选择本站角色"}
      </Button>
      {selected && <FormSubmitButton size="sm">确认绑定</FormSubmitButton>}
      {open && <SiteCharacterPicker initialQuery={name} onClose={() => setOpen(false)} onSelect={setSelected} />}
    </TransitionActionForm>
  );
}
