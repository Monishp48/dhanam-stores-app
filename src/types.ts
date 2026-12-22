export type UserRole = 'admin' | 'staff' | 'delivery' | 'customer';

export type AccountStatus = 'active' | 'inactive' | 'suspended';

export interface StaffPermissions {
  pos: boolean;
  createBills: boolean;
  applyDiscounts: boolean;
  cancelBills: boolean;
  productSearch: boolean;
  barcodeBilling: boolean;
  inventoryView: boolean;
  inventoryEdit: boolean;
  manageProducts: boolean;
  generateBarcodes: boolean;
  printInvoicesLabels: boolean;
  managePrintJobs: boolean;
  printServices: boolean;
  xerox: boolean;
  scanning: boolean;
  customerRecords: boolean;
  viewCustomerAddresses: boolean;
  orderManagement: boolean;
  manageDeliveryAssignments: boolean;
  viewPayments: boolean;
  paymentEntry: boolean;
  manageCreditLedger: boolean;
  financialAccess: boolean;
  reportAccess: boolean;
  accessSettings: boolean;
}

export const DEFAULT_STAFF_PERMISSIONS: StaffPermissions = {
  pos: true,
  createBills: true,
  applyDiscounts: false,
  cancelBills: false,
  productSearch: true,
  barcodeBilling: true,
  inventoryView: false,
  inventoryEdit: false,
  manageProducts: false,
  generateBarcodes: false,
  printInvoicesLabels: true,
  managePrintJobs: false,
  printServices: false,
  xerox: false,
  scanning: false,
  customerRecords: false,
  viewCustomerAddresses: false,
  orderManagement: false,
  manageDeliveryAssignments: false,
  viewPayments: false,
  paymentEntry: false,
  manageCreditLedger: false,
  financialAccess: false,
  reportAccess: false,
  accessSettings: false,
};

export const FULL_ADMIN_PERMISSIONS: StaffPermissions = {
  pos: true,
  createBills: true,
  applyDiscounts: true,
  cancelBills: true,
  productSearch: true,
  barcodeBilling: true,
  inventoryView: true,
  inventoryEdit: true,
  manageProducts: true,
  generateBarcodes: true,
  printInvoicesLabels: true,
  managePrintJobs: true,
  printServices: true,
  xerox: true,
  scanning: true,
  customerRecords: true,
  viewCustomerAddresses: true,
  orderManagement: true,
  manageDeliveryAssignments: true,
  viewPayments: true,
  paymentEntry: true,
  manageCreditLedger: true,
  financialAccess: true,
  reportAccess: true,
  accessSettings: true,
};

export const STAFF_PERMISSION_LABELS: Record<keyof StaffPermissions, string> = {
  pos: 'POS Billing & Weight Calculator Access',
  createBills: 'Create & Complete Bills',
  applyDiscounts: 'Apply Manual Bill Discounts',
  cancelBills: 'Cancel Orders / Bills & Restock',
  productSearch: 'Product Search & Catalogue View',
  barcodeBilling: 'Barcode Scanner Billing (Camera & USB)',
  inventoryView: 'Inventory Viewing & Stock Reports',
  inventoryEdit: 'Stock Adjustments & Supplier Purchases',
  manageProducts: 'Create, Edit & Delete Products / Combos',
  generateBarcodes: 'Generate & Edit Product Barcodes',
  printInvoicesLabels: 'Print Invoices & Barcode Labels',
  managePrintJobs: 'Manage Central Print Queue & Agent',
  printServices: 'Customer Print Services Desk',
  xerox: 'Xerox Counter Entry',
  scanning: 'Document Scanning',
  customerRecords: 'Customer Directory Access',
  viewCustomerAddresses: 'View Customer Phone & Delivery Addresses',
  orderManagement: 'Order Management & Status Updates',
  manageDeliveryAssignments: 'Assign & Reassign Delivery Persons',
  viewPayments: 'View Payment Records',
  paymentEntry: 'Verify Payments, Refunds & Utility Desk',
  manageCreditLedger: 'Manage Customer Credit & Water Ledger',
  financialAccess: 'View Buying Costs, Margins & Profit',
  reportAccess: 'Business & Sales Reports Access',
  accessSettings: 'Admin Store Configuration & Settings',
};

