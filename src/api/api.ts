import { TFile, normalizePath } from "obsidian";
import type BetterWordCount from "src/main";

export default class BetterWordCountApi {
  private plugin: BetterWordCount;

  constructor(plugin: BetterWordCount) {
    this.plugin = plugin;
  }

  // Plain counting functions. They use your rules, like every other count.
  private count(text: string, pageWords = this.plugin.settings.pageWords) {
    return this.plugin.counter.counts(text, pageWords);
  }
  public getWordCount = (text: string): number => this.count(text).words;
  public getCharacterCount = (text: string): number => this.count(text).characters;
  public getFootnoteCount = (text: string): number => this.count(text).footnotes;
  public getCitationCount = (text: string): number => this.count(text).citations;
  public getSentenceCount = (text: string): number => this.count(text).sentences;
  public getPageCount = (text: string, pageWords: number = this.plugin.settings.pageWords): number => this.count(text, pageWords).pages;

  // Functions using page paths e.g. for use with dataviewjs
  private async countPagePath(path: string, countFunc: (text: string) => number): Promise<number | null> {
    const normalizedPath = normalizePath(path);
    const file = this.plugin.app.vault.getAbstractFileByPath(normalizedPath);

    // Check if it exists and is of the correct type
    if (file instanceof TFile) {
      const text = await this.plugin.app.vault.cachedRead(file);
      return countFunc(text);
    }

    return null;
  }

  public async getWordCountPagePath(path: string): Promise<number | null> {
    return this.countPagePath(path, this.getWordCount);
  }
  public getCharacterCountPagePath(path: string): Promise<number | null> {
    return this.countPagePath(path, this.getCharacterCount);
  }
  public getFootnoteCountPagePath(path: string): Promise<number | null> {
    return this.countPagePath(path, this.getFootnoteCount);
  }
  public getCitationCountPagePath(path: string): Promise<number | null> {
    return this.countPagePath(path, this.getCitationCount);
  }
  public getSentenceCountPagePath(path: string): Promise<number | null> {
    return this.countPagePath(path, this.getSentenceCount);
  }
  public getPageCountPagePath(path: string, pageWords: number = this.plugin.settings.pageWords): Promise<number | null> {
    return this.countPagePath(path, (text: string) => this.getPageCount(text, pageWords));
  }

  // Functions for accessing stats
  public getDailyWords(): number | null {
    if (!this.plugin.statsManager) return null;
    return this.plugin.statsManager.getDailyWords();
  }

  public getDailyCharacters(): number | null {
    if (!this.plugin.statsManager) return null;
    return this.plugin.statsManager.getDailyCharacters();
  }

  public getDailySentences(): number | null {
    if (!this.plugin.statsManager) return null;
    return this.plugin.statsManager.getDailySentences();
  }

  public getDailyFootnotes(): number | null {
    if (!this.plugin.statsManager) return null;
    return this.plugin.statsManager.getDailyFootnotes();
  }

  public getDailyCitations(): number | null {
    if (!this.plugin.statsManager) return null;
    return this.plugin.statsManager.getDailyCitations();
  }

  public getDailyPages(): number | null {
    if (!this.plugin.statsManager) return null;
    return this.plugin.statsManager.getDailyPages();
  }

  public getTotalFiles(): number | null {
    if (!this.plugin.statsManager) return null;
    return this.plugin.statsManager.getTotalFiles();
  }

  public async getTotalWords(): Promise<number | null> {
    if (!this.plugin.statsManager) return null;
    return this.plugin.statsManager.getTotalWords();
  }

  public async getTotalCharacters(): Promise<number | null> {
    if (!this.plugin.statsManager) return null;
    return this.plugin.statsManager.getTotalCharacters();
  }

  public async getTotalSentences(): Promise<number | null> {
    if (!this.plugin.statsManager) return null;
    return this.plugin.statsManager.getTotalSentences();
  }

  public async getTotalFootnotes(): Promise<number | null> {
    if (!this.plugin.statsManager) return null;
    return this.plugin.statsManager.getTotalFootnotes();
  }

  public async getTotalCitations(): Promise<number | null> {
    if (!this.plugin.statsManager) return null;
    return this.plugin.statsManager.getTotalCitations();
  }

  public async getTotalPages(): Promise<number | null> {
    if (!this.plugin.statsManager) return null;
    return this.plugin.statsManager.getTotalPages();
  }
}
