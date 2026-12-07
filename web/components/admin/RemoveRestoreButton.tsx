"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "../ui/Button";
import { AdminConfirm } from "./AdminConfirm";
import { apiFetch } from "../../lib/api";

const KINDS = {
  rooms: {
    noun: "sala", done: "Sala excluída.", restored: "Sala restaurada.",
    removeText: "Ela some para todos, e os gols e vitórias das partidas dela deixam de contar nas estatísticas.",
    restoreText: "Ela volta a aparecer, e as partidas dela voltam a contar nas estatísticas.",
  },
  matches: {
    noun: "partida", done: "Partida excluída.", restored: "Partida restaurada.",
    removeText: "Ela sai do histórico da sala, e os gols e a vitória deixam de contar nas estatísticas.",
    restoreText: "Ela volta ao histórico e a contar nas estatísticas.",
  },
  communities: {
    noun: "comunidade", done: "Comunidade excluída.", restored: "Comunidade restaurada.",
    removeText: "Ela some para todos, junto com as salas dela.",
    restoreText: "Ela volta a aparecer, com as salas e estatísticas como estavam.",
  },
} as const;

interface RemoveRestoreButtonProps {
  kind: keyof typeof KINDS;
  id: string;
  /** What the confirmation names, e.g. the room title */
  name: string;
  removed: boolean;
  onDone: () => void;
}

/** "Excluir" / "Restaurar" for a room, match or community. Nothing is erased, so it can always be undone. */
export function RemoveRestoreButton({ kind, id, name, removed, onDone }: RemoveRestoreButtonProps) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const k = KINDS[kind];
  const verb = removed ? "Restaurar" : "Excluir";

  async function run() {
    setBusy(true);
    try {
      await apiFetch(removed ? `/admin/${kind}/${id}/restore` : `/admin/${kind}/${id}`, { method: removed ? "POST" : "DELETE" });
      toast.success(removed ? k.restored : k.done);
      setAsking(false);
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button variant={removed ? "Secondary" : "Danger"} size="Small" onClick={() => setAsking(true)} aria-label={`${verb} ${k.noun} ${name}`}>
        {verb}
      </Button>
      <AdminConfirm
        open={asking}
        onClose={() => setAsking(false)}
        title={`${verb} ${k.noun}?`}
        description={`"${name}". ${removed ? k.restoreText : `${k.removeText} Dá para restaurar depois.`}`}
        confirmLabel={verb}
        tone={removed ? "primary" : "danger"}
        loading={busy}
        onConfirm={() => void run()}
      />
    </>
  );
}