export interface DeliveryPermissions {
  can_view_phone: boolean;
  can_view_address: boolean;
  can_view_map: boolean;
  can_collect_cash: boolean;
  can_upload_proof: boolean;
  can_report_failed: boolean;
}

export const DEFAULT_DELIVERY_PERMISSIONS: DeliveryPermissions = {
  can_view_phone: true,
  can_view_address: true,
  can_view_map: true,
  can_collect_cash: true,
  can_upload_proof: true,
  can_report_failed: true,
};

export const DELIVERY_PERMISSION_LABELS: Record<keyof DeliveryPermissions, string> = {
  can_view_phone: 'View Customer Phone & Call Button',
  can_view_address: 'View Customer Delivery Address',
  can_view_map: 'Open Maps Navigation Link',
  can_collect_cash: 'Enter Cash Collected on Delivery',
  can_upload_proof: 'Upload Delivery Proof Photo',
  can_report_failed: 'Report Failed Delivery Reason',
};

export const PRODUCT_CATEGORIES = [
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

export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number];

export const PRODUCT_UNITS = [
  'kg',
  'g',
  'l',
  'ml',
  'pcs',
  'pack',
  'box',
  'can',
  'dozen',
  'bundle',
] as const;

export type OrderStatus =
  | 'Order Placed'
  | 'Accepted'
  | 'Assigned'
  | 'Preparing'
  | 'Ready for Dispatch'
  | 'Picked Up'
  | 'Out for Delivery'
  | 'Delivered'
  | 'Failed Delivery'
  | 'Cancelled';

export const ORDER_STATUSES: OrderStatus[] = [
  'Order Placed',
  'Accepted',
  'Assigned',
  'Preparing',
  'Ready for Dispatch',
  'Picked Up',
  'Out for Delivery',
  'Delivered',
  'Failed Delivery',
  'Cancelled',
];

export type PaymentStatus =
  | 'Pending'
  | 'Paid'
  | 'Failed'
  | 'Verification Required'
  | 'Refunded';

export type PaymentMethod = 'cash' | 'paytm_upi' | 'razorpay' | 'credit' | 'split';

export interface PaymentSplit {
  method: 'cash' | 'paytm_upi' | 'razorpay' | 'credit';
  amount: number;
  net_amount?: number;
  reference?: string;
  status?: PaymentStatus;
}

export type PricingTier = 'retail' | 'wholesale' | 'special';

export type BarcodeFormat = 'CODE128' | 'EAN13';

export interface AuthUser {
  id: number;
  role: UserRole;
  employee_code?: string;
  full_name: string;
  email: string;
  mobile: string;
  address: string;
  latitude: number | null;
  longitude: number | null;
  permissions: StaffPermissions;
  delivery_permissions: DeliveryPermissions;
  delivery_area: string;
  status: AccountStatus;
  pricing_tier: PricingTier;
  special_discount_pct: number;
  notification_consent: boolean;
  is_active: boolean;
  last_login_at?: string | null;
  customer_id?: number | null;
  created_at: string;
}

export type ProductOfferType = 'none' | 'percentage' | 'flat' | 'bogo' | 'quantity_tier';

export type StoreOfferKind =
  | 'festival'
  | 'category'
  | 'bogo'
  | 'min_cart'
  | 'first_order'
  | 'free_delivery'
  | 'flash_deal';

