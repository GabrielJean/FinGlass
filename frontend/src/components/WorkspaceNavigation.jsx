import React, { useEffect, useRef, useState } from "react";
import { Menu, X } from "lucide-react";
import { translate } from "../i18n.js";
import { ThemeToggle } from "./ThemeToggle";
import { Wordmark } from "./Wordmark";

export function WorkspaceNavigation({ children, languagePicker, tip, version, viewPath }) {
  const drawer = useRef(null);
  const [media] = useState(() => window.matchMedia("(max-width: 900px)"));
  const [compact, setCompact] = useState(media.matches);

  useEffect(() => {
    const resize = () => setCompact(media.matches);
    media.addEventListener("change", resize);
    return () => media.removeEventListener("change", resize);
  }, [media]);

  useEffect(() => {
    drawer.current?.close();
  }, [viewPath]);

  const sidebar = (
    <aside className="workspace-sidebar" onClick={(event) => {
      if (event.target.closest("nav button, .account button")) drawer.current?.close();
    }}>
      <div className="sidebar-brand-row">
        <Wordmark version={version} />
        {compact ? (
          <button type="button" className="secondary menu-toggle" aria-label={translate("Close menu")}
            onClick={() => drawer.current.close()}>
            <X size={19} />
          </button>
        ) : <ThemeToggle />}
      </div>
      <div className="sidebar-tools">
        {languagePicker}
        {!compact && tip}
      </div>
      {children}
    </aside>
  );

  if (!compact) return sidebar;
  return (
    <>
      <div className="mobile-bar">
        <button type="button" className="secondary menu-toggle" aria-label={translate("Open menu")}
          aria-haspopup="dialog" onClick={() => drawer.current.showModal()}>
          <Menu size={21} />
        </button>
        <Wordmark />
        {tip}
        <ThemeToggle />
      </div>
      <dialog ref={drawer} className="workspace-drawer" aria-label={translate("Navigation")}
        onClick={(event) => { if (event.target === event.currentTarget) drawer.current.close(); }}>
        {sidebar}
      </dialog>
    </>
  );
}
