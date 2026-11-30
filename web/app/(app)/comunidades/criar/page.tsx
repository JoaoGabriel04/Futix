"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { mutate as globalMutate } from "swr";
import { toast } from "sonner";
import { ArrowLeft, Globe, Lock } from "lucide-react";
import { Button } from "../../../../components/ui/Button";
import { Input } from "../../../../components/ui/Input";
import { apiFetch } from "../../../../lib/api";
import { keys } from "../../../../lib/keys";

type Visibility = "PUBLIC" | "PRIVATE";

const OPTIONS: { value: Visibility; title: string; text: string; Icon: typeof Globe }[] = [
  { value: "PUBLIC", title: "Pública", text: "Qualquer pessoa entra na hora e vê as salas e os membros.", Icon: Globe },
  { value: "PRIVATE", title: "Privada", text: "Quem quiser entrar pede, e você ou um coordenador aprova. Só membros veem as salas.", Icon: Lock },
];

export default function CriarComunidadePage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [visibility, setVisibility] = useState<Visibility>("PUBLIC");
  const [saving, setSaving] = useState(false);

  const nameOk = name.trim().length >= 3 && name.trim().length <= 60;

  async function submit() {
    if (!nameOk || saving) return;
    setSaving(true);
    try {
      const created = await apiFetch<{ slug: string }>("/communities", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          visibility,
          ...(description.trim() ? { description: description.trim() } : {}),
        }),
      });
      void globalMutate(keys.communities);
      toast.success("Comunidade criada.");
      router.push(`/comunidades/${created.slug}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-[var(--space-lg)] p-[var(--space-lg)] pb-[88px] lg:p-[var(--space-3xl)]">
      <div className="flex items-center gap-[var(--space-md)]">
        <button type="button" onClick={() => router.back()} className="text-text-secondary transition-colors hover:text-text-primary" aria-label="Voltar">
          <ArrowLeft size={20} />
        </button>
        <h1 className="text-heading-h2 text-text-primary">Criar comunidade</h1>
      </div>

      <div className="flex flex-col gap-[var(--space-xs)]">
        <Input label="Nome" placeholder="Ex: Fut da Igreja" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        <p className="text-caption-regular text-text-muted">
          O endereço da comunidade é criado a partir do nome e não muda depois. Escolha com cuidado.
        </p>
      </div>

      <div className="flex flex-col gap-[var(--space-sm)]">
        <label htmlFor="comunidade-descricao" className="text-caption-strong text-text-secondary">Descrição (opcional)</label>
        <textarea
          id="comunidade-descricao"
          rows={3}
          maxLength={500}
          placeholder="Ex: Futebol toda terça, 20h, na quadra da igreja."
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className="w-full rounded-md border border-border-default bg-bg-surface px-[var(--space-lg)] py-[var(--space-md)] text-body-regular text-text-primary outline-none placeholder:text-text-muted focus:border-2 focus:border-accent-default"
        />
      </div>

      <div className="flex flex-col gap-[var(--space-sm)]">
        <span className="text-caption-strong text-text-secondary">Quem pode entrar</span>
        {OPTIONS.map(({ value, title, text, Icon }) => (
          <button
            key={value}
            type="button"
            onClick={() => setVisibility(value)}
            aria-pressed={visibility === value}
            className={[
              "flex items-start gap-[var(--space-md)] rounded-[var(--radius-md)] border p-[var(--space-lg)] text-left transition-colors",
              visibility === value ? "border-accent-default bg-accent-subtle" : "border-border-default bg-bg-surface hover:border-border-strong",
            ].join(" ")}
          >
            <Icon size={20} className="mt-[2px] shrink-0 text-accent-default" aria-hidden />
            <span className="flex flex-col">
              <span className="text-body-strong text-text-primary">{title}</span>
              <span className="text-caption-regular text-text-secondary">{text}</span>
            </span>
          </button>
        ))}
      </div>

      <Button variant="Primary" size="Large" className="w-full" onClick={() => void submit()} disabled={!nameOk || saving}>
        {saving ? "Criando..." : "Criar comunidade"}
      </Button>
    </div>
  );
}
