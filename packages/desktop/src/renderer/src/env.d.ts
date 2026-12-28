import type { BackstageBridge } from "../../shared/bridge";

declare global {
  interface Window {
    backstage: BackstageBridge;
  }
}
