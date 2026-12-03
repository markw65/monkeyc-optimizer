import * as fs from "node:fs";
import * as tty from "node:tty";
import { stripVTControlCharacters } from "node:util";

export class TerminalStatusManager {
  private readonly maxLines: number;
  private readonly uiStream: tty.WriteStream | null = null;
  private readonly ownsUiStream: boolean = false;
  private recentLines: string[] = [];
  private renderTimer: NodeJS.Timeout | null = null;
  private isClosed = false;
  private percentage = 0;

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
      this.uiStream.write("\x1b[?25l");
      process.once("exit", () => this.restoreCursor());
      process.once("SIGINT", () => {
        this.cleanup();
        process.exit(130);
      });
    }
  }

  public setPercentage(p: number) {
    this.percentage = Math.min(Math.max(0, p), 100) / 100;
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

  public writeCompletedOutput(parts: { line: string; err?: boolean }[]): void {
    const normalized = parts
      .map(
        ({ line, err }) =>
          `${err ? "\x1b[38;5;214m" : ""}${line}${err ? "\x1b[0m" : ""}\n`
      )
      .join("");

    if (!this.uiStream || this.isClosed) {
      process.stdout.write(normalized);
      return;
    }

    if (this.renderTimer) {
      clearTimeout(this.renderTimer);
      this.renderTimer = null;
    }

    this.uiStream.write("\r\x1b[J");

    process.stdout.write(normalized, () => this.scheduleRender());
  }

  public cleanup(): void {
    if (this.isClosed) return;
    this.isClosed = true;

    if (this.renderTimer) {
      clearTimeout(this.renderTimer);
      this.renderTimer = null;
    }

    if (this.uiStream) {
      this.uiStream.write("\r\x1b[J\x1b[?25h");
      if (this.ownsUiStream) {
        this.uiStream.end();
      }
    }
  }

  private scheduleRender(): void {
    if (this.isClosed || !this.uiStream || this.renderTimer) return;

    this.renderTimer = setTimeout(() => {
      this.renderTimer = null;
      this.renderStatus();
    }, 66);
  }

  private renderStatus(): void {
    if (!this.uiStream || this.recentLines.length === 0) return;

    const cols = this.uiStream.columns || 80;
    const dim = "\x1b[2m";
    const bright = "\x1b[1m";
    const reset = "\x1b[0m";

    const progressWidth = Math.min(cols - 1, 80);
    const doneWidth = progressWidth * this.percentage;
    const separator =
      ">".repeat(doneWidth) + "-".repeat(progressWidth - doneWidth);
    const formattedLines = this.recentLines.map((line) =>
      line.length > cols - 1 ? `${line.slice(0, cols - 4)}...` : line
    );

    const block = [`${bright}${separator}${dim}`, ...formattedLines];

    // 1. \r\x1b[J      -> Return to col 0 and wipe old status block
    // 2. block + \n    -> Print new status lines (scrolls terminal if at bottom)
    // 3. \x1b[<N>A\r   -> Move cursor back up N lines to top-left of status block
    const frame = `\r\x1b[J${block.join("\n")}${reset}\n\x1b[${block.length}A\r`;

    this.uiStream.write(frame);
  }

  private restoreCursor(): void {
    this.uiStream?.write("\x1b[?25h");
  }
}
