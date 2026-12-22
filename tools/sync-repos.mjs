// 更新 data/repos.json：GitHub 上公開的專案清單，網頁的「全部作品」讀這個檔。
//
//   node tools/sync-repos.mjs            Node 18 以上，不用裝套件
//
// GitHub Actions 每天會跑一次（.github/workflows/sync-repos.yml）。
// 只有清單真的變了才寫檔，才不會每天多一個沒內容的 commit。
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const owner = process.argv[2] ?? process.env.GITHUB_REPOSITORY_OWNER ?? 'chyhhwen';
const file = fileURLToPath(new URL('../data/repos.json', import.meta.url));

const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'sync-repos' };
if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

const all = [];
for (let page = 1; ; page++) {
  const res = await fetch(`https://api.github.com/users/${encodeURIComponent(owner)}/repos?type=owner&per_page=100&page=${page}`, { headers });
  if (!res.ok) throw new Error(`GitHub 回應 ${res.status}：${await res.text()}`);
  const list = await res.json();
  all.push(...list);
  if (list.length < 100) break;
}

const day = (utc) => new Date(Date.parse(utc) + 8 * 36e5).toISOString().slice(0, 10); // 台灣的日期
const web = (url) => (/^https?:\/\//.test(url ?? '') ? url : undefined);
const repos = all
  // 這個網站自己和個人檔案不列：自動更新的 commit 會讓它們的日期一直變
  .filter((r) => !r.private && !r.fork && r.name !== `${owner}.github.io` && r.name !== owner)
  .map((r) => ({
    name: r.name,
    description: r.description?.trim() || undefined,
    language: r.language ?? undefined,
    homepage: web(r.homepage),
    created: day(r.created_at),
    pushed: day(r.pushed_at),
  }))
  .sort((a, b) => b.pushed.localeCompare(a.pushed) || b.created.localeCompare(a.created) || a.name.localeCompare(b.name));
if (!repos.length) throw new Error('一個專案都沒拿到，先不動原本的檔案');

const text = `${JSON.stringify({ owner, repos }, null, 2)}\n`;
const old = await readFile(file, 'utf8').catch(() => '');
if (old.replaceAll('\r\n', '\n') === text) console.log(`沒有變化，一共 ${repos.length} 個專案`);
else {
  await writeFile(file, text);
  console.log(`已更新 data/repos.json，一共 ${repos.length} 個專案`);
}
