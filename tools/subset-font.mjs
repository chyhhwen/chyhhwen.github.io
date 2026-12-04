// Regenerate the self-hosted display font: a subset of Noto Serif TC 700/900 (SIL OFL 1.1).
//
// Display headings use only a few dozen characters, so the site ships just those (~20 KB per
// weight) instead of a multi-megabyte CJK font, and never loads fonts from a third party.
// After adding a heading with new characters, add them to DISPLAY below and run (Node 18+):
//
//   node tools/subset-font.mjs
//
// This is the only step that contacts Google Fonts; the published site itself never does.
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const DISPLAY = [
  '小赤',
  '「機會是自己製造的，不是一味的去等待。」',
  '關於我', '專注領域', '競賽歷程', '精選作品', '一起創造下一個機會',
  '程式設計', '機器人', '物聯網與專題', '技術寫作', '創意專題',
  '成果雖然重要，但持續學習與勇於挑戰，才是推動自己進步的關鍵。',
  '關於', '領域', '經歷', '作品', '聯絡',
  '找不到這一頁', '回到首頁',
  '0123456789', '×·—–-+→↗↓',
];

const text = [...new Set([...DISPLAY.join('')])].join('');
const outDir = fileURLToPath(new URL('../assets/fonts/', import.meta.url));
// Google Fonts picks the font format from the User-Agent; a plain modern browser UA gets WOFF2.
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

console.log(`${[...text].length} characters: ${text}`);
for (const weight of [700, 900]) {
  const api = `https://fonts.googleapis.com/css2?family=Noto+Serif+TC:wght@${weight}&text=${encodeURIComponent(text)}`;
  const css = await (await fetch(api, { headers: { 'User-Agent': UA } })).text();
  const src = css.match(/src:\s*url\(([^)]+)\)\s*format\('woff2'\)/);
  if (!src) throw new Error(`no WOFF2 in the CSS for weight ${weight}:\n${css}`);
  const res = await fetch(src[1], { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`font download failed: HTTP ${res.status}`);
  const file = `${outDir}chi-display-${weight}.woff2`;
  const bytes = Buffer.from(await res.arrayBuffer());
  await writeFile(file, bytes);
  console.log(`${file}  ${bytes.length.toLocaleString()} bytes`);
}
