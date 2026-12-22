export interface CatalogSeedItem {
  product_code: string;
  english_name: string;
  tamil_name: string;
  barcode: string | null;
  barcode_format: 'CODE128' | 'EAN13';
  category: string;
  subcategory: string;
  brand: string;
  product_size: string;
  buying_price: number;
  original_price: number;
  selling_price: number;
  wholesale_price: number;
  wholesale_min_qty: number;
  stock_quantity: number;
  low_stock_threshold: number;
  unit: string;
  is_weight_based: number;
  rack_number: string;
  is_quick_item: number;
  image_url: string;
  back_image_url: string;
}

export const IMG = {
  milk: '/src/assets/images/pack_milk_curd_pouches_1797657695208.jpg',
  curd: '/src/assets/images/pack_milk_curd_pouches_1797657695208.jpg',
  dairyGhee: '/src/assets/images/pack_milk_curd_pouches_1797657695208.jpg',
  turmeric: '/src/assets/images/pack_turmeric_yellow_1797657692033.jpg',
  redChilli: '/src/assets/images/pack_chilli_red_1797657692907.jpg',
  masala: '/src/assets/images/pack_masala_blends_1797657693827.jpg',
  wholeSpice: '/src/assets/images/pack_masala_blends_1797657693827.jpg',
  tamarind: '/src/assets/images/pack_masala_blends_1797657693827.jpg',
  rice: '/src/assets/images/pack_grocery_staples_1797657695145.jpg',
  dal: '/src/assets/images/pack_grocery_staples_1797657695145.jpg',
  oil: '/src/assets/images/pack_grocery_staples_1797657695145.jpg',
  atta: '/src/assets/images/pack_grocery_staples_1797657695145.jpg',
  sugarSalt: '/src/assets/images/pack_grocery_staples_1797657695145.jpg',
  teaCoffee: '/src/assets/images/pack_grocery_staples_1797657695145.jpg',
  noodles: '/src/assets/images/pack_grocery_staples_1797657695145.jpg',
  pickles: '/src/assets/images/prod_pickles_sauces_1797656888677.jpg',
  dryFruits: '/src/assets/images/pack_grocery_staples_1797657695145.jpg',
  chips: '/src/assets/images/pack_snacks_pouches_1797657695852.jpg',
  mixture: '/src/assets/images/pack_snacks_pouches_1797657695852.jpg',
  biscuits: '/src/assets/images/pack_snacks_pouches_1797657695852.jpg',
  chocolates: '/src/assets/images/pack_snacks_pouches_1797657695852.jpg',
  drinks: '/src/assets/images/prod_cold_drinks_juices_1797656905190.jpg',
  rootVeg: '/src/assets/images/prod_root_vegetables_1797656906975.jpg',
  leafyVeg: '/src/assets/images/prod_leafy_greens_1797656905473.jpg',
  vegetables: '/src/assets/images/category_fresh_vegetables_1797603473082.jpg',
  bananas: '/src/assets/images/category_fresh_bananas_1797655836690.jpg',
  chapatiBatter: '/src/assets/images/category_chapati_batter_1797655836840.jpg',
  soap: '/src/assets/images/prod_bath_soaps_1797656921896.jpg',
  hairCare: '/src/assets/images/prod_hair_care_1797656928669.jpg',
  oralCare: '/src/assets/images/prod_oral_care_1797656926082.jpg',
  detergent: '/src/assets/images/prod_detergents_laundry_1797656926639.jpg',
  dishwash: '/src/assets/images/prod_dishwash_cleaning_1797656927222.jpg',
  pooja: '/src/assets/images/pack_grocery_staples_1797657695145.jpg',
  stationery: '/src/assets/images/prod_notebooks_pens_1797656927143.jpg',
  stationeryBooks: '/src/assets/images/category_stationery_books_1797601198197.jpg',
  waterCan: '/src/assets/images/dhanam_water_can_1796789849920.jpg',
  waterBottle: '/src/assets/images/prod_water_bottles_1797656926151.jpg',
  household: '/src/assets/images/category_household_care_1797655837437.jpg',
  backPack: '/src/assets/images/product_pack_back_view_1797655837639.jpg',
} as const;

export function ean13(base12: string): string {
  const digits = base12.replace(/\D/g, '').padStart(12, '0').slice(0, 12);
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    sum += Number(digits[i]) * (i % 2 === 0 ? 1 : 3);
  }
  const check = (10 - (sum % 10)) % 10;
  return `${digits}${check}`;
}

