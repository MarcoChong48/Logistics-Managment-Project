import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useNavigate } from "react-router";
import { useDbVersion } from "../../sample/store";
import { getClientDataVersion, subscribeToClientDataChanges } from "../../client/api/client";
import { getWarehouseDataVersion, subscribeToWarehouseDataChanges } from "../../warehouse/api/live";
import { LMS_LIVE, WAREHOUSE_LIVE } from "../liveMode";
import { handleLiveAccessError } from "../liveSession";
import type { ActionResult } from "./result";

const subscribeToLiveData = WAREHOUSE_LIVE ? subscribeToWarehouseDataChanges : subscribeToClientDataChanges;
const getLiveDataVersion = WAREHOUSE_LIVE ? getWarehouseDataVersion : getClientDataVersion;

export interface Loaded<T> {
  status: "loading" | "ready" | "error";
  data: T | null;
  message: string;
  /** The HTTP status of a refusal (404: not found). */
  code: number | undefined;
  reload: () => void;
}

/**
 * Reads data through a role's API (an async function that answers like the endpoint). The first read shows
 * the loading state; later reads (after every change of the sample world, or reload()) keep the old data on
 * screen until the new answer is there, so nothing flickers. An ended session or a refused role leads to the
 * log in or welcome page, as the current pages' shell does.
 */
export function useLoad<T>(load: () => Promise<ActionResult<T>>, deps: unknown[], options: { live?: boolean } = {}): Loaded<T> {
  const dbVersion = useDbVersion();
  const liveVersion = useSyncExternalStore(subscribeToLiveData, getLiveDataVersion);
  // Some lists are refreshed only when their inputs change or the user chooses Refresh.
  const version = options.live === false ? 0 : LMS_LIVE ? liveVersion : dbVersion;
  const navigate = useNavigate();
  const [state, setState] = useState<Omit<Loaded<T>, "reload">>({ status: "loading", data: null, message: "", code: undefined });
  const [tick, setTick] = useState(0);
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    let alive = true;
    void loadRef.current().then((result) => {
      if (!alive) return;
      if (result.ok) {
        setState({ status: "ready", data: result.data ?? null, message: "", code: undefined });
        return;
      }
      if (LMS_LIVE) {
        if (!handleLiveAccessError(result)) setState({ status: "error", data: null, message: result.message, code: result.status });
        return;
      }
      if (result.status === 401) navigate("/login?notice=SESSION_ENDED", { replace: true });
      else if (result.code === "SHARED_PASSWORD_CHANGE_REQUIRED") navigate("/change-password", { replace: true });
      else if (result.code === "SHARED_ACCESS_DENIED") navigate("/welcome?notice=NOT_ALLOWED", { replace: true });
      else setState({ status: "error", data: null, message: result.message, code: result.status });
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, tick, ...deps]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { ...state, reload };
}
