import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/**
 * 拡張を Chromium に読み込んで、主な流れを通しで確かめるスモークテスト。
 * 外部 API と編集画面はすべて偽物に差し替えるので、ネットワークにもウィキペディアにも出ない（保存も当然しない）。
 *
 *   npm run build && npm run e2e
 *   （Chromium の場所は CHROMIUM_PATH で指定）
 */

// 拡張の Service Worker からの通信も route で差し替えるため
process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS ??= '1';

const ROOT = resolve(import.meta.dirname, '../..');
const EXT = join(ROOT, '.output/chrome-mv3');
const OUT = mkdtempSync(join(tmpdir(), 'citebridge-e2e-'));
const FX = (f) => readFileSync(join(ROOT, 'tests/fixtures', f), 'utf8');
const shot = (p, n) => p.screenshot({ path: join(OUT, `${n}.png`), fullPage: true });

const WIKI_TEXT = `'''例'''は例である<ref>{{Cite book ja |last1=夏目 |first1=漱石 |title=吾輩は猫である |publisher= |date=1990 |isbn=4-00-310101-4}}</ref>。

== 脚注 ==
{{Reflist}}

== 参考文献 ==
* {{Cite journal ja |last1=山田 |title=既存 |journal=誌}}
`;

// jquery.textSelection の必要な部分だけを真似た偽の編集画面
const FAKE_EDIT = `<!doctype html><html class="client-js"><head><meta charset="utf-8"><title>編集</title></head><body>
<textarea id="wpTextbox1" style="width:600px;height:300px">${WIKI_TEXT.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</textarea>
<script>
window.mw = { config: { get: (k) => ({ wgAction: 'edit', wgPageName: '利用者:Test/sandbox' })[k] } };
window.$ = (sel) => {
  const el = document.querySelector(sel);
  return {
    trigger() { el.focus(); },
    textSelection(op, a) {
      switch (op) {
        case 'getContents': return el.value;
        case 'setContents': el.value = a; return;
        case 'getCaretPosition': return el.selectionStart;
        case 'setSelection': el.setSelectionRange(a.start, a.end ?? a.start); return;
        case 'scrollToCaretPosition': return;
        case 'encapsulateSelection': {
          const s = el.selectionStart, e = el.selectionEnd;
          const ins = (a.pre ?? '') + el.value.slice(s, e) + (a.post ?? '');
          el.value = el.value.slice(0, s) + ins + el.value.slice(e);
          el.setSelectionRange(s + ins.length, s + ins.length);
          return;
        }
      }
    },
  };
};
</script></body></html>`;

const ctx = await chromium.launchPersistentContext(join(OUT, 'profile'), {
  executablePath: process.env.CHROMIUM_PATH,
  headless: true,
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--headless=new'],
});