export interface ProductSpec {
  en: string;
  ta: string;
  brand: string;
  size: string;
  mrp: number;
  unit?: string;
  weight?: number;
  rack: string;
  sub: string;
  img: string;
  loose?: boolean;
  quick?: boolean;
  stock?: number;
}

export interface VariantGroup {
  category: string;
  sub: string;
  rack: string;
  img: string;
  base: string;
  ta: string;
  brands: string[];
  sizes: Array<{ label: string; mrp: number; unit?: string; weight?: number }>;
  loose?: boolean;
  quickFirst?: boolean;
}

let autoSeq = 1000;
export function resetCatalogSeq(): void {
  autoSeq = 1000;
}

export function buildFromGroups(
  prefix: string,
  barcodePrefix: string,
  groups: VariantGroup[]
): CatalogSeedItem[] {
  const items: CatalogSeedItem[] = [];
  for (const g of groups) {
    let localIdx = 0;
    for (const brand of g.brands) {
      for (const sz of g.sizes) {
        autoSeq += 1;
        localIdx += 1;
        const seqNum = String(autoSeq).padStart(4, '0');
        const mrp = Math.max(5, Math.round(sz.mrp));
        const sp = mrp <= 10 ? mrp : Math.max(mrp - Math.round(mrp * 0.06), Math.round(mrp * 0.9));
        const bp = Math.max(1, Math.round(sp * 0.84));
        const wp = Math.max(bp + 1, Math.round(sp * 0.94));
        const fullName = brand ? `${brand} ${g.base} (${sz.label})` : `${g.base} (${sz.label})`;
        const isLoose = Boolean(g.loose && localIdx % 3 === 0);
        items.push({
          product_code: `DHN-${prefix}${seqNum}`,
          english_name: fullName,
          tamil_name: `${g.ta} (${sz.label})`,
          barcode: isLoose ? null : ean13(`${barcodePrefix}${seqNum}`),
          barcode_format: 'EAN13',
          category: g.category,
          subcategory: g.sub,
          brand: brand || 'Dhanam Select',
          product_size: sz.label,
          buying_price: bp,
          original_price: mrp,
          selling_price: sp,
          wholesale_price: wp,
          wholesale_min_qty: sz.mrp <= 20 ? 12 : 6,
          stock_quantity: 35 + ((autoSeq * 7) % 85),
          low_stock_threshold: 10,
          unit: sz.unit || 'pack',
          is_weight_based: sz.weight ? 1 : 0,
          rack_number: g.rack,
          is_quick_item: g.quickFirst && localIdx === 1 ? 1 : 0,
          image_url: g.img,
          back_image_url: IMG.backPack,
        });
      }
    }
  }
  return items;
}

export function buildFromSpecs(
  prefix: string,
  barcodePrefix: string,
  category: string,
  specs: ProductSpec[]
): CatalogSeedItem[] {
  return specs.map((s) => {
    autoSeq += 1;
    const seqNum = String(autoSeq).padStart(4, '0');
    const mrp = Math.max(5, Math.round(s.mrp));
    const sp = mrp <= 10 ? mrp : Math.max(mrp - Math.round(mrp * 0.06), Math.round(mrp * 0.9));
    const bp = Math.max(1, Math.round(sp * 0.82));
    const wp = Math.max(bp + 1, Math.round(sp * 0.94));
    return {
      product_code: `DHN-${prefix}${seqNum}`,
      english_name: s.en,
      tamil_name: s.ta,
      barcode: s.loose ? null : ean13(`${barcodePrefix}${seqNum}`),
      barcode_format: 'EAN13',
      category,
      subcategory: s.sub,
      brand: s.brand,
      product_size: s.size,
      buying_price: bp,
      original_price: mrp,
      selling_price: sp,
      wholesale_price: wp,
      wholesale_min_qty: mrp <= 20 ? 12 : 6,
      stock_quantity: Math.max(30, s.stock ?? 40 + ((autoSeq * 5) % 70)),
      low_stock_threshold: 10,
      unit: s.unit || 'pack',
      is_weight_based: s.weight ? 1 : 0,
      rack_number: s.rack,
      is_quick_item: s.quick ? 1 : 0,
      image_url: s.img,
      back_image_url: IMG.backPack,
    };
  });
}
