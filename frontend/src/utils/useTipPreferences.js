import { translate } from "../i18n.js";
import { useEffect, useRef, useState } from "react";
import { api } from "../api";

export function useTipPreferences(userId) {
  const scopeRef = useRef(null);
  const [preferences, setPreferences] = useState(null);

  useEffect(() => {
    if (userId == null) {
      setPreferences(null);
      return;
    }

    const controller = new AbortController();
    const scope = { userId, controller, busy: true };
    scopeRef.current = scope;
    setPreferences({ userId, dismissed: null, busy: true });

    const finish = (dismissed) => {
      if (!controller.signal.aborted) {
        scope.busy = false;
        setPreferences({ userId, dismissed, busy: false });
      }
    };

    api.settings.getTips(controller.signal)
      .then(({ dismissed }) => finish(dismissed))
      .catch(() => finish(null));

    return () => {
      controller.abort();
      scopeRef.current = null;
    };
  }, [userId]);

  const current = preferences?.userId === userId ? preferences : null;

  async function update(save) {
    const scope = scopeRef.current;
    if (!scope || scope.userId !== userId || scope.busy) {
      throw new Error(translate("Tip preferences are busy. Try again in a moment."));
    }

    scope.busy = true;
    setPreferences({ ...current, busy: true });
    try {
      const { dismissed } = await save(scope.controller.signal);
      if (!scope.controller.signal.aborted) {
        setPreferences({ userId, dismissed, busy: false });
      }
    } catch (error) {
      if (!scope.controller.signal.aborted) setPreferences(current);
      throw error;
    } finally {
      scope.busy = false;
    }
  }

  return {
    dismissed: current?.dismissed,
    busy: current?.busy ?? true,
    dismiss: (tip) => update((signal) => api.settings.dismissTip(tip, signal)),
    reset: () => update(api.settings.resetTips),
  };
}
