import { expect, test } from 'vitest';
import { visibleText } from '../src/tui/text.ts';

test('[R-VIEW-05] 仕様中のESCと端末制御文字を可視化して実行させない', () => {
  const source = '高額\x1b]52;c;clipboard\x07申請\r\u009b2J\u202e\n日本語\t本文';
  expect(visibleText(source)).toBe('高額\\x1b]52;c;clipboard\\x07申請\\x0d\\x9b2J\\u202e\n日本語    本文');
  expect(source).toContain('\x1b');
});
