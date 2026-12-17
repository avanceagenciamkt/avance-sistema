import { AvanceSignature, Brand } from "@/ui/brand";

export default function PublicLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="px-6 py-5">
        <Brand />
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pb-16 pt-6 sm:pt-12">
        <div className="w-full max-w-[420px]">{children}</div>
      </main>
      <footer className="flex justify-center px-6 py-6">
        <AvanceSignature />
      </footer>
    </div>
  );
}
