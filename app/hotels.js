// `id` is what openclient calls a hotel, `colour` one of the themes in style.css.
export const HOTELS = [
  { id: 'com', name: 'Habbo.com', site: 'https://www.habbo.com', colour: 'yellow' },
  { id: 'nl', name: 'Habbo.nl', site: 'https://www.habbo.nl', colour: 'orange' },
  { id: 'de', name: 'Habbo.de', site: 'https://www.habbo.de', colour: 'pink' },
  { id: 'fr', name: 'Habbo.fr', site: 'https://www.habbo.fr', colour: 'pink' },
  { id: 'es', name: 'Habbo.es', site: 'https://www.habbo.es', colour: 'orange' },
  { id: 'it', name: 'Habbo.it', site: 'https://www.habbo.it', colour: 'yellow' },
  { id: 'fi', name: 'Habbo.fi', site: 'https://www.habbo.fi', colour: 'blue' },
  { id: 'com.br', name: 'Habbo.com.br', site: 'https://www.habbo.com.br', colour: 'green' },
  { id: 'com.tr', name: 'Habbo.com.tr', site: 'https://www.habbo.com.tr', colour: 'green' },
  { id: 'sandbox', name: 'Sandbox', site: 'https://sandbox.habbo.com', colour: 'blue', beta: true },
];
export const hotelOf = (account) => HOTELS.find((hotel) => hotel.id === account.hotel) ?? HOTELS[0];
