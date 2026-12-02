// Starter paints (generic names). Add your own range in the Paints screen.
export const STARTER_PAINTS = [
  ['Pure White', '#f2f2ee'], ['Bone', '#d9c9a3'], ['Pale Flesh', '#e8b996'], ['Warm Flesh', '#c98a63'],
  ['Dark Flesh', '#7a4a32'], ['Sunshine Yellow', '#f2c81d'], ['Golden Yellow', '#e8a317'], ['Orange', '#e0661c'],
  ['Blood Red', '#a5161c'], ['Scarlet', '#c8231f'], ['Deep Crimson', '#6b0f1a'], ['Magenta', '#a3245f'],
  ['Purple', '#4f2a6b'], ['Royal Blue', '#203f8f'], ['Sky Blue', '#3d8fd1'], ['Ice Blue', '#a8d0e6'],
  ['Navy', '#1a2338'], ['Turquoise', '#1f9a9a'], ['Emerald', '#1f7a43'], ['Leaf Green', '#5a9b2e'],
  ['Olive Drab', '#5a5c32'], ['Dark Green', '#1e3523'], ['Khaki', '#a89a6a'], ['Leather Brown', '#6b4024'],
  ['Chestnut', '#8c4a22'], ['Dark Brown', '#3a2416'], ['Light Grey', '#a6a8ab'], ['Mid Grey', '#6b6e72'],
  ['Charcoal', '#33363a'], ['Black', '#151515'],
  ['Silver', '#b8bcc2', 1], ['Steel', '#7f858c', 1], ['Gunmetal', '#4b5056', 1], ['Gold', '#c99a3b', 1],
  ['Brass', '#a88534', 1], ['Bronze', '#8a5a2b', 1], ['Copper', '#a5552f', 1],
].map(([name, hex, metal], i) => ({ id: 'p' + i, name, hex, metal: !!metal, range: 'Starter' }));

export const DEFAULT_ROLES = ['Armour', 'Metal trim', 'Spikes', 'Cloth', 'Leather', 'Skin', 'Hair', 'Eyes & gems', 'Base'];
