import { useCallback, useState } from "react";
import { ApiError } from "./api";
import { useAuth } from "./auth";

/** A failed call: 401 ends the session (the guard sends the user to /login); anything else shows its message. */
export function useApiError(show: (message: string) => void) {
  const { sessionEnded } = useAuth();
  return useCallback(
    (e: unknown) => {
      if (e instanceof ApiError && e.status === 401) sessionEnded();
      else show((e as Error).message);
    },
    [sessionEnded, show],
  );
}

/** I-09: a load error clears on the next successful load; an action error stays until the next action starts or succeeds. */
export function usePageError() {
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const failLoad = useApiError(setLoadError);
  const failAction = useApiError(setActionError);
  const loaded = useCallback(() => setLoadError(null), []);
  return { error: actionError ?? loadError, failLoad, failAction, loaded, setActionError };
}
