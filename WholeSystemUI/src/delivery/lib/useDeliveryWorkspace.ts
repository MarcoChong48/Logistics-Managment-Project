import { useSyncExternalStore } from "react";
import { useLoad } from "../../shared/lib/useLoad";
import { DELIVERY_LIVE } from "../../shared/liveMode";
import { readWorkspace } from "../api/delivery";
import { getDeliveryWorkspaceVersion, subscribeToDeliveryWorkspace } from "../api/live";

export function useDeliveryWorkspace(followSampleChanges = true) {
  const version = useSyncExternalStore(subscribeToDeliveryWorkspace, getDeliveryWorkspaceVersion);
  return useLoad(readWorkspace, [version], { live: !DELIVERY_LIVE && followSampleChanges });
}
