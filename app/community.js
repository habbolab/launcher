// News, rooms and photos, from what Habbo's website shows to everybody.
import { HOTELS } from './hotels.js';
import { shell } from './shell.js';

const LANGUAGE = { com: 'en', 'com.br': 'pt', 'com.tr': 'tr' };
const SERVER = { com: 'us', 'com.br': 'br', 'com.tr': 'tr' };
const LASTS = 5 * 60_000;
const found = new Map();
const siteOf = (id) => HOTELS.find((hotel) => hotel.id === id).site;
const https = (address) => (address?.startsWith('//') ? `https:${address}` : address);

async function get(address) {
  const { status, text } = await shell.request('community', { address });
  if (status !== 200) throw new Error(`Habbo answered ${status}`);
  return text;
}

export function readNews(text, hotel) {
  const page = new DOMParser().parseFromString(text, 'text/html');
  return [...page.querySelectorAll('article')].flatMap((article) => {
    const [title, image, link] = ['h2', 'img', 'a[href*="/article/"]'].map((selector) =>
      article.querySelector(selector),
    );
    if (!title || !image) return [];
    return [
      {
        name: title.textContent.trim(),
        image: https(image.getAttribute('src')),
        address: new URL(link?.getAttribute('href') ?? '/community', siteOf(hotel)).href,
      },
    ];
  });
}

const PARTS = {
  news: async (hotel) =>
    readNews(
      await get(`https://images.habbo.com/habbo-web-news/${LANGUAGE[hotel] ?? hotel}/production/all_1.html`),
      hotel,
    ),
  rooms: async (hotel) =>
    JSON.parse(
      await get(
        `https://images.habbo.com/habbo-web-leaderboards/hh${SERVER[hotel] ?? hotel}/visited-rooms/daily/latest.json`,
      ),
    ).map((room) => ({
      name: room.name,
      image: https(room.thumbnailUrl),
      address: `${siteOf(hotel)}/room/${room.uniqueId}`,
    })),
  photos: async (hotel) =>
    JSON.parse(await get(`${siteOf(hotel)}/extradata/public/photos`)).map((photo) => ({
      name: photo.creator_name,
      image: https(photo.previewUrl ?? photo.url),
      address: `${siteOf(hotel)}/profile/${encodeURIComponent(photo.creator_name)}/photo/${photo.id}`,
    })),
};

export async function community(part, hotel) {
  const key = `${part} ${hotel}`;
  const known = found.get(key);
  if (known && Date.now() - known.at < LASTS) return known.items;
  const items = (await PARTS[part](hotel)).slice(0, 60);
  found.set(key, { at: Date.now(), items });
  return items;
}
