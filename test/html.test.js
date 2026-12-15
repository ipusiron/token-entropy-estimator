import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { read } from './load.js';

const html = read('index.html');

// 計算・コピー・時計だけをダミーにして、「作る」「まとめて比べる」のイベントを動かす。
function exerciseInputs() {
  const nodes = new Map(), pending = [];
  const node = (id) => {
    if (!nodes.has(id)) nodes.set(id, {
      addEventListener(event, handler) { this[event] = handler; },
      select() { this.selected = true; },
      focus() {}, replaceChildren() {}
    });
    return nodes.get(id);
  };
  const ui = {
    document: { getElementById: node, querySelectorAll: () => [] },
    navigator: { clipboard: { writeText: () => new Promise((resolve, reject) => pending.push({ resolve, reject })) } },
    TokenEntropy: { generate: () => 'dummy', batchAnalyze: (text) => ({ count: 0, text }) },
    TokenMessages: { t: (key) => key },
    setTimeout(fn) { ui.timer = fn; return fn; },
    clearTimeout(fn) { if (ui.timer === fn) ui.timer = null; }
  };
  const src = read('script.js');
  vm.runInNewContext(src.slice(0, src.indexOf('  initLanguage();')) + [
    'renderGenControls = renderGenInfo = () => {};',
    'genSettings = () => ({ id: "dummy", length: 5 });',
    'globalThis.state = state; bindGen(); bindBatch(); })();'
  ].join('\n'), ui);
  return { ui, node, pending };
}

test('生成条件を変えると古い出力のコピー・転送が無効になり、遅れたコピー失敗で新しい値を選択しない', async () => {
  const { node, pending } = exerciseInputs();
  for (const id of ['genAlphabet', 'genBits']) {
    node('genMake').click();
    assert.equal(node('genCopy').disabled, false);
    const request = node('genCopy').click();
    node(id).change();
    assert.equal(node('genOutput').value, '');
    assert.equal(node('genStatus').textContent, '');
    assert.ok(node('genCopy').disabled && node('genToResult').disabled);
    node('genMake').click();
    pending.shift().reject(new Error('denied'));
    await request;
    assert.equal(node('genStatus').textContent, 'gen.made');
    assert.ok(!node('genOutput').selected);
  }
});

test('連続コピーでは最新の操作だけを通知する', async () => {
  const { node, pending } = exerciseInputs();
  node('genMake').click();
  const first = node('genCopy').click(), last = node('genCopy').click();
  pending[1].resolve();
  await last;
  pending[0].reject(new Error('denied'));
  await first;
  assert.equal(node('genStatus').textContent, 'gen.copied');
  assert.ok(!node('genOutput').selected);
});

test('一括入力の編集ですぐに前の結果を消し、変換中は保留し、クリアで再解析の予約を取り消す', () => {
  const { ui, node } = exerciseInputs();
  const box = node('batch');
  ui.state.batchResult = { count: 3 };
  box.value = 'AA';
  box.input({});
  assert.equal(node('batchCount').textContent, '—');
  assert.ok(ui.timer);
  box.input({ isComposing: true });
  assert.equal(ui.timer, null);
  box.value = 'BB';
  box.compositionend({});
  ui.timer();
  assert.equal(ui.state.batchResult.text, 'BB');
  box.input({});
  node('batchClear').click();
  assert.equal(ui.timer, null);
  assert.equal(ui.state.batchResult.text, '');
});

test('CSP: インラインのスクリプト・スタイルを許さず、外部へつながない。meta で効かない指定は書かない', () => {
  const m = html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/);
  assert.ok(m);
  const csp = m[1];
  for (const d of ["default-src 'self'", "script-src 'self'", "style-src 'self'", "img-src 'self' data:", "connect-src 'none'", "object-src 'none'",
    "base-uri 'none'", "form-action 'none'"]) {
    assert.ok(csp.includes(d), d);
  }
  assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval|https:|frame-ancestors/);
  assert.doesNotMatch(html, /X-Frame-Options|X-Content-Type-Options/);
  assert.match(html, /<meta name="referrer" content="no-referrer" \/>/);
  assert.match(html, /<noscript>/);
});

