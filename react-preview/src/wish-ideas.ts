// Local suggestions, not list records. Viewing or changing an idea never saves it.
const collections = [
  { id: "kitchen", label: "На кухне", titles: [
    "Придумать начинку для блинов из того, что есть дома",
    "Устроить слепую дегустацию трёх сортов чая",
    "Испечь печенье в форме инициалов друг друга",
    "Приготовить завтрак на ужин и подать его в пижамах",
    "Повторить блюдо, которое в детстве ждали по выходным",
    "Слепить вареники и придумать свой способ защипывать края",
    "Смешать два домашних лимонада и дать им смешные названия",
    "Собрать друг другу бутерброды-сюрпризы"
  ] },
  { id: "walk", label: "На прогулке", titles: [
    "Найти на прогулке пять вещей одного цвета",
    "Провести друг друга по любимым местам своего района",
    "Нарисовать карту двора по памяти и сверить её на прогулке",
    "Взять какао в термосе и встретить рассвет на скамейке",
    "Найти дом с самой необычной дверью и зарисовать её",
    "Пройти новый маршрут, по очереди выбирая повороты",
    "Составить короткий маршрут по самым тихим улицам",
    "Узнать названия трёх деревьев в ближайшем парке"
  ] },
  { id: "create", label: "Творчество", titles: [
    "Нарисовать портреты друг друга одной непрерывной линией",
    "Нарисовать комикс про то, как мы познакомились",
    "Сложить бумажных журавликов и оставить внутри записки",
    "Снять минутный мультфильм с фигурками из бумаги",
    "Придумать обложку альбома для нашего плейлиста",
    "Смастерить друг для друга закладки для книг",
    "Нарисовать одну картину, меняясь листом каждые две минуты",
    "Переснять сцену из любимого фильма с домашним реквизитом"
  ] },
  { id: "culture", label: "Культура", titles: [
    "Собрать плейлист из песен, которые слушали в школе",
    "Угадать знакомые мелодии по тихому напеву",
    "Придумать три танцевальных движения под любимый припев",
    "Послушать целый альбом и выбрать по одному любимому треку",
    "Устроить дома вечер короткометражек с антрактом на чай",
    "Прочитать друг другу вслух по любимому рассказу",
    "Выбрать в библиотеке друг для друга по книге",
    "Придумать новый финал для знакомой сказки"
  ] },
  { id: "memories", label: "Воспоминания", titles: [
    "Найти по одной старой фотографии и рассказать её историю",
    "Написать письма друг другу и открыть через месяц",
    "Записать историю нашего знакомства как короткое радиошоу",
    "Воссоздать нашу первую совместную фотографию",
    "Спросить друг у друга, о чём мечтали в семь лет",
    "Нарисовать план квартиры, где каждый вырос",
    "Собрать мини-альбом из пяти смешных моментов",
    "Отметить на карте три места, с которыми связаны наши истории"
  ] },
  { id: "games", label: "Игры вдвоём", titles: [
    "Спрятать дома записки и устроить поиск по подсказкам",
    "Сыграть в крокодила с названиями любимых фильмов",
    "Придумать домашнюю викторину из вопросов друг о друге",
    "Построить самую высокую башню из листа бумаги",
    "Собрать пазл, не глядя на картинку с коробки",
    "Устроить мини-турнир по настольной игре из детства",
    "Сочинить детектив, по очереди добавляя по предложению",
    "Нарисовать один и тот же предмет с закрытыми глазами"
  ] },
  { id: "quiet", label: "Тихий вечер", titles: [
    "Посмотреть в окно и собрать палитру сегодняшнего неба",
    "Разложить плед на полу и устроить домашний пикник",
    "Придумать друг для друга идеальное ленивое воскресенье",
    "Вырастить зелёный лук на подоконнике",
    "Полчаса читать рядом и обменяться любимыми фразами",
    "Устроить вечер при свете гирлянды без телефонов",
    "Найти на карте неба созвездие и попробовать увидеть его",
    "Записать три приятных звука обычного дня"
  ] },
  { id: "distance", label: "На расстоянии", titles: [
    "Показать друг другу из окна, как начинается вечер в наших городах",
    "Приготовить одно блюдо по видеосвязи и сравнить, что получилось",
    "Обменяться голосовыми открытками со звуками своего утра",
    "Смотреть один фильм из разных мест и устроить созвон на титрах",
    "Выбрать друг для друга по песне для дороги домой",
    "Отправить бумажные открытки в один день и дождаться обеих",
    "Прочитать одну главу порознь и обсудить её за чаем по телефону",
    "По очереди дорисовать один скетч, пересылая его друг другу"
  ] },
  { id: "discover", label: "Открытия", titles: [
    "Выбрать город мечты и придумать маршрут на один день",
    "Сходить на бесплатную выставку и выбрать по одной работе",
    "Придумать свой аудиогид для прогулки по знакомой улице",
    "Попробовать незнакомый фрукт и нарисовать его вкус",
    "Научить друг друга одному маленькому трюку",
    "Сделать кормушку для птиц и выбрать для неё место",
    "Сфотографировать пять деталей, похожих на буквы наших имён",
    "Собрать коробку мелочей на память об этом месяце"
  ] }
] as const;

export function normalizeWishIdeaTitle(title: string): string {
  return title.normalize("NFC").toLowerCase().replace(/ё/g, "е")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export type WishIdeaTheme = "all" | (typeof collections)[number]["id"];
export const wishIdeaThemes = collections.map(({ id, label }) => ({ id, label }));
export function isWishIdeaTheme(value: string): value is WishIdeaTheme {
  return value === "all" || wishIdeaThemes.some(theme => theme.id === value);
}
const catalog = collections.flatMap(({ id, titles }) =>
  titles.map(title => ({ title, theme: id, key: normalizeWishIdeaTitle(title) }))
);

/** Pass all wishlist titles, including completed ones, plus titles shown in this session. */
export function pickWishIdea(
  existingTitles: Iterable<string>,
  seenTitles: Iterable<string>,
  random: () => number = Math.random,
  theme: WishIdeaTheme = "all"
): string | null {
  const excluded = new Set<string>();
  for (const title of existingTitles) excluded.add(normalizeWishIdeaTitle(title));
  for (const title of seenTitles) excluded.add(normalizeWishIdeaTitle(title));
  const candidates = catalog.filter(idea => (theme === "all" || idea.theme === theme) && !excluded.has(idea.key));
  return candidates.length ? candidates[Math.floor(random() * candidates.length)].title : null;
}

const catalogByTitle = new Map(catalog.map(idea => [idea.title as string, idea]));

/** Review past previews on demand. This never changes the pool for the next new draw. */
export function previousWishIdea(
  existingTitles: Iterable<string>, seenTitles: ReadonlySet<string>,
  before: string, theme: WishIdeaTheme
): string | null {
  const history = [...seenTitles];
  const end = before ? history.indexOf(before) : history.length;
  if (end < 1) return null;
  const owned = new Set(Array.from(existingTitles, normalizeWishIdeaTitle));
  for (let i = end - 1; i >= 0; i--) {
    const item = catalogByTitle.get(history[i]);
    if (item && (theme === "all" || item.theme === theme) && !owned.has(item.key)) return item.title;
  }
  return null;
}
