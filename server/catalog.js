// Стартовый каталог. Цены и остатки демонстрационные: замените на свои.
// После первого запуска данные живут в data/shop.db.
export const CATEGORIES = {
  city: 'Город',
  run: 'Бег',
  gym: 'Зал',
  basketball: 'Баскетбол',
};

const stock = (o) => o;

export const SEED = [
  {
    slug: 'air-max-1', name: 'Nike Air Max 1 Ultra', short: 'Air Max 1', category: 'city',
    tagline: 'Воздух, который видно',
    description: 'Силуэт с открытой капсулой Air в пятке и облегчённой подошвой. Белый верх, коралловый кант по всему периметру.',
    price: 1890000, oldPrice: 2290000, stock: stock({ 39: 2, 40: 3, 41: 4, 42: 3, 43: 2, 44: 1 }),
    scene: { bg: '#ee5a2b', deep: '#c63f14', ink: '#fff6f0', name: '#ff8a5c' },
    image: '/img/air-max-1.webp',
    credit: { author: 'Luis Felipe Lins', url: 'https://unsplash.com/photos/S6Cp3uN39_M' },
  },
  {
    slug: 'kyrie-7', name: 'Nike Kyrie 7', short: 'Kyrie 7', category: 'basketball',
    tagline: 'Для резких остановок',
    description: 'Баскетбольная модель с плотной посадкой и протектором, который заходит на борта подошвы. Держит в поворотах и на смене направления.',
    price: 2150000, oldPrice: null, stock: stock({ 41: 2, 42: 3, 43: 3, 44: 2, 45: 2, 46: 1 }),
    scene: { bg: '#86bfe3', deep: '#5b9fca', ink: '#0d2230', name: '#b4dcf5' },
    image: '/img/kyrie-7.webp',
    credit: { author: 'USAMA AKRAM', url: 'https://unsplash.com/photos/s-gYAbQToXk' },
  },
  {
    slug: 'superrep-go', name: 'Nike SuperRep Go', short: 'SuperRep', category: 'gym',
    tagline: 'Ещё один подход',
    description: 'Для круговых тренировок в зале и дома. Арка в середине подошвы гнётся вместе со стопой в выпадах и планках.',
    price: 1450000, oldPrice: 1690000, stock: stock({ 38: 2, 39: 3, 40: 3, 41: 3, 42: 2, 43: 1 }),
    scene: { bg: '#b2df3a', deep: '#8dbb1c', ink: '#1b2606', name: '#d6f57c' },
    image: '/img/superrep-go.webp',
    credit: { author: 'USAMA AKRAM', url: 'https://unsplash.com/photos/kP6knT7tjn4' },
  },
  {
    slug: 'free-rn-red', name: 'Nike Free RN Flyknit', short: 'Free RN', category: 'run',
    tagline: 'Почти босиком',
    description: 'Вязаный верх Flyknit сидит как носок, а подошва с глубокими прорезями гнётся в любую сторону. Для коротких пробежек и темпа.',
    price: 1590000, oldPrice: null, stock: stock({ 40: 2, 41: 3, 42: 4, 43: 3, 44: 2 }),
    scene: { bg: '#cf0f2a', deep: '#a10419', ink: '#fff0ee', name: '#f2455b' },
    image: '/img/free-rn-red.webp',
    credit: { author: 'Ryan Waring', url: 'https://unsplash.com/photos/164_6wVEHfI' },
  },
  {
    slug: 'af1-shadow', name: 'Nike Air Force 1 Shadow', short: 'Air Force 1', category: 'city',
    tagline: 'Всё в двух слоях',
    description: 'Классика Air Force 1, где детали верха удвоены, а подошва стала выше. Пастельная раскраска под светлый гардероб.',
    price: 1750000, oldPrice: 1990000, stock: stock({ 36: 3, 37: 4, 38: 3, 39: 2, 40: 1 }),
    scene: { bg: '#bba6ee', deep: '#957bd6', ink: '#251848', name: '#dccfff' },
    image: '/img/af1-shadow.webp',
    credit: { author: 'Ryan Plomp', url: 'https://unsplash.com/photos/jvoZ-Aux9aw' },
  },
  {
    slug: 'free-rn-olive', name: 'Nike Free RN Flyknit 2018', short: 'Free 2018', category: 'run',
    tagline: 'Дышит на каждом шаге',
    description: 'Открытая вязка по бокам пропускает воздух, пятка мягкая, подошва гибкая. Оливковая пара на каждый день и на лёгкий бег.',
    price: 1490000, oldPrice: null, stock: stock({ 40: 1, 41: 2, 42: 3, 43: 3, 44: 2, 45: 1 }),
    scene: { bg: '#f3b92a', deep: '#d3950a', ink: '#2b3010', name: '#ffdc80' },
    image: '/img/free-rn-olive.webp',
    credit: { author: 'Regis-Hari Bouchard', url: 'https://unsplash.com/photos/ZjViL8qxihM' },
  },
  {
    slug: 'jordan-1-mid', name: 'Air Jordan 1 Mid', short: 'Jordan 1', category: 'city',
    tagline: 'С площадки в город',
    description: 'Средняя высота, кожаный верх, крылья на воротнике. Чёрный мыс, белые панели и красная пятка.',
    price: 2090000, oldPrice: 2390000, stock: stock({ 40: 2, 41: 2, 42: 3, 43: 2, 44: 2, 45: 1 }),
    scene: { bg: '#d8d9dc', deep: '#b2b4ba', ink: '#17181b', name: '#d3202f' },
    image: '/img/jordan-1-mid.webp',
    credit: { author: 'Ryan Plomp', url: 'https://unsplash.com/photos/76w_eDO1u1E' },
  },
];
