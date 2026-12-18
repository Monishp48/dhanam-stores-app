import { useEffect, useMemo, useState } from 'react';
import {
  Scale,
  Search,
  ShoppingCart,
  ArrowLeftRight,
  RotateCcw,
  CheckCircle2,
  ScanBarcode,
} from 'lucide-react';
import type { PosTransferItem, Product, StoreSettings } from '../types';
import { apiFetch, formatINR, formatNumberIN } from '../lib/api';
import { lookupProductByBarcode } from '../lib/barcodeLookup';
import { BarcodeScannerModal } from '../components/BarcodeScannerModal';
import { EmptyState, useToast } from '../components/UiPrimitives';

interface WeightCalculatorPageProps {
  settings: StoreSettings | null;
  onAddToPos: (item: PosTransferItem) => void;
}

type CalcDirection = 'amount_to_weight' | 'weight_to_amount';
type RoundingStepG = 0 | 1 | 5 | 10 | 25 | 50;

const QUICK_AMOUNTS = [5, 10, 20, 30, 50, 100];

const PRECISION_OPTIONS: Array<{ step: RoundingStepG; label: string }> = [
  { step: 0, label: 'Exact' },
  { step: 1, label: '1 g' },
  { step: 5, label: '5 g' },
  { step: 10, label: '10 g' },
  { step: 25, label: '25 g' },
  { step: 50, label: '50 g' },
];

function getPricePerKg(product: Product): number {
  const unit = (product.unit || 'kg').toLowerCase();
  const base = Number(product.selling_price || 0);
  if (unit === 'g') {
    // If priced per gram (unusual, assume per kg if >= 5 else *1000)
    return base < 5 ? base * 1000 : base;
  }
  return base;
}

