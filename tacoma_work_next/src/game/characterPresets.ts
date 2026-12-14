import { CharacterAppearance, FacialHairStyle, HairStyle, OutfitStyle } from './types';

export const SKIN_TONES = [
  { id: 'fair', label: 'Porcelain', hex: '#f5d2b8' },
  { id: 'peach', label: 'Warm Sand', hex: '#eab893' },
  { id: 'olive', label: 'Olive', hex: '#cfa078' },
  { id: 'bronze', label: 'Bronze', hex: '#a86e44' },
  { id: 'espresso', label: 'Umber', hex: '#734529' },
  { id: 'deep', label: 'Deep Espresso', hex: '#4a2b19' },
];

export const HAIR_STYLES: Array<{ id: HairStyle; label: string }> = [
  { id: 'SHORT_FADE', label: 'Fade' },
  { id: 'LONG_WAVY', label: 'Long Wavy' },
  { id: 'AFRO', label: 'Afro' },
  { id: 'PONYTAIL', label: 'Ponytail' },
  { id: 'BEANIE', label: 'PNW Beanie' },
  { id: 'CAP', label: '253 Cap' },
  { id: 'BUZZ', label: 'Buzz Cut' },
];

export const HAIR_COLORS = [
  { label: 'Jet Black', hex: '#18181b' },
  { label: 'Dark Brown', hex: '#3e2723' },
  { label: 'Chestnut', hex: '#7c3f1d' },
  { label: 'Golden Blonde', hex: '#d4a348' },
  { label: 'Silver Gray', hex: '#94a3b8' },
  { label: 'Auburn', hex: '#8b2626' },
];

export const OUTFIT_STYLES: Array<{ id: OutfitStyle; label: string }> = [
  { id: 'TACOMA_HOODIE', label: 'Tacoma Hoodie' },
  { id: 'LEATHER_JACKET', label: 'Leather Moto' },
  { id: 'FLANNEL_PNW', label: 'PNW Flannel' },
  { id: 'VARSITY_253', label: '253 Varsity' },
  { id: 'SUIT_EXECUTIVE', label: 'Downtown Suit' },
  { id: 'TACTICAL_VEST', label: 'Tactical Street' },
];

export const OUTFIT_COLORS = [
  '#f59e0b',
  '#b91c1c',
  '#0284c7',
  '#047857',
  '#1e293b',
  '#7c3aed',
  '#e2e8f0',
  '#18181b',
];

export const PANTS_COLORS = ['#1e293b', '#334155', '#0f172a', '#44403c', '#1e3a5f'];

export const FACIAL_HAIR_STYLES: Array<{ id: FacialHairStyle; label: string }> = [
  { id: 'NONE', label: 'Clean' },
  { id: 'STUBBLE', label: 'Stubble' },
  { id: 'BEARD', label: 'Full Beard' },
];

export const DEFAULT_APPEARANCE: CharacterAppearance = {
  skinTone: '#eab893',
  hairStyle: 'SHORT_FADE',
  hairColor: '#18181b',
  outfit: 'LEATHER_JACKET',
  shirtColor: '#f59e0b',
  pantsColor: '#1e293b',
  shoeColor: '#f8fafc',
  facialHair: 'STUBBLE',
  sunglasses: false,
};

export const CHARACTER_PRESETS: Array<{
  id: string;
  label: string;
  appearance: CharacterAppearance;
}> = [
  {
    id: 'street_runner',
    label: '253 Runner',
    appearance: {
      skinTone: '#eab893',
      hairStyle: 'SHORT_FADE',
      hairColor: '#18181b',
      outfit: 'LEATHER_JACKET',
      shirtColor: '#f59e0b',
      pantsColor: '#1e293b',
      shoeColor: '#f8fafc',
      facialHair: 'STUBBLE',
      sunglasses: true,
    },
  },
  {
    id: 'pnw_local',
    label: 'Ruston Flannel',
    appearance: {
      skinTone: '#f5d2b8',
      hairStyle: 'BEANIE',
      hairColor: '#7c3f1d',
      outfit: 'FLANNEL_PNW',
      shirtColor: '#b91c1c',
      pantsColor: '#1e3a5f',
      shoeColor: '#452b18',
      facialHair: 'BEARD',
      sunglasses: false,
    },
  },
  {
    id: 'stadium_star',
    label: 'Stadium Varsity',
    appearance: {
      skinTone: '#a86e44',
      hairStyle: 'AFRO',
      hairColor: '#18181b',
      outfit: 'VARSITY_253',
      shirtColor: '#0284c7',
      pantsColor: '#0f172a',
      shoeColor: '#f8fafc',
      facialHair: 'NONE',
      sunglasses: false,
    },
  },
  {
    id: 'downtown_pro',
    label: 'Pacific Ave Exec',
    appearance: {
      skinTone: '#734529',
      hairStyle: 'PONYTAIL',
      hairColor: '#18181b',
      outfit: 'SUIT_EXECUTIVE',
      shirtColor: '#1e293b',
      pantsColor: '#0f172a',
      shoeColor: '#18181b',
      facialHair: 'NONE',
      sunglasses: true,
    },
  },
];

export function generateRandomNpcAppearance(): Omit<CharacterAppearance, 'shoeColor'> {
  const pick = <T,>(arr: T[]) => arr[Math.floor(Math.random() * arr.length)];
  return {
    skinTone: pick(SKIN_TONES).hex,
    hairStyle: pick(HAIR_STYLES).id,
    hairColor: pick(HAIR_COLORS).hex,
    outfit: pick(OUTFIT_STYLES).id,
    shirtColor: pick(OUTFIT_COLORS),
    pantsColor: pick(PANTS_COLORS),
    facialHair: Math.random() > 0.65 ? pick(FACIAL_HAIR_STYLES).id : 'NONE',
    sunglasses: Math.random() > 0.78,
  };
}