const routes = [
  [/doi\.org\/ra\//, () => ({ body: FX('ra_jalc.json'), ct: 'application/json' })],
  [/api\.japanlinkcenter\.org\/dois\//, () => ({ body: FX('jalc_10.20645_00000025.json'), ct: 'application/json' })],
  [/cir\.nii\.ac\.jp\/crid\/1390853649708396416\.json/, () => ({ body: FX('cir_1390853649708396416.json'), ct: 'application/json' })],
  [/ndlsearch\.ndl\.go\.jp\/api\/sru/, () => ({ body: FX('ndl_sru_jpno_90035836.xml'), ct: 'application/xml' })],
  [/da\.lib\.kobe-u\.ac\.jp\/da\/np\//, () => ({ body: `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>新聞記事文庫</title>
    </head><body><p id="t">紡績各社の操業短縮は本月より更に強化せらるべし</p>
    <table class="simple_data_block">
      <tr><th class="md_776">タイトル</th><td class="md_776"><div class="metadata_value">綿業の不振</div></td></tr>
      <tr><th class="md_788">新聞名</th><td class="md_788"><div class="metadata_value">大阪朝日新聞</div></td></tr>
      <tr><th class="md_955">出版日</th><td class="md_955"><div class="metadata_value">1930-05-03</div></td></tr>
    </table></body></html>`, ct: 'text/html; charset=utf-8' })],
  [/cir\.nii\.ac\.jp\/e2e-repo/, () => ({
    body: FX('repo_ocu_2014755_head.html').replace('<body></body>', '<body><table><tr><th>識別子タイプ</th><td>NCID</td></tr><tr><th>関連識別子</th><td>AN00029633</td></tr></table></body>'),
    ct: 'text/html; charset=utf-8',
  })],
  [/kotobank\.jp\/word\//, () => ({ body: FX('kotobank_864282.html'), ct: 'text/html; charset=utf-8' })],
  [/ja\.wikipedia\.org\/w\/index\.php/, () => ({ body: FAKE_EDIT, ct: 'text/html; charset=utf-8' })],
];
const requested = [];
const pageErrors = [];
await ctx.route('**/*', (route) => {
  const url = route.request().url();
  if (url.startsWith('chrome-extension://')) return route.continue();
  requested.push(url);
  const hit = routes.find(([re]) => re.test(url));
  if (hit) {
    const r = hit[1]();
    return route.fulfill({ status: 200, body: r.body, contentType: r.ct, headers: { 'access-control-allow-origin': '*' } });
  }
  return route.fulfill({ status: 404, body: 'not found' });
});

let [sw] = ctx.serviceWorkers();
if (!sw) sw = await ctx.waitForEvent('serviceworker');
const extId = sw.url().split('/')[2];

const wiki = await ctx.newPage();
await wiki.goto('https://ja.wikipedia.org/w/index.php?title=Sandbox&action=edit');
await wiki.waitForTimeout(800);

const panel = await ctx.newPage();
panel.on('pageerror', (e) => pageErrors.push(e.message));
// 実際のサイドパネルは 320〜400px ほどの幅。PANEL_WIDTH=340 のように指定すると、その幅で画面を確認できる
if (process.env.PANEL_WIDTH) await panel.setViewportSize({ width: Number(process.env.PANEL_WIDTH), height: 800 });
if (process.env.PANEL_DARK) await panel.emulateMedia({ colorScheme: 'dark' }); // ダークモードの見た目の確認用
await panel.goto(`chrome-extension://${extId}/sidepanel.html`);
await panel.waitForSelector('text=識別子または URL');
await shot(panel, '1-empty');

// 1) DOI から取得して生成
await panel.fill('input[placeholder^="例"]', '10.20645/00000025');
await panel.click('button:has-text("取得")');
await panel.waitForSelector('textarea.cb-code >> nth=0', { timeout: 15000 }).catch(() => {});
await panel.waitForTimeout(1500);
const wt = await panel.locator('textarea.cb-code').inputValue().catch((e) => 'ERR ' + e.message);
assert.match(wt, /^\{\{Cite journal ja \|last1=近藤 \|first1=哲 \|title=漱石とハーンの神秘主義 .*\|doi=10\.20645\/00000025/);
await shot(panel, '2-generated');

// 2) ブリッジ: サイドパネルから編集画面のタブへ直接メッセージを送る
const wikiTabId = await panel.evaluate(async () => (await chrome.tabs.query({ url: 'https://ja.wikipedia.org/*' }))[0].id);
const r1 = await panel.evaluate((id) => chrome.tabs.sendMessage(id, { type: 'wiki:status' }), wikiTabId);
assert.deepEqual(r1, { ok: true, result: { editing: true, visualEditor: false, pageName: '利用者:Test/sandbox', host: 'ja.wikipedia.org' } });
await wiki.evaluate(() => {
  const el = document.getElementById('wpTextbox1');
  const i = el.value.indexOf('である') + 3;
  el.setSelectionRange(i, i);
});
const r2 = await panel.evaluate((id) => chrome.tabs.sendMessage(id, { type: 'wiki:insert', text: '{{Sfn|近藤|1997|p=12}}', bibliography: { line: '* {{Cite journal ja |last1=近藤 |title=漱石とハーンの神秘主義 |ref={{SfnRef|近藤|1997}}}}', dedupe: ['{{SfnRef|近藤|1997}}'] } }), wikiTabId);
assert.deepEqual(r2, { ok: true, result: { bibliography: 'inserted' } });
const afterInsert = await wiki.locator('#wpTextbox1').inputValue();
assert.ok(afterInsert.includes('である{{Sfn|近藤|1997|p=12}}<ref>'), 'Sfn がカーソル位置に入る');
assert.ok(afterInsert.includes('|journal=誌}}\n* {{Cite journal ja |last1=近藤'), '参考文献節の末尾に追記される');

// 3) 記事の出典タブ（アクティブタブ判定は wiki タブを前面にして確認）
await wiki.bringToFront();
const art = await panel.evaluate(async () => {
  const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return t?.url;
});
assert.ok(art?.startsWith('https://ja.wikipedia.org/'));

// 4) 資料箱への保存と一覧
await panel.bringToFront();
await panel.click('button:has-text("資料箱に保存")');
await panel.waitForTimeout(300);
await panel.click('[role=tab]:has-text("資料箱")');
await panel.waitForTimeout(500);
await shot(panel, '3-clipboard');
await panel.click('button:has-text("設定")');
await panel.waitForTimeout(300);
await shot(panel, '4-settings');
await panel.click('button:has-text("戻る")');

// 5) ポップアップ
const popup = await ctx.newPage();
popup.on('pageerror', (e) => pageErrors.push(e.message));
await popup.setViewportSize({ width: 460, height: 700 });
await popup.goto(`chrome-extension://${extId}/popup.html`);
await popup.fill('input[placeholder^="例"]', 'https://cir.nii.ac.jp/crid/1390853649708396416');
await popup.click('button:has-text("取得")');
await popup.waitForTimeout(2000);
const pw = await popup.locator('textarea.cb-code').inputValue();
assert.ok(pw.includes('|crid=1390853649708396416') && pw.includes('{{国立国会図書館書誌ID|4196074}}'), 'CRID から CiNii と JaLC を照合');
// 2回目の JaLC 取得はキャッシュから（ネットワークに出ない）
assert.equal(requested.filter((u) => u.includes('japanlinkcenter')).length, 1);
await shot(popup, '5-popup');

// 6) 閲覧中ページ（新聞記事文庫）の取り込みと一節
const np = await ctx.newPage();
await np.goto('https://da.lib.kobe-u.ac.jp/da/np/0100012345/');
await np.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.getElementById('t')); getSelection().addRange(r); });
const npTab = await panel.evaluate(async () => (await chrome.tabs.query({ url: 'https://da.lib.kobe-u.ac.jp/*' }))[0].id);
const cap = await panel.evaluate((id) => chrome.runtime.sendMessage({ type: 'capture-tab', tabId: id, mode: 'passage' }), npTab);
assert.equal(cap.ok, true);
assert.equal(cap.recordKey, 'kobenp:0100012345');
assert.ok(cap.passageId);
await panel.bringToFront();
await panel.waitForTimeout(800);
await shot(panel, '6-captured');
// 一節にページを入れて、その一節で出典を作る
await panel.locator('input[aria-label="ページ"]').first().fill('2');
await panel.locator('input[aria-label="ページ"]').first().press('Tab');
await panel.waitForTimeout(300);
await panel.click('button:has-text("この一節で出典を作る")');
await panel.waitForTimeout(500);
assert.match(
  await panel.locator('textarea.cb-code').inputValue(),
  /^\{\{Cite news ja \|title=綿業の不振 \|newspaper=大阪朝日新聞 \|page=2 \|date=1930-05-03 \|url=https:\/\/hdl\.handle\.net\/20\.500\.14094\/0100012345 \|access-date=\d{4}-\d{2}-\d{2} \|via=神戸大学経済経営研究所 新聞記事文庫\}\}$/,
);
await shot(panel, '7-from-passage');

// 6b) コトバンク: 1 ページに複数の辞書の項目が並ぶ。#w-… を選択範囲・URL・画面位置から決める（実 DOM で確認）
const KB = 'https://kotobank.jp/word/%E5%B9%B3%E9%87%8E%E9%83%B7-864282';
const kb = await ctx.newPage();
await kb.goto(KB);
const kbTab = await panel.evaluate(async () => (await chrome.tabs.query({ url: 'https://kotobank.jp/*' }))[0].id);
const capKb = (mode) => panel.evaluate(([id, m]) => chrome.runtime.sendMessage({ type: 'capture-tab', tabId: id, mode: m }), [kbTab, mode]);
// a) 選択範囲がある項目（改訂新版 世界大百科事典）
await kb.evaluate(() => {
  const r = document.createRange();
  r.selectNodeContents(document.querySelector('article.sekaidaihyakka section.description p'));
  getSelection().removeAllRanges();
  getSelection().addRange(r);
});
let c = await capKb('use');
assert.equal(c.ok, true, JSON.stringify(c));
assert.equal(c.recordKey, 'kotobank:平野郷-864282#w-1199559', '選択範囲の項目の #w- を使う');
// a2) 「世界大百科事典（旧版）内の平野郷の言及」の抜粋は目印が無い。直前の別辞書の項目（日本歴史地名大系）に飛ばず、何番目の抜粋かで決める
const selectIn = (selector) =>
  kb.evaluate((sel) => {
    const r = document.createRange();
    r.selectNodeContents(document.querySelector(sel));
    getSelection().removeAllRanges();
    getSelection().addRange(r);
  }, selector);
await selectIn('article#sekai_refs .ex:nth-of-type(2) section.description p, article#sekai_refs .ex:nth-of-type(2) section.description');
c = await capKb('use');
assert.equal(c.recordKey, 'kotobank:平野郷-864282#w-ref2', '言及の 2 番目の抜粋');
await selectIn('article#sekai_refs .ex section.description');
c = await capKb('use');
assert.equal(c.recordKey, 'kotobank:平野郷-864282#w-ref1', '言及の 1 番目の抜粋');
const refRec = await panel.evaluate(() => chrome.runtime.sendMessage({ type: 'resolve', input: 'https://kotobank.jp/word/%E5%B9%B3%E9%87%8E%E9%83%B7-864282#sekai_refs' }));
assert.ok(refRec.candidates?.some((x) => x.extra?.wid === 'ref1'), '抜粋も候補に出る');
await selectIn('article.histchimei .ex section.description');
c = await capKb('use');
assert.match(c.recordKey, /#w-3354299$/, '日本歴史地名大系の最初の項目');
// b) 選択なし・URL に #w- なし → 画面に見えている項目（先頭のマイペディア）
await kb.evaluate(() => getSelection().removeAllRanges());
c = await capKb('use');
assert.equal(c.recordKey, 'kotobank:平野郷-864282#w-864282', '画面位置から項目を決める');
// c) URL に #w- があれば、選択が無いときはそれを使う
await kb.goto(`${KB}#w-3354299`);
await kb.evaluate(() => getSelection().removeAllRanges());
c = await capKb('use');
assert.equal(c.recordKey, 'kotobank:平野郷-864282#w-3354299', 'URL の #w- を使う');
assert.equal(c.entry?.from, 'url', '決め手が URL だと伝える');
// e) 出典を作るだけ（use）では、資料箱にも一節にも入らない。選択していた文と、同じページの他の項目の候補は返す
const idbAll = (store) =>
  panel.evaluate(
    (st) =>
      new Promise((res, rej) => {
        const q = indexedDB.open('citebridge');
        q.onerror = rej;
        q.onsuccess = () => {
          const g = q.result.transaction(st).objectStore(st).getAll();
          g.onsuccess = () => res(g.result);
          g.onerror = rej;
        };
      }),
    store,
  );
assert.equal((await idbAll('clips')).some((x) => x.recordKey.startsWith('kotobank:')), false, 'use では資料箱に入らない');
assert.equal((await idbAll('passages')).some((x) => x.recordKey.startsWith('kotobank:')), false, 'use では選択範囲を一節にしない');
await selectIn('article.sekaidaihyakka section.description p');
c = await capKb('use');
assert.equal(c.entry.from, 'selection');
assert.equal(c.entry.wid, '1199559');
assert.ok(c.entry.candidates.length >= 6 && c.entry.candidates.some((x) => x.extra?.wid === '3354299'), '同じページの全項目が切り替え先の候補に出る');
assert.ok(c.selection?.text.length > 0, '選択していた文を返す');
assert.equal(c.passageId, undefined);
// f) 明示的に保存したときだけ入る。同じ選択を繰り返しても一節は 1 つ
await capKb('passage');
c = await capKb('passage');
assert.ok(c.passageId);
const kbPassages = (await idbAll('passages')).filter((x) => x.recordKey === 'kotobank:平野郷-864282#w-1199559');
assert.equal(kbPassages.length, 1, '同じ文は重ねて保存しない');
assert.ok((await idbAll('clips')).some((x) => x.recordKey === 'kotobank:平野郷-864282#w-1199559'));
await kb.close();
// d) サイドパネルに #w- なしの URL を入れると、辞書名つきの候補が出る
await panel.bringToFront();
await panel.click('[role=tab]:has-text("作業")'); // 保存するとタブが資料箱に移っている
await panel.fill('input[placeholder^="例"]', KB);
await panel.click('button:has-text("取得")');
await panel.waitForSelector('button:has-text("改訂新版 世界大百科事典（脇田 修）")', { timeout: 15000 });
await shot(panel, '7b-kotobank-candidates');
await panel.click('button:has-text("改訂新版 世界大百科事典（脇田 修）")');
await panel.waitForTimeout(800);
const kbWt = await panel.locator('textarea.cb-code').inputValue();
assert.match(kbWt, /^\{\{Cite encyclopedia ja \|last1=脇田 \|first1=修 \|title=平野郷 \|encyclopedia=改訂新版 世界大百科事典 \|publisher=平凡社 \|url=https:\/\/kotobank\.jp\/word\/%E5%B9%B3%E9%87%8E%E9%83%B7-864282#w-1199559 \|access-date=\d{4}-\d{2}-\d{2} \|via=コトバンク\}\}$/);
await shot(panel, '7c-kotobank');

// 6c) 機関リポジトリ（WEKO）の記事ページ: 著者は漢字・カナ・ローマ字の 3 表記が並ぶ。NCID は meta に無く本文の表にだけある
const repo = await ctx.newPage();
await repo.goto('https://cir.nii.ac.jp/e2e-repo'); // host_permissions に入っているホストで代用（任意のホストは実機では許可ダイアログが要る）
const repoTab = await panel.evaluate(async () => (await chrome.tabs.query({ url: 'https://cir.nii.ac.jp/e2e-repo' }))[0].id);
const capRepo = await panel.evaluate((id) => chrome.runtime.sendMessage({ type: 'capture-tab', tabId: id, mode: 'save' }), repoTab);
assert.equal(capRepo.ok, true, JSON.stringify(capRepo));
const repoRec = await panel.evaluate(
  (key) =>
    new Promise((res, rej) => {
      const q = indexedDB.open('citebridge');
      q.onerror = rej;
      q.onsuccess = () => {
        const g = q.result.transaction('records').objectStore('records').get(key);
        g.onsuccess = () => res(g.result?.record);
        g.onerror = rej;
      };
    }),
  capRepo.recordKey,
);
assert.equal(repoRec.ids.ncid, 'AN00029633', '本文の表の NCID を拾う');
assert.equal(repoRec.ids.issn, '0385-8642');
assert.deepEqual(repoRec.authors.map((a) => a.family), ['白木', '辻野', '青木'], '3 表記を 1 人にまとめる');
await repo.close();

// 6d) 識別子が無い資料を手入力で作る
await panel.bringToFront();
await panel.click('[role=tab]:has-text("作業")');
await panel.click('button:has-text("手入力で作る")');
await panel.waitForSelector('textarea.cb-code');
await panel.locator('summary:has-text("書誌情報を直す")').click();
await panel.getByLabel('題名', { exact: true }).fill('手で入れた題名');
await panel.getByLabel('題名', { exact: true }).press('Tab');
await panel.waitForTimeout(300);
assert.match(await panel.locator('textarea.cb-code').inputValue(), /title=手で入れた題名/, '手入力した題名がウィキテキストに入る');

// 6e) ウィキテキストを手で書き換えているとき、別の出典に切り替える前に確認する
const code = panel.locator('textarea.cb-code');
await code.fill('{{Cite web |title=手で書いた}}');
let dialogMessage = '';
panel.once('dialog', (d) => { dialogMessage = d.message(); d.dismiss(); });
await panel.click('button:has-text("手入力で作る")');
await panel.waitForTimeout(300);
assert.match(dialogMessage, /手で書き換えた内容/, '手編集があると確認が出る');
assert.equal(await code.inputValue(), '{{Cite web |title=手で書いた}}', '取り消せば手編集が残る');
panel.once('dialog', (d) => d.accept());
await panel.click('button:has-text("手入力で作る")');
await panel.waitForTimeout(300);
assert.ok(!(await code.inputValue()).includes('手で書いた'), '了承すれば切り替わる');
// 手編集が無ければ確認は出ない
let asked = false;
const noAsk = () => { asked = true; };
panel.on('dialog', noAsk);
await panel.click('button:has-text("手入力で作る")');
await panel.waitForTimeout(300);
panel.off('dialog', noAsk);
assert.equal(asked, false, '手編集が無いときは確認しない');

// 6f) 最近使った資料: 資料箱に入れていなくても、さっき作った出典に戻れる
const recent = panel.locator('section[aria-labelledby="cb-recent-h"]');
await recent.waitFor();
await shot(panel, '6f-recent');
assert.ok((await recent.locator('li').count()) >= 2 && (await recent.locator('li').count()) <= 6, '最近使った資料は 6 件まで');
await recent.locator('li').first().getByRole('button', { name: /出典を作る/ }).click();
await panel.waitForTimeout(500);
assert.match(await code.inputValue(), /平野郷/, '最近使った資料から開ける');

// 6g) サイドパネルは自分のウィンドウのタブだけを対象にする（別のウィンドウに移っても挿入先は変わらない）
await wiki.bringToFront();
await panel.click('button[aria-label="編集画面の状態を更新"]');
await panel.locator('.k-chip:has-text("編集中")').waitFor();
const otherWindow = await panel.evaluate(async () => (await chrome.windows.create({ url: 'https://da.lib.kobe-u.ac.jp/da/np/0100012345/', focused: true })).id);
await panel.waitForTimeout(1500);
await panel.click('button[aria-label="編集画面の状態を更新"]');
await panel.waitForTimeout(800);
assert.ok(await panel.locator('.k-chip:has-text("編集中")').isVisible(), '別のウィンドウを操作しても、パネルの対象は変わらない');
await panel.evaluate((id) => chrome.windows.remove(id), otherWindow);

// 7) 記事の出典タブ：wiki タブを前面にして読み込み、空欄補完
await wiki.bringToFront();
await panel.click('[role=tab]:has-text("記事の点検")');
await panel.click('button:has-text("記事の出典を読み込む")');
await panel.waitForTimeout(800);
await panel.locator('button:has-text("空欄を補う候補を調べる")').first().click();
await panel.waitForTimeout(1500);
await panel.click('button:has-text("選んだ項目を記事に反映")');
await panel.waitForTimeout(800);
await panel.bringToFront();
await shot(panel, '8-article');
const filled = await wiki.locator('#wpTextbox1').inputValue();
assert.ok(filled.includes('|title=吾輩は猫である |publisher=岩波書店 |date=1990 |isbn=4-00-310101-4 |series=岩波文庫'), '空欄に記入し、既存の値（date=1990）は変えない');

assert.ok(!pageErrors.length, pageErrors.join('\n'));
console.log(`ok — スクリーンショット: ${OUT}`);
await ctx.close();
