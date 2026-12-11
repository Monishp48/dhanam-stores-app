import { useEffect, useRef, useState } from 'react';
import JsBarcode from 'jsbarcode';
import type { BarcodeFormat } from '../types';
import { detectBarcodeFormat, isValidEan13 } from '../lib/barcode';

interface BarcodeDisplayProps {
  value: string;
  format?: BarcodeFormat;
  height?: number;
  width?: number;
  fontSize?: number;
  displayValue?: boolean;
  className?: string;
}

export function BarcodeDisplay({
  value,
  format,
  height = 42,
  width = 1.5,
  fontSize = 11,
  displayValue = true,
  className = '',
}: BarcodeDisplayProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [error, setError] = useState('');

  const resolvedFormat: BarcodeFormat = format
    ? format === 'EAN13' && !isValidEan13(value)
      ? 'EAN13'
      : format
    : detectBarcodeFormat(value);

  useEffect(() => {
    setError('');
    if (!svgRef.current || !value) return;
    try {
      JsBarcode(svgRef.current, value.trim(), {
        format: resolvedFormat,
        width,
        height,
        displayValue,
        font: 'JetBrains Mono, monospace',
        fontSize,
        margin: 4,
        background: '#ffffff',
        lineColor: '#0f172a',
      });
    } catch (err: any) {
      setError(err?.message || `Invalid ${resolvedFormat} barcode`);
    }
  }, [value, resolvedFormat, height, width, fontSize, displayValue]);

  if (!value) {
    return <span className="text-xs text-slate-400">No barcode</span>;
  }

  if (error) {
    return (
      <div className="rounded border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] text-rose-700">
        {error} ({value})
      </div>
    );
  }

  return (
    <svg
      ref={svgRef}
      className={`max-w-full h-auto ${className}`}
      aria-label={`Barcode ${value} (${resolvedFormat})`}
    />
  );
}
