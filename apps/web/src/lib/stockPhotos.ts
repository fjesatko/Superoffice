export type StockCategory = 'all' | 'business' | 'tech' | 'nature' | 'architecture' | 'abstract';

export interface StockPhoto {
  id: string;
  title: string;
  category: Exclude<StockCategory, 'all'>;
  thumb: string;
  url: string;
}

export const STOCK_CATEGORIES: Array<{ id: StockCategory; label: string }> = [
  { id: 'all', label: 'Vše' },
  { id: 'business', label: 'Kancelář' },
  { id: 'tech', label: 'Technologie' },
  { id: 'architecture', label: 'Budovy' },
  { id: 'nature', label: 'Příroda' },
  { id: 'abstract', label: 'Pozadí' },
];

// Bezplatné fotografie s podporou CORS (Picsum / Unsplash kolekce bez potřeby API klíče)
export const STOCK_PHOTOS: StockPhoto[] = [
  { id: 'b1', title: 'Moderní kancelář', category: 'business', thumb: 'https://picsum.photos/id/1/400/280', url: 'https://picsum.photos/id/1/1200/800' },
  { id: 'b2', title: 'Pracovní stůl', category: 'business', thumb: 'https://picsum.photos/id/2/400/280', url: 'https://picsum.photos/id/2/1200/800' },
  { id: 'b3', title: 'Zápisník a káva', category: 'business', thumb: 'https://picsum.photos/id/20/400/280', url: 'https://picsum.photos/id/20/1200/800' },
  { id: 'b4', title: 'Týmová porada', category: 'business', thumb: 'https://picsum.photos/id/180/400/280', url: 'https://picsum.photos/id/180/1200/800' },
  { id: 'b5', title: 'Plánování', category: 'business', thumb: 'https://picsum.photos/id/160/400/280', url: 'https://picsum.photos/id/160/1200/800' },
  { id: 't1', title: 'Laptop a kód', category: 'tech', thumb: 'https://picsum.photos/id/0/400/280', url: 'https://picsum.photos/id/0/1200/800' },
  { id: 't2', title: 'Mobilní zařízení', category: 'tech', thumb: 'https://picsum.photos/id/3/400/280', url: 'https://picsum.photos/id/3/1200/800' },
  { id: 't3', title: 'Minimal setup', category: 'tech', thumb: 'https://picsum.photos/id/4/400/280', url: 'https://picsum.photos/id/4/1200/800' },
  { id: 't4', title: 'Klávesnice detail', category: 'tech', thumb: 'https://picsum.photos/id/8/400/280', url: 'https://picsum.photos/id/8/1200/800' },
  { id: 't5', title: 'Digitální studio', category: 'tech', thumb: 'https://picsum.photos/id/119/400/280', url: 'https://picsum.photos/id/119/1200/800' },
  { id: 'a1', title: 'Skleněná fasáda', category: 'architecture', thumb: 'https://picsum.photos/id/103/400/280', url: 'https://picsum.photos/id/103/1200/800' },
  { id: 'a2', title: 'Městský most', category: 'architecture', thumb: 'https://picsum.photos/id/122/400/280', url: 'https://picsum.photos/id/122/1200/800' },
  { id: 'a3', title: 'Moderní interiér', category: 'architecture', thumb: 'https://picsum.photos/id/142/400/280', url: 'https://picsum.photos/id/142/1200/800' },
  { id: 'a4', title: 'Architektura města', category: 'architecture', thumb: 'https://picsum.photos/id/193/400/280', url: 'https://picsum.photos/id/193/1200/800' },
  { id: 'n1', title: 'Horská krajina', category: 'nature', thumb: 'https://picsum.photos/id/10/400/280', url: 'https://picsum.photos/id/10/1200/800' },
  { id: 'n2', title: 'Lesní cesta', category: 'nature', thumb: 'https://picsum.photos/id/15/400/280', url: 'https://picsum.photos/id/15/1200/800' },
  { id: 'n3', title: 'Moře a obloha', category: 'nature', thumb: 'https://picsum.photos/id/16/400/280', url: 'https://picsum.photos/id/16/1200/800' },
  { id: 'n4', title: 'Mlha nad horami', category: 'nature', thumb: 'https://picsum.photos/id/29/400/280', url: 'https://picsum.photos/id/29/1200/800' },
  { id: 'n5', title: 'Slunce v lese', category: 'nature', thumb: 'https://picsum.photos/id/28/400/280', url: 'https://picsum.photos/id/28/1200/800' },
  { id: 'ab1', title: 'Textura papíru', category: 'abstract', thumb: 'https://picsum.photos/id/175/400/280', url: 'https://picsum.photos/id/175/1200/800' },
  { id: 'ab2', title: 'Noční světla', category: 'abstract', thumb: 'https://picsum.photos/id/191/400/280', url: 'https://picsum.photos/id/191/1200/800' },
  { id: 'ab3', title: 'Modrý horizont', category: 'abstract', thumb: 'https://picsum.photos/id/120/400/280', url: 'https://picsum.photos/id/120/1200/800' },
  { id: 'ab4', title: 'Zlatá textura', category: 'abstract', thumb: 'https://picsum.photos/id/184/400/280', url: 'https://picsum.photos/id/184/1200/800' },
];
