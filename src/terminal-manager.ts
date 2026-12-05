import * as fs from "node:fs";
import * as tty from "node:tty";
import { stripVTControlCharacters } from "node:util";

export interface OutputPart {
  line: string;
  err?: boolean;
}

export class TerminalStatusManager {
  private readonly maxLines: number;
  private readonly uiStream: tty.WriteStream | null = null;
  private readonly ownsUiStream: boolean = false;
  private recentLines: string[] = [];
  private renderTimer: NodeJS.Timeout | null = null;
  private isClosed = false;
  private percentage = 0;
  private resizeTimer: NodeJS.Timeout | null = null;
  private isResizing = false;
  private lastFooterStart = 1;

  constructor(maxLines = 3) {
    this.maxLines = maxLines;

    if (process.stdout.isTTY) {
      this.uiStream = process.stdout;
    } else if (process.stderr.isTTY) {
      this.uiStream = process.stderr;
    } else {
      try {
        const fd = fs.openSync("/dev/tty", "w");
        this.uiStream = new tty.WriteStream(fd);
        this.ownsUiStream = true;
      } catch {
        this.uiStream = null;
      }
    }

    if (this.uiStream) {
      this.initScrollRegion();
      process.on("SIGWINCH", () => this.handleResize());

      process.once("exit", () => this.restoreTerminalSync());
      process.once("SIGINT", () => {
        this.cleanupSync();
        process.exit(130);
      });
    }
  }

  private initScrollRegion(): void {
    if (!this.uiStream || this.isClosed || !this.uiStream.writable) return;

    const rows = this.uiStream.rows || 24;
    const scrollBottom = Math.max(1, rows - this.footerHeight);
    this.lastFooterStart = scrollBottom + 1;

    // Only print \n on initial startup so existing prompt content scrolls up once
    const initSeq =
      `\x1b[?25l` +
      `\n`.repeat(this.footerHeight) +
      `\x1b[1;${scrollBottom}r` +
      `\x1b[${scrollBottom};1H`;

    this.uiStream.write(initSeq);
    this.renderStatus();
  }

  private getTerminalSize(): { rows: number; cols: number } {
    if (this.uiStream) {
      // Force Node's tty.WriteStream to re-query TIOCGWINSZ ioctl on /dev/tty
      const streamWithRefresh = this.uiStream as tty.WriteStream & {
        _refreshSize?: () => void;
      };
      streamWithRefresh._refreshSize?.();

      if (this.uiStream.rows && this.uiStream.columns) {
        return { rows: this.uiStream.rows, cols: this.uiStream.columns };
      }
    }
    return {
      rows: process.stderr.rows || process.stdout.rows || 24,
      cols: process.stderr.columns || process.stdout.columns || 80,
    };
  }

  private handleResize(): void {
    if (!this.uiStream || this.isClosed || !this.uiStream.writable) return;

    if (!this.isResizing) {
      this.isResizing = true;
      if (this.renderTimer) {
        clearTimeout(this.renderTimer);
        this.renderTimer = null;
      }
      // Save cursor (\x1b7), unlock scroll region, wipe old footer, and restore cursor (\x1b8)
      this.uiStream.write(
        `\x1b7\x1b[r\x1b[${this.lastFooterStart};1H\x1b[J\x1b8`
      );
    }

    if (this.resizeTimer) clearTimeout(this.resizeTimer);

    this.resizeTimer = setTimeout(() => {
      this.resizeTimer = null;
      this.isResizing = false;
      if (this.isClosed || !this.uiStream || !this.uiStream.writable) return;

      const { rows } = this.getTerminalSize();
      const scrollBottom = Math.max(1, rows - this.footerHeight);
      this.lastFooterStart = scrollBottom + 1;

      this.uiStream.write(`\x1b[1;${scrollBottom}r\x1b[${scrollBottom};1H`);
      this.renderStatus();
    }, 100);
  }

  private get footerHeight(): number {
    return 1 + this.maxLines; // 1 progress bar + maxLines tail rows
  }

  private setupScrollRegion(): void {
    if (!this.uiStream || this.isClosed || !this.uiStream.writable) return;

    const rows = this.uiStream.rows || 24;
    const scrollBottom = Math.max(1, rows - this.footerHeight);

    // 1. Hide cursor
    // 2. Print N newlines so existing content near bottom scrolls up out of the footer zone
    // 3. Set scrolling region to rows 1..scrollBottom
    // 4. Move cursor to bottom-left of scrolling region
    const initSeq =
      `\x1b[?25l` +
      `\n`.repeat(this.footerHeight) +
      `\x1b[1;${scrollBottom}r` +
      `\x1b[${scrollBottom};1H`;

    this.uiStream.write(initSeq);
    this.renderStatus();
  }