test('インラインのスクリプト・イベントハンドラー・style 属性がない。スクリプトは決まった順に読む（file:// でも動く通常のスクリプト）', () => {
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/);
  assert.doesNotMatch(html, /\son[a-z]+=/i);
  assert.doesNotMatch(html, /\sstyle=/);
  assert.doesNotMatch(html, /type="module"/);
  const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(scripts, ['js/theme-init.js', 'js/messages.js', 'js/i18n.js', 'js/samples.js', 'js/entropy-core.js', 'js/theme.js', 'js/tabs.js',
    'script.js']);
  for (const s of scripts.slice(1)) assert.match(html, new RegExp(`<script src="${s}" defer></script>`));
  for (const f of ['script.js', 'js/theme.js', 'js/entropy-core.js', 'js/i18n.js', 'js/tabs.js']) {
    const src = read(f);
    assert.doesNotMatch(src, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/, f);
    assert.doesNotMatch(src, /\.cssText|setAttribute\('style'|alert\(|confirm\(/, f);
  }
});

test('画面の要素の id がそろっている（それぞれ1つだけ）', () => {
  const ids = ['token', 'btnClear', 'charset', 'customSizeField', 'customSize', 'standard', 'customBitsField', 'customBits', 'customBitsError', 'valid',
    'validError', 'gpus', 'gpusError', 'customRate', 'customRateError', 'verdict', 'bits', 'bitsKind', 'format', 'alphabet', 'counted', 'perChar',
    'shannon', 'gauge', 'gaugeFill', 'gaugeMark', 'notes', 'timeTable', 'scanTable', 'btnTheme', 'btnLang', 'helpDialog', 'helpTitle', 'helpClose',
    'batch', 'batchClear', 'batchVerdict', 'batchCount', 'batchLength', 'batchAlphabet', 'batchDup', 'batchSum', 'batchBaseline', 'batchSingle',
    'batchChart', 'batchNotes', 'lengthTable', 'genAlphabet', 'genBits', 'genLength', 'genBias', 'genMake', 'genOutput', 'genCopy', 'genToResult',
    'genToBatch', 'genStatus', 'tab-single', 'tab-batch', 'tab-make', 'tab-more', 'panel-single', 'panel-batch', 'panel-make', 'panel-more'];
  for (const id of ids) assert.equal(html.split(`id="${id}"`).length - 1, 1, id);
  const all = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(all).size, all.length);
});

test('ボタンには type、入力欄にはラベル、状態の表示は aria-live、外部リンクは noopener noreferrer', () => {
  for (const m of html.matchAll(/<button\b[^>]*>/g)) assert.match(m[0], /type="button"/, m[0]);
  for (const m of html.matchAll(/<(input|textarea|select)\b[^>]*id="([^"]+)"/g)) assert.match(html, new RegExp(`<label for="${m[2]}"`), m[2]);
  for (const id of ['verdict', 'notes', 'customBitsError', 'validError', 'gpusError', 'customRateError', 'batchVerdict', 'batchNotes', 'genStatus']) {
    assert.match(html, new RegExp(`id="${id}"[^>]*aria-live="polite"`), id);
  }
  for (const m of html.matchAll(/<a\b[^>]*target="_blank"[^>]*>/g)) assert.match(m[0], /rel="noopener noreferrer"/, m[0]);
  for (const id of ['customBits', 'valid', 'gpus', 'customRate']) assert.match(html, new RegExp(`id="${id}"[^>]*aria-describedby="${id}Error"`), id);
});

test('サンプルのボタンは js/samples.js の順と同じ。ヘルプの ? ボタンには、それぞれの話題がある', () => {
  const buttons = [...html.matchAll(/data-sample="(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(buttons, ['uuid4', 'uuid7', 'hex32', 'base64', 'alnum16', 'alnum32', 'jwt', 'github', 'same', 'password']);
  const helps = [...html.matchAll(/class="help-icon" data-help="(\w+)" aria-label="[^"]+"/g)].map((m) => m[1]);
  assert.deepEqual(helps, ['charset', 'standard', 'valid', 'shannon', 'time', 'scanners', 'batch']);
  for (const h of helps) assert.match(html, new RegExp(`data-help-topic="${h}" hidden`), h);
  assert.match(html, /<dialog id="helpDialog" class="help-dialog" aria-labelledby="helpTitle">/);
  // ? ボタンは label の外に置く（label の中だと、押したときに入力欄へフォーカスが移る）
  assert.doesNotMatch(html, /<label[^>]*>[^<]*<button/);
});

test('一括分析のサンプルの行と判定の間は、フォーカスの枠より広く空いている', () => {
  // サンプルの行のすぐ下に判定が来る。判定の上の余白が 0 だと、ボタンと判定の枠が接し、フォーカスの枠が判定に重なる
  assert.match(html, /data-batch="uuid7"[^\n]*\n\s*<\/div>\n\s*<p id="batchVerdict" class="verdict"/);
  const css = read('style.css');
  const focus = css.match(/:focus-visible \{\s*outline: (\d+)px solid [^;]+;\s*outline-offset: (\d+)px;/);
  assert.ok(focus);
  const ring = Number(focus[1]) + Number(focus[2]);
  const gap = css.match(/\.samples \+ \.verdict \{\s*margin-top: (\d+)px;/);
  assert.ok(gap, '.samples + .verdict の margin-top がない');
  assert.ok(Number(gap[1]) >= ring + 8, `${gap[1]}px < ${ring + 8}px`);
});

test('タブは4つ（1本を調べる・まとめて比べる・作る・補講）。タブとパネルが対応し、最初のタブだけが選ばれて見えている', async () => {
  const { load } = await import('./load.js');
  const { TokenTabs } = load('js/tabs.js');
  const tabRe = new RegExp('<button type="button" class="tab" role="tab" id="tab-(\\w+)" aria-controls="panel-(\\w+)" '
    + 'aria-selected="(\\w+)" tabindex="(-?\\d)" data-tab="(\\w+)">', 'g');
  const tabs = [...html.matchAll(tabRe)];
  assert.deepEqual(tabs.map((m) => m[1]), [...TokenTabs.NAMES]);
  for (const [, id, panel, selected, tabindex, name] of tabs) {
    assert.equal(panel, id);
    assert.equal(name, id);
    assert.equal(selected, String(id === 'single'));
    assert.equal(tabindex, id === 'single' ? '0' : '-1');
    const hidden = id === 'single' ? '' : ' hidden';
    assert.match(html, new RegExp(`<div class="tab-panel" id="panel-${id}" role="tabpanel" aria-labelledby="tab-${id}"${hidden}>`), id);
  }
  assert.match(html, /<div class="tabs" role="tablist" aria-label="[^"]+" data-i18n-attr="aria-label:ui\.tabsLabel">/);
  // パネルごとの中身（見出しの id で確かめる）。ヘルプのダイアログはどのパネルにも入れない
  const panelOf = (needle) => {
    const at = html.indexOf(needle);
    const opens = [...html.slice(0, at).matchAll(/<div class="tab-panel" id="panel-(\w+)"/g)];
    const lastOpen = html.lastIndexOf('<div class="tab-panel"', at);
    const closed = html.slice(lastOpen, at).split('\n').some((l) => l === '    </div>');
    return opens.length && !closed ? opens[opens.length - 1][1] : null;
  };
  const expected = { inputHeading: 'single', resultHeading: 'single', batchHeading: 'batch', genHeading: 'make', howHeading: 'more', relatedHeading: 'more',
    helpDialog: null, introHeading: null };
  for (const [id, panel] of Object.entries(expected)) assert.equal(panelOf(`id="${id}"`), panel, id);
});

test('判定の基準の選択肢は、ロジックの基準と同じ（既定は128ビット）', async () => {
  const { core } = await import('./load.js');
  const TE = core();
  const options = [...html.matchAll(/<option value="(\w+)" data-i18n="ui\.st\w+"( selected)?/g)].map((m) => [m[1], !!m[2]]);
  assert.deepEqual(options.map((o) => o[0]), [...TE.STANDARDS.map((s) => s.id), 'custom']);
  assert.deepEqual(options.filter((o) => o[1]).map((o) => o[0]), [TE.DEFAULT_STANDARD]);
  const charsets = [...html.matchAll(/<option value="(\w+)" data-i18n="ui\.cs\w+"/g)].map((m) => m[1]);
  assert.deepEqual(charsets, ['auto', ...Object.keys(TE.OVERRIDES), 'custom']);
});

test('関連ツールの名前は各ツールの README の正式な表記（Day089 は KeyWalk Analyzer）で、画面・辞書・README（日英）でそろう', () => {
  const names = [...html.matchAll(/<a href="https:\/\/ipusiron\.github\.io\/[a-z0-9-]+\/"[^>]*>(Day\d{3} [^<]+)<\/a>/g)].map((m) => m[1]);
  assert.ok(names.includes('Day089 KeyWalk Analyzer'), names.join(', '));
  for (const f of ['index.html', 'js/messages.js', 'README.md', 'README.en.md']) assert.doesNotMatch(read(f), /Keywalk/, f);
  for (const f of ['README.md', 'README.en.md']) {
    const text = read(f);
    for (const n of names) assert.ok(text.includes(`[${n}](`), `${f}: ${n}`);
  }
});
