import { GerenciarClient } from "./GerenciarClient";

interface PageProps {
  params: Promise<{ slug: string }>;
}

export default async function GerenciarComunidadePage({ params }: PageProps) {
  const { slug } = await params;
  return <GerenciarClient slug={slug} />;
}
