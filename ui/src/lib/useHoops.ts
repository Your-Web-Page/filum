// The hoop pickers and the hoop manager read the device's hoop list through
// these hooks, so adding or removing a hoop or a group redraws them.

import { useSyncExternalStore } from "react";
import { hoopGroupNames, hoopsChanged, hoopList, onHoopsChange } from "./hoops";

export const useHoopList = () => useSyncExternalStore(onHoopsChange, hoopList, hoopList);
export const useHoopGroups = () => useSyncExternalStore(onHoopsChange, hoopGroupNames, hoopGroupNames);
export const useHoopsChanged = () => useSyncExternalStore(onHoopsChange, hoopsChanged, hoopsChanged);
