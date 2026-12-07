"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarPlus } from "lucide-react";
import { toast } from "sonner";
import { mutate as globalMutate } from "swr";
import { BottomSheet } from "../ui/BottomSheet";
import { Button } from "../ui/Button";
import { DateTimeField } from "../ui/DateTimeField";
import { Input } from "../ui/Input";
import { apiFetch } from "../../lib/api";
import { keys } from "../../lib/keys";

interface RescheduleButtonProps {
  room: { id: string; title: string; location: string; startsAt: string };
  variant?: "Primary" | "Secondary";
  className?: string;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Same weekday and time as the finished room, on the next week that is still ahead. */
function nextWeek(startsAt: string): string {
  const d = new Date(startsAt);
  do d.setDate(d.getDate() + 7);
  while (d.getTime() <= Date.now());
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * "Remarcar" on a finished room: creates a new, empty room (only the organizer) with the same format,
 * rules and community. The finished one stays in the history.
 */
export function RescheduleButton({ room, variant = "Primary", className }: RescheduleButtonProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [location, setLocation] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [saving, setSaving] = useState(false);

  function start() {
    setTitle(room.title);
    setLocation(room.location);
    setStartsAt(nextWeek(room.startsAt));
    setOpen(true);
  }

  async function create() {
    setSaving(true);
    try {
      const created = await apiFetch<{ id: string }>(`/rooms/${room.id}/reschedule`, {
        method: "POST",
        body: JSON.stringify({ title: title.trim(), location: location.trim(), startsAt: new Date(startsAt).toISOString() }),
      });
      void globalMutate(keys.rooms);
      toast.success("Sala remarcada. Agora é só chamar a galera.");
      router.push(`/salas/${created.id}`);
    } catch (e) {
      toast.error((e as Error).message);
      setSaving(false);
    }
  }

  return (
    <>
      <Button variant={variant} size="Large" className={className ?? "w-full"} onClick={start}>
        <CalendarPlus size={18} />
        Remarcar
      </Button>
      <BottomSheet
        open={open}
        onClose={() => (saving ? undefined : setOpen(false))}
        footer={
          <div className="flex flex-col gap-[var(--space-sm)]">
            <Button
              variant="Primary"
              size="Large"
              className="w-full"
              disabled={saving || !title.trim() || !location.trim() || !startsAt}
              onClick={() => void create()}
            >
              {saving ? "Criando..." : "Criar sala"}
            </Button>
            <Button variant="Ghost" size="Large" className="w-full" disabled={saving} onClick={() => setOpen(false)}>
              Voltar
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-[var(--space-xs)]">
          <p className="text-heading-h2 text-text-primary">Remarcar</p>
          <p className="text-caption-regular text-text-secondary">
            Cria uma sala nova, vazia, com o mesmo formato e as mesmas regras. Esta continua no histórico.
          </p>
        </div>
        <Input id="reschedule-title" label="Nome" value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} />
        <Input id="reschedule-location" label="Local" value={location} maxLength={200} onChange={(e) => setLocation(e.target.value)} />
        <div className="flex flex-col gap-[var(--space-sm)]">
          <label htmlFor="reschedule-starts-at" className="text-caption-strong text-text-secondary">Data e hora</label>
          <DateTimeField id="reschedule-starts-at" value={startsAt} onChange={setStartsAt} />
        </div>
      </BottomSheet>
    </>
  );
}
