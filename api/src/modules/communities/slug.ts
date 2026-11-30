import { makeError } from "./helpers.js";

/** "Fut da Igreja" -> "fut-da-igreja". Throws when nothing usable is left (e.g. only emojis). */
// Words that are also fixed pages under /comunidades: a community with such a slug could never be opened
const RESERVED_SLUGS = new Set(["criar", "gerenciar", "novo", "nova"]);

export function slugify(name: string): string {
  const slug = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50)
    .replace(/-+$/g, "");
  if (!slug) {
    throw makeError("Use letras ou números no nome da comunidade.", 400, "INVALID_COMMUNITY_NAME");
  }
  return RESERVED_SLUGS.has(slug) ? `${slug}-comunidade` : slug;
}
