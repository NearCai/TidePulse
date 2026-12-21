'use client';

import { useEffect, useRef } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { X, ExternalLink, Navigation, CheckCircle2, AlertTriangle, Loader2 } from 'lucide-react';
import { PersonalMapResult } from '@/types/popup';

interface PersonalMapModalProps {
  open: boolean;
  loading: boolean;
  result: PersonalMapResult | null;
  onClose: () => void;
}

export function PersonalMapModal({ open, loading, result, onClose }: PersonalMapModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.setAttribute('closedby', 'any');
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;

    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) dialog.close();
    };
    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, []);

  const targetUrl = result?.mapUrl || result?.routeNaviUrl || 'https://uri.amap.com';

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="personal-map-title"
      onClose={onClose}
    >
      <div className="surface-modal rounded-2xl overflow-hidden text-slate-100">
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-white/[0.07] bg-white/[0.015]">
          <div>
            <h1 id="personal-map-title" className="text-[15px] font-semibold text-slate-50 flex items-center gap-2 tracking-tight">
              <span className="w-6 h-6 rounded-md bg-sky-400/15 border border-sky-400/35 flex items-center justify-center shrink-0">
                <Navigation className="w-3.5 h-3.5 text-sky-300" />
              </span>
              <span>高德专属出摊地图 · MCP 2.0</span>
            </h1>
            <p className="text-[12px] text-slate-400 mt-1">
              已自动对齐真实高德 poiId，手机扫码即可唤起高德 App 按序出摊
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭弹窗"
            className="p-1.5 rounded-lg hover:bg-white/[0.07] text-slate-400 hover:text-slate-100 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5">
          {loading ? (
            <div className="py-12 flex flex-col items-center gap-3 text-sky-300 text-[13px]">
              <Loader2 className="w-6 h-6 animate-spin" />
              <span>正在对齐高德 poiId 并调用 MCP 2.0 专属地图...</span>
            </div>
          ) : result ? (
            <div className="grid grid-cols-1 md:grid-cols-[200px_1fr] gap-5 items-start">
              <div className="flex flex-col items-center gap-2 bg-white p-3.5 rounded-xl shadow-lg">
                {result.qrCodeUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={result.qrCodeUrl}
                    alt="高德官方专属地图二维码"
                    className="w-[168px] h-[168px] object-contain"
                  />
                ) : (
                  <QRCodeSVG value={targetUrl} size={168} level="M" />
                )}
                <span className="text-[11px] font-medium text-slate-700">
                  {result.qrCodeUrl ? '高德官方二维码' : '扫码唤起高德导航'}
                </span>
              </div>

              <div className="space-y-3 min-w-0">
                <div className="flex items-center gap-2.5 text-[11px]">
                  {result.source === 'mcp_live' ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/14 text-emerald-300 border border-emerald-400/30 font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5" /> 专属地图已生成
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/14 text-amber-200 border border-amber-400/30 font-medium">
                      <AlertTriangle className="w-3.5 h-3.5" /> URI 多点导航就绪
                    </span>
                  )}
                  <span className="text-slate-500 font-mono-num">{result.telemetry.latencyMs}ms</span>
                </div>

                {result.rawSummary && (
                  <p className="text-[12px] text-slate-300 bg-[#090d14] border border-white/[0.06] rounded-lg px-3 py-2.5 leading-relaxed">
                    {result.rawSummary}
                  </p>
                )}

                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-slate-400">单段高德导航直达</div>
                  {result.stopLinks.map((link) => (
                    <a
                      key={link.slotId}
                      href={link.naviUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#090d14] hover:bg-white/[0.05] border border-white/[0.075] text-[12px] transition-colors"
                    >
                      <div className="min-w-0 flex items-center gap-2">
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-white/[0.07] text-sky-300 shrink-0">
                          {link.slotLabel}
                        </span>
                        <span className="text-slate-100 truncate">{link.name}</span>
                        {link.poiId && (
                          <span className="text-[10px] text-slate-500 font-mono-num shrink-0 hidden sm:inline">
                            {link.poiId}
                          </span>
                        )}
                      </div>
                      <ExternalLink className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    </a>
                  ))}
                </div>

                <a
                  href={targetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-slate-100 hover:bg-white text-[#070a10] font-semibold text-[12px] transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>在浏览器 / 高德 App 打开全程导航</span>
                </a>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </dialog>
  );
}
