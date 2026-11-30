import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AdminShell } from "../../components/admin/AdminShell";

// The admin panel has its own frame, separate from the player app (no tab bar, no player sidebar).
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const cookieStore = await cookies();
  if (!cookieStore.get("access_token") && !cookieStore.get("refresh_token")) redirect("/entrar");
  return <AdminShell>{children}</AdminShell>;
}
