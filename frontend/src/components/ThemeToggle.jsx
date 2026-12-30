import { translate } from "../i18n.js";
import React from "react";
import { Moon, Sun } from "lucide-react";
import { useTheme } from "../ThemeContext";

export function ThemeToggle({ className = "" }) {
  const { theme, toggleTheme } = useTheme();
  const label = theme === "dark" ? translate("Switch to light theme") : translate("Switch to dark theme");

  return (
    <button
      type="button"
      className={`secondary theme-toggle ${className}`}
      onClick={toggleTheme}
      aria-label={label}
      title={label}
    >
      {theme === "dark" ? <Sun size={17} aria-hidden="true" /> : <Moon size={17} aria-hidden="true" />}
    </button>
  );
}
