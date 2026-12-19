export type HeroLayoutMode = 'side_image' | 'banner_background';
export type HeroTextAlign = 'left' | 'center' | 'right';

export interface IHeroSlideItem {
  tag?: string;
  title: string;
  subtitle?: string;
  buttonText?: string;
  buttonLink?: string;
  secondaryText?: string;
  secondaryLink?: string;
  image?: string;
  banner?: string;
  badge?: string;
  layoutMode?: HeroLayoutMode;
  textAlign?: HeroTextAlign;
}

export interface IStoreHero {
  id: number;
  title: string;
  subtitle?: string | null;
  tag?: string | null;
  badge?: string | null;
  button_text?: string | null;
  button_link?: string | null;
  secondary_text?: string | null;
  secondary_link?: string | null;
  layout_mode: HeroLayoutMode;
  banner_url?: string | null;
  image_url?: string | null;
  text_align: HeroTextAlign;
  overlay_opacity: number;
  is_active: boolean;
  slides_json?: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface IUpdateStoreHeroDTO {
  title?: string;
  subtitle?: string | null;
  tag?: string | null;
  badge?: string | null;
  button_text?: string | null;
  button_link?: string | null;
  secondary_text?: string | null;
  secondary_link?: string | null;
  layout_mode?: HeroLayoutMode;
  banner_url?: string | null;
  image_url?: string | null;
  text_align?: HeroTextAlign;
  overlay_opacity?: number;
  is_active?: boolean;
  slides_json?: string | null;
}
