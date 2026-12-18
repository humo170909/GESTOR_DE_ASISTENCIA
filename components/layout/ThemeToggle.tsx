"use client";

import { Moon, Sun } from "lucide-react";

export function ThemeToggle() {
  function alternar() {
    const dark = document.documentElement.classList.toggle("dark");
    try {
      localStorage.setItem("krd-tema", dark ? "dark" : "light");
    } catch {}
  }
  return (
    <button type="button" onClick={alternar} className="btn" style={{ width: 36, padding: 0 }} aria-label="Cambiar tema">
      <Moon size={16} className="dark:hidden" />
      <Sun size={16} className="hidden dark:inline-block" />
    </button>
  );
}