export interface StoreOffer {
  id: number;
  title: string;
  slug: string;
  offer_kind: StoreOfferKind;
  festival_name: string;
  description: string;
  banner_text: string;
  discount_type: 'percentage' | 'flat' | 'free_delivery' | 'bogo';
  discount_value: number;
  buy_qty: number;
  get_qty: number;
  min_cart_amount: number;
  max_discount_amount: number;
  target_category: string;
  target_product_ids: number[];
  start_at: string | null;
  end_at: string | null;
  is_active: boolean;
  is_featured: boolean;
  stackable: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface CouponCode {
  id: number;
  code: string;
  title: string;
  description: string;
  discount_type: 'percentage' | 'flat' | 'free_delivery';
  discount_value: number;
  min_cart_amount: number;
  max_discount_amount: number;
  max_uses_total: number;
  max_uses_per_customer: number;
  used_count: number;
  valid_from: string | null;
  valid_until: string | null;
  is_active: boolean;
  stackable: boolean;
  applicable_categories: string[];
  created_by: string;
  created_at: string;
  updated_at: string;
}

export type Coupon = CouponCode;

export interface PricingCalculationResult {
  subtotal: number;
  item_discount_total: number;
  bill_discount: number;
  coupon_discount: number;
  coupon_applied: {
    code: string;
    title: string;
    discount_type: string;
    discount_amount: number;
  } | null;
  coupon_error?: string;
  applied_rules: string[];
  tax_amount: number;
  delivery_charge: number;
  free_delivery_applied: boolean;
  delivery_distance_km: number | null;
  delivery_distance_method: 'route_gps' | 'haversine_gps' | 'area_flat' | 'store_default' | 'pickup';
  delivery_blocked_reason?: string;
  total_amount: number;
  total_savings: number;
  free_delivery_remaining: number;
  min_order_amount: number;
  min_order_gap: number;
}

export type PricingCalculationResponse = PricingCalculationResult;

export interface PosTransferItem {
  product: Product;
  quantity: number;
  weight_label: string;
  custom_price_override?: number;
}

export type PrintJobType =
  | 'invoice'
  | 'barcode_labels'
  | 'product_list'
  | 'inventory_report'
  | 'customer_receipt'
  | 'delivery_receipt'
  | 'daily_sales_report'
  | 'staff_report'
  | 'customer_document';

export type PrintJobStatus = 'Pending' | 'Printing' | 'Completed' | 'Failed' | 'Cancelled';

export interface PrintJob {
  id: number;
  job_code: string;
  job_type: PrintJobType;
  title: string;
  printer_name: string;
  paper_size: string;
  color_mode: 'bw' | 'color';
  copies: number;
  page_range: string;
  orientation: 'portrait' | 'landscape';
  duplex: number;
  action_mode?: 'silent_print' | 'open_app';
  app_path?: string;
  app_protocol?: string;
  source_ref: string;
  payload_html: string;
  payload_text: string;
  file_path: string;
  status: PrintJobStatus;
  error_message: string;
  attempts: number;
  created_by: string;
  completed_by: string;
  created_at: string;
  updated_at: string;
}

export interface PrintAgentStatus {
  configured: boolean;
  connected: boolean;
  token_label: string;
  printer_name: string;
  last_seen_at: string | null;
  seconds_since_seen: number | null;
}

export interface ProductVariant {
  id: number;
  product_id: number;
  variant_code: string;
  label: string;
  unit: string;
  size_value?: number | null;
  sku: string;
  barcode: string | null;
  barcode_format?: BarcodeFormat;
  mrp: number | null;
  selling_price: number | null;
  purchase_price: number | null;
  wholesale_price: number | null;
  stock_quantity: number;
  low_stock_threshold: number;
  is_default: number;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export interface Product {
  id: number;
  product_code: string;
  english_name: string;
  tamil_name: string;
  barcode: string | null;
  barcode_format?: BarcodeFormat;
  image_url: string;
  back_image_url?: string;
  category: string;
  subcategory: string;
  brand?: string;
  product_size?: string;
  description?: string;
  base_product_group?: string;
  buying_price: number;
  selling_price: number;
  wholesale_price: number;
  wholesale_min_qty: number;
  special_price: number | null;
  stock_quantity: number;
  low_stock_threshold: number;
  max_stock?: number;
  unit: string;
  is_weight_based: number;
  rack_number: string;
  supplier_id: number | null;
  supplier_name: string;
  expiry_date: string | null;
  is_quick_item: number;
  is_visible?: number;
  is_available?: number;
  is_active: number;
  price_pending?: number;
  image_verified?: number;
  image_status?: string;
  variants?: ProductVariant[];
  original_price?: number | null;
  offer_active?: number;
  offer_type?: ProductOfferType;
  offer_value?: number;
  offer_buy_qty?: number;
  offer_get_qty?: number;
  offer_min_qty?: number;
  offer_max_qty?: number;
  offer_start_at?: string | null;
  offer_end_at?: string | null;
  offer_badge?: string;
  offer_description?: string;
  created_at: string;
  updated_at: string;
}

export interface ComboIngredient {
  id?: number;
  product_id: number;
  quantity: number;
  english_name?: string;
  tamil_name?: string;
  unit?: string;
  stock_quantity?: number;
  selling_price?: number;
  buying_price?: number;
}

export interface Combo {
  id: number;
  name: string;
  tamil_name: string;
  image_url: string;
  description: string;
  selling_price: number;
  discount_amount: number;
  is_active: number;
  available_stock: number;
  regular_total: number;
  cost_total: number;
  items: ComboIngredient[];
  created_at: string;
}

export interface CustomerRecord {
  id: number;
  user_id: number | null;
  full_name: string;
  mobile: string;
  email: string;
  address: string;
  pricing_tier: PricingTier;
  special_discount_pct: number;
  outstanding_balance: number;
  credit_due_date: string | null;
  water_pending_cans: number;
  water_deposit_held: number;
  water_balance: number;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface LedgerEntry {
  id: number;
  customer_id: number;
  entry_type: string;
  amount: number;
  balance_after: number;
  payment_method: string;
  reference_no: string;
  due_date: string | null;
  notes: string;
  recorded_by: string;
  created_at: string;
}

export interface OrderItem {
  id: number;
  order_id: number;
  item_type: 'product' | 'combo';
  product_id: number | null;
  combo_id: number | null;
  name: string;
  tamil_name: string;
  unit: string;
  quantity: number;
  unit_price: number;
  buying_price: number;
  discount_amount: number;
  line_total: number;
  weight_label: string;
}

export interface OrderRecord {
  id: number;
  invoice_number: string;
  channel: 'pos' | 'online';
  customer_id: number | null;
  customer_user_id: number | null;
  customer_name: string;
  customer_mobile: string;
  delivery_address: string;
  delivery_lat: number | null;
  delivery_lng: number | null;
  delivery_type: 'counter' | 'delivery' | 'pickup';
  delivery_time_slot?: string;
  pricing_mode: PricingTier;
  subtotal: number;
  discount_amount: number;
  discount_details_json?: string;
  coupon_code?: string;
  tax_amount: number;
  delivery_charge: number;
  delivery_distance_km?: number | null;
  total_amount: number;
  cost_total: number;
  paid_amount: number;
  credit_amount: number;
  change_returned?: number;
  payment_method: PaymentMethod;
  payment_splits_json?: string;
  payment_splits?: PaymentSplit[];
  payment_status: PaymentStatus;
  payment_reference: string;
  order_status: OrderStatus;
  assigned_delivery_id: number | null;
  assigned_delivery_name: string;
  cash_collected_by_delivery: number;
  cash_handoff_verified: number;
  proof_image_url?: string;
  delivery_notes?: string;
  failure_reason?: string;
  verification_status?: 'Unverified' | 'In Progress' | 'Discrepancy' | 'Verified';
  notes: string;
  created_by: string;
  created_at: string;
  updated_at: string;
  items?: OrderItem[];
}

export interface ProductHistoryResponse {
  product: Product;
  variants: Product[];
  sales: Array<{
    order_id: number;
    invoice_number: string;
    channel: string;
    customer_name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
    payment_status: string;
    order_status: string;
    created_at: string;
  }>;
  purchases: Array<{
    id: number;
    supplier_name: string;
    invoice_ref: string;
    quantity: number;
    buying_price: number;
    line_total: number;
    status: string;
    created_at: string;
  }>;
  adjustments: Array<{
    id: number;
    delta: number;
    previous_qty: number;
    new_qty: number;
    reason: string;
    reference_type: string;
    reference_id: string;
    performed_by: string;
    created_at: string;
  }>;
}

export type VerificationLineStatus =
  | 'MATCHED'
  | 'MISSING'
  | 'EXTRA ITEM'
  | 'QUANTITY MISMATCH'
  | 'PRICE MISMATCH';

export interface VerificationOriginalItem {
  key: string;
  item_type: 'product' | 'combo';
  product_id: number | null;
  combo_id: number | null;
  barcode: string;
  name: string;
  tamil_name: string;
  unit: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  is_weight_based: boolean;
  weight_label: string;
}

export interface VerificationScannedItem {
  key: string;
  item_type: 'product' | 'combo';
  product_id: number | null;
  combo_id: number | null;
  barcode: string;
  name: string;
  unit: string;
  scanned_qty: number;
  scanned_unit_price: number;
  scanned_total: number;
  weight_label?: string;
}

export interface VerificationExceptionResolution {
  key: string;
  action: 'partial_fulfillment' | 'approved_substitution' | 'price_override_approved';
  note: string;
  approved_by?: string;
  approved_at?: string;
}

export interface VerificationLineComparison {
  key: string;
  name: string;
  tamil_name: string;
  barcode: string;
  unit: string;
  product_id: number | null;
  combo_id: number | null;
  is_weight_based: boolean;
  ordered_qty: number;
  ordered_unit_price: number;
  ordered_total: number;
  scanned_qty: number;
  scanned_unit_price: number;
  scanned_total: number;
  status: VerificationLineStatus;
  resolved: boolean;
  resolution?: VerificationExceptionResolution;
  issue_detail: string;
}

export interface VerificationComparisonResult {
  lines: VerificationLineComparison[];
  summary: {
    ordered_lines: number;
    matched_count: number;
    missing_count: number;
    extra_count: number;
    qty_mismatch_count: number;
    price_mismatch_count: number;
    unresolved_count: number;
    resolved_exceptions_count: number;
    ordered_total: number;
    scanned_total: number;
    difference_amount: number;
    can_finalize: boolean;
  };
}

export interface OrderVerificationRecord {
  id?: number;
  order_id: number;
  invoice_number: string;
  status: 'Unverified' | 'In Progress' | 'Discrepancy' | 'Verified & Finalized';
  original_items: VerificationOriginalItem[];
  scanned_items: VerificationScannedItem[];
  exceptions: VerificationExceptionResolution[];
  resolution_reason: string;
  verified_by: string;
  verified_at: string | null;
  finalized_at: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface HeldBill {
  id: number;
  label: string;
  customer_id: number | null;
  customer_name: string;
  pricing_mode: PricingTier;
  discount_amount: number;
  items: PosCartItem[];
  notes: string;
  held_by: string;
  created_at: string;
}

export interface PosCartItem {
  key: string;
  item_type: 'product' | 'combo';
  product_id?: number;
  variant_id?: number | null;
  variant_label?: string;
  barcode_scanned?: string;
  combo_id?: number;
  category?: string;
  image_url?: string;
  name: string;
  tamil_name: string;
  unit: string;
  quantity: number;
  retail_price: number;
  wholesale_price: number;
  wholesale_min_qty: number;
  special_price: number | null;
  unit_price: number;
  max_stock: number;
  discount_amount: number;
  weight_label: string;
  is_weight_based: boolean;
  custom_price_override?: number;
}

export interface WaterDelivery {
  id: number;
  customer_id: number;
  customer_name: string;
  customer_mobile: string;
  delivery_address: string;
  cans_delivered: number;
  empty_cans_returned: number;
  unit_price: number;
  deposit_charged: number;
  deposit_refunded: number;
  total_amount: number;
  paid_amount: number;
  payment_method: string;
  payment_status: PaymentStatus;
  assigned_delivery_id: number | null;
  assigned_delivery_name: string;
  status: 'Scheduled' | 'Out for Delivery' | 'Delivered' | 'Cancelled';
  notes: string;
  recorded_by: string;
  created_at: string;
  updated_at: string;
}

export interface PrintRequest {
  id: number;
  request_code: string;
  customer_user_id: number | null;
  customer_name: string;
  customer_mobile: string;
  service_type: 'bw_print' | 'color_print' | 'xerox' | 'scanning' | 'custom';
  service_option?: string;
  custom_service_name?: string;
  file_name: string;
  file_path: string;
  file_mime: string;
  file_size: number;
  page_count: number;
  copies: number;
  paper_size: string;
  duplex: number;
  unit_rate: number;
  extra_charge?: number;
  total_amount: number;
  payment_method: string;
  payment_status: PaymentStatus;
  status: 'Pending Approval' | 'Approved' | 'Printing' | 'Completed' | 'Rejected';
  notes: string;
  handled_by: string;
  created_at: string;
  updated_at: string;
}

export interface PaymentRecord {
  id: number;
  order_id: number | null;
  invoice_number: string;
  customer_id: number | null;
  customer_name: string;
  source_type: 'order' | 'ledger' | 'water' | 'print' | 'utility';
  source_id: number | null;
  provider: string;
  amount: number;
  status: PaymentStatus;
  transaction_ref: string;
  gateway_order_id: string;
  gateway_payment_id: string;
  refund_status: string;
  refund_amount: number;
  verified_by: string;
  verified_at: string | null;
  notes: string;
  created_at: string;
}

export interface SupplierRecord {
  id: number;
  name: string;
  mobile: string;
  email: string;
  address: string;
  gstin: string;
  products_supplied: string;
  outstanding_balance: number;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface ProductRequestRecord {
  id: number;
  customer_user_id: number | null;
  customer_name: string;
  customer_mobile: string;
  product_name: string;
  brand_or_details: string;
  quantity_needed: string;
  status: 'Pending' | 'Approved' | 'Available' | 'Rejected';
  admin_notes: string;
  created_at: string;
  updated_at: string;
}

export interface UtilityTransaction {
  id: number;
  service_type: 'money_transfer' | 'mobile_recharge';
  customer_name: string;
  customer_mobile: string;
  recipient_or_operator: string;
  amount: number;
  service_fee: number;
  payment_method: string;
  reference_no: string;
  status: 'Pending' | 'Completed' | 'Failed';
  notes: string;
  recorded_by: string;
  created_at: string;
}

export interface ExpenseRecord {
  id: number;
  category: string;
  description: string;
  amount: number;
  payment_method: string;
  expense_date: string;
  recorded_by: string;
  created_at: string;
}

export interface StoreNotification {
  id: number;
  event_type: string;
  title: string;
  message: string;
  voice_text: string;
  target_role: string;
  target_user_id: number | null;
  reference_id: string;
  is_read: number;
  created_at: string;
}

export interface CustomPrintService {
  id: string;
  name: string;
  unit_label: string;
  rate: number;
  extra_charge: number;
  enabled: boolean;
}

export interface PaperSizeRate {
  size: 'A4' | 'A3' | 'Legal';
  multiplier: number;
  surcharge: number;
  enabled: boolean;
}

export interface PrintPricingSettings {
  bw_single_side: number;
  bw_double_side: number;
  bw_bulk_threshold: number;
  bw_bulk_discount_pct: number;
  color_normal: number;
  color_high_quality: number;
  color_full_page: number;
  color_bulk_threshold: number;
  color_bulk_discount_pct: number;
  xerox_single_side: number;
  xerox_double_side: number;
  xerox_bulk_threshold: number;
  xerox_bulk_discount_pct: number;
  xerox_min_qty?: number;
  scan_per_page: number;
  scan_bulk_rate: number;
  scan_bulk_threshold: number;
  scan_pdf_conversion_fee: number;
  paper_sizes?: PaperSizeRate[];
  print_bw_enabled?: boolean;
  print_color_enabled?: boolean;
  print_xerox_enabled?: boolean;
  print_scan_enabled?: boolean;
  custom_services: CustomPrintService[];
}

export interface AreaDeliveryCharge {
  area: string;
  pincode: string;
  charge: number;
  max_km?: number;
  enabled: boolean;
}

export interface WhatsAppTemplates {
  order_placed: string;
  order_ready: string;
  out_for_delivery: string;
  delivered: string;
  enquiry: string;
}

export interface DiscountSettings {
  global_discount_enabled: boolean;
  global_discount_type: 'percentage' | 'fixed';
  global_discount_value: number;
  min_order_discount_threshold: number;
  min_order_discount_type: 'percentage' | 'fixed';
  min_order_discount_value: number;
  wholesale_extra_discount_pct: number;
  combo_discounts_enabled: boolean;
  category_discounts: Record<string, number>;
}

export interface NotificationPrefs {
  master_enabled: boolean;
  new_order: boolean;
  payment: boolean;
  low_stock: boolean;
  delivery: boolean;
  print_request: boolean;
}

export interface AppearanceSettings {
  theme_mode: 'light' | 'dark';
  primary_color: string;
  secondary_color: string;
  sidebar_mode: 'expanded' | 'compact';
  dashboard_layout: 'comfortable' | 'compact';
  store_banner_url: string;
  hero_headline: string;
  hero_subtitle: string;
  promo_banner_enabled: boolean;
  promo_banner_text: string;
  intro_enabled: boolean;
  intro_reduced_motion: boolean;
}

export interface BarcodeLabelConfig {
  default_format: BarcodeFormat;
  label_width_mm: number;
  label_height_mm: number;
  bar_width: number;
  bar_height_px: number;
  font_size_px: number;
  sheet_margin_mm: number;
  show_store_name: boolean;
  show_product_name: boolean;
  show_tamil_name: boolean;
  show_price: boolean;
  show_product_id: boolean;
}

export interface PrinterConfig {
  paper_size: 'A4' | 'Letter';
  margin_mm: number;
  orientation: 'portrait' | 'landscape';
  default_copies: number;
  printer_launch_mode?: 'open_app' | 'silent_print' | 'browser';
  printer_app_name?: string;
  printer_app_path?: string;
  printer_app_protocol?: string;
  barcode_label: BarcodeLabelConfig;
}

export interface UtilityPricingSettings {
  money_transfer_fee_pct: number;
  money_transfer_min_fee: number;
  mobile_recharge_fee_flat: number;
  water_supply_enabled?: boolean;
  money_transfer_enabled?: boolean;
  mobile_recharge_enabled?: boolean;
  stationery_enabled?: boolean;
  wholesale_enabled?: boolean;
}

export interface StoreSettings {
  // Section A: Business Settings
  store_name: string;
  owner_name: string;
  tagline: string;
  store_logo_url: string;
  address_line1: string;
  address_line2: string;
  city_pincode: string;
  state_country: string;
  phone: string;
  email: string;
  whatsapp_enabled: boolean;
  whatsapp_number: string;
  whatsapp_notify_order: boolean;
  whatsapp_notify_status: boolean;
  whatsapp_templates: WhatsAppTemplates;
  business_hours_open: string;
  business_hours_close: string;
  business_hours_confirmed: boolean;
  is_holiday: boolean;
  holiday_note: string;
  currency: string;
  currency_symbol: string;
  timezone: string;
  gstin: string;
  tax_enabled: boolean;
  default_tax_pct: number;
  invoice_footer: string;

