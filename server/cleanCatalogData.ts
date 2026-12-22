export interface CleanVariantSeed {
  label: string;
  unit: string;
  size_value?: number | null;
}

export interface CleanParentProductSeed {
  product_code: string;
  english_name: string;
  tamil_name: string;
  brand: string;
  category:
    | 'Rice and Grains'
    | 'Dals and Pulses'
    | 'Cooking Oils'
    | 'Masala and Spices'
    | 'Snacks and Biscuits'
    | 'Chocolates and Sweets'
    | 'Beverages'
    | 'Dairy Products'
    | 'Household Cleaning'
    | 'Personal Care'
    | 'Soaps and Detergents'
    | 'Vegetables'
    | 'Fruits'
    | 'Stationery'
    | 'Water Cans'
    | 'Other Grocery Products';
  subcategory: string;
  unit: string;
  is_weight_based?: boolean;
  is_quick_item?: boolean;
  image_url?: string;
  image_verified?: boolean;
  description?: string;
  variants: CleanVariantSeed[];
}

export const EXACT_16_CATEGORIES = [
  'Rice and Grains',
  'Dals and Pulses',
  'Cooking Oils',
  'Masala and Spices',
  'Snacks and Biscuits',
  'Chocolates and Sweets',
  'Beverages',
  'Dairy Products',
  'Household Cleaning',
  'Personal Care',
  'Soaps and Detergents',
  'Vegetables',
  'Fruits',
  'Stationery',
  'Water Cans',
  'Other Grocery Products',
] as const;

const V = (label: string, unit: string, size_value: number | null = null): CleanVariantSeed => ({
  label,
  unit,
  size_value,
});

const SPICE_STD = [V('50g', 'g', 50), V('100g', 'g', 100), V('200g', 'g', 200), V('500g', 'g', 500)];
const SPICE_SM = [V('50g', 'g', 50), V('100g', 'g', 100), V('200g', 'g', 200)];
const GRAIN_STD = [V('500g', 'g', 500), V('1kg', 'kg', 1), V('5kg', 'kg', 5), V('10kg', 'kg', 10), V('25kg', 'kg', 25)];
const DAL_STD = [V('250g', 'g', 250), V('500g', 'g', 500), V('1kg', 'kg', 1)];
const OIL_STD = [V('500ml', 'ml', 500), V('1 litre', 'l', 1), V('2 litres', 'l', 2), V('5 litres', 'l', 5)];
const VEG_STD = [V('250g', 'g', 250), V('500g', 'g', 500), V('1kg', 'kg', 1)];
const FRUIT_STD = [V('500g', 'g', 500), V('1kg', 'kg', 1)];
const BANANA_STD = [V('Half Dozen (6 pcs)', 'pcs', 6), V('1 Dozen (12 pcs)', 'dozen', 12), V('1kg', 'kg', 1)];

/**
 * Clean, single-parent supermarket catalogue for Dhanam Stores.
 * - One listing per product, with selectable pack-size variants underneath.
 * - Zero fake barcodes (barcode = NULL until scanned via Brontix X2).
 * - Zero guessed prices (price_pending = 1 until entered by store admin).
 * - Verified studio images ONLY where exact non-branded items match;
 *   branded packaged products stay unassigned (pending_upload) so no unrelated
 *   or fake-brand packaging images ever appear.
 */
