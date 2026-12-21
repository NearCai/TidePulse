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
      <div className="glass-panel rounded-2xl border border-slate-600/70 shadow-2xl overflow-hidden text-slate-100">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-700/60 bg-slate-950/60">
          <div>
            <h1 id="personal-map-title" className="text-base font-bold text-white flex items-center gap-2">
              <Navigation className="w-4 h-4 text-cyan-400" />
              <span>逐潮 · 高德专属出摊地图（MCP 2.0）</span>
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">
              已自动解析真实高德 poiId · 手机扫码即可唤起高德 App 按序出摊
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭弹窗"
            className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5">
          {loading ? (
            <div className="py-12 flex flex-col items-center gap-3 text-cyan-300 text-sm">
              <Loader2 className="w-7 h-7 animate-spin" />
              <span>正在对齐高德 poiId 并调用 MCP 2.0 / 千舆专属地图...</span>
            </div>
          ) : result ? (
            <div className="grid grid-cols-1 md:grid-cols-[204px_1fr] gap-5 items-start">
              <div className="flex flex-col items-center gap-2 bg-white p-3.5 rounded-xl">
                {result.qrCodeUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={result.qrCodeUrl}
                    alt="高德官方专属地图二维码"
                    className="w-[172px] h-[172px] object-contain"
                  />
                ) : (
                  <QRCodeSVG value={targetUrl} size={172} level="M" />
                )}
                <span className="text-[11px] font-semibold text-slate-800">
                  {result.qrCodeUrl ? '高德官方二维码' : '扫码唤起高德导航'}
                </span>
              </div>

              <div className="space-y-3 min-w-0">
                <div className="flex items-center gap-2 text-xs">
                  {result.source === 'mcp_live' ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-semibold">
                      <CheckCircle2 className="w-3.5 h-3.5" /> 专属地图生成成功
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 font-semibold">
                      <AlertTriangle className="w-3.5 h-3.5" /> 官方 URI 多点导航就绪
                    </span>
                  )}
                  <span className="text-slate-400 tabular-nums">{result.telemetry.latencyMs}ms</span>
                </div>

                {result.rawSummary && (
                  <p className="text-xs text-slate-300 bg-slate-950/60 rounded-lg p-2.5 leading-relaxed">
                    {result.rawSummary}
                  </p>
                )}

                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-400">单段一键高德导航</div>
                  {result.stopLinks.map((link) => (
                    <a
                      key={link.slotId}
                      href={link.naviUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-950/65 hover:bg-slate-800/80 border border-slate-700/70 text-xs transition"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-cyan-300 mr-1.5">[{link.slotLabel}]</span>
                        <span className="text-white truncate">{link.name}</span>
                        {link.poiId && (
                          <span className="ml-2 text-[9px] text-slate-500 font-mono">{link.poiId}</span>
                        )}
                      </div>
                      <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    </a>
                  ))}
                </div>

                <a
                  href={targetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-bold text-xs transition"
                >
                  <ExternalLink className="w-4 h-4" />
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