  // Section B: Product Settings
  categories: string[];
  product_units: string[];
  default_min_stock: number;
  default_max_stock: number;
  default_wholesale_min_qty: number;
  default_rack: string;
  default_product_visible: boolean;
  default_product_available: boolean;
  barcode_prefix: string;
  barcode_format: BarcodeFormat;

  // Section C: Pricing Settings
  water_can_barcode: string;
  water_can_price: number;
  water_can_deposit: number;
  water_can_deposit_enabled: boolean;
  print_rate_bw: number;
  print_rate_color: number;
  print_rate_xerox: number;
  print_rate_scan: number;
  print_pricing: PrintPricingSettings;
  utility_pricing: UtilityPricingSettings;

  // Section D: Discount Settings
  max_discount_pct: number;
  discounts: DiscountSettings;

  // Section E: Delivery Settings
  delivery_enabled: boolean;
  min_order_amount: number;
  delivery_charge: number;
  delivery_charge_per_km: number;
  min_delivery_charge: number;
  max_delivery_distance_km: number;
  additional_delivery_charge: number;
  free_delivery_threshold: number;
  delivery_distance_km: number;
  store_lat: number;
  store_lng: number;
  area_delivery_charges: AreaDeliveryCharge[];
  delivery_time_slots: string[];
  default_delivery_person_id: number | null;

