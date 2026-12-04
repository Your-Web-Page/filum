// The container's folder first: it keeps the editor's settings (lib/serverSettings),
// so they are read before the editor loads and every browser opening the same
// container starts from them. With no folder this returns at once.
import { hydrateSettings } from "./lib/serverSettings";

void hydrateSettings()
  .catch(() => {
    // the settings this browser has are still there
  })
  .finally(() => {
    void import("./boot");
  });