  public setPercentage(pct: number): void {
    if (this.isClosed || !this.uiStream) return;
    this.percentage = Math.max(0, Math.min(100, pct));
    this.scheduleRender();
  }

  public pushLiveLine(testName: string, line: string): void {
    if (!this.uiStream || this.isClosed) return;

    const cleanLines = stripVTControlCharacters(line)
      .trim()
      .split(/[\r\n]+/g);
    cleanLines.forEach((cleanLine) => {
      if (!cleanLine) return;

      this.recentLines.push(`[${testName}] ${cleanLine}`);

      if (this.recentLines.length > this.maxLines) {
        this.recentLines.shift(); // O(1) drop oldest line instead of slicing
      }
    });

    this.scheduleRender();
  }

  public writeCompletedOutput(parts: OutputPart[]): void {
    if (parts.length === 0) return;

    const useColor = Boolean(this.uiStream);
    const orange = "\x1b[38;5;214m";
    const reset = "\x1b[0m";

    const normalized =
      parts
        .map(({ line, err }) =>
          err && useColor ? `${orange}${line}${reset}` : line
        )
        .join("\n") + "\n";

    // No clearing or redrawing needed! xterm scrolls only the upper region automatically.
    process.stdout.write(normalized);
  }

  public cleanupSync(): void {
    if (this.isClosed) return;
    this.isClosed = true;

    if (this.resizeTimer) {
      clearTimeout(this.resizeTimer);
      this.resizeTimer = null;
    }

    if (this.renderTimer) {
      clearTimeout(this.renderTimer);
      this.renderTimer = null;
    }

    this.restoreTerminalSync();
    if (this.ownsUiStream && this.uiStream?.writable) {
      this.uiStream.end();
    }
  }

  private restoreTerminalSync(): void {
    if (!this.uiStream || !this.uiStream.writable) return;

    const rows = this.uiStream.rows || 24;
    const footerStart = Math.max(1, rows - this.footerHeight + 1);

    // 1. Reset scrolling region back to full screen (\x1b[r)
    // 2. Jump to where the footer started and wipe it (\x1b[J)
    // 3. Show cursor (\x1b[?25h)
    this.uiStream.write(`\x1b[r\x1b[${footerStart};1H\x1b[J\x1b[?25h`);
  }

  private scheduleRender(): void {
    if (
      this.isClosed ||
      !this.uiStream ||
      this.renderTimer ||
      this.isResizing
    ) {
      return;
    }
    this.renderTimer = setTimeout(() => {
      this.renderTimer = null;
      this.renderStatus();
    }, 66);
  }

  private renderStatus(): void {
    if (
      this.isClosed ||
      !this.uiStream ||
      !this.uiStream.writable ||
      this.isResizing
    ) {
      return;
    }

    const rows = this.uiStream.rows || 24;
    const cols = this.uiStream.columns || 80;
    const footerStart = Math.max(1, rows - this.footerHeight + 1);

    const width = Math.min(cols - 1, 60);
    const filled = Math.round((this.percentage / 100) * width);
    const empty = Math.max(0, width - filled);
    const progressBar = `\x1b[1;36m${">".repeat(filled)}\x1b[22;2m${"-".repeat(empty)}\x1b[0m`;

    const formattedLines = this.recentLines.map((line) =>
      line.length > cols - 1 ? `${line.slice(0, cols - 4)}...` : line
    );
    const linesBlock =
      formattedLines.length > 0
        ? `\n\x1b[2m${formattedLines.join("\n")}\x1b[0m`
        : "";

    // 1. \x1b7                       -> Save cursor position inside scrolling region
    // 2. \x1b[<footerStart>;1H\x1b[J -> Jump to pinned footer and wipe it
    // 3. progressBar + linesBlock    -> Draw updated footer
    // 4. \x1b8                       -> Restore cursor position back inside scrolling region
    const frame = `\x1b[?2026h\x1b7\x1b[${footerStart};1H\x1b[J${progressBar}${linesBlock}\x1b8\x1b[?2026l`;

    this.uiStream.write(frame);
  }
}
