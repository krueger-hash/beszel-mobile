/** Lines per text block: long logs become a few dozen list items instead of one huge text. */
export const LINES_PER_BLOCK = 50;

export interface LogBlock {
  key: string;
  text: string;
}

/** Splits log text into blocks of whole lines for a virtualised list. */
export function toLogBlocks(logs: string): { blocks: LogBlock[]; lines: number } {
  const lines = logs.replace(/\n+$/, '').split('\n');
  if (lines.length === 1 && lines[0] === '') return { blocks: [], lines: 0 };
  const blocks: LogBlock[] = [];
  for (let i = 0; i < lines.length; i += LINES_PER_BLOCK) {
    blocks.push({ key: `log${i}`, text: lines.slice(i, i + LINES_PER_BLOCK).join('\n') });
  }
  return { blocks, lines: lines.length };
}
