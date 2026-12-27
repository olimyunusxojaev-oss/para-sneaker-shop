import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openShop } from './db.js';
import { createAgent, clientFromEnv, DEFAULT_MODEL } from './agent.js';
import { createApp } from './app.js';
import { createBot } from '../bot/bot.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = process.env;
const port = Number(env.PORT) || 3000;
const siteUrl = (env.SITE_URL || `http://localhost:${port}`).replace(/\/$/, '');
const uploads = path.join(root, 'public/uploads');

const shop = openShop(path.join(root, 'data/shop.db'));
const agent = createAgent({ shop, client: clientFromEnv(env), model: env.GEMINI_MODEL || undefined });
const admins = (env.ADMIN_TELEGRAM_IDS || '').split(/[\s,]+/).map(Number).filter(Boolean);

const tg = env.TELEGRAM_BOT_TOKEN
  ? createBot({ token: env.TELEGRAM_BOT_TOKEN, shop, agent, admins, siteUrl, uploads, publicDir: path.join(root, 'public'), paymentToken: env.PAYMENT_PROVIDER_TOKEN || null })
  : null;

let botName = null;
const app = createApp({ shop, agent, notify: tg?.notify, botName: () => botName, uploads });
const server = app.listen(port, (err) => {
  if (err) { console.error(`Не удалось занять порт ${port}: ${err.message}`); process.exit(1); }
  console.log(`Сайт:      http://localhost:${port}`);
  console.log(`AI-агент:  ${agent.live ? `включён, ${env.GEMINI_MODEL || DEFAULT_MODEL}` : 'нет GEMINI_API_KEY, чат отвечает по каталогу'}`);
  if (!tg) console.log('Telegram:  нет TELEGRAM_BOT_TOKEN, бот не запущен');
});

if (tg) {
  tg.bot.api.setMyCommands([
    { command: 'start', description: 'Меню' }, { command: 'catalog', description: 'Каталог' },
    { command: 'orders', description: 'Мои заказы' }, { command: 'sell', description: 'Зарегистрировать свою пару' },
    { command: 'cancel', description: 'Прервать оформление' }, { command: 'help', description: 'Все команды' },
  ]).catch((e) => console.error('Telegram:  меню команд не обновилось:', e.message));
  tg.bot.start({ onStart: (me) => { botName = me.username; console.log(`Telegram:  @${me.username}${admins.length ? '' : ' (ADMIN_TELEGRAM_IDS пуст: пришлите боту /id и впишите номер в .env)'}`); } })
    .catch((e) => console.error('Telegram:  бот не запустился:', e.message));
}
const stop = async () => { server.close(); await tg?.bot.stop().catch(() => {}); process.exit(0); };
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
