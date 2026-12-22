export const STORE_ASSETS = {
  logoMark: '/src/assets/images/dhanam_logo_mark_1796997327715.jpg',
  heroModernMart: '/src/assets/images/hero_modern_mart_1797655835355.jpg',
  heroDepartmentStore: '/src/assets/images/hero_modern_mart_1797655835355.jpg',
  loginSplitShowcase: '/src/assets/images/hero_modern_mart_1797655835355.jpg',
  categoryFreshVegetables: '/src/assets/images/category_fresh_vegetables_1797603473082.jpg',
  categoryFreshBananas: '/src/assets/images/category_fresh_bananas_1797655836690.jpg',
  categoryFreshFruits: '/src/assets/images/category_fresh_bananas_1797655836690.jpg',
  categoryChapatiBatter: '/src/assets/images/category_chapati_batter_1797655836840.jpg',
  categorySnacksCounter: '/src/assets/images/category_snacks_counter_1797655835636.jpg',
  categoryHouseholdCare: '/src/assets/images/category_household_care_1797655837437.jpg',
  productPackBackView: '/src/assets/images/product_pack_back_view_1797655837639.jpg',
  promoDailyGroceries: '/src/assets/images/promo_daily_groceries_1797603473922.jpg',
  categoryStationeryBooks: '/src/assets/images/category_stationery_books_1797601198197.jpg',
  categoryXeroxScanning: '/src/assets/images/category_xerox_scanning_1797601200181.jpg',
  categoryWholesaleDelivery: '/src/assets/images/category_wholesale_delivery_1797601200172.jpg',
  storeShowcase: '/src/assets/images/dhanam_store_showcase_1796997345485.jpg',
  storefrontHero: '/src/assets/images/hero_modern_mart_1797655835355.jpg',
  waterCan: '/src/assets/images/dhanam_water_can_1796789849920.jpg',
  printStation: '/src/assets/images/print_station_desk_1796789850583.jpg',
  groceryFlatlay: '/src/assets/images/fresh_grocery_flatlay_1796789850706.jpg',
  paytmQr: '/assets/aistudio/WhatsApp_Image_2026-12-07_at_7.36.31_AM_d1699e72.jpeg',

  // Sealed retail packet product category photos
  prodMilkDairy: '/src/assets/images/pack_milk_curd_pouches_1797657695208.jpg',
  prodCurdYogurt: '/src/assets/images/pack_milk_curd_pouches_1797657695208.jpg',
  prodButterGheePaneer: '/src/assets/images/pack_milk_curd_pouches_1797657695208.jpg',
  prodTurmericPowder: '/src/assets/images/pack_turmeric_yellow_1797657692033.jpg',
  prodRedChilliPowder: '/src/assets/images/pack_chilli_red_1797657692907.jpg',
  prodMasalaPowders: '/src/assets/images/pack_masala_blends_1797657693827.jpg',
  prodWholeSpices: '/src/assets/images/pack_masala_blends_1797657693827.jpg',
  prodTamarindHing: '/src/assets/images/pack_masala_blends_1797657693827.jpg',
  prodRiceGrains: '/src/assets/images/pack_grocery_staples_1797657695145.jpg',
  prodDalsPulses: '/src/assets/images/pack_grocery_staples_1797657695145.jpg',
  prodCookingOil: '/src/assets/images/pack_grocery_staples_1797657695145.jpg',
  prodAttaFlour: '/src/assets/images/pack_grocery_staples_1797657695145.jpg',
  prodSugarJaggerySalt: '/src/assets/images/pack_grocery_staples_1797657695145.jpg',
  prodTeaCoffee: '/src/assets/images/pack_grocery_staples_1797657695145.jpg',
  prodNoodlesVermicelli: '/src/assets/images/pack_grocery_staples_1797657695145.jpg',
  prodPicklesSauces: '/src/assets/images/prod_pickles_sauces_1797656888677.jpg',
  prodDryFruits: '/src/assets/images/pack_grocery_staples_1797657695145.jpg',
  prodChipsCrisps: '/src/assets/images/pack_snacks_pouches_1797657695852.jpg',
  prodMixtureMurukku: '/src/assets/images/pack_snacks_pouches_1797657695852.jpg',
  prodBiscuitsCookies: '/src/assets/images/pack_snacks_pouches_1797657695852.jpg',
  prodChocolatesCandies: '/src/assets/images/pack_snacks_pouches_1797657695852.jpg',
  prodColdDrinksJuices: '/src/assets/images/prod_cold_drinks_juices_1797656905190.jpg',
  prodRootVegetables: '/src/assets/images/prod_root_vegetables_1797656906975.jpg',
  prodLeafyGreens: '/src/assets/images/prod_leafy_greens_1797656905473.jpg',
  prodBathSoaps: '/src/assets/images/prod_bath_soaps_1797656921896.jpg',
  prodHairCare: '/src/assets/images/prod_hair_care_1797656928669.jpg',
  prodOralCare: '/src/assets/images/prod_oral_care_1797656926082.jpg',
  prodDetergentsLaundry: '/src/assets/images/prod_detergents_laundry_1797656926639.jpg',
  prodDishwashCleaning: '/src/assets/images/prod_dishwash_cleaning_1797656927222.jpg',
  prodPoojaEssentials: '/src/assets/images/pack_grocery_staples_1797657695145.jpg',
  prodNotebooksPens: '/src/assets/images/prod_notebooks_pens_1797656927143.jpg',
  prodWaterBottles: '/src/assets/images/prod_water_bottles_1797656926151.jpg',
} as const;

