import { Brand } from "@/components/brand";

export default function PublicLayout({ children }: LayoutProps<"/">) {
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm space-y-6">
        <div className="text-center">
          <Brand />
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">{children}</div>
        <p className="text-center text-xs text-slate-500">Portfolio demo with fictional data.</p>
      </div>
    </main>
  );
}