export function WeightCalculatorPage({ settings, onAddToPos }: WeightCalculatorPageProps) {
  const { notify } = useToast();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [onlyWeightProducts, setOnlyWeightProducts] = useState(true);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);

  // Calculator inputs
  const [direction, setDirection] = useState<CalcDirection>('amount_to_weight');
  const [amountInput, setAmountInput] = useState('10');
  const [weightInput, setWeightInput] = useState('250');
  const [weightUnit, setWeightUnit] = useState<'g' | 'kg'>('g');
  const [roundingStep, setRoundingStep] = useState<RoundingStepG>(5);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const res = await apiFetch<{ products: Product[] }>('/api/products');
        const list = res.products || [];
        setProducts(list);
        const firstWeight =
          list.find((p) => p.is_weight_based || ['kg', 'g'].includes(p.unit.toLowerCase()) || p.category === 'Vegetables') ||
          list[0];
        if (firstWeight) setSelectedId(firstWeight.id);
      } catch (err: any) {
        notify(err.message || 'Could not load store products.', 'error');
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const isWeight = Boolean(p.is_weight_based) || ['kg', 'g'].includes((p.unit || '').toLowerCase()) || p.category === 'Vegetables';
      if (onlyWeightProducts && !isWeight) return false;
      if (!q) return true;
      return (
        p.english_name.toLowerCase().includes(q) ||
        p.tamil_name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.barcode || '').toLowerCase().includes(q) ||
        p.product_code.toLowerCase().includes(q)
      );
    });
  }, [products, onlyWeightProducts, search]);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedId) || filteredProducts[0] || null,
    [products, selectedId, filteredProducts]
  );

  const pricePerKg = useMemo(() => (selectedProduct ? getPricePerKg(selectedProduct) : 0), [selectedProduct]);

  // Exact calculation following mandated formulas:
  // Weight in grams = (Customer Amount / Price Per Kg) * 1000
  // Price = (Weight in grams / 1000) * Price Per Kg
  const calculation = useMemo(() => {
    if (!selectedProduct || pricePerKg <= 0) {
      return {
        exactGrams: 0,
        roundedGrams: 0,
        weightKg: 0,
        exactPrice: 0,
        roundedPrice: 0,
        valid: false,
      };
    }

    if (direction === 'amount_to_weight') {
      const amt = Math.max(0, Number(amountInput) || 0);
      if (amt <= 0) {
        return { exactGrams: 0, roundedGrams: 0, weightKg: 0, exactPrice: 0, roundedPrice: 0, valid: false };
      }
      const exactGrams = (amt / pricePerKg) * 1000;
      const roundedGrams =
        roundingStep > 0 ? Math.max(roundingStep, Math.round(exactGrams / roundingStep) * roundingStep) : Number(exactGrams.toFixed(2));
      const weightKg = Number((roundedGrams / 1000).toFixed(4));
      const roundedPrice = Number(((roundedGrams / 1000) * pricePerKg).toFixed(2));
      return {
        exactGrams,
        roundedGrams,
        weightKg,
        exactPrice: Number(amt.toFixed(2)),
        roundedPrice,
        valid: true,
      };
    }

    // weight_to_amount
    const rawW = Math.max(0, Number(weightInput) || 0);
    if (rawW <= 0) {
      return { exactGrams: 0, roundedGrams: 0, weightKg: 0, exactPrice: 0, roundedPrice: 0, valid: false };
    }
    const exactGrams = weightUnit === 'kg' ? rawW * 1000 : rawW;
    const roundedGrams =
      roundingStep > 0 ? Math.max(roundingStep, Math.round(exactGrams / roundingStep) * roundingStep) : Number(exactGrams.toFixed(2));
    const exactPrice = Number(((exactGrams / 1000) * pricePerKg).toFixed(2));
    const roundedPrice = Number(((roundedGrams / 1000) * pricePerKg).toFixed(2));
    const weightKg = Number((roundedGrams / 1000).toFixed(4));

    return {
      exactGrams,
      roundedGrams,
      weightKg,
      exactPrice,
      roundedPrice,
      valid: true,
    };
  }, [selectedProduct, pricePerKg, direction, amountInput, weightInput, weightUnit, roundingStep]);

  const handleBarcodeMatch = async (code: string) => {
    const res = await lookupProductByBarcode(code, products);
    if (!res.found || !res.product) {
      notify(res.message || 'Product not found.', 'error');
      return;
    }
    setOnlyWeightProducts(false);
    setSelectedId(res.product.id);
    notify(`Selected "${res.product.english_name}"`, 'success');
  };

  const handleSendToPos = () => {
    if (!selectedProduct || !calculation.valid) return;
    // Keep original product price unchanged; pass exact calculated qty & snapshot price override when needed
    const isExactMode = direction === 'amount_to_weight' && roundingStep === 0;
    const effectiveGrams = isExactMode ? calculation.exactGrams : calculation.roundedGrams;
    const finalPrice = isExactMode ? calculation.exactPrice : calculation.roundedPrice;
    const weightLabel =
      effectiveGrams >= 1000
        ? `${(effectiveGrams / 1000).toFixed(effectiveGrams % 1000 === 0 ? 2 : 3)} kg`
        : `${formatNumberIN(effectiveGrams, isExactMode ? 2 : 0)} g`;

    const prodUnit = (selectedProduct.unit || 'kg').toLowerCase();
    let qtyForPos = Math.max(0.0001, Number((effectiveGrams / 1000).toFixed(4)));
    let customPriceOverride: number | undefined;

    if (prodUnit === 'g') {
      qtyForPos = Math.max(1, Number(effectiveGrams.toFixed(2)));
      // Only override unit price if product is priced per kg instead of per gram
      if (Number(selectedProduct.selling_price || 0) >= 5) {
        customPriceOverride = Number((pricePerKg / 1000).toFixed(4));
      }
    } else {
      const naturalLineTotal = Number((qtyForPos * Number(selectedProduct.selling_price || 0)).toFixed(2));
      if (Math.abs(naturalLineTotal - finalPrice) > 0.02) {
        customPriceOverride = Number((finalPrice / qtyForPos).toFixed(2));
      }
    }

    onAddToPos({
      product: selectedProduct,
      quantity: qtyForPos,
      weight_label: `${weightLabel} (${formatINR(finalPrice)})`,
      custom_price_override: customPriceOverride,
    });
    notify(`Added ${selectedProduct.english_name} (${weightLabel} · ${formatINR(finalPrice)}) to POS Bill.`, 'success');
  };

  const currency = settings?.currency_symbol || '₹';

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-editorial text-2xl font-bold text-[#252B27] tracking-tight">
            Smart Weight &amp; Price Calculator
          </h1>
          <p className="text-xs text-[#5A635C] mt-0.5">
            Instant amount-to-weight and weight-to-amount conversion connected directly to store product prices and POS billing
          </p>
        </div>
        <button
          type="button"
          onClick={() => setScannerOpen(true)}
          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-[#E6E2D3] bg-white hover:bg-[#FAF8F0] text-xs font-medium text-[#252B27] self-start sm:self-auto"
        >
          <ScanBarcode className="w-4 h-4 text-[#174D35]" />
          Scan Product Barcode
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Store Product Selector */}
        <div className="lg:col-span-5 bg-white border border-[#E6E2D3] rounded-xl overflow-hidden">
          <div className="p-4 border-b border-[#E6E2D3] space-y-3 bg-[#FAF8F0]">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#252B27]">1. Select Product</h2>
              <label className="inline-flex items-center gap-1.5 text-xs text-[#5A635C] cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyWeightProducts}
                  onChange={(e) => setOnlyWeightProducts(e.target.checked)}
                  className="rounded accent-[#174D35]"
                />
                Weight / Vegetables only
              </label>
            </div>
            <div className="relative">
              <Search className="absolute left-3 top-2.5 w-4 h-4 text-[#5A635C]" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search Tomato, Onion, Rice, Dal, Barcode..."
                className="w-full h-9 pl-9 pr-3 text-xs rounded-lg border border-[#E6E2D3] bg-white focus:border-[#174D35] focus:outline-none"
              />
            </div>
          </div>

          <div className="max-h-[460px] overflow-y-auto divide-y divide-[#EFECE0]">
            {loading ? (
              <p className="p-8 text-center text-xs text-[#5A635C]">Loading store products...</p>
            ) : filteredProducts.length === 0 ? (
              <EmptyState
                icon={<Scale className="w-5 h-5" />}
                title="No matching products"
                description={
                  onlyWeightProducts
                    ? 'No weight-based products matched your search. Uncheck "Weight / Vegetables only" to browse all store items.'
                    : 'No products found in the store database.'
                }
              />
            ) : (
              filteredProducts.map((p) => {
                const active = selectedProduct?.id === p.id;
                const kgPrice = getPricePerKg(p);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedId(p.id)}
                    className={`w-full px-4 py-3 text-left flex items-center justify-between gap-3 transition-colors ${
                      active ? 'bg-[#F5EDD6]/60' : 'hover:bg-[#FAF8F0]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="text-sm font-semibold text-[#252B27] truncate">{p.english_name}</p>
                        {active && <CheckCircle2 className="w-4 h-4 text-[#174D35] shrink-0" />}
                      </div>
                      <p className="text-xs text-[#5A635C] truncate">
                        {p.tamil_name ? `${p.tamil_name} · ` : ''}
                        {p.category} · Stock: {formatNumberIN(p.stock_quantity, 2)} {p.unit}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm font-bold font-mono tabular-nums text-[#174D35]">
                        {currency}{kgPrice.toFixed(2)}
                      </p>
                      <p className="text-[11px] text-[#5A635C]">per kg</p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Large Shop-Operator Calculator Panel */}
        <div className="lg:col-span-7 bg-white border border-[#E6E2D3] rounded-xl p-5 space-y-5">
          {!selectedProduct ? (
            <EmptyState
              icon={<Scale className="w-6 h-6" />}
              title="Select a product on the left"
              description="Choose any vegetable, fruit, or weight-based grocery item to compute exact grams or customer bill price."
            />
          ) : (
            <>
              {/* Selected Product Rate Banner */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E6E2D3] bg-[#FAF8F0] px-4 py-3">
                <div>
                  <p className="text-[11px] uppercase tracking-wider font-semibold text-[#5A635C]">
                    Selected Store Item (Price Unchanged)
                  </p>
                  <p className="text-base font-bold text-[#252B27] mt-0.5">
                    {selectedProduct.english_name}
                    {selectedProduct.tamil_name ? (
                      <span className="ml-2 font-normal text-sm text-[#5A635C]">{selectedProduct.tamil_name}</span>
                    ) : null}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[11px] text-[#5A635C]">Store Rate</p>
                  <p className="text-xl font-bold font-mono tabular-nums text-[#174D35]">
                    {formatINR(pricePerKg)} <span className="text-xs font-normal text-[#5A635C]">/ kg</span>
                  </p>
                </div>
              </div>

              {/* Calculation Mode Switch */}
              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#EFECE0] border border-[#E6E2D3]">
                <button
                  type="button"
                  onClick={() => setDirection('amount_to_weight')}
                  className={`h-10 rounded-lg text-xs sm:text-sm font-semibold transition-colors flex items-center justify-center gap-1.5 ${
                    direction === 'amount_to_weight'
                      ? 'bg-[#174D35] text-white shadow-xs'
                      : 'text-[#252B27] hover:bg-white/60'
                  }`}
                >
                  <ArrowLeftRight className="w-4 h-4" />
                  Amount → Weight (₹ to g)
                </button>
                <button
                  type="button"
                  onClick={() => setDirection('weight_to_amount')}
                  className={`h-10 rounded-lg text-xs sm:text-sm font-semibold transition-colors flex items-center justify-center gap-1.5 ${
                    direction === 'weight_to_amount'
                      ? 'bg-[#174D35] text-white shadow-xs'
                      : 'text-[#252B27] hover:bg-white/60'
                  }`}
                >
                  <Scale className="w-4 h-4" />
                  Weight → Amount (g/kg to ₹)
                </button>
              </div>

              {direction === 'amount_to_weight' ? (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#252B27] mb-2">
                      Quick Customer Amount Buttons
                    </label>
                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                      {QUICK_AMOUNTS.map((amt) => {
                        const active = Number(amountInput) === amt;
                        return (
                          <button
                            key={amt}
                            type="button"
                            onClick={() => setAmountInput(String(amt))}
                            className={`h-12 rounded-xl text-base font-bold font-mono tabular-nums border transition-colors ${
                              active
                                ? 'bg-[#174D35] border-[#174D35] text-white'
                                : 'bg-white border-[#E6E2D3] text-[#252B27] hover:bg-[#FAF8F0] hover:border-[#174D35]/40'
                            }`}
                          >
                            {currency}{amt}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#252B27] mb-1.5">
                      Custom Customer Amount ({currency})
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={amountInput}
                        onChange={(e) => setAmountInput(e.target.value)}
                        className="flex-1 h-12 px-4 text-xl font-bold font-mono tabular-nums rounded-xl border border-[#E6E2D3] focus:border-[#174D35] focus:outline-none"
                        placeholder="Enter amount in ₹..."
                      />
                      <button
                        type="button"
                        onClick={() => setAmountInput('10')}
                        className="h-12 px-3.5 rounded-xl border border-[#E6E2D3] text-xs font-medium text-[#5A635C] hover:bg-[#FAF8F0] inline-flex items-center gap-1"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Reset
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                    {[
                      { label: '50 g', val: '50', u: 'g' as const },
                      { label: '100 g', val: '100', u: 'g' as const },
                      { label: '250 g', val: '250', u: 'g' as const },
                      { label: '500 g', val: '500', u: 'g' as const },
                      { label: '1 kg', val: '1', u: 'kg' as const },
                      { label: '2 kg', val: '2', u: 'kg' as const },
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          setWeightInput(preset.val);
                          setWeightUnit(preset.u);
                        }}
                        className={`h-11 rounded-xl text-sm font-bold font-mono border transition-colors ${
                          weightInput === preset.val && weightUnit === preset.u
                            ? 'bg-[#174D35] border-[#174D35] text-white'
                            : 'bg-white border-[#E6E2D3] text-[#252B27] hover:bg-[#FAF8F0]'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#252B27] mb-1.5">
                      Custom Weight Entry
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min="0"
                        step={weightUnit === 'kg' ? '0.05' : '1'}
                        value={weightInput}
                        onChange={(e) => setWeightInput(e.target.value)}
                        className="flex-1 h-12 px-4 text-xl font-bold font-mono tabular-nums rounded-xl border border-[#E6E2D3] focus:border-[#174D35] focus:outline-none"
                      />
                      <select
                        value={weightUnit}
                        onChange={(e) => setWeightUnit(e.target.value as 'g' | 'kg')}
                        className="h-12 px-4 rounded-xl border border-slate-300 bg-white text-sm font-bold text-slate-900"
                        aria-label="Weight unit"
                      >
                        <option value="g">Grams (g)</option>
                        <option value="kg">Kilograms (kg)</option>
                      </select>
                    </div>
                  </div>
                </div>
              )}

              {/* Weighing Scale Precision Rounding */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Digital Scale Rounding Precision
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {PRECISION_OPTIONS.map((opt) => (
                    <button
                      key={opt.step}
                      type="button"
                      onClick={() => setRoundingStep(opt.step)}
                      className={`h-8 px-3 rounded-lg text-xs font-semibold border transition-colors ${
                        roundingStep === opt.step
                          ? 'bg-slate-900 border-slate-900 text-white'
                          : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Large Clear Operator Result Display */}
              <div className="rounded-xl border border-[#D5A642]/50 bg-[#F5EDD6]/60 p-5 grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#174D35]">
                    {roundingStep === 0 ? 'Exact Weight' : `Scale Weight (${roundingStep}g step)`}
                  </p>
                  <p className="text-4xl font-bold font-mono tabular-nums text-[#252B27] mt-1">
                    {formatNumberIN(calculation.roundedGrams, roundingStep === 0 ? 2 : 0)} <span className="text-xl font-semibold text-[#5A635C]">g</span>
                  </p>
                  <p className="text-xs font-mono text-[#5A635C] mt-1">
                    = {(calculation.roundedGrams / 1000).toFixed(3)} kg
                    {roundingStep > 0 && (
                      <span className="ml-2 text-[#5A635C]/80">
                        (Exact: {calculation.exactGrams.toFixed(2)} g)
                      </span>
                    )}
                  </p>
                </div>

                <div className="sm:text-right border-t sm:border-t-0 sm:border-l border-[#D5A642]/40 pt-3 sm:pt-0 sm:pl-4">
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#174D35]">
                    {direction === 'amount_to_weight' && roundingStep > 0
                      ? 'Price for Scale Weight'
                      : 'Calculated Bill Amount'}
                  </p>
                  <p className="text-4xl font-bold font-mono tabular-nums text-[#174D35] mt-1">
                    {formatINR(direction === 'amount_to_weight' && roundingStep === 0 ? calculation.exactPrice : calculation.roundedPrice)}
                  </p>
                  <p className="text-xs text-[#5A635C] mt-1 font-mono">
                    {direction === 'amount_to_weight'
                      ? `${amountInput || 0} / ${pricePerKg} × 1000`
                      : `${calculation.exactGrams.toFixed(0)}g / 1000 × ${pricePerKg}`}
                  </p>
                </div>
              </div>

              {/* Direct POS Integration Button */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <p className="text-xs text-[#5A635C]">
                  Adds <strong className="text-[#252B27]">{selectedProduct.english_name}</strong> directly into the active POS cart without altering product price.
                </p>
                <button
                  type="button"
                  disabled={!calculation.valid || selectedProduct.stock_quantity <= 0}
                  onClick={handleSendToPos}
                  className="inline-flex items-center justify-center gap-2 h-12 px-6 rounded-xl bg-[#174D35] hover:bg-[#113B29] disabled:opacity-50 text-white text-sm font-bold shadow-sm w-full sm:w-auto"
                >
                  <ShoppingCart className="w-4 h-4" />
                  Add to POS Bill
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      <BarcodeScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={handleBarcodeMatch}
        title="Scan Weight-Based Product"
        subtitle="Scan product barcode to load its per-kg store price"
      />
    </div>
  );
}
