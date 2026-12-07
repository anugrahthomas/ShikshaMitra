import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
}

function isDark() {
  return document.documentElement.dataset.theme === "dark";
}

function toggleTheme() {
  const preference = isDark() ? "light" : "dark";
  const { dataset } = document.documentElement;
  dataset.themePreference = preference;
  dataset.theme = preference;
  try {
    localStorage.setItem("shikshamitra-theme", preference);
  } catch {
    // The current tab can still use the chosen theme when storage is blocked.
  }
}

export default function ThemeToggle() {
  const dark = useSyncExternalStore(subscribe, isDark, () => false);
  const Icon = dark ? Sun : Moon;

  return (
    <button
      type="button"
      aria-label="Dark mode"
      aria-pressed={dark}
      title={dark ? "Switch to light mode" : "Switch to dark mode"}
      onClick={toggleTheme}
      className="grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-surface text-ink hover:bg-soft sm:size-11"
    >
      <Icon size={18} aria-hidden="true" />
    </button>
  );
}