export const CLEAN_CATALOG_PRODUCTS: CleanParentProductSeed[] = [
  // 1. RICE AND GRAINS
  { product_code: 'DS-RG-001', english_name: 'Ponni Boiled Rice', tamil_name: 'பொன்னி புழுங்கல் அரிசி', brand: 'Store Selected', category: 'Rice and Grains', subcategory: 'Rice', unit: 'kg', is_weight_based: true, is_quick_item: true, variants: GRAIN_STD },
  { product_code: 'DS-RG-002', english_name: 'Ponni Raw Rice', tamil_name: 'பொன்னி பச்சரிசி', brand: 'Store Selected', category: 'Rice and Grains', subcategory: 'Rice', unit: 'kg', is_weight_based: true, is_quick_item: true, variants: GRAIN_STD },
  { product_code: 'DS-RG-003', english_name: 'Idli Rice', tamil_name: 'இட்லி அரிசி', brand: 'Store Selected', category: 'Rice and Grains', subcategory: 'Rice', unit: 'kg', is_weight_based: true, variants: [V('1kg', 'kg', 1), V('5kg', 'kg', 5), V('10kg', 'kg', 10), V('25kg', 'kg', 25)] },
  { product_code: 'DS-RG-004', english_name: 'India Gate Basmati Rice', tamil_name: 'பாஸ்மதி அரிசி', brand: 'India Gate', category: 'Rice and Grains', subcategory: 'Basmati Rice', unit: 'kg', variants: [V('500g', 'g', 500), V('1kg', 'kg', 1), V('5kg', 'kg', 5)] },
  { product_code: 'DS-RG-005', english_name: 'Daawat Rozana Basmati Rice', tamil_name: 'தாவத் பாஸ்மதி அரிசி', brand: 'Daawat', category: 'Rice and Grains', subcategory: 'Basmati Rice', unit: 'kg', variants: [V('1kg', 'kg', 1), V('5kg', 'kg', 5)] },
  { product_code: 'DS-RG-006', english_name: 'Sona Masoori Raw Rice', tamil_name: 'சோனா மசூரி அரிசி', brand: 'Store Selected', category: 'Rice and Grains', subcategory: 'Rice', unit: 'kg', is_weight_based: true, variants: GRAIN_STD },
  { product_code: 'DS-RG-007', english_name: 'Seeraga Samba Rice', tamil_name: 'சீரக சம்பா அரிசி', brand: 'Store Selected', category: 'Rice and Grains', subcategory: 'Rice', unit: 'kg', is_weight_based: true, variants: [V('500g', 'g', 500), V('1kg', 'kg', 1), V('5kg', 'kg', 5)] },
  { product_code: 'DS-RG-008', english_name: 'Aashirvaad Whole Wheat Atta', tamil_name: 'ஆசீர்வாத் கோதுமை மாவு', brand: 'Aashirvaad', category: 'Rice and Grains', subcategory: 'Flour & Atta', unit: 'kg', variants: [V('500g', 'g', 500), V('1kg', 'kg', 1), V('2kg', 'kg', 2), V('5kg', 'kg', 5), V('10kg', 'kg', 10)] },
  { product_code: 'DS-RG-009', english_name: 'Pillsbury Chakki Fresh Atta', tamil_name: 'பில்ஸ்பரி கோதுமை மாவு', brand: 'Pillsbury', category: 'Rice and Grains', subcategory: 'Flour & Atta', unit: 'kg', variants: [V('1kg', 'kg', 1), V('5kg', 'kg', 5)] },
  { product_code: 'DS-RG-010', english_name: 'Naga Sooji Rava', tamil_name: 'ரவை', brand: 'Naga', category: 'Rice and Grains', subcategory: 'Rava & Flour', unit: 'g', variants: [V('250g', 'g', 250), V('500g', 'g', 500), V('1kg', 'kg', 1)] },
  { product_code: 'DS-RG-011', english_name: 'Naga Maida', tamil_name: 'மைதா மாவு', brand: 'Naga', category: 'Rice and Grains', subcategory: 'Rava & Flour', unit: 'g', variants: [V('500g', 'g', 500), V('1kg', 'kg', 1)] },
  { product_code: 'DS-RG-012', english_name: 'Whole Wheat Grains', tamil_name: 'முழு கோதுமை', brand: 'Store Selected', category: 'Rice and Grains', subcategory: 'Grains', unit: 'kg', is_weight_based: true, variants: [V('500g', 'g', 500), V('1kg', 'kg', 1), V('5kg', 'kg', 5)] },
  { product_code: 'DS-RG-013', english_name: 'Rice Flour (Arisi Maavu)', tamil_name: 'அரிசி மாவு', brand: 'Store Selected', category: 'Rice and Grains', subcategory: 'Flour & Atta', unit: 'g', variants: [V('250g', 'g', 250), V('500g', 'g', 500), V('1kg', 'kg', 1)] },
  { product_code: 'DS-RG-014', english_name: 'Ragi Flour (Keervaragu Maavu)', tamil_name: 'ராகி மாவு', brand: 'Store Selected', category: 'Rice and Grains', subcategory: 'Millets', unit: 'g', variants: [V('500g', 'g', 500), V('1kg', 'kg', 1)] },
  { product_code: 'DS-RG-015', english_name: 'Aval (Flattened Rice / Poha)', tamil_name: 'அவல்', brand: 'Store Selected', category: 'Rice and Grains', subcategory: 'Grains', unit: 'g', variants: [V('250g', 'g', 250), V('500g', 'g', 500), V('1kg', 'kg', 1)] },
  { product_code: 'DS-RG-016', english_name: 'Besan (Gram Flour / Kadalai Maavu)', tamil_name: 'கடலை மாவு', brand: 'Store Selected', category: 'Rice and Grains', subcategory: 'Flour & Atta', unit: 'g', variants: [V('250g', 'g', 250), V('500g', 'g', 500), V('1kg', 'kg', 1)] },
  { product_code: 'DS-RG-017', english_name: 'Corn Flour', tamil_name: 'சோள மாவு', brand: 'Store Selected', category: 'Rice and Grains', subcategory: 'Flour & Atta', unit: 'g', variants: [V('100g', 'g', 100), V('250g', 'g', 250), V('500g', 'g', 500)] },
  { product_code: 'DS-RG-018', english_name: 'Quaker Oats', tamil_name: 'குவேக்கர் ஓட்ஸ்', brand: 'Quaker', category: 'Rice and Grains', subcategory: 'Oats & Cereals', unit: 'g', variants: [V('200g', 'g', 200), V('400g', 'g', 400), V('1kg', 'kg', 1)] },

  // 2. DALS AND PULSES
  { product_code: 'DS-DP-001', english_name: 'Toor Dal (Thuvaram Paruppu)', tamil_name: 'துவரம் பருப்பு', brand: 'Store Selected', category: 'Dals and Pulses', subcategory: 'Dal', unit: 'kg', is_weight_based: true, is_quick_item: true, variants: DAL_STD },
  { product_code: 'DS-DP-002', english_name: 'Tata Sampann Toor Dal', tamil_name: 'டாடா துவரம் பருப்பு', brand: 'Tata Sampann', category: 'Dals and Pulses', subcategory: 'Dal', unit: 'kg', variants: [V('500g', 'g', 500), V('1kg', 'kg', 1)] },
  { product_code: 'DS-DP-003', english_name: 'Urad Dal Split (Ulutham Paruppu)', tamil_name: 'உளுத்தம் பருப்பு', brand: 'Store Selected', category: 'Dals and Pulses', subcategory: 'Dal', unit: 'kg', is_weight_based: true, variants: DAL_STD },
  { product_code: 'DS-DP-004', english_name: 'Whole Black Urad (Karuppu Ulundhu)', tamil_name: 'கருப்பு உளுந்து', brand: 'Store Selected', category: 'Dals and Pulses', subcategory: 'Dal', unit: 'kg', is_weight_based: true, variants: DAL_STD },
  { product_code: 'DS-DP-005', english_name: 'Moong Dal (Paasi Paruppu)', tamil_name: 'பாசிப்பருப்பு', brand: 'Store Selected', category: 'Dals and Pulses', subcategory: 'Dal', unit: 'kg', is_weight_based: true, variants: DAL_STD },
  { product_code: 'DS-DP-006', english_name: 'Chana Dal (Kadalai Paruppu)', tamil_name: 'கடலைப்பருப்பு', brand: 'Store Selected', category: 'Dals and Pulses', subcategory: 'Dal', unit: 'kg', is_weight_based: true, variants: DAL_STD },
  { product_code: 'DS-DP-007', english_name: 'Masoor Dal (Mysore Paruppu)', tamil_name: 'மைசூர் பருப்பு', brand: 'Store Selected', category: 'Dals and Pulses', subcategory: 'Dal', unit: 'kg', is_weight_based: true, variants: DAL_STD },
  { product_code: 'DS-DP-008', english_name: 'Green Gram Whole (Pachai Payaru)', tamil_name: 'பச்சைப்பயறு', brand: 'Store Selected', category: 'Dals and Pulses', subcategory: 'Pulses', unit: 'kg', is_weight_based: true, variants: DAL_STD },
  { product_code: 'DS-DP-009', english_name: 'White Chickpeas (Kondakadalai)', tamil_name: 'வெள்ளை கொண்டைக்கடலை', brand: 'Store Selected', category: 'Dals and Pulses', subcategory: 'Pulses', unit: 'kg', is_weight_based: true, variants: DAL_STD },
  { product_code: 'DS-DP-010', english_name: 'Black Chickpeas (Karuppu Kadalai)', tamil_name: 'கருப்பு கொண்டைக்கடலை', brand: 'Store Selected', category: 'Dals and Pulses', subcategory: 'Pulses', unit: 'kg', is_weight_based: true, variants: DAL_STD },
  { product_code: 'DS-DP-011', english_name: 'Roasted Gram (Pottukadalai)', tamil_name: 'பொட்டுக்கடலை', brand: 'Store Selected', category: 'Dals and Pulses', subcategory: 'Pulses', unit: 'kg', is_weight_based: true, variants: DAL_STD },
  { product_code: 'DS-DP-012', english_name: 'Groundnuts / Peanuts (Verkadalai)', tamil_name: 'வேர்க்கடலை', brand: 'Store Selected', category: 'Dals and Pulses', subcategory: 'Pulses', unit: 'kg', is_weight_based: true, variants: DAL_STD },
  { product_code: 'DS-DP-013', english_name: 'Green Peas Dry (Pachai Pattani)', tamil_name: 'காய்ந்த பட்டாணி', brand: 'Store Selected', category: 'Dals and Pulses', subcategory: 'Pulses', unit: 'g', is_weight_based: true, variants: DAL_STD },
  { product_code: 'DS-DP-014', english_name: 'Cowpea / Karamani (Thatta Payaru)', tamil_name: 'தட்டப்பயறு', brand: 'Store Selected', category: 'Dals and Pulses', subcategory: 'Pulses', unit: 'g', is_weight_based: true, variants: DAL_STD },

  // 3. COOKING OILS
  { product_code: 'DS-CO-001', english_name: 'Gold Winner Sunflower Oil', tamil_name: 'கோல்ட் வின்னர் சன்பிளவர் எண்ணெய்', brand: 'Gold Winner', category: 'Cooking Oils', subcategory: 'Sunflower Oil', unit: 'l', is_quick_item: true, variants: OIL_STD },
  { product_code: 'DS-CO-002', english_name: 'Fortune Sunlite Sunflower Oil', tamil_name: 'பார்ச்சூன் சன்பிளவர் எண்ணெய்', brand: 'Fortune', category: 'Cooking Oils', subcategory: 'Sunflower Oil', unit: 'l', variants: OIL_STD },
  { product_code: 'DS-CO-003', english_name: 'Sunpure Sunflower Oil', tamil_name: 'சன்பியூர் எண்ணெய்', brand: 'Sunpure', category: 'Cooking Oils', subcategory: 'Sunflower Oil', unit: 'l', variants: OIL_STD },
  { product_code: 'DS-CO-004', english_name: 'Idhayam Gingelly Oil (Sesame)', tamil_name: 'இதயம் நல்லெண்ணெய்', brand: 'Idhayam', category: 'Cooking Oils', subcategory: 'Gingelly Oil', unit: 'l', is_quick_item: true, variants: [V('200ml', 'ml', 200), V('500ml', 'ml', 500), V('1 litre', 'l', 1), V('2 litres', 'l', 2)] },
  { product_code: 'DS-CO-005', english_name: 'Anandham Gingelly Oil', tamil_name: 'ஆனந்தம் நல்லெண்ணெய்', brand: 'Anandham', category: 'Cooking Oils', subcategory: 'Gingelly Oil', unit: 'l', variants: [V('500ml', 'ml', 500), V('1 litre', 'l', 1)] },
  { product_code: 'DS-CO-006', english_name: 'Gold Winner Groundnut Oil', tamil_name: 'கடலை எண்ணெய்', brand: 'Gold Winner', category: 'Cooking Oils', subcategory: 'Groundnut Oil', unit: 'l', variants: [V('500ml', 'ml', 500), V('1 litre', 'l', 1), V('5 litres', 'l', 5)] },
  { product_code: 'DS-CO-007', english_name: 'Idhayam Mantra Groundnut Oil', tamil_name: 'இதயம் கடலை எண்ணெய்', brand: 'Idhayam', category: 'Cooking Oils', subcategory: 'Groundnut Oil', unit: 'l', variants: [V('500ml', 'ml', 500), V('1 litre', 'l', 1)] },
  { product_code: 'DS-CO-008', english_name: 'KLF Nirmal Coconut Oil', tamil_name: 'தேங்காய் எண்ணெய்', brand: 'KLF', category: 'Cooking Oils', subcategory: 'Coconut Oil', unit: 'ml', variants: [V('200ml', 'ml', 200), V('500ml', 'ml', 500), V('1 litre', 'l', 1)] },
  { product_code: 'DS-CO-009', english_name: 'Ruchi Gold Refined Palmolein Oil', tamil_name: 'பாமாயில்', brand: 'Ruchi Gold', category: 'Cooking Oils', subcategory: 'Palm Oil', unit: 'l', variants: [V('500ml', 'ml', 500), V('1 litre', 'l', 1)] },
  { product_code: 'DS-CO-010', english_name: 'Saffola Gold Blended Oil', tamil_name: 'சஃபோலா கோல்ட் எண்ணெய்', brand: 'Saffola', category: 'Cooking Oils', subcategory: 'Blended Oil', unit: 'l', variants: [V('1 litre', 'l', 1), V('2 litres', 'l', 2), V('5 litres', 'l', 5)] },

  // 4. MASALA AND SPICES (SPECIAL EMPHASIS: SAKTHI MASALA + AACHI, MTR, EVEREST, MDH)
  { product_code: 'DS-MS-001', english_name: 'Sakthi Sambar Powder', tamil_name: 'சக்தி சாம்பார் பொடி', brand: 'Sakthi Masala', category: 'Masala and Spices', subcategory: 'Sakthi Masala', unit: 'g', is_quick_item: true, variants: SPICE_STD },
  { product_code: 'DS-MS-002', english_name: 'Sakthi Rasam Powder', tamil_name: 'சக்தி ரசம் பொடி', brand: 'Sakthi Masala', category: 'Masala and Spices', subcategory: 'Sakthi Masala', unit: 'g', is_quick_item: true, variants: SPICE_SM },
  { product_code: 'DS-MS-003', english_name: 'Sakthi Chilli Powder', tamil_name: 'சக்தி மிளகாய் தூள்', brand: 'Sakthi Masala', category: 'Masala and Spices', subcategory: 'Sakthi Masala', unit: 'g', is_quick_item: true, variants: SPICE_STD },
  { product_code: 'DS-MS-004', english_name: 'Sakthi Turmeric Powder', tamil_name: 'சக்தி மஞ்சள் தூள்', brand: 'Sakthi Masala', category: 'Masala and Spices', subcategory: 'Sakthi Masala', unit: 'g', is_quick_item: true, variants: SPICE_STD },
  { product_code: 'DS-MS-005', english_name: 'Sakthi Coriander Powder', tamil_name: 'சக்தி மல்லி தூள்', brand: 'Sakthi Masala', category: 'Masala and Spices', subcategory: 'Sakthi Masala', unit: 'g', variants: SPICE_STD },
  { product_code: 'DS-MS-006', english_name: 'Sakthi Chicken Masala', tamil_name: 'சக்தி சிக்கன் மசாலா', brand: 'Sakthi Masala', category: 'Masala and Spices', subcategory: 'Sakthi Masala', unit: 'g', is_quick_item: true, variants: SPICE_STD },
  { product_code: 'DS-MS-007', english_name: 'Sakthi Mutton Masala', tamil_name: 'சக்தி மட்டன் மசாலா', brand: 'Sakthi Masala', category: 'Masala and Spices', subcategory: 'Sakthi Masala', unit: 'g', variants: SPICE_STD },
  { product_code: 'DS-MS-008', english_name: 'Sakthi Garam Masala', tamil_name: 'சக்தி கரம் மசாலா', brand: 'Sakthi Masala', category: 'Masala and Spices', subcategory: 'Sakthi Masala', unit: 'g', variants: SPICE_SM },
  { product_code: 'DS-MS-009', english_name: 'Sakthi Pepper Powder', tamil_name: 'சக்தி மிளகு தூள்', brand: 'Sakthi Masala', category: 'Masala and Spices', subcategory: 'Sakthi Masala', unit: 'g', variants: SPICE_SM },
  { product_code: 'DS-MS-010', english_name: 'Sakthi Biryani Masala', tamil_name: 'சக்தி பிரியாணி மசாலா', brand: 'Sakthi Masala', category: 'Masala and Spices', subcategory: 'Sakthi Masala', unit: 'g', variants: SPICE_SM },
  { product_code: 'DS-MS-011', english_name: 'Sakthi Kulambu Chilli Masala', tamil_name: 'சக்தி குழம்பு மிளகாய் தூள்', brand: 'Sakthi Masala', category: 'Masala and Spices', subcategory: 'Sakthi Masala', unit: 'g', variants: SPICE_STD },
  { product_code: 'DS-MS-012', english_name: 'Sakthi Fish Fry Masala', tamil_name: 'சக்தி மீன் வறுவல் மசாலா', brand: 'Sakthi Masala', category: 'Masala and Spices', subcategory: 'Sakthi Masala', unit: 'g', variants: SPICE_SM },
  { product_code: 'DS-MS-013', english_name: 'Sakthi Fish Curry Masala', tamil_name: 'சக்தி மீன் குழம்பு மசாலா', brand: 'Sakthi Masala', category: 'Masala and Spices', subcategory: 'Sakthi Masala', unit: 'g', variants: SPICE_SM },
  { product_code: 'DS-MS-014', english_name: 'Sakthi Chicken 65 Masala', tamil_name: 'சக்தி சிக்கன் 65 மசாலா', brand: 'Sakthi Masala', category: 'Masala and Spices', subcategory: 'Sakthi Masala', unit: 'g', variants: SPICE_SM },
  { product_code: 'DS-MS-015', english_name: 'Sakthi Curry Masala', tamil_name: 'சக்தி கறி மசாலா', brand: 'Sakthi Masala', category: 'Masala and Spices', subcategory: 'Sakthi Masala', unit: 'g', variants: SPICE_SM },
  { product_code: 'DS-MS-016', english_name: 'Sakthi Egg Masala', tamil_name: 'சக்தி முட்டை மசாலா', brand: 'Sakthi Masala', category: 'Masala and Spices', subcategory: 'Sakthi Masala', unit: 'g', variants: SPICE_SM },
  { product_code: 'DS-MS-017', english_name: 'Sakthi Chana Masala', tamil_name: 'சக்தி சன்னா மசாலா', brand: 'Sakthi Masala', category: 'Masala and Spices', subcategory: 'Sakthi Masala', unit: 'g', variants: SPICE_SM },
  { product_code: 'DS-MS-018', english_name: 'Sakthi Bajji Bonda Powder', tamil_name: 'சக்தி பஜ்ஜி போண்டா மாவு', brand: 'Sakthi Masala', category: 'Masala and Spices', subcategory: 'Sakthi Masala', unit: 'g', variants: [V('200g', 'g', 200), V('500g', 'g', 500)] },
  { product_code: 'DS-MS-019', english_name: 'Sakthi Cumin (Jeera) Powder', tamil_name: 'சக்தி சீரக தூள்', brand: 'Sakthi Masala', category: 'Masala and Spices', subcategory: 'Sakthi Masala', unit: 'g', variants: SPICE_SM },
  { product_code: 'DS-MS-020', english_name: 'Sakthi Vathal Kulambu Powder', tamil_name: 'சக்தி வத்தல் குழம்பு பொடி', brand: 'Sakthi Masala', category: 'Masala and Spices', subcategory: 'Sakthi Masala', unit: 'g', variants: SPICE_SM },
  { product_code: 'DS-MS-021', english_name: 'Aachi Sambar Powder', tamil_name: 'ஆச்சி சாம்பார் பொடி', brand: 'Aachi', category: 'Masala and Spices', subcategory: 'Aachi Masala', unit: 'g', variants: SPICE_STD },
  { product_code: 'DS-MS-022', english_name: 'Aachi Chicken Masala', tamil_name: 'ஆச்சி சிக்கன் மசாலா', brand: 'Aachi', category: 'Masala and Spices', subcategory: 'Aachi Masala', unit: 'g', variants: SPICE_STD },
  { product_code: 'DS-MS-023', english_name: 'Aachi Mutton Masala', tamil_name: 'ஆச்சி மட்டன் மசாலா', brand: 'Aachi', category: 'Masala and Spices', subcategory: 'Aachi Masala', unit: 'g', variants: SPICE_STD },
  { product_code: 'DS-MS-024', english_name: 'Aachi Kulambu Chilli Masala', tamil_name: 'ஆச்சி குழம்பு மிளகாய் தூள்', brand: 'Aachi', category: 'Masala and Spices', subcategory: 'Aachi Masala', unit: 'g', variants: SPICE_STD },
  { product_code: 'DS-MS-025', english_name: 'Aachi Chilli Powder', tamil_name: 'ஆச்சி மிளகாய் தூள்', brand: 'Aachi', category: 'Masala and Spices', subcategory: 'Aachi Masala', unit: 'g', variants: SPICE_STD },
  { product_code: 'DS-MS-026', english_name: 'Aachi Turmeric Powder', tamil_name: 'ஆச்சி மஞ்சள் தூள்', brand: 'Aachi', category: 'Masala and Spices', subcategory: 'Aachi Masala', unit: 'g', variants: SPICE_SM },
  { product_code: 'DS-MS-027', english_name: 'Aachi Biryani Masala', tamil_name: 'ஆச்சி பிரியாணி மசாலா', brand: 'Aachi', category: 'Masala and Spices', subcategory: 'Aachi Masala', unit: 'g', variants: SPICE_SM },
  { product_code: 'DS-MS-028', english_name: 'Aachi Rasam Powder', tamil_name: 'ஆச்சி ரசம் பொடி', brand: 'Aachi', category: 'Masala and Spices', subcategory: 'Aachi Masala', unit: 'g', variants: SPICE_SM },
  { product_code: 'DS-MS-029', english_name: 'MTR Sambar Powder', tamil_name: 'எம்டிஆர் சாம்பார் பொடி', brand: 'MTR', category: 'Masala and Spices', subcategory: 'MTR Masala', unit: 'g', variants: SPICE_SM },
  { product_code: 'DS-MS-030', english_name: 'MTR Rasam Powder', tamil_name: 'எம்டிஆர் ரசம் பொடி', brand: 'MTR', category: 'Masala and Spices', subcategory: 'MTR Masala', unit: 'g', variants: SPICE_SM },
  { product_code: 'DS-MS-031', english_name: 'MTR Puliyogare Powder', tamil_name: 'எம்டிஆர் புளியோதரை பொடி', brand: 'MTR', category: 'Masala and Spices', subcategory: 'MTR Masala', unit: 'g', variants: [V('100g', 'g', 100), V('200g', 'g', 200)] },
  { product_code: 'DS-MS-032', english_name: 'Everest Garam Masala', tamil_name: 'எவரெஸ்ட் கரம் மசாலா', brand: 'Everest', category: 'Masala and Spices', subcategory: 'Everest Masala', unit: 'g', variants: [V('50g', 'g', 50), V('100g', 'g', 100)] },
  { product_code: 'DS-MS-033', english_name: 'Everest Tikhalal Chilli Powder', tamil_name: 'எவரெஸ்ட் மிளகாய் தூள்', brand: 'Everest', category: 'Masala and Spices', subcategory: 'Everest Masala', unit: 'g', variants: [V('100g', 'g', 100), V('200g', 'g', 200), V('500g', 'g', 500)] },
  { product_code: 'DS-MS-034', english_name: 'Everest Chole Masala', tamil_name: 'எவரெஸ்ட் சோலே மசாலா', brand: 'Everest', category: 'Masala and Spices', subcategory: 'Everest Masala', unit: 'g', variants: [V('50g', 'g', 50), V('100g', 'g', 100)] },
  { product_code: 'DS-MS-035', english_name: 'Everest Pav Bhaji Masala', tamil_name: 'எவரெஸ்ட் பாவ் பாஜி மசாலா', brand: 'Everest', category: 'Masala and Spices', subcategory: 'Everest Masala', unit: 'g', variants: [V('50g', 'g', 50), V('100g', 'g', 100)] },
  { product_code: 'DS-MS-036', english_name: 'MDH Deggi Mirch', tamil_name: 'எம்டிஎச் மிளகாய் தூள்', brand: 'MDH', category: 'Masala and Spices', subcategory: 'MDH Masala', unit: 'g', variants: [V('100g', 'g', 100), V('200g', 'g', 200)] },
  { product_code: 'DS-MS-037', english_name: 'LG Compounded Asafoetida (Perungayam)', tamil_name: 'எல்ஜி பெருங்காயம்', brand: 'LG', category: 'Masala and Spices', subcategory: 'Spices', unit: 'g', variants: [V('50g', 'g', 50), V('100g', 'g', 100)] },
  { product_code: 'DS-MS-038', english_name: 'Mustard Seeds (Kadugu)', tamil_name: 'கடுகு', brand: 'Store Selected', category: 'Masala and Spices', subcategory: 'Whole Spices', unit: 'g', is_weight_based: true, variants: [V('100g', 'g', 100), V('200g', 'g', 200), V('500g', 'g', 500)] },
  { product_code: 'DS-MS-039', english_name: 'Cumin Seeds (Seeragam)', tamil_name: 'சீரகம்', brand: 'Store Selected', category: 'Masala and Spices', subcategory: 'Whole Spices', unit: 'g', is_weight_based: true, variants: [V('100g', 'g', 100), V('200g', 'g', 200), V('500g', 'g', 500)] },
  { product_code: 'DS-MS-040', english_name: 'Black Pepper Whole (Milagu)', tamil_name: 'முழு மிளகு', brand: 'Store Selected', category: 'Masala and Spices', subcategory: 'Whole Spices', unit: 'g', is_weight_based: true, variants: [V('50g', 'g', 50), V('100g', 'g', 100), V('250g', 'g', 250)] },
  { product_code: 'DS-MS-041', english_name: 'Fenugreek Seeds (Vendhayam)', tamil_name: 'வெந்தயம்', brand: 'Store Selected', category: 'Masala and Spices', subcategory: 'Whole Spices', unit: 'g', is_weight_based: true, variants: [V('100g', 'g', 100), V('250g', 'g', 250)] },
  { product_code: 'DS-MS-042', english_name: 'Fennel Seeds (Sombu)', tamil_name: 'சோம்பு', brand: 'Store Selected', category: 'Masala and Spices', subcategory: 'Whole Spices', unit: 'g', is_weight_based: true, variants: [V('100g', 'g', 100), V('250g', 'g', 250)] },
  { product_code: 'DS-MS-043', english_name: 'Dry Red Chillies (Kanja Milagai)', tamil_name: 'காய்ந்த மிளகாய்', brand: 'Store Selected', category: 'Masala and Spices', subcategory: 'Whole Spices', unit: 'g', is_weight_based: true, variants: [V('100g', 'g', 100), V('250g', 'g', 250), V('500g', 'g', 500)] },
  { product_code: 'DS-MS-044', english_name: 'Tamarind (Puli)', tamil_name: 'புளி', brand: 'Store Selected', category: 'Masala and Spices', subcategory: 'Spices', unit: 'g', is_weight_based: true, variants: [V('250g', 'g', 250), V('500g', 'g', 500), V('1kg', 'kg', 1)] },

  // 5. SNACKS AND BISCUITS
  { product_code: 'DS-SB-001', english_name: 'Parle-G Gold Biscuits', tamil_name: 'பார்லே-ஜி பிஸ்கட்', brand: 'Parle', category: 'Snacks and Biscuits', subcategory: 'Biscuits', unit: 'pack', is_quick_item: true, variants: [V('50g', 'g', 50), V('100g', 'g', 100), V('200g', 'g', 200), V('250g', 'g', 250), V('500g', 'g', 500)] },
  { product_code: 'DS-SB-002', english_name: 'Britannia Good Day Cashew', tamil_name: 'குட் டே முந்திரி பிஸ்கட்', brand: 'Britannia', category: 'Snacks and Biscuits', subcategory: 'Biscuits', unit: 'pack', is_quick_item: true, variants: [V('60g', 'g', 60), V('100g', 'g', 100), V('200g', 'g', 200)] },
  { product_code: 'DS-SB-003', english_name: 'Britannia Good Day Butter', tamil_name: 'குட் டே வெண்ணெய் பிஸ்கட்', brand: 'Britannia', category: 'Snacks and Biscuits', subcategory: 'Biscuits', unit: 'pack', variants: [V('60g', 'g', 60), V('100g', 'g', 100), V('200g', 'g', 200)] },
  { product_code: 'DS-SB-004', english_name: 'Britannia 50-50 Maska Chaska', tamil_name: 'பிரிட்டானியா 50-50', brand: 'Britannia', category: 'Snacks and Biscuits', subcategory: 'Biscuits', unit: 'pack', variants: [V('45g', 'g', 45), V('100g', 'g', 100), V('200g', 'g', 200)] },
  { product_code: 'DS-SB-005', english_name: 'Britannia Marie Gold', tamil_name: 'மேரி கோல்ட் பிஸ்கட்', brand: 'Britannia', category: 'Snacks and Biscuits', subcategory: 'Biscuits', unit: 'pack', is_quick_item: true, variants: [V('80g', 'g', 80), V('150g', 'g', 150), V('250g', 'g', 250)] },
  { product_code: 'DS-SB-006', english_name: 'Britannia Bourbon', tamil_name: 'போர்பன் பிஸ்கட்', brand: 'Britannia', category: 'Snacks and Biscuits', subcategory: 'Biscuits', unit: 'pack', variants: [V('60g', 'g', 60), V('120g', 'g', 120), V('150g', 'g', 150)] },
  { product_code: 'DS-SB-007', english_name: 'Sunfeast Dark Fantasy Choco Fills', tamil_name: 'டார்க் ஃபேண்டஸி', brand: 'Sunfeast', category: 'Snacks and Biscuits', subcategory: 'Biscuits', unit: 'pack', variants: [V('75g', 'g', 75), V('150g', 'g', 150), V('300g', 'g', 300)] },
  { product_code: 'DS-SB-008', english_name: "Sunfeast Mom's Magic Cashew", tamil_name: 'மாம்ஸ் மேஜிக் பிஸ்கட்', brand: 'Sunfeast', category: 'Snacks and Biscuits', subcategory: 'Biscuits', unit: 'pack', variants: [V('60g', 'g', 60), V('100g', 'g', 100), V('200g', 'g', 200)] },
  { product_code: 'DS-SB-009', english_name: "Lay's India's Magic Masala", tamil_name: 'லேஸ் மேஜிக் மசாலா சிப்ஸ்', brand: "Lay's", category: 'Snacks and Biscuits', subcategory: 'Chips', unit: 'pack', is_quick_item: true, variants: [V('₹5 Pack', 'pack', 5), V('₹10 Pack', 'pack', 10), V('₹20 Pack', 'pack', 20), V('₹50 Pack', 'pack', 50)] },
  { product_code: 'DS-SB-010', english_name: "Lay's Classic Salted", tamil_name: 'லேஸ் சால்டட் சிப்ஸ்', brand: "Lay's", category: 'Snacks and Biscuits', subcategory: 'Chips', unit: 'pack', variants: [V('₹10 Pack', 'pack', 10), V('₹20 Pack', 'pack', 20), V('₹50 Pack', 'pack', 50)] },
  { product_code: 'DS-SB-011', english_name: 'Kurkure Masala Munch', tamil_name: 'குர்குரே மசாலா மஞ்ச்', brand: 'Kurkure', category: 'Snacks and Biscuits', subcategory: 'Namkeen & Snacks', unit: 'pack', variants: [V('₹5 Pack', 'pack', 5), V('₹10 Pack', 'pack', 10), V('₹20 Pack', 'pack', 20)] },
  { product_code: 'DS-SB-012', english_name: 'Bingo Mad Angles Achaari Masti', tamil_name: 'பிங்கோ மேட் ஆங்கிள்ஸ்', brand: 'Bingo', category: 'Snacks and Biscuits', subcategory: 'Chips', unit: 'pack', variants: [V('₹5 Pack', 'pack', 5), V('₹10 Pack', 'pack', 10), V('₹20 Pack', 'pack', 20)] },
  { product_code: 'DS-SB-013', english_name: 'Madras Mixture', tamil_name: 'மிக்சர்', brand: 'Store Selected', category: 'Snacks and Biscuits', subcategory: 'Traditional Snacks', unit: 'g', is_weight_based: true, variants: [V('₹10 Pack', 'pack', 10), V('₹20 Pack', 'pack', 20), V('250g', 'g', 250), V('500g', 'g', 500)] },
  { product_code: 'DS-SB-014', english_name: 'Kai Murukku', tamil_name: 'கை முறுக்கு', brand: 'Store Selected', category: 'Snacks and Biscuits', subcategory: 'Traditional Snacks', unit: 'pack', variants: [V('₹10 Pack', 'pack', 10), V('₹20 Pack', 'pack', 20), V('200g', 'g', 200)] },
  { product_code: 'DS-SB-015', english_name: 'Thattu Vadai', tamil_name: 'தட்டு வடை', brand: 'Store Selected', category: 'Snacks and Biscuits', subcategory: 'Traditional Snacks', unit: 'pack', variants: [V('₹10 Pack', 'pack', 10), V('₹20 Pack', 'pack', 20), V('200g', 'g', 200)] },
  { product_code: 'DS-SB-016', english_name: 'Nendran Banana Chips', tamil_name: 'நேந்திரம் வாழைக்காய் சிப்ஸ்', brand: 'Store Selected', category: 'Snacks and Biscuits', subcategory: 'Chips', unit: 'g', variants: [V('₹20 Pack', 'pack', 20), V('100g', 'g', 100), V('250g', 'g', 250)] },
  { product_code: 'DS-SB-017', english_name: "Haldiram's Aloo Bhujia", tamil_name: 'ஆலூ புஜியா', brand: "Haldiram's", category: 'Snacks and Biscuits', subcategory: 'Namkeen & Snacks', unit: 'pack', variants: [V('₹10 Pack', 'pack', 10), V('200g', 'g', 200), V('400g', 'g', 400)] },
  { product_code: 'DS-SB-018', english_name: 'Britannia Milk Bikis', tamil_name: 'மில்க் பிக்கிஸ்', brand: 'Britannia', category: 'Snacks and Biscuits', subcategory: 'Biscuits', unit: 'pack', variants: [V('₹10 Pack', 'pack', 10), V('100g', 'g', 100), V('200g', 'g', 200)] },

  // 6. CHOCOLATES AND SWEETS
  { product_code: 'DS-CS-001', english_name: 'Cadbury Dairy Milk', tamil_name: 'டெய்ரி மில்க் சாக்லேட்', brand: 'Cadbury', category: 'Chocolates and Sweets', subcategory: 'Chocolates', unit: 'pcs', is_quick_item: true, variants: [V('₹5 Bar', 'pcs', 5), V('₹10 Bar', 'pcs', 10), V('₹20 Bar', 'pcs', 20), V('₹40 Bar', 'pcs', 40), V('Silk 60g', 'g', 60)] },
  { product_code: 'DS-CS-002', english_name: 'Nestlé KitKat', tamil_name: 'கிட்கேட் சாக்லேட்', brand: 'Nestlé', category: 'Chocolates and Sweets', subcategory: 'Chocolates', unit: 'pcs', is_quick_item: true, variants: [V('₹5 Bar', 'pcs', 5), V('₹10 Bar', 'pcs', 10), V('₹20 Bar', 'pcs', 20), V('₹40 Bar', 'pcs', 40)] },
  { product_code: 'DS-CS-003', english_name: 'Nestlé Munch', tamil_name: 'மஞ்ச் சாக்லேட்', brand: 'Nestlé', category: 'Chocolates and Sweets', subcategory: 'Chocolates', unit: 'pcs', variants: [V('₹5 Bar', 'pcs', 5), V('₹10 Bar', 'pcs', 10), V('₹20 Bar', 'pcs', 20)] },
  { product_code: 'DS-CS-004', english_name: 'Cadbury 5 Star', tamil_name: '5 ஸ்டார் சாக்லேட்', brand: 'Cadbury', category: 'Chocolates and Sweets', subcategory: 'Chocolates', unit: 'pcs', variants: [V('₹5 Bar', 'pcs', 5), V('₹10 Bar', 'pcs', 10), V('₹20 Bar', 'pcs', 20)] },
  { product_code: 'DS-CS-005', english_name: 'Cadbury Gems', tamil_name: 'ஜெம்ஸ் சாக்லேட்', brand: 'Cadbury', category: 'Chocolates and Sweets', subcategory: 'Chocolates', unit: 'pack', variants: [V('₹5 Pack', 'pack', 5), V('₹10 Pack', 'pack', 10), V('₹20 Pack', 'pack', 20)] },
  { product_code: 'DS-CS-006', english_name: 'Cadbury Perk', tamil_name: 'பெர்க் சாக்லேட்', brand: 'Cadbury', category: 'Chocolates and Sweets', subcategory: 'Chocolates', unit: 'pcs', variants: [V('₹5 Bar', 'pcs', 5), V('₹10 Bar', 'pcs', 10)] },
  { product_code: 'DS-CS-007', english_name: 'Parle Melody Chocolaty', tamil_name: 'மெலடி மிட்டாய்', brand: 'Parle', category: 'Chocolates and Sweets', subcategory: 'Candies', unit: 'pack', variants: [V('₹1 Piece', 'pcs', 1), V('Jar / Pouch', 'pack', 1)] },
  { product_code: 'DS-CS-008', english_name: 'Alpenliebe Gold Caramel Candy', tamil_name: 'ஆல்பென்லீப் மிட்டாய்', brand: 'Perfetti', category: 'Chocolates and Sweets', subcategory: 'Candies', unit: 'pack', variants: [V('₹1 Piece', 'pcs', 1), V('Pouch', 'pack', 1)] },
  { product_code: 'DS-CS-009', english_name: 'Chupa Chups Lollipop', tamil_name: 'லாலிபாப்', brand: 'Perfetti', category: 'Chocolates and Sweets', subcategory: 'Lollipops', unit: 'pcs', variants: [V('₹5 Single', 'pcs', 5), V('₹10 Single', 'pcs', 10)] },
  { product_code: 'DS-CS-010', english_name: "Haldiram's Soan Papdi", tamil_name: 'சோன் பாப்டி', brand: "Haldiram's", category: 'Chocolates and Sweets', subcategory: 'Traditional Sweets', unit: 'box', variants: [V('200g', 'g', 200), V('500g', 'g', 500)] },
  { product_code: 'DS-CS-011', english_name: 'Mysore Pak', tamil_name: 'மைசூர் பாக்', brand: 'Store Selected', category: 'Chocolates and Sweets', subcategory: 'Traditional Sweets', unit: 'box', variants: [V('250g', 'g', 250), V('500g', 'g', 500)] },

  // 7. BEVERAGES
  { product_code: 'DS-BV-001', english_name: '3 Roses Tea Powder', tamil_name: '3 ரோசஸ் டீ தூள்', brand: 'Brooke Bond', category: 'Beverages', subcategory: 'Tea', unit: 'g', is_quick_item: true, variants: [V('100g', 'g', 100), V('250g', 'g', 250), V('500g', 'g', 500)] },
  { product_code: 'DS-BV-002', english_name: 'Red Label Tea', tamil_name: 'ரெட் லேபிள் டீ தூள்', brand: 'Brooke Bond', category: 'Beverages', subcategory: 'Tea', unit: 'g', variants: [V('100g', 'g', 100), V('250g', 'g', 250), V('500g', 'g', 500)] },
  { product_code: 'DS-BV-003', english_name: 'Tata Tea Gold', tamil_name: 'டாடா டீ கோல்ட்', brand: 'Tata Tea', category: 'Beverages', subcategory: 'Tea', unit: 'g', variants: [V('100g', 'g', 100), V('250g', 'g', 250), V('500g', 'g', 500)] },
  { product_code: 'DS-BV-004', english_name: 'Bru Instant Coffee', tamil_name: 'ப்ரூ காபி தூள்', brand: 'Bru', category: 'Beverages', subcategory: 'Coffee', unit: 'g', is_quick_item: true, variants: [V('₹2 Sachet', 'pcs', 2), V('50g', 'g', 50), V('100g', 'g', 100), V('200g', 'g', 200)] },
  { product_code: 'DS-BV-005', english_name: 'Nescafé Classic Coffee', tamil_name: 'நெஸ்கேஃபே காபி', brand: 'Nestlé', category: 'Beverages', subcategory: 'Coffee', unit: 'g', variants: [V('₹2 Sachet', 'pcs', 2), V('50g', 'g', 50), V('100g', 'g', 100)] },
  { product_code: 'DS-BV-006', english_name: 'Horlicks Classic Malt', tamil_name: 'ஹார்லிக்ஸ்', brand: 'Horlicks', category: 'Beverages', subcategory: 'Health Drinks', unit: 'g', variants: [V('200g', 'g', 200), V('500g', 'g', 500), V('1kg', 'kg', 1)] },
  { product_code: 'DS-BV-007', english_name: 'Boost Health Drink', tamil_name: 'பூஸ்ட்', brand: 'Boost', category: 'Beverages', subcategory: 'Health Drinks', unit: 'g', variants: [V('200g', 'g', 200), V('500g', 'g', 500), V('1kg', 'kg', 1)] },
  { product_code: 'DS-BV-008', english_name: 'Maaza Mango Drink', tamil_name: 'மாஸா மாம்பழ ஜூஸ்', brand: 'Maaza', category: 'Beverages', subcategory: 'Fruit Drinks', unit: 'ml', variants: [V('150ml Tetra', 'ml', 150), V('600ml', 'ml', 600), V('1.2 litre', 'l', 1.2)] },
  { product_code: 'DS-BV-009', english_name: 'Frooti Mango Drink', tamil_name: 'ஃப்ரூட்டி ஜூஸ்', brand: 'Frooti', category: 'Beverages', subcategory: 'Fruit Drinks', unit: 'ml', variants: [V('125ml Tetra', 'ml', 125), V('600ml', 'ml', 600), V('1.2 litre', 'l', 1.2)] },
  { product_code: 'DS-BV-010', english_name: 'Sprite Soft Drink', tamil_name: 'ஸ்ப்ரைட்', brand: 'Coca-Cola', category: 'Beverages', subcategory: 'Soft Drinks', unit: 'ml', variants: [V('250ml', 'ml', 250), V('750ml', 'ml', 750), V('1.25 litre', 'l', 1.25), V('2.25 litre', 'l', 2.25)] },
  { product_code: 'DS-BV-011', english_name: 'Coca-Cola Soft Drink', tamil_name: 'கோகோ கோலா', brand: 'Coca-Cola', category: 'Beverages', subcategory: 'Soft Drinks', unit: 'ml', variants: [V('250ml', 'ml', 250), V('750ml', 'ml', 750), V('1.25 litre', 'l', 1.25)] },
  { product_code: 'DS-BV-012', english_name: 'Bisleri Packaged Drinking Water', tamil_name: 'பிஸ்லெரி குடிநீர் பாட்டில்', brand: 'Bisleri', category: 'Beverages', subcategory: 'Water Bottles', unit: 'l', variants: [V('500ml', 'ml', 500), V('1 litre', 'l', 1), V('2 litres', 'l', 2)] },

  // 8. DAIRY PRODUCTS
  { product_code: 'DS-DY-001', english_name: 'Aavin Toned Milk', tamil_name: 'ஆவின் பால் (நீலம்)', brand: 'Aavin', category: 'Dairy Products', subcategory: 'Milk', unit: 'ml', is_quick_item: true, variants: [V('500ml', 'ml', 500), V('1 litre', 'l', 1)] },
  { product_code: 'DS-DY-002', english_name: 'Aavin Full Cream Milk', tamil_name: 'ஆவின் ஆரஞ்சு பால்', brand: 'Aavin', category: 'Dairy Products', subcategory: 'Milk', unit: 'ml', variants: [V('500ml', 'ml', 500), V('1 litre', 'l', 1)] },
  { product_code: 'DS-DY-003', english_name: 'Aavin Standardised Milk', tamil_name: 'ஆவின் பச்சை பால்', brand: 'Aavin', category: 'Dairy Products', subcategory: 'Milk', unit: 'ml', variants: [V('500ml', 'ml', 500), V('1 litre', 'l', 1)] },
  { product_code: 'DS-DY-004', english_name: 'Hatsun Fresh Milk', tamil_name: 'ஹட்சன் பால்', brand: 'Hatsun', category: 'Dairy Products', subcategory: 'Milk', unit: 'ml', variants: [V('500ml', 'ml', 500), V('1 litre', 'l', 1)] },
  { product_code: 'DS-DY-005', english_name: 'Aavin Curd (Thayir)', tamil_name: 'ஆவின் தயிர்', brand: 'Aavin', category: 'Dairy Products', subcategory: 'Curd', unit: 'g', is_quick_item: true, variants: [V('200g', 'g', 200), V('450g', 'g', 450), V('1kg', 'kg', 1)] },
  { product_code: 'DS-DY-006', english_name: 'Hatsun Curd', tamil_name: 'ஹட்சன் தயிர்', brand: 'Hatsun', category: 'Dairy Products', subcategory: 'Curd', unit: 'g', is_quick_item: true, variants: [V('150g', 'g', 150), V('400g', 'g', 400), V('1kg', 'kg', 1)] },
  { product_code: 'DS-DY-007', english_name: 'Amul Butter', tamil_name: 'அமுல் வெண்ணெய்', brand: 'Amul', category: 'Dairy Products', subcategory: 'Butter', unit: 'g', variants: [V('100g', 'g', 100), V('200g', 'g', 200), V('500g', 'g', 500)] },
  { product_code: 'DS-DY-008', english_name: 'Udhayam / Aavin Pure Ghee', tamil_name: 'சுத்தமான நெய்', brand: 'Aavin', category: 'Dairy Products', subcategory: 'Ghee', unit: 'ml', variants: [V('100ml', 'ml', 100), V('200ml', 'ml', 200), V('500ml', 'ml', 500), V('1 litre', 'l', 1)] },
  { product_code: 'DS-DY-009', english_name: 'GRB Pure Cow Ghee', tamil_name: 'ஜிஆர்பி நெய்', brand: 'GRB', category: 'Dairy Products', subcategory: 'Ghee', unit: 'ml', variants: [V('100ml', 'ml', 100), V('200ml', 'ml', 200), V('500ml', 'ml', 500)] },
  { product_code: 'DS-DY-010', english_name: 'Milky Mist Fresh Paneer', tamil_name: 'மில்க்கி மிஸ்ட் பனீர்', brand: 'Milky Mist', category: 'Dairy Products', subcategory: 'Paneer', unit: 'g', variants: [V('200g', 'g', 200), V('500g', 'g', 500)] },
  { product_code: 'DS-DY-011', english_name: 'Amul Cheese Slices', tamil_name: 'அமுல் சீஸ்', brand: 'Amul', category: 'Dairy Products', subcategory: 'Cheese', unit: 'pack', variants: [V('5 Slices', 'pack', 5), V('10 Slices', 'pack', 10)] },

  // 9. HOUSEHOLD CLEANING
  { product_code: 'DS-HC-001', english_name: 'Lizol Disinfectant Floor Cleaner', tamil_name: 'லைசால் தரை சுத்தம்', brand: 'Lizol', category: 'Household Cleaning', subcategory: 'Floor Cleaners', unit: 'ml', variants: [V('500ml', 'ml', 500), V('975ml', 'ml', 975), V('2 litres', 'l', 2)] },
  { product_code: 'DS-HC-002', english_name: 'Harpic Power Plus Toilet Cleaner', tamil_name: 'ஹார்பிக் டாய்லெட் கிளீனர்', brand: 'Harpic', category: 'Household Cleaning', subcategory: 'Toilet Cleaners', unit: 'ml', variants: [V('200ml', 'ml', 200), V('500ml', 'ml', 500), V('1 litre', 'l', 1)] },
  { product_code: 'DS-HC-003', english_name: 'Vim Dishwash Liquid Gel', tamil_name: 'விம் டிஷ்வாஷ் ஜெல்', brand: 'Vim', category: 'Household Cleaning', subcategory: 'Dishwashing', unit: 'ml', variants: [V('250ml', 'ml', 250), V('500ml', 'ml', 500), V('750ml', 'ml', 750)] },
  { product_code: 'DS-HC-004', english_name: 'Vim Dishwash Bar', tamil_name: 'விம் சோப் பார்', brand: 'Vim', category: 'Household Cleaning', subcategory: 'Dishwashing', unit: 'pcs', variants: [V('₹10 Bar', 'pcs', 10), V('200g', 'g', 200), V('Pack of 3', 'pack', 3)] },
  { product_code: 'DS-HC-005', english_name: 'Pril Dishwash Liquid', tamil_name: 'ப்ரில் டிஷ்வாஷ் லிக்விட்', brand: 'Pril', category: 'Household Cleaning', subcategory: 'Dishwashing', unit: 'ml', variants: [V('225ml', 'ml', 225), V('425ml', 'ml', 425), V('750ml', 'ml', 750)] },
  { product_code: 'DS-HC-006', english_name: 'Domex Disinfectant Floor Cleaner', tamil_name: 'டோமெக்ஸ்', brand: 'Domex', category: 'Household Cleaning', subcategory: 'Floor Cleaners', unit: 'ml', variants: [V('500ml', 'ml', 500), V('1 litre', 'l', 1)] },
  { product_code: 'DS-HC-007', english_name: 'Colin Glass & Surface Cleaner', tamil_name: 'கோலின் கிளாஸ் கிளீனர்', brand: 'Colin', category: 'Household Cleaning', subcategory: 'Surface Cleaners', unit: 'ml', variants: [V('250ml', 'ml', 250), V('500ml', 'ml', 500)] },
  { product_code: 'DS-HC-008', english_name: 'White Phenyl', tamil_name: 'பினாயில்', brand: 'Store Selected', category: 'Household Cleaning', subcategory: 'Phenyl', unit: 'l', variants: [V('500ml', 'ml', 500), V('1 litre', 'l', 1), V('5 litres', 'l', 5)] },
  { product_code: 'DS-HC-009', english_name: 'Scotch-Brite Scrub Pad', tamil_name: 'ஸ்காட்ச்-ப்ரைட் ஸ்க்ரப்பர்', brand: 'Scotch-Brite', category: 'Household Cleaning', subcategory: 'Tools', unit: 'pcs', variants: [V('Single', 'pcs', 1), V('Pack of 3', 'pack', 3)] },

  // 10. PERSONAL CARE
  { product_code: 'DS-PC-001', english_name: 'Clinic Plus Strong & Long Shampoo', tamil_name: 'கிளினிக் பிளஸ் ஷாம்பூ', brand: 'Clinic Plus', category: 'Personal Care', subcategory: 'Shampoo', unit: 'ml', variants: [V('Sachet', 'pcs', 1), V('175ml', 'ml', 175), V('340ml', 'ml', 340), V('650ml', 'ml', 650)] },
  { product_code: 'DS-PC-002', english_name: 'Head & Shoulders Shampoo', tamil_name: 'ஹெட் & ஷோல்டர்ஸ் ஷாம்பூ', brand: 'Head & Shoulders', category: 'Personal Care', subcategory: 'Shampoo', unit: 'ml', variants: [V('Sachet', 'pcs', 1), V('180ml', 'ml', 180), V('340ml', 'ml', 340)] },
  { product_code: 'DS-PC-003', english_name: 'Parachute Coconut Hair Oil', tamil_name: 'பாராசூட் தேங்காய் எண்ணெய்', brand: 'Parachute', category: 'Personal Care', subcategory: 'Hair Oil', unit: 'ml', variants: [V('100ml', 'ml', 100), V('200ml', 'ml', 200), V('500ml', 'ml', 500)] },
  { product_code: 'DS-PC-004', english_name: 'Colgate Strong Teeth Toothpaste', tamil_name: 'கோல்கேட் பற்பசை', brand: 'Colgate', category: 'Personal Care', subcategory: 'Oral Care', unit: 'g', is_quick_item: true, variants: [V('₹10 Pack', 'pack', 10), V('100g', 'g', 100), V('200g', 'g', 200), V('300g', 'g', 300)] },
  { product_code: 'DS-PC-005', english_name: 'Pepsodent Toothpaste', tamil_name: 'பெப்சோடென்ட் பற்பசை', brand: 'Pepsodent', category: 'Personal Care', subcategory: 'Oral Care', unit: 'g', variants: [V('80g', 'g', 80), V('150g', 'g', 150), V('300g', 'g', 300)] },
  { product_code: 'DS-PC-006', english_name: 'Colgate ZigZag Toothbrush', tamil_name: 'கோல்கேட் பிரஷ்', brand: 'Colgate', category: 'Personal Care', subcategory: 'Oral Care', unit: 'pcs', variants: [V('Soft Single', 'pcs', 1), V('Medium Single', 'pcs', 1), V('Pack of 3', 'pack', 3)] },
  { product_code: 'DS-PC-007', english_name: 'Himalaya Neem Face Wash', tamil_name: 'ஹிமாலயா ஃபேஸ் வாஷ்', brand: 'Himalaya', category: 'Personal Care', subcategory: 'Skin Care', unit: 'ml', variants: [V('50ml', 'ml', 50), V('100ml', 'ml', 100), V('150ml', 'ml', 150)] },
  { product_code: 'DS-PC-008', english_name: 'Vaseline Deep Restore Body Lotion', tamil_name: 'வாசலின் பாடி லோஷன்', brand: 'Vaseline', category: 'Personal Care', subcategory: 'Skin Care', unit: 'ml', variants: [V('100ml', 'ml', 100), V('200ml', 'ml', 200), V('400ml', 'ml', 400)] },
  { product_code: 'DS-PC-009', english_name: 'Ponds Dreamflower Talcum Powder', tamil_name: 'பாண்ட்ஸ் பவுடர்', brand: "Pond's", category: 'Personal Care', subcategory: 'Skin Care', unit: 'g', variants: [V('50g', 'g', 50), V('100g', 'g', 100), V('200g', 'g', 200)] },

  // 11. SOAPS AND DETERGENTS
  { product_code: 'DS-SD-001', english_name: 'Lifebuoy Total Bath Soap', tamil_name: 'லைஃப்பாய் சோப்', brand: 'Lifebuoy', category: 'Soaps and Detergents', subcategory: 'Bath Soaps', unit: 'pcs', is_quick_item: true, variants: [V('₹10 Bar', 'pcs', 10), V('125g Single', 'g', 125), V('Pack of 4', 'pack', 4)] },
  { product_code: 'DS-SD-002', english_name: 'Lux Soft Glow Bath Soap', tamil_name: 'லக்ஸ் சோப்', brand: 'Lux', category: 'Soaps and Detergents', subcategory: 'Bath Soaps', unit: 'pcs', variants: [V('₹10 Bar', 'pcs', 10), V('100g Single', 'g', 100), V('Pack of 4', 'pack', 4)] },
  { product_code: 'DS-SD-003', english_name: 'Dove Cream Beauty Bathing Bar', tamil_name: 'டவ் சோப்', brand: 'Dove', category: 'Soaps and Detergents', subcategory: 'Bath Soaps', unit: 'pcs', variants: [V('50g', 'g', 50), V('100g Single', 'g', 100), V('Pack of 3', 'pack', 3)] },
  { product_code: 'DS-SD-004', english_name: 'Hamam Neem & Tulsi Soap', tamil_name: 'ஹமாம் சோப்', brand: 'Hamam', category: 'Soaps and Detergents', subcategory: 'Bath Soaps', unit: 'pcs', variants: [V('100g Single', 'g', 100), V('150g Single', 'g', 150), V('Pack of 4', 'pack', 4)] },
  { product_code: 'DS-SD-005', english_name: 'Rin Detergent Bar', tamil_name: 'ரின் சலவை சோப்', brand: 'Rin', category: 'Soaps and Detergents', subcategory: 'Washing Soaps', unit: 'pcs', variants: [V('₹10 Bar', 'pcs', 10), V('250g Single', 'g', 250), V('Pack of 4', 'pack', 4)] },
  { product_code: 'DS-SD-006', english_name: 'Surf Excel Easy Wash Detergent Powder', tamil_name: 'சர்ஃப் எக்ஸெல் தூள்', brand: 'Surf Excel', category: 'Soaps and Detergents', subcategory: 'Detergent Powder', unit: 'kg', is_quick_item: true, variants: [V('₹10 Pack', 'pack', 10), V('500g', 'g', 500), V('1kg', 'kg', 1), V('2kg', 'kg', 2)] },
  { product_code: 'DS-SD-007', english_name: 'Ariel Complete Detergent Powder', tamil_name: 'ஏரியல் சலவை தூள்', brand: 'Ariel', category: 'Soaps and Detergents', subcategory: 'Detergent Powder', unit: 'kg', variants: [V('500g', 'g', 500), V('1kg', 'kg', 1), V('2kg', 'kg', 2)] },
  { product_code: 'DS-SD-008', english_name: 'Tide Plus Detergent Powder', tamil_name: 'டைட் சலவை தூள்', brand: 'Tide', category: 'Soaps and Detergents', subcategory: 'Detergent Powder', unit: 'kg', variants: [V('₹10 Pack', 'pack', 10), V('500g', 'g', 500), V('1kg', 'kg', 1)] },
  { product_code: 'DS-SD-009', english_name: 'Surf Excel Matic Liquid', tamil_name: 'சர்ஃப் எக்ஸெல் லிக்விட்', brand: 'Surf Excel', category: 'Soaps and Detergents', subcategory: 'Detergent Liquid', unit: 'l', variants: [V('500ml', 'ml', 500), V('1 litre', 'l', 1), V('2 litres', 'l', 2)] },
  { product_code: 'DS-SD-010', english_name: 'Comfort After Wash Fabric Conditioner', tamil_name: 'கம்ஃபர்ட் துணி நறுமணம்', brand: 'Comfort', category: 'Soaps and Detergents', subcategory: 'Fabric Care', unit: 'ml', variants: [V('Sachet', 'pcs', 1), V('220ml', 'ml', 220), V('860ml', 'ml', 860)] },

  // 12. VEGETABLES (Clean individual studio photos on verified items)
  { product_code: 'DS-VG-001', english_name: 'Tomato (Thakkali)', tamil_name: 'தக்காளி', brand: 'Fresh Farm', category: 'Vegetables', subcategory: 'Daily Vegetables', unit: 'kg', is_weight_based: true, is_quick_item: true, image_url: '/src/assets/images/fresh_red_tomato_1797928614394.jpg', image_verified: true, variants: VEG_STD },
  { product_code: 'DS-VG-002', english_name: 'Big Onion (Periya Vengayam)', tamil_name: 'பெரிய வெங்காயம்', brand: 'Fresh Farm', category: 'Vegetables', subcategory: 'Daily Vegetables', unit: 'kg', is_weight_based: true, is_quick_item: true, image_url: '/src/assets/images/fresh_red_onion_1797928613513.jpg', image_verified: true, variants: VEG_STD },
  { product_code: 'DS-VG-003', english_name: 'Potato (Urulaikizhangu)', tamil_name: 'உருளைக்கிழங்கு', brand: 'Fresh Farm', category: 'Vegetables', subcategory: 'Root Vegetables', unit: 'kg', is_weight_based: true, is_quick_item: true, image_url: '/src/assets/images/fresh_brown_potato_1797928613886.jpg', image_verified: true, variants: VEG_STD },
  { product_code: 'DS-VG-004', english_name: 'Brinjal (Kathirikai)', tamil_name: 'கத்திரிக்காய்', brand: 'Fresh Farm', category: 'Vegetables', subcategory: 'Daily Vegetables', unit: 'kg', is_weight_based: true, image_url: '/src/assets/images/fresh_purple_brinjal_1797928632557.jpg', image_verified: true, variants: VEG_STD },
  { product_code: 'DS-VG-005', english_name: 'Carrot', tamil_name: 'கேரட்', brand: 'Fresh Farm', category: 'Vegetables', subcategory: 'Root Vegetables', unit: 'kg', is_weight_based: true, image_url: '/src/assets/images/fresh_orange_carrot_1797928630399.jpg', image_verified: true, variants: VEG_STD },
  { product_code: 'DS-VG-006', english_name: 'Green Chilli (Pachai Milagai)', tamil_name: 'பச்சை மிளகாய்', brand: 'Fresh Farm', category: 'Vegetables', subcategory: 'Daily Vegetables', unit: 'g', is_weight_based: true, image_url: '/src/assets/images/fresh_green_chilli_1797928632604.jpg', image_verified: true, variants: [V('100g', 'g', 100), V('250g', 'g', 250), V('500g', 'g', 500)] },
  { product_code: 'DS-VG-007', english_name: 'Cauliflower', tamil_name: 'காலிஃபிளவர்', brand: 'Fresh Farm', category: 'Vegetables', subcategory: 'Gourds & Brassicas', unit: 'pcs', image_url: '/src/assets/images/fresh_cauliflower_1797928653455.jpg', image_verified: true, variants: [V('1 Piece', 'pcs', 1)] },
  { product_code: 'DS-VG-008', english_name: 'Cabbage (Muttaikose)', tamil_name: 'முட்டைக்கோஸ்', brand: 'Fresh Farm', category: 'Vegetables', subcategory: 'Gourds & Brassicas', unit: 'pcs', image_url: '/src/assets/images/fresh_cabbage_1797928656054.jpg', image_verified: true, variants: [V('500g', 'g', 500), V('1 Piece', 'pcs', 1)] },
  { product_code: 'DS-VG-009', english_name: 'Small Onion / Shallots (Chinna Vengayam)', tamil_name: 'சின்ன வெங்காயம்', brand: 'Fresh Farm', category: 'Vegetables', subcategory: 'Daily Vegetables', unit: 'kg', is_weight_based: true, variants: VEG_STD },
  { product_code: 'DS-VG-010', english_name: 'Beans (French Beans)', tamil_name: 'பீன்ஸ்', brand: 'Fresh Farm', category: 'Vegetables', subcategory: 'Daily Vegetables', unit: 'kg', is_weight_based: true, variants: VEG_STD },
  { product_code: 'DS-VG-011', english_name: 'Drumstick (Murungakkai)', tamil_name: 'முருங்கைக்காய்', brand: 'Fresh Farm', category: 'Vegetables', subcategory: 'Daily Vegetables', unit: 'pcs', variants: [V('250g', 'g', 250), V('500g', 'g', 500)] },
  { product_code: 'DS-VG-012', english_name: "Ladies' Finger (Vendakkai)", tamil_name: 'வெண்டைக்காய்', brand: 'Fresh Farm', category: 'Vegetables', subcategory: 'Daily Vegetables', unit: 'kg', is_weight_based: true, variants: VEG_STD },
  { product_code: 'DS-VG-013', english_name: 'Beetroot', tamil_name: 'பீட்ரூட்', brand: 'Fresh Farm', category: 'Vegetables', subcategory: 'Root Vegetables', unit: 'kg', is_weight_based: true, variants: VEG_STD },
  { product_code: 'DS-VG-014', english_name: 'Garlic (Poondu)', tamil_name: 'பூண்டு', brand: 'Fresh Farm', category: 'Vegetables', subcategory: 'Daily Vegetables', unit: 'g', is_weight_based: true, variants: [V('250g', 'g', 250), V('500g', 'g', 500), V('1kg', 'kg', 1)] },
  { product_code: 'DS-VG-015', english_name: 'Ginger (Inji)', tamil_name: 'இஞ்சி', brand: 'Fresh Farm', category: 'Vegetables', subcategory: 'Root Vegetables', unit: 'g', is_weight_based: true, variants: [V('100g', 'g', 100), V('250g', 'g', 250), V('500g', 'g', 500)] },
  { product_code: 'DS-VG-016', english_name: 'Coriander Leaves (Kothamalli)', tamil_name: 'கொத்தமல்லி', brand: 'Fresh Farm', category: 'Vegetables', subcategory: 'Leafy Greens', unit: 'bundle', variants: [V('1 Bunch', 'bundle', 1)] },
  { product_code: 'DS-VG-017', english_name: 'Curry Leaves (Karuveppilai)', tamil_name: 'கறிவேப்பிலை', brand: 'Fresh Farm', category: 'Vegetables', subcategory: 'Leafy Greens', unit: 'bundle', variants: [V('1 Bunch', 'bundle', 1)] },

  // 13. FRUITS (SPECIAL EMPHASIS: BANANA VARIETIES + COMMON FRUITS)
  { product_code: 'DS-FR-001', english_name: 'Poovan Banana', tamil_name: 'பூவன் வாழைப்பழம்', brand: 'Fresh Farm', category: 'Fruits', subcategory: 'Bananas', unit: 'dozen', is_quick_item: true, image_url: '/src/assets/images/fresh_poovan_banana_1797928612536.jpg', image_verified: true, variants: BANANA_STD },
  { product_code: 'DS-FR-002', english_name: 'Nendran Banana', tamil_name: 'நேந்திரம் வாழைப்பழம்', brand: 'Fresh Farm', category: 'Fruits', subcategory: 'Bananas', unit: 'kg', is_quick_item: true, image_url: '/src/assets/images/fresh_nendran_banana_1797928654271.jpg', image_verified: true, variants: BANANA_STD },
  { product_code: 'DS-FR-003', english_name: 'Robusta Banana', tamil_name: 'ரோபஸ்டா வாழைப்பழம்', brand: 'Fresh Farm', category: 'Fruits', subcategory: 'Bananas', unit: 'dozen', is_quick_item: true, image_url: '/src/assets/images/fresh_robusta_banana_1797928653232.jpg', image_verified: true, variants: BANANA_STD },
  { product_code: 'DS-FR-004', english_name: 'Red Banana (Sevvazhai)', tamil_name: 'செவ்வாழை', brand: 'Fresh Farm', category: 'Fruits', subcategory: 'Bananas', unit: 'dozen', image_url: '/src/assets/images/fresh_red_banana_1797928630508.jpg', image_verified: true, variants: BANANA_STD },
  { product_code: 'DS-FR-005', english_name: 'Rasthali Banana', tamil_name: 'ரஸ்தாளி வாழைப்பழம்', brand: 'Fresh Farm', category: 'Fruits', subcategory: 'Bananas', unit: 'dozen', variants: BANANA_STD },
  { product_code: 'DS-FR-006', english_name: 'Karpooravalli Banana', tamil_name: 'கற்பூரவள்ளி வாழைப்பழம்', brand: 'Fresh Farm', category: 'Fruits', subcategory: 'Bananas', unit: 'dozen', variants: BANANA_STD },
  { product_code: 'DS-FR-007', english_name: 'Yelakki Banana (Elakki)', tamil_name: 'ஏலக்கி வாழைப்பழம்', brand: 'Fresh Farm', category: 'Fruits', subcategory: 'Bananas', unit: 'kg', variants: FRUIT_STD },
  { product_code: 'DS-FR-008', english_name: 'Fresh Apple', tamil_name: 'ஆப்பிள்', brand: 'Fresh Farm', category: 'Fruits', subcategory: 'Seasonal Fruits', unit: 'kg', is_weight_based: true, variants: FRUIT_STD },
  { product_code: 'DS-FR-009', english_name: 'Sweet Orange', tamil_name: 'ஆரஞ்சு', brand: 'Fresh Farm', category: 'Fruits', subcategory: 'Citrus Fruits', unit: 'kg', is_weight_based: true, variants: FRUIT_STD },
  { product_code: 'DS-FR-010', english_name: 'Pomegranate (Maathulai)', tamil_name: 'மாதுளை', brand: 'Fresh Farm', category: 'Fruits', subcategory: 'Seasonal Fruits', unit: 'kg', is_weight_based: true, variants: FRUIT_STD },
  { product_code: 'DS-FR-011', english_name: 'Guava (Koyya)', tamil_name: 'கொய்யாப்பழம்', brand: 'Fresh Farm', category: 'Fruits', subcategory: 'Seasonal Fruits', unit: 'kg', is_weight_based: true, variants: FRUIT_STD },
  { product_code: 'DS-FR-012', english_name: 'Papaya (Pappali)', tamil_name: 'பப்பாளி', brand: 'Fresh Farm', category: 'Fruits', subcategory: 'Seasonal Fruits', unit: 'pcs', variants: [V('1 Piece', 'pcs', 1)] },

  // 14. STATIONERY
  { product_code: 'DS-ST-001', english_name: 'Cello Butterflow Ball Pen', tamil_name: 'பால் பேனா', brand: 'Cello', category: 'Stationery', subcategory: 'Pens', unit: 'pcs', is_quick_item: true, variants: [V('Blue Single', 'pcs', 1), V('Black Single', 'pcs', 1), V('Pack of 5', 'pack', 5)] },
  { product_code: 'DS-ST-002', english_name: 'Reynolds Trimax Gel Pen', tamil_name: 'ஜெல் பேனா', brand: 'Reynolds', category: 'Stationery', subcategory: 'Pens', unit: 'pcs', variants: [V('Blue', 'pcs', 1), V('Black', 'pcs', 1)] },
  { product_code: 'DS-ST-003', english_name: 'Apsara Platinum Pencils', tamil_name: 'பென்சில்', brand: 'Apsara', category: 'Stationery', subcategory: 'Pencils', unit: 'pack', variants: [V('Single', 'pcs', 1), V('Box of 10', 'box', 10)] },
  { product_code: 'DS-ST-004', english_name: 'Classmate Long Notebook', tamil_name: 'கிளாஸ்மேட் நோட்டுப் புத்தகம்', brand: 'Classmate', category: 'Stationery', subcategory: 'Notebooks', unit: 'pcs', variants: [V('120 Pages Ruled', 'pcs', 120), V('172 Pages Ruled', 'pcs', 172), V('172 Pages Unruled', 'pcs', 172)] },
  { product_code: 'DS-ST-005', english_name: 'Apsara Non-Dust Eraser', tamil_name: 'ரப்பர்', brand: 'Apsara', category: 'Stationery', subcategory: 'Erasers & Sharpeners', unit: 'pcs', variants: [V('Single', 'pcs', 1), V('Pack of 5', 'pack', 5)] },
  { product_code: 'DS-ST-006', english_name: 'Nataraj Sharpener', tamil_name: 'ஷார்பனர்', brand: 'Nataraj', category: 'Stationery', subcategory: 'Erasers & Sharpeners', unit: 'pcs', variants: [V('Single', 'pcs', 1)] },
  { product_code: 'DS-ST-007', english_name: 'Camlin Plastic Ruler Scale', tamil_name: 'ஸ்கேல்', brand: 'Camlin', category: 'Stationery', subcategory: 'Geometry & Scales', unit: 'pcs', variants: [V('15cm (Small)', 'pcs', 15), V('30cm (Long)', 'pcs', 30)] },
  { product_code: 'DS-ST-008', english_name: 'A4 Button Folder File', tamil_name: 'ஃபைல்', brand: 'Solo', category: 'Stationery', subcategory: 'Files & Folders', unit: 'pcs', variants: [V('Single', 'pcs', 1)] },
  { product_code: 'DS-ST-009', english_name: 'JK Copier A4 Paper', tamil_name: 'A4 பேப்பர்', brand: 'JK Copier', category: 'Stationery', subcategory: 'Paper', unit: 'pack', variants: [V('100 Sheets', 'pack', 100), V('500 Sheets Ream', 'pack', 500)] },

  // 15. WATER CANS
  { product_code: 'DS-WC-001', english_name: '20L Drinking Water Can (Refill)', tamil_name: '20 லிட்டர் குடிநீர் கேன்', brand: 'Dhanam Waters', category: 'Water Cans', subcategory: '20L Cans', unit: 'can', is_quick_item: true, image_url: '/src/assets/images/dhanam_water_can_1796789849920.jpg', image_verified: true, description: 'Refillable 20-litre purified drinking water can.', variants: [V('20L Refill Can', 'can', 20), V('20L New Can + Deposit', 'can', 20)] },
  { product_code: 'DS-WC-002', english_name: 'Bisleri 20L Water Jar', tamil_name: 'பிஸ்லெரி 20 லிட்டர் கேன்', brand: 'Bisleri', category: 'Water Cans', subcategory: '20L Cans', unit: 'can', variants: [V('20L Jar Refill', 'can', 20)] },
  { product_code: 'DS-WC-003', english_name: '20L Water Can Manual Pump Dispenser', tamil_name: 'வாட்டர் கேன் பம்ப்', brand: 'Store Selected', category: 'Water Cans', subcategory: 'Accessories', unit: 'pcs', variants: [V('Manual Pump', 'pcs', 1)] },

  // 16. OTHER GROCERY PRODUCTS
  { product_code: 'DS-OG-001', english_name: 'Tata Salt Iodized', tamil_name: 'டாடா உப்பு', brand: 'Tata', category: 'Other Grocery Products', subcategory: 'Salt & Sugar', unit: 'kg', is_quick_item: true, variants: [V('500g', 'g', 500), V('1kg', 'kg', 1)] },
  { product_code: 'DS-OG-002', english_name: 'Crystal Salt (Kallu Uppu)', tamil_name: 'கல் உப்பு', brand: 'Store Selected', category: 'Other Grocery Products', subcategory: 'Salt & Sugar', unit: 'kg', variants: [V('1kg', 'kg', 1)] },
  { product_code: 'DS-OG-003', english_name: 'White Sugar (Cheeni)', tamil_name: 'சர்க்கரை', brand: 'Store Selected', category: 'Other Grocery Products', subcategory: 'Salt & Sugar', unit: 'kg', is_weight_based: true, is_quick_item: true, variants: [V('500g', 'g', 500), V('1kg', 'kg', 1), V('5kg', 'kg', 5)] },
  { product_code: 'DS-OG-004', english_name: 'Jaggery Powder (Naatu Sakkarai)', tamil_name: 'நாட்டுச் சர்க்கரை', brand: 'Store Selected', category: 'Other Grocery Products', subcategory: 'Salt & Sugar', unit: 'g', variants: [V('500g', 'g', 500), V('1kg', 'kg', 1)] },
  { product_code: 'DS-OG-005', english_name: 'Maggi 2-Minute Noodles', tamil_name: 'மேகி நூடுல்ஸ்', brand: 'Nestlé', category: 'Other Grocery Products', subcategory: 'Noodles & Pasta', unit: 'pack', is_quick_item: true, variants: [V('Single (70g)', 'g', 70), V('Pack of 4', 'pack', 4), V('Pack of 12', 'pack', 12)] },
  { product_code: 'DS-OG-006', english_name: 'Anil Roasted Vermicelli (Semiya)', tamil_name: 'சேமியா', brand: 'Anil', category: 'Other Grocery Products', subcategory: 'Noodles & Pasta', unit: 'g', variants: [V('180g', 'g', 180), V('500g', 'g', 500)] },
  { product_code: 'DS-OG-007', english_name: 'Kissan Fresh Tomato Ketchup', tamil_name: 'கிசான் தக்காளி சாஸ்', brand: 'Kissan', category: 'Other Grocery Products', subcategory: 'Sauces & Pickles', unit: 'g', variants: [V('200g Pouch', 'g', 200), V('500g Bottle', 'g', 500), V('950g Bottle', 'g', 950)] },
  { product_code: 'DS-OG-008', english_name: 'iD Fresh Idly & Dosa Batter', tamil_name: 'இட்லி தோசை மாவு', brand: 'iD Fresh', category: 'Other Grocery Products', subcategory: 'Batter & Chappati', unit: 'pack', variants: [V('1kg', 'kg', 1)] },
  { product_code: 'DS-OG-009', english_name: 'iD Fresh Malabar Parotta', tamil_name: 'மலபார் பரோட்டா', brand: 'iD Fresh', category: 'Other Grocery Products', subcategory: 'Batter & Chappati', unit: 'pack', variants: [V('Pack of 5', 'pack', 5)] },
  { product_code: 'DS-OG-010', english_name: 'Whole Wheat Chappati (Readymade)', tamil_name: 'ரெடிமேட் சப்பாத்தி', brand: 'Store Selected', category: 'Other Grocery Products', subcategory: 'Batter & Chappati', unit: 'pack', variants: [V('Pack of 10', 'pack', 10)] },
  { product_code: 'DS-OG-011', english_name: 'Appalam (Lijjat / Popular)', tamil_name: 'அப்பளம்', brand: 'Popular', category: 'Other Grocery Products', subcategory: 'Papad & Pickles', unit: 'pack', variants: [V('100g', 'g', 100), V('200g', 'g', 200)] },
  { product_code: 'DS-OG-012', english_name: 'Mango Pickle', tamil_name: 'மாங்காய் ஊறுகாய்', brand: 'Aachi', category: 'Other Grocery Products', subcategory: 'Papad & Pickles', unit: 'g', variants: [V('100g Pouch', 'g', 100), V('300g Bottle', 'g', 300)] },
  { product_code: 'DS-OG-013', english_name: 'Cycle Pure Agarbathi (Incense Sticks)', tamil_name: 'சைக்கிள் ஊதுபத்தி', brand: 'Cycle Pure', category: 'Other Grocery Products', subcategory: 'Pooja Essentials', unit: 'pack', variants: [V('Small Pack', 'pack', 1), V('Value Pack', 'pack', 1)] },
  { product_code: 'DS-OG-014', english_name: 'Camphor (Karpooram)', tamil_name: 'கற்பூரம்', brand: 'Store Selected', category: 'Other Grocery Products', subcategory: 'Pooja Essentials', unit: 'pack', variants: [V('50g', 'g', 50), V('100g', 'g', 100)] },
  { product_code: 'DS-OG-015', english_name: 'Safety Matchbox (Homelite)', tamil_name: 'தீப்பெட்டி', brand: 'Homelite', category: 'Other Grocery Products', subcategory: 'Household Essentials', unit: 'pack', variants: [V('Single', 'pcs', 1), V('Pack of 10', 'pack', 10)] },
];
