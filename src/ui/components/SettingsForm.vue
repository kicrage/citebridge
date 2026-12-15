<script setup lang="ts">
import { computed, ref } from 'vue';
import { PROFILE_INFO } from '@/core/templates/profiles';
import { db, exportData, importData } from '@/db/dexie';
import { modeItems } from '../labels';
import { notify, settings } from '../store';
import Btn from '../kit/Btn.vue';
import Choice from '../kit/Choice.vue';
import Field from '../kit/Field.vue';
import Icon from '../kit/Icon.vue';
import TextInput from '../kit/TextInput.vue';

const familyItems = [
  { value: 'auto', label: '記事に合わせる（記事内で多い方）' },
  { value: 'ja', label: 'Cite ○○ ja に固定' },
  { value: '2', label: 'Cite ○○2 に固定' },
];
const layoutItems = [
  { value: 'auto', label: '記事に合わせる' },
  { value: 'inline', label: '横並び（1行）' },
  { value: 'block', label: '縦並び（引数ごとに改行）' },
];

// 旧設定（真偽値）が残っていても「自動で作られないときだけ」として表示する（mapper 側の解釈と同じ）
const sfnRefMode = computed<'needed' | 'always' | 'never'>({
  get: () => {
    const v = settings.value.sfnRef as unknown;
    return v === 'always' ? 'always' : v === 'never' || v === false ? 'never' : 'needed';
  },
  set: (v) => {
    settings.value.sfnRef = v;
  },
});

async function doExport() {
  const data = await exportData();
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `citebridge-${data.exportedAt.slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
}

const fileInput = ref<HTMLInputElement>();
async function doImport(ev: Event) {
  const f = (ev.target as HTMLInputElement).files?.[0];
  if (!f) return;
  try {
    const n = await importData(JSON.parse(await f.text()));
    notify(`${n} 件の文献を読み込みました`);
  } catch (e: any) {
    notify(String(e?.message ?? e), 'error');
  }
  (ev.target as HTMLInputElement).value = '';
}

async function clearCache() {
  const n = await db.raw.count();
  await db.raw.clear();
  notify(`取得結果のキャッシュ ${n} 件を消しました（次の取得は通信し直します）`);
}
</script>

<template>
  <div class="cb-stack">
    <Field label="テンプレートの系統" group>
      <Choice v-for="i in familyItems" :key="i.value" v-model="settings.family" type="radio" name="family" :value="i.value">{{ i.label }}</Choice>
    </Field>
    <Field v-if="settings.family === 'auto'" label="記事に出典が無いとき" group>
      <Choice v-model="settings.defaultFamily" type="radio" name="defaultFamily" value="ja">Cite ○○ ja</Choice>
      <Choice v-model="settings.defaultFamily" type="radio" name="defaultFamily" value="2">Cite ○○2</Choice>
    </Field>
    <Field label="一節の使い方（既定）" description="挿入するときに個別に変えられます" group>
      <Choice v-for="i in modeItems" :key="i.value" v-model="settings.passageMode" type="radio" name="mode" :value="i.value">{{ i.label }}</Choice>
    </Field>
    <Field label="著者名" group>
      <Choice v-model="settings.nameStyle" type="radio" name="names" value="last-first">last= と first= に分ける</Choice>
      <Choice v-model="settings.nameStyle" type="radio" name="names" value="author">author= に「姓 名」</Choice>
    </Field>
    <Field label="日付" group>
      <Choice v-model="settings.dateStyle" type="radio" name="date" value="iso">2024-05-01</Choice>
      <Choice v-model="settings.dateStyle" type="radio" name="date" value="ja">2024年5月1日</Choice>
    </Field>
    <Field label="書式" group>
      <Choice v-for="i in layoutItems" :key="i.value" v-model="settings.layout" type="radio" name="layout" :value="i.value">{{ i.label }}</Choice>
    </Field>
    <Field label="和文の本題と副題のつなぎ">
      <TextInput v-model="settings.subtitleJoinJa" />
    </Field>
    <Choice v-model="settings.urlWithId" type="switch">DOI・CRID などがあっても url= を書く</Choice>
    <Field
      label="ref=（Sfn から参照するためのアンカー）"
      description="図書・論文などで、著者と年から自動で作られるアンカーと Sfn のキーが違うときは、どれを選んでも付けます"
      group
    >
      <Choice v-model="sfnRefMode" type="radio" name="sfnRef" value="needed">自動で作られないときだけ付ける（推奨）</Choice>
      <Choice v-model="sfnRefMode" type="radio" name="sfnRef" value="always">図書・論文などには常に付ける（同じ値だとメンテナンスカテゴリに入る）</Choice>
      <Choice v-model="sfnRefMode" type="radio" name="sfnRef" value="never">Sfn 形式のとき以外は付けない</Choice>
    </Field>
    <Choice v-model="settings.accessDate" type="switch">url= を書くときに access-date= を付ける</Choice>
    <Field label="連絡先メールアドレス（Crossref 用）" description="Crossref の推奨に従い、問い合わせ先として API 要求に付けます。外部にはこれ以外の用途で送りません" optional>
      <TextInput v-model="settings.mailto" type="email" />
    </Field>

    <h2 class="cb-section-title">データ</h2>
    <div class="cb-row">
      <Btn @click="doExport"><Icon name="download" />書き出す</Btn>
      <Btn @click="fileInput?.click()"><Icon name="upload" />読み込む</Btn>
      <input ref="fileInput" type="file" accept="application/json" hidden @change="doImport" />
      <Btn variant="quiet" @click="clearCache">キャッシュを消す</Btn>
    </div>
    <p class="cb-subtle">
      テンプレート定義: {{ PROFILE_INFO.wiki }}（{{ PROFILE_INFO.generatedAt.slice(0, 10) }} 取得）。
      記事の保存は Citebridge では行いません。挿入後の差分確認と保存はご自身で行ってください。
    </p>
  </div>
</template>