  // Section F: Payment Settings
  payment_cash_enabled: boolean;
  payment_paytm_enabled: boolean;
  payment_razorpay_enabled: boolean;
  payment_verification_required_for_upi: boolean;
  refunds_enabled: boolean;
  paytm_upi_id: string;
  paytm_merchant_name: string;
  paytm_qr_image_url?: string;
  paytm_soundbox_enabled: boolean;

  // Section H: Notification Settings
  voice_notifications_enabled: boolean;
  voice_language: 'en-IN' | 'ta-IN';
  notification_prefs: NotificationPrefs;

  // Section I: Appearance Settings
  appearance: AppearanceSettings;

  // Section J: Printer Settings
  printer_model: string;
  default_invoice_layout: 'a4' | 'compact' | 'a5' | 'thermal_80mm' | 'thermal_58mm';
  printer_config: PrinterConfig;

  // Meta
  settings_updated_at: string;
  settings_updated_by: string;
}

export interface IntegrationStatus {
  database: {
    engine: string;
    connected: boolean;
    path: string;
    firebase_configured: boolean;
    note: string;
  };
  razorpay: {
    configured: boolean;
    key_id_present: boolean;
    webhook_secret_present: boolean;
  };
  paytm: {
    upi_qr_configured: boolean;
    merchant_api_configured: boolean;
    webhook_configured: boolean;
    upi_id: string;
  };
  whatsapp?: {
    enabled: boolean;
    number: string;
    cloud_api_configured: boolean;
    phone_number_id_present: boolean;
  };
  printer: {
    model: string;
    mode: string;
    paper: string;
  };
  google_maps?: {
    configured: boolean;
    features: string[];
  };
  google_drive?: {
    configured: boolean;
    auth_mode: string;
  };
}

export interface AuditLog {
  id: number;
  user_id: number | null;
  user_name: string;
  user_role: string;
  action: string;
  entity_type: string;
  entity_id: string;
  details_json: string;
  ip_address: string;
  created_at: string;
}

export interface CustomerAddress {
  id: number;
  user_id: number;
  label: string;
  address_line: string;
  landmark: string;
  pincode: string;
  latitude: number | null;
  longitude: number | null;
  is_default: number;
  created_at: string;
}

export type ExcelTemplateType =
  | 'complete_import'
  | 'barcode_import'
  | 'price_update'
  | 'stock_update'
  | 'image_mapping';

export interface BulkValidationRow {
  row_num: number;
  status: 'valid' | 'error' | 'overwrite_warning';
  errors: string[];
  overwrite_note?: string;
  existing_product_id?: number | null;
  data: Record<string, any>;
}

export interface BulkPhotoMatch {
  filename: string;
  image_url: string;
  matched_product_id: number | null;
  matched_product_name?: string;
  matched_product_code?: string;
  match_type: 'barcode' | 'product_id' | 'name' | 'ai_suggested' | 'unmatched';
  confidence: 'exact' | 'suggested' | 'none';
  requires_approval: boolean;
  reason: string;
  approved: boolean;
}

export interface AiImageSuggestion {
  id: string;
  image_url: string;
  title: string;
  source_url: string;
  source_domain: string;
  note: string;
}

