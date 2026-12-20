import {
  IStoreHero,
  IUpdateStoreHeroDTO,
} from '../interfaces/hero.interface.js';
import { prisma } from '../lib/prisma.js';

export class HeroRepository {
  public async getHero(): Promise<IStoreHero | null> {
    const hero = await prisma.storeHero.findFirst({
      orderBy: { id: 'asc' },
    });
    return hero ? (hero as unknown as IStoreHero) : null;
  }

  public async updateHero(data: IUpdateStoreHeroDTO): Promise<IStoreHero> {
    const existing = await this.getHero();

    if (existing) {
      const updated = await prisma.storeHero.update({
        where: { id: existing.id },
        data: {
          title: data.title !== undefined ? data.title : existing.title,
          subtitle:
            data.subtitle !== undefined ? data.subtitle : existing.subtitle,
          tag: data.tag !== undefined ? data.tag : existing.tag,
          badge: data.badge !== undefined ? data.badge : existing.badge,
          button_text:
            data.button_text !== undefined
              ? data.button_text
              : existing.button_text,
          button_link:
            data.button_link !== undefined
              ? data.button_link
              : existing.button_link,
          secondary_text:
            data.secondary_text !== undefined
              ? data.secondary_text
              : existing.secondary_text,
          secondary_link:
            data.secondary_link !== undefined
              ? data.secondary_link
              : existing.secondary_link,
          layout_mode:
            data.layout_mode !== undefined
              ? data.layout_mode
              : existing.layout_mode,
          banner_url:
            data.banner_url !== undefined
              ? data.banner_url
              : existing.banner_url,
          image_url:
            data.image_url !== undefined ? data.image_url : existing.image_url,
          text_align:
            data.text_align !== undefined
              ? data.text_align
              : existing.text_align,
          overlay_opacity:
            data.overlay_opacity !== undefined
              ? Number(data.overlay_opacity)
              : existing.overlay_opacity,
          is_active:
            data.is_active !== undefined
              ? Boolean(data.is_active)
              : existing.is_active,
          slides_json:
            data.slides_json !== undefined
              ? data.slides_json
              : existing.slides_json,
        },
      });
      return updated as unknown as IStoreHero;
    }

    const created = await prisma.storeHero.create({
      data: {
        title:
          data.title || 'Compre itens únicos para publicar no seu projeto.',
        subtitle:
          data.subtitle ||
          'Escolha produtos com estoque exclusivo e licença única para evitar cópias.',
        tag: data.tag || 'PRODUTOS EXCLUSIVOS',
        badge: data.badge || 'Apenas 1 licença',
        button_text: data.button_text || 'Ver exclusivos',
        button_link: data.button_link || '/client/produtos_view',
        secondary_text: data.secondary_text || 'Explorar Mercado UGC',
        secondary_link: data.secondary_link || '/client/produtos_view',
        layout_mode: data.layout_mode || 'side_image',
        banner_url: data.banner_url || '',
        image_url: data.image_url || '/images/hero-wings.jpg',
        text_align: data.text_align || 'left',
        overlay_opacity:
          data.overlay_opacity !== undefined
            ? Number(data.overlay_opacity)
            : 60,
        is_active:
          data.is_active !== undefined ? Boolean(data.is_active) : true,
        slides_json: data.slides_json || null,
      },
    });

    return created as unknown as IStoreHero;
  }
}
