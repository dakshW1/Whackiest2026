import { AppShell } from "@/components/AppShell";
import { ElderProvider } from "@/lib/elder";

/** Live Ops lives inside the same app frame as every other page (sidebar, top bar, theme). */
export default function LiveLayout({ children }: { children: React.ReactNode }) {
  return (
    <ElderProvider>
      <AppShell>{children}</AppShell>
    </ElderProvider>
  );
}
