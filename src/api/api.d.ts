import "obsidian";
import type BetterWordCountApi from "./api";

declare module "obsidian" {
  interface App {
    plugins: {
      enabledPlugins: Set<string>;
      plugins: {
        ["better-better-word-count"]?: {
          api: BetterWordCountApi;
        };
      };
    };
  }
}
