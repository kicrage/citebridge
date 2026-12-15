import { describe, expect, it } from 'vitest';
import { applyOverrides } from '../src/core/merge/merge';
import { emptyRecord } from '../src/core/model/record';
import { generate } from '../src/core/templates/generate';

// サイドパネルの「手入力で作る」は、白紙のレコードから始める。題名も著者も無い状態で落ちないこと
describe('手入力で作る（白紙のレコード）', () => {
  const blank = () => {
    const r = emptyRecord('manual:test');
    r.type = 'webpage';
    return r;
  };

  it('白紙でもテンプレートを生成でき、必須項目の不足は検証で知らせる', () => {
    const g = generate(blank(), { family: 'ja', today: '2026-12-16' });
    expect(g.call.template).toMatch(/^Cite web/);
    expect(g.issues.length).toBeGreaterThan(0);
  });

  it('手で題名と URL を入れると、その値がウィキテキストに入る', () => {
    const r = applyOverrides(blank(), { title: { ja: '手で入れた題名' }, url: 'https://example.com/a' });
    const g = generate(r, { family: 'ja', today: '2026-12-16' });
    expect(g.wikitext).toContain('title=手で入れた題名');
    expect(g.wikitext).toContain('url=https://example.com/a');
  });
});
