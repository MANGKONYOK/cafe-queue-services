import { useCallback } from "react";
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
