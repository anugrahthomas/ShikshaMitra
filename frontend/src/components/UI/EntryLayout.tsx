import type { ReactNode } from "react";
import { Brand } from "./Workspace.tsx";
import ThemeToggle from "./ThemeToggle.tsx";

export default function EntryLayout({ children }: { children: ReactNode }) {
  return (
    <div className="entry-surface flex min-h-dvh flex-col">
      <header className="mx-auto flex w-full max-w-7xl items-center justify-between gap-2 px-4 py-4 sm:px-8">
        <Brand />
        <ThemeToggle />
      </header>
      <main className="flex flex-1 items-center justify-center px-4 pb-12 pt-3 sm:pb-20">
        {children}
      </main>
    </div>
  );
}
