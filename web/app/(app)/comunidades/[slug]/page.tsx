import { ComunidadeClient } from "./ComunidadeClient";

interface PageProps {
  params: Promise<{ slug: string }>;
}

export default async function ComunidadePage({ params }: PageProps) {
  const { slug } = await params;
  return <ComunidadeClient slug={slug} />;
}
