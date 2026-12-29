import { useCallback, useState } from "react";

export function useActionNotice() {
  const [notice, setNotice] = useState(null);

  const publish = useCallback((message, tone = "success") => {
    setNotice((previous) => message ? { message, tone, revision: (previous?.revision ?? 0) + 1 } : null);
  }, []);

  return [notice, publish];
}
