// Сборка сайта для GitHub Pages в папку dist. С ключом --publish отправляет её в ветку gh-pages.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CATEGORIES } from '../server/catalog.js';
import { openShop } from '../server/db.js';
import { publicProduct, VENDOR } from '../server/app.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SITE = 'https://olimyunusxojaev-oss.github.io/para-sneaker-shop/';
const BOT = process.env.BOT_USERNAME || 'NIKE_PRODUCT_BOT';

export function build(out) {
  rmSync(out, { recursive: true, force: true });
  // Загруженные продавцами фото остаются на сервере, в открытую сборку не попадают.
  cpSync(path.join(root, 'public'), out, { recursive: true, filter: (f) => path.basename(f) !== 'uploads' });
  mkdirSync(path.join(out, 'vendor'));
  for (const [name, file] of Object.entries(VENDOR)) cpSync(path.join(root, 'node_modules', file), path.join(out, 'vendor', name));
  mkdirSync(path.join(out, 'js/shared'));
  for (const f of ['fallback.js', 'match.js', 'format.js', 'catalog.js']) cpSync(path.join(root, 'server', f), path.join(out, 'js/shared', f));
  cpSync(path.join(root, 'pages/api.js'), path.join(out, 'js/api.js'));
  // Только стартовый каталог: заказы и товары из data/shop.db сюда не читаются.
  const products = openShop().list().map(publicProduct).map((p) => ({ ...p, image: p.image.replace(/^\//, '') }));
  writeFileSync(path.join(out, 'shop.json'), JSON.stringify({ products, categories: CATEGORIES, bot: BOT, ai: false }));
  const page = path.join(out, 'index.html');
  writeFileSync(page, readFileSync(page, 'utf8').replace('property="og:image" content="', `property="og:image" content="${SITE}`).replaceAll('AI-консультант', 'консультант'));
  writeFileSync(path.join(out, '.nojekyll'), '');
}

function publish(out) {
  const git = (args, env) => execFileSync('git', args, { cwd: root, env: { ...process.env, ...env }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const index = path.join(root, '.git/pages-index');
  rmSync(index, { force: true });
  git(['--work-tree', out, 'add', '-A', '-f', '.'], { GIT_INDEX_FILE: index });
  const tree = git(['write-tree'], { GIT_INDEX_FILE: index });
  rmSync(index, { force: true });
  const parent = git(['ls-remote', 'origin', 'refs/heads/gh-pages']).split('\t')[0];
  if (parent) git(['fetch', '-q', 'origin', 'gh-pages']);
  if (parent && git(['rev-parse', `${parent}^{tree}`]) === tree) return console.log('Изменений нет, публиковать нечего.');
  const commit = git(['commit-tree', tree, ...(parent ? ['-p', parent] : []), '-m', 'Сборка сайта для GitHub Pages']);
  git(['push', '-q', 'origin', `${commit}:refs/heads/gh-pages`]);
  console.log(`Опубликовано. Через минуту обновится ${SITE}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const out = path.join(root, 'dist');
  build(out);
  console.log('Сборка готова: dist');
  if (process.argv.includes('--publish')) publish(out);
}
