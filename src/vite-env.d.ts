/// <reference types="vite/client" />

import type {
  BookSummary,
  ChapterText,
  CharacterCard,
  KernelReport,
  Library,
  LocalModels,
  OpenBook,
  PublicSettings,
  SettingsPatch,
  WriteRequest,
  WriteResult,
} from "./types";

interface ShashaShell {
  kernelDoctor(): Promise<KernelReport>;
  openExternal(url: string): Promise<void>;
  settingsGet(): Promise<PublicSettings>;
  settingsSave(patch: SettingsPatch): Promise<PublicSettings>;
  localModels(baseURL: string): Promise<LocalModels>;
  gatewayModels(probe: { baseURL: string; protocol: string; key?: string; providerId?: string }): Promise<LocalModels>;
  libraryList(): Promise<Library>;
  libraryOpen(target: string | { id: string; chapterId?: string }): Promise<OpenBook>;
  libraryCreate(book: { title: string; manuscript: string; outline: string; characters: string }): Promise<OpenBook>;
  librarySave(book: {
    id: string;
    chapterId?: string;
    title?: string;
    chapterTitle?: string;
    manuscript?: string;
    outline?: string;
    beat?: string;
    characters?: CharacterCard[];
  }): Promise<BookSummary>;
  chapterCreate(bookId: string): Promise<OpenBook>;
  chapterRemove(bookId: string, chapterId: string): Promise<OpenBook>;
  chapterRead(bookId: string, chapterId: string): Promise<ChapterText>;
  write(body: WriteRequest): Promise<WriteResult>;
  writeCancel?(): Promise<unknown>;
  onWriteDelta?(callback: (text: string) => void): () => void;
  appearanceSet?(
    theme: "paper" | "lamp" | "ink",
    preference?: "paper" | "lamp" | "ink" | "system",
  ): Promise<void>;
}

declare global {
  interface Window {
    shasha?: ShashaShell;
  }
}
