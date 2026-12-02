import test from 'node:test';
import assert from 'node:assert/strict';
import { markdownPlain } from './markdownPlain.ts';

test('markdownPlain: the words, in order, without the marks', () => {
  assert.equal(markdownPlain('### هزینه‌ها\n\n| بخش | هزینه |\n| --- | --- |\n| تبلیغات | ۴۵ \\| میلیون |'), 'هزینه‌ها\n\nبخش، هزینه\nتبلیغات، ۴۵ | میلیون');
  assert.equal(markdownPlain('- **مهم:** با [سارا](https://x.ir/a) هماهنگ شود\n1. `کد` دوم\n> نقل'), 'مهم: با سارا هماهنگ شود\nکد دوم\nنقل');
  assert.equal(markdownPlain('متن ساده بی‌علامت'), 'متن ساده بی‌علامت');
  assert.equal(markdownPlain('```\nconst a = 1\n```'), 'const a = 1');
});
