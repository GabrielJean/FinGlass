import React, { createContext, useCallback, useContext, useEffect, useState } from "react";

const STORAGE_KEY = "finglass_theme";
const ThemeContext = createContext(null);

function savedTheme() {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === "light" || value === "dark" ? value : null;
  } catch {
    return null;
  }
}

function systemTheme() {
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  return theme;
}

export function ThemeProvider({ children }) {
  const [preference, setPreference] = useState(savedTheme);
  const [theme, setTheme] = useState(() => applyTheme(savedTheme() || systemTheme()));

  const toggleTheme = useCallback(() => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(applyTheme(next));
    setPreference(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // The toggle still works when browser storage is unavailable.
    }
  }, [theme]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const followSystem = () => {
      if (!preference) setTheme(applyTheme(systemTheme()));
    };
    followSystem();
    media.addEventListener("change", followSystem);
    return () => media.removeEventListener("change", followSystem);
  }, [preference]);

  useEffect(() => {
    const syncPreference = (event) => {
      if (event.key !== STORAGE_KEY && event.key !== null) return;
      const next = savedTheme();
      setPreference(next);
      setTheme(applyTheme(next || systemTheme()));
    };
    window.addEventListener("storage", syncPreference);
    return () => window.removeEventListener("storage", syncPreference);
  }, []);

  return <ThemeContext.Provider value={{ theme, toggleTheme }}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}
