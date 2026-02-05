import type { ForgeAPI } from '../preload/index';

declare global {
  interface Window {
    forge: ForgeAPI;
  }
}

export {};
