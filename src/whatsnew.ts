// "What's new" popup for people who UPDATED (never on a fresh install). From the
// obsidian-plugin-craft skill. Raise WHATS_NEW_VERSION and add slides at the front for a
// release with new features; keep it for fix-only releases. The pictures are 1280 x 720 WebP,
// bundled into main.js (esbuild dataurl loader), so the popup loads nothing from the network.
import { App, Modal, setIcon } from "obsidian";
import FOLDER_MENU from "./assets/whatsnew-folder-menu.webp";
import FOLDERS_PAGE from "./assets/whatsnew-folders-page.webp";

// The version of the popup's CONTENT. Raise it to the release's version when a
// release brings new features (and rewrite SLIDES); keep it for fix-only releases.
export const WHATS_NEW_VERSION = "1.0.5";

// Numeric, part by part: "1.2.10" > "1.2.9"; missing parts count as 0.
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => v.split(".").map((p) => parseInt(p, 10) || 0);
  const pa = parts(a);
  const pb = parts(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}

export function whatsNewSeen(seen: string | undefined): boolean {
  return !!seen && compareVersions(seen, WHATS_NEW_VERSION) >= 0;
}

export type SlideAction = "settings";

interface Slide {
  since: string; // the release that brought it; an update shows only slides newer than the popup last seen
  label: string; // one word above the title ("Setup", "Tabs", "Look")
  title: string; // the benefit, short
  text: string; // one or two lines
  image: string;
  alt: string;
  action?: SlideAction; // one button, usually on the last slide
}

const ACTION_TEXT: Record<SlideAction, string> = { settings: "Open the settings" };

// Newest first. A feature release adds its slides at the front with its own `since`.
const SLIDES: Slide[] = [
  {
    since: "1.0.5",
    label: "Folders",
    title: "Leave whole folders out of your counts",
    text: "Right-click a folder and choose “Do not count words in this folder”. Its notes stay out of today's words, the vault total and the charts.",
    image: FOLDER_MENU,
    alt: "The folder menu in the file list, with “Do not count words in this folder”",
  },
  {
    since: "1.0.5",
    label: "Settings",
    title: "All left-out folders on one page",
    text: "The settings page “Folders” lists them: + adds a folder, × counts it again. Past days keep their numbers.",
    image: FOLDERS_PAGE,
    alt: "The Folders settings page with two folders that do not count",
    action: "settings",
  },
];

// The slides newer than the popup last seen, or all (no `seen`: the command,
// or an update from before any popup).
export function slidesFor(seen?: string): Slide[] {
  if (!seen) return SLIDES;
  const fresh = SLIDES.filter((s) => compareVersions(s.since, seen) > 0);
  return fresh.length ? fresh : SLIDES;
}

export interface WhatsNewOptions {
  pluginName: string;
  seen?: string; // the popup version seen before (pass settings.whatsNewSeen on an update; leave out for the command)
  actions: Partial<Record<SlideAction, () => void>>;
  onShown?: () => void; // records the popup as seen as soon as it is on screen
}

// One feature per slide: picture, accent label, title, one line. Dots, n / N,
// Back and Next (Done on the last slide); the arrow keys move too.
export class WhatsNewModal extends Modal {
  private index = 0;
  private slides: Slide[] = [];
  private slideEls: HTMLElement[] = [];
  private dotEls: HTMLElement[] = [];
  private counterEl!: HTMLElement;
  private backBtn!: HTMLButtonElement;
  private nextBtn!: HTMLButtonElement;

  constructor(
    app: App,
    private readonly opts: WhatsNewOptions,
  ) {
    super(app);
  }

  onOpen() {
    const { modalEl, contentEl, titleEl } = this;
    modalEl.addClass("bbwc-whatsnew-modal");
    titleEl.setText(`What's new in ${this.opts.pluginName}`);

    this.slides = slidesFor(this.opts.seen);
    const deck = contentEl.createDiv({ cls: "bbwc-whatsnew-deck" });
    this.slides.forEach((s, i) => {
      const el = deck.createDiv({ cls: "bbwc-whatsnew-slide", attr: { role: "group", "aria-label": `${i + 1} of ${this.slides.length}` } });
      el.createDiv({ cls: "bbwc-whatsnew-stage" }).createEl("img", { attr: { src: s.image, alt: s.alt, draggable: "false" } });
      el.createDiv({ cls: "bbwc-whatsnew-label", text: s.label });
      el.createEl("h3", { cls: "bbwc-whatsnew-title", text: s.title });
      el.createEl("p", { cls: "bbwc-whatsnew-text", text: s.text });
      const run = s.action ? this.opts.actions[s.action] : undefined;
      if (s.action && run) {
        const b = el.createEl("button", { cls: "bbwc-whatsnew-try", text: ACTION_TEXT[s.action] });
        b.addEventListener("click", () => {
          this.close();
          run();
        });
      }
      this.slideEls.push(el);
    });

    // One slide: no dots and no "1 / 1" (CSS: .whatsnew-footer.is-single).
    const footer = modalEl.createDiv({ cls: "bbwc-whatsnew-footer" + (this.slides.length === 1 ? " is-single" : "") });
    const dots = footer.createDiv({ cls: "bbwc-whatsnew-dots" });
    this.slides.forEach((s, i) => {
      const d = dots.createEl("button", { cls: "bbwc-whatsnew-dot", attr: { "aria-label": `Slide ${i + 1}: ${s.title}` } });
      d.addEventListener("click", () => this.show(i));
      this.dotEls.push(d);
    });
    this.counterEl = footer.createDiv({ cls: "bbwc-whatsnew-counter" });
    footer.createDiv({ cls: "bbwc-whatsnew-spacer" });
    this.backBtn = footer.createEl("button", { cls: "bbwc-whatsnew-back" });
    setIcon(this.backBtn.createSpan(), "chevron-left");
    this.backBtn.createSpan({ text: "Back" });
    this.backBtn.addEventListener("click", () => this.show(this.index - 1));
    this.nextBtn = footer.createEl("button", { cls: "mod-cta bbwc-whatsnew-next" });
    this.nextBtn.addEventListener("click", () => {
      if (this.index < this.slides.length - 1) this.show(this.index + 1);
      else this.close();
    });

    this.scope.register([], "ArrowRight", () => {
      this.show(this.index + 1);
      return false;
    });
    this.scope.register([], "ArrowLeft", () => {
      this.show(this.index - 1);
      return false;
    });

    this.show(0);
    this.opts.onShown?.();
  }

  private show(i: number) {
    this.index = Math.max(0, Math.min(this.slides.length - 1, i));
    this.slideEls.forEach((el, n) => el.toggleClass("is-active", n === this.index));
    this.dotEls.forEach((el, n) => el.toggleClass("is-active", n === this.index));
    this.counterEl.setText(`${this.index + 1} / ${this.slides.length}`);
    this.backBtn.toggleClass("is-hidden", this.index === 0);
    this.nextBtn.setText(this.index === this.slides.length - 1 ? "Done" : "Next");
  }

  onClose() {
    this.contentEl.empty();
  }
}
