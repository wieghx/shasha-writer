/// <reference types="vite/client" />

interface ShashaShell {
  kernelDoctor(): Promise<string>;
  openExternal(url: string): Promise<void>;
}

interface Window {
  shasha?: ShashaShell;
}
