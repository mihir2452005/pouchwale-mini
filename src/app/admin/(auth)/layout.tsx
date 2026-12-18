import Logo from "@/components/ui/Logo";

/** Login and first-time setup: a single stamp card on the brand yellow. */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="grid min-h-screen place-items-center bg-yellow px-4 py-12">
      <div className="w-full max-w-[440px]">
        <Logo className="mx-auto h-14" alt="PouchWale" />
        <div className="stamp mt-8 border-[3px] p-7 shadow-[8px_8px_0_0_var(--pw-ink)] md:p-9">{children}</div>
      </div>
    </main>
  );
}