export function getCategoryVisualAsset(category?: string, subcategory?: string, productName?: string): string {
  const c = (category || '').toLowerCase();
  const s = (subcategory || '').toLowerCase();
  const n = (productName || '').toLowerCase();

  // Dairy & Milk/Curd
  if (n.includes('curd') || n.includes('dahi') || n.includes('thayir') || n.includes('yogurt') || n.includes('buttermilk') || n.includes('mor') || n.includes('lassi') || s.includes('curd')) {
    return STORE_ASSETS.prodCurdYogurt;
  }
  if (n.includes('paneer') || n.includes('butter') && !n.includes('biscuit') && !n.includes('peanut') && !n.includes('murukku') || n.includes('ghee') || n.includes('cheese') || n.includes('cream') && c.includes('milk')) {
    return STORE_ASSETS.prodButterGheePaneer;
  }
  if (c.includes('milk') || c.includes('dairy') || n.includes('milk')) {
    return STORE_ASSETS.prodMilkDairy;
  }

  // Masalas & Spices
  if (n.includes('turmeric') || n.includes('manjal')) {
    return STORE_ASSETS.prodTurmericPowder;
  }
  if ((n.includes('chilli powder') || n.includes('chilly powder') || n.includes('milagai thool') || n.includes('kashmiri') || n.includes('chilli flakes')) && !n.includes('idli')) {
    return STORE_ASSETS.prodRedChilliPowder;
  }
  if (n.includes('tamarind') || n.includes('puli') || n.includes('hing') || n.includes('asafoetida') || n.includes('perungayam') || n.includes('dry red chilli') || n.includes('dry chilli')) {
    return STORE_ASSETS.prodTamarindHing;
  }
  if (s.includes('whole spice') || n.includes('peppercorn') || n.includes('cardamom') || n.includes('clove') || n.includes('cinnamon') || n.includes('star anise') || n.includes('mustard seed') || n.includes('cumin seed') || n.includes('fenugreek') || n.includes('fennel seed')) {
    return STORE_ASSETS.prodWholeSpices;
  }
  if (c.includes('masala') || c.includes('spice') || s.includes('masala') || s.includes('spice') || s.includes('podi')) {
    return STORE_ASSETS.prodMasalaPowders;
  }

  // Water
  if (c.includes('water') || s.includes('water')) {
    if (n.includes('20l') || n.includes('pump') || n.includes('dispenser') || n.includes('can')) {
      return STORE_ASSETS.waterCan;
    }
    return STORE_ASSETS.prodWaterBottles;
  }

  // Batter & Readymade Chapati
  if (c.includes('batter') || c.includes('chappati') || c.includes('chapati')) return STORE_ASSETS.categoryChapatiBatter;

  // Bananas (Fruits)
  if (c.includes('fruit') || n.includes('banana')) return STORE_ASSETS.categoryFreshBananas;

  // Vegetables
  if (c.includes('vegetable')) {
    if (s.includes('leafy') || s.includes('herb') || n.includes('coriander') || n.includes('curry leave') || n.includes('mint') || n.includes('keerai') || n.includes('spinach') || n.includes('green chilli')) {
      return STORE_ASSETS.prodLeafyGreens;
    }
    if (s.includes('root') || n.includes('onion') || n.includes('shallot') || n.includes('tomato') || n.includes('potato') || n.includes('garlic') || n.includes('ginger')) {
      return STORE_ASSETS.prodRootVegetables;
    }
    return STORE_ASSETS.categoryFreshVegetables;
  }

  // Snacks & Beverages
  if (c.includes('snack') || s.includes('snack') || s.includes('chip') || s.includes('biscuit') || s.includes('chocolate') || s.includes('drink')) {
    if (s.includes('drink') || s.includes('juice') || s.includes('beverage') || n.includes('juice') || n.includes('cola') || n.includes('pepsi') || n.includes('sprite') || n.includes('soda') || n.includes('maaza') || n.includes('frooti') || n.includes('slice')) {
      return STORE_ASSETS.prodColdDrinksJuices;
    }
    if (s.includes('chocolate') || s.includes('cand') || n.includes('chocolate') || n.includes('dairy milk') || n.includes('kitkat') || n.includes('munch') || n.includes('perk') || n.includes('candy') || n.includes('toffee') || n.includes('melody') || n.includes('mentos')) {
      return STORE_ASSETS.prodChocolatesCandies;
    }
    if (s.includes('biscuit') || s.includes('bakery') || n.includes('biscuit') || n.includes('cookie') || n.includes('oreo') || n.includes('parle') || n.includes('good day') || n.includes('marie') || n.includes('rusk') || n.includes('cake')) {
      return STORE_ASSETS.prodBiscuitsCookies;
    }
    if (s.includes('mixture') || s.includes('murukku') || s.includes('traditional') || n.includes('mixture') || n.includes('murukku') || n.includes('thattu') || n.includes('sev') || n.includes('boondi') || n.includes('pakoda') || n.includes('omapod') || n.includes('chikki') || n.includes('peanut')) {
      return STORE_ASSETS.prodMixtureMurukku;
    }
    if (s.includes('chip') || n.includes('lay') || n.includes('kurkure') || n.includes('bingo') || n.includes('chip') || n.includes('dorito') || n.includes('pringle') || n.includes('bhujia')) {
      return STORE_ASSETS.prodChipsCrisps;
    }
    return STORE_ASSETS.categorySnacksCounter;
  }

  // Grocery subcategories
  if (s.includes('rice') || s.includes('millet') || s.includes('grain') || n.includes('rice') || n.includes('poha') || n.includes('aval')) return STORE_ASSETS.prodRiceGrains;
  if (s.includes('dal') || s.includes('pulse') || n.includes('dal') || n.includes('paruppu') || n.includes('chana') || n.includes('rajma') || n.includes('gram') && !n.includes('flour')) return STORE_ASSETS.prodDalsPulses;
  if (s.includes('oil') || n.includes('cooking oil') || n.includes('sunflower') || n.includes('gingelly') || n.includes('groundnut oil') || n.includes('sesame oil')) return STORE_ASSETS.prodCookingOil;
  if (s.includes('flour') || s.includes('atta') || n.includes('atta') || n.includes('maida') || n.includes('rava') || n.includes('sooji') || n.includes('flour') || n.includes('besan')) return STORE_ASSETS.prodAttaFlour;
  if (s.includes('sugar') || s.includes('salt') || s.includes('jaggery') || n.includes('sugar') || n.includes('jaggery') || n.includes('salt')) return STORE_ASSETS.prodSugarJaggerySalt;
  if (s.includes('tea') || s.includes('coffee') || s.includes('health drink') || n.includes('tea') || n.includes('coffee') || n.includes('horlicks') || n.includes('boost') || n.includes('complan') || n.includes('bournvita')) return STORE_ASSETS.prodTeaCoffee;
  if (s.includes('noodle') || s.includes('pasta') || s.includes('vermicelli') || n.includes('noodle') || n.includes('maggi') || n.includes('yippee') || n.includes('semiya') || n.includes('vermicelli') || n.includes('pasta') || n.includes('macaroni')) return STORE_ASSETS.prodNoodlesVermicelli;
  if (s.includes('pickle') || s.includes('sauce') || s.includes('spread') || s.includes('jam') || n.includes('pickle') || n.includes('ketchup') || n.includes('sauce') || n.includes('jam') || n.includes('honey')) return STORE_ASSETS.prodPicklesSauces;
  if (s.includes('dry fruit') || s.includes('nut') || n.includes('cashew') || n.includes('almond') || n.includes('badam') || n.includes('raisin') || n.includes('pista') || n.includes('date') || n.includes('walnut')) return STORE_ASSETS.prodDryFruits;
  if (s.includes('pooja') || n.includes('agarbatti') || n.includes('incense') || n.includes('camphor') || n.includes('kumkum') || n.includes('matchbox') || n.includes('sambrani')) return STORE_ASSETS.prodPoojaEssentials;

  // Stationery
  if (c.includes('stationery') || c.includes('book')) return STORE_ASSETS.prodNotebooksPens;

  // Household & Cleaning
  if (c.includes('household')) {
    if (s.includes('laundry') || s.includes('detergent') || n.includes('surf') || n.includes('ariel') || n.includes('tide') || n.includes('rin') || n.includes('wheel') || n.includes('detergent') || n.includes('comfort')) {
      return STORE_ASSETS.prodDetergentsLaundry;
    }
    if (s.includes('dishwash') || s.includes('clean') || n.includes('vim') || n.includes('pril') || n.includes('exo') || n.includes('scrubber') || n.includes('harpic') || n.includes('lizol') || n.includes('domex') || n.includes('colin') || n.includes('phenyl')) {
      return STORE_ASSETS.prodDishwashCleaning;
    }
    if (s.includes('pooja')) return STORE_ASSETS.prodPoojaEssentials;
    return STORE_ASSETS.categoryHouseholdCare;
  }

  // Personal Care
  if (c.includes('personal') || c.includes('care')) {
    if (s.includes('soap') || s.includes('bath') || n.includes('soap') || n.includes('handwash') || n.includes('body wash')) return STORE_ASSETS.prodBathSoaps;
    if (s.includes('hair') || n.includes('shampoo') || n.includes('hair oil') || n.includes('conditioner')) return STORE_ASSETS.prodHairCare;
    if (s.includes('oral') || n.includes('toothpaste') || n.includes('toothbrush') || n.includes('mouthwash')) return STORE_ASSETS.prodOralCare;
    return STORE_ASSETS.categoryHouseholdCare;
  }

  if (c.includes('print') || c.includes('xerox')) return STORE_ASSETS.printStation;
  if (c.includes('wholesale')) return STORE_ASSETS.categoryWholesaleDelivery;
  return STORE_ASSETS.prodRiceGrains;
}
