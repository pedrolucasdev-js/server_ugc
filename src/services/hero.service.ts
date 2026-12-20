import {
  IStoreHero,
  IUpdateStoreHeroDTO,
} from '../interfaces/hero.interface.js';
import { HeroRepository } from '../repositories/hero.repository.js';

export class HeroService {
  constructor(private readonly heroRepository: HeroRepository) {}

  public async getHero(): Promise<IStoreHero> {
    const hero = await this.heroRepository.getHero();
    if (hero) {
      return hero;
    }

    // Fallback padrão se ainda não houver registro no banco
    return {
      id: 1,
      title: 'Compre itens únicos para publicar no seu projeto.',
      subtitle:
        'Escolha produtos com estoque exclusivo e licença única para evitar cópias.',
      tag: 'PRODUTOS EXCLUSIVOS',
      badge: 'Apenas 1 licença',
      button_text: 'Ver exclusivos',
      button_link: '/client/produtos_view',
      secondary_text: 'Explorar Mercado UGC',
      secondary_link: '/client/produtos_view',
      layout_mode: 'side_image',
      banner_url: '',
      image_url: '/images/hero-wings.jpg',
      text_align: 'left',
      overlay_opacity: 60,
      is_active: true,
      slides_json: null,
      created_at: new Date(),
      updated_at: new Date(),
    };
  }

  public async updateHero(data: IUpdateStoreHeroDTO): Promise<IStoreHero> {
    return this.heroRepository.updateHero(data);
  }
}
