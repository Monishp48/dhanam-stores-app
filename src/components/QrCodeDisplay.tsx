import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { resolveApiUrl } from '../lib/api';

interface QrCodeDisplayProps {
  value?: string;
  src?: string;
  size?: number;
  label?: string;
  merchantName?: string;
}

export function QrCodeDisplay({ value = '', src, size = 180, label, merchantName }: QrCodeDisplayProps) {
  const [dataUrl, setDataUrl] = useState<string>('');
  const [err, setErr] = useState<string>('');
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [src]);

  useEffect(() => {
    let active = true;
    if (!value) {
      setDataUrl('');
      return;
    }
    QRCode.toDataURL(value, {
      width: size,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => {
        if (active) {
          setDataUrl(url);
          setErr('');
        }
      })
      .catch(() => {
        if (active) setErr('Could not render QR code.');
      });
    return () => {
      active = false;
    };
  }, [value, size]);

  if (src && !imgFailed) {
    return (
      <div className="inline-flex flex-col items-center">
        <img
          src={resolveApiUrl(src)}
          alt={merchantName ? `${merchantName} Paytm UPI QR` : label || 'Official Store UPI Payment QR Code'}
          style={{ width: size, maxWidth: '100%' }}
          onError={() => setImgFailed(true)}
          className="rounded-xl border border-slate-200 bg-white object-contain shadow-xs"
        />
        {merchantName && <span className="mt-1.5 text-xs font-bold text-slate-900">{merchantName}</span>}
        {label && <span className="mt-0.5 text-xs text-slate-600 font-mono">{label}</span>}
      </div>
    );
  }

  if (!value) return null;
  if (err) return <p className="text-xs text-red-600">{err}</p>;
  if (!dataUrl) {
    return (
      <div
        className="bg-slate-100 rounded-lg animate-pulse mx-auto"
        style={{ width: size, height: size }}
      />
    );
  }

  return (
    <div className="inline-flex flex-col items-center">
      <img
        src={dataUrl}
        alt={label || 'UPI Payment QR Code'}
        width={size}
        height={size}
        className="rounded-lg border border-slate-200 bg-white"
      />
      {merchantName && <span className="mt-1.5 text-xs font-bold text-slate-900">{merchantName}</span>}
      {label && <span className="mt-1 text-xs text-slate-500 font-mono">{label}</span>}
    </div>
  );
}
