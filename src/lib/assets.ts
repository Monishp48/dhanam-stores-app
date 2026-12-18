export const STORE_ASSETS = {
  logoMark: '/src/assets/images/dhanam_logo_mark_1796997327715.jpg',
  heroDepartmentStore: '/src/assets/images/hero_department_store_1797601197597.jpg',
  loginSplitShowcase: '/src/assets/images/login_split_showcase_1797601199154.jpg',
  categoryFreshVegetables: '/src/assets/images/category_fresh_vegetables_1797603473082.jpg',
  categoryFreshFruits: '/src/assets/images/category_fresh_fruits_1797603474198.jpg',
  promoDailyGroceries: '/src/assets/images/promo_daily_groceries_1797603473922.jpg',
  categoryStationeryBooks: '/src/assets/images/category_stationery_books_1797601198197.jpg',
  categoryXeroxScanning: '/src/assets/images/category_xerox_scanning_1797601200181.jpg',
  categoryWholesaleDelivery: '/src/assets/images/category_wholesale_delivery_1797601200172.jpg',
  storeShowcase: '/src/assets/images/dhanam_store_showcase_1796997345485.jpg',
  storefrontHero: '/src/assets/images/hero_department_store_1797601197597.jpg',
  waterCan: '/src/assets/images/dhanam_water_can_1796789849920.jpg',
  printStation: '/src/assets/images/print_station_desk_1796789850583.jpg',
  groceryFlatlay: '/src/assets/images/fresh_grocery_flatlay_1796789850706.jpg',
  paytmQr: '/assets/aistudio/WhatsApp_Image_2026-12-07_at_7.36.31_AM_d1699e72.jpeg',
} as const;

export function getCategoryVisualAsset(category?: string): string {
  const c = (category || '').toLowerCase();
  if (c.includes('water')) return STORE_ASSETS.waterCan;
  if (c.includes('vegetable')) return STORE_ASSETS.categoryFreshVegetables;
  if (c.includes('fruit')) return STORE_ASSETS.categoryFreshFruits;
  if (c.includes('stationery') || c.includes('book')) return STORE_ASSETS.categoryStationeryBooks;
  if (c.includes('print') || c.includes('xerox')) return STORE_ASSETS.printStation;
  if (c.includes('wholesale')) return STORE_ASSETS.categoryWholesaleDelivery;
  return STORE_ASSETS.promoDailyGroceries;
}

