'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';
import { X, Sparkles, Loader2, Wand2 } from 'lucide-react';
import { AnalyzeBusinessResponse, BusinessProfile } from '@/types/popup';

interface CustomBusinessModalProps {
  open: boolean;
  city: string;
  initialProfile?: BusinessProfile | null;
  onClose: () => void;
  onAnalyzed: (res: AnalyzeBusinessResponse) => void;
}

const INSPIRATION_PRESETS = [
  {
    name: '手工现烤贝果车',
    desc: '主打低糖现烤贝果配奶油奶酪抹酱，客单价 28-40 元，早高峰瞄准通勤白领早餐刚需，午后想做年轻文艺客群下午茶，怕大雨。',
  },
  {
    name: '精酿微醺移动吧',
    desc: '鲜打果味精酿和无酒精特调，客单价 45-68 元，主攻周五周末晚间 18-23 点年轻社交、滨河露营与 Livehouse 周边，需要高停留时长。',
  },
  {
    name: '宠物鲜食冰激凌车',
    desc: '面向养宠年轻人的狗爪冰激凌与宠物冻干零食，客单价 35-55 元，周末节假日公园草坪和宠物友好街区转化最高，户外天气敏感。',
  },
];

export function CustomBusinessModal({
  open,
  city,
  initialProfile,
  onClose,
  onAnalyzed,
}: CustomBusinessModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName(initialProfile?.label || '');
      setDesc(initialProfile?.customDescription || '');
      setError(null);
    }
  }, [open, initialProfile]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.setAttribute('closedby', 'any');
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;
    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e: PointerEvent) => { pressedOutside = isOutside(e); };
    const onUp = (e: PointerEvent) => { if (pressedOutside && isOutside(e)) dialog.close(); };
    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !desc.trim()) {
      setError('请填写业态名称和一段业态描述');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/analyze-business', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), description: desc.trim(), city }),
      });
      if (!res.ok) throw new Error(`请求失败 HTTP ${res.status}`);
      const data = (await res.json()) as AnalyzeBusinessResponse;
      onAnalyzed(data);
      onClose();
    } catch (err) {
      setError((err as Error).message || '分析失败，请重试');
    } finally {
      setLoading(false);
    }
  };

  return (
    <dialog ref={dialogRef} aria-labelledby="custom-biz-title" onClose={onClose}>
      <div className="surface-modal rounded-2xl overflow-hidden text-slate-100">
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-white/[0.07] bg-white/[0.015]">
          <div>
            <h1 id="custom-biz-title" className="text-[15px] font-semibold text-slate-50 flex items-center gap-2 tracking-tight">
              <span className="w-6 h-6 rounded-md bg-violet-500/18 border border-violet-400/35 flex items-center justify-center shrink-0">
                <Wand2 className="w-3.5 h-3.5 text-violet-300" />
              </span>
              <span>AI 自定义业态建模</span>
            </h1>
            <p className="text-[12px] text-slate-400 mt-1">
              输入任意餐饮 / 零售 / 快闪业态，由 DeepSeek 自动推导高德竞品口径与早午晚载体权重
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭窗口"
            className="p-1.5 rounded-lg hover:bg-white/[0.07] text-slate-400 hover:text-slate-100 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {/* Inspiration Chips */}
          <div>
            <div className="text-[11px] text-slate-400 mb-2">灵感示例（点击快速填入）</div>
            <div className="flex flex-wrap gap-1.5">
              {INSPIRATION_PRESETS.map((item) => (
                <button
                  key={item.name}
                  type="button"
                  onClick={() => {
                    setName(item.name);
                    setDesc(item.desc);
                    setError(null);
                  }}
                  className="text-[11px] px-2.5 py-1 rounded-md bg-white/[0.04] hover:bg-violet-500/16 border border-white/[0.08] hover:border-violet-400/40 text-slate-300 hover:text-violet-100 cursor-pointer"
                >
                  {item.name}
                </button>
              ))}
            </div>
          </div>

          <label className="block space-y-1.5">
            <span className="text-[12px] font-medium text-slate-200">业态名称</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如：手工现烤贝果车 / 泰式手打柠檬茶 / 潮玩扭蛋快闪"
              maxLength={40}
              required
              autoFocus
              className="w-full bg-[#090d14] border border-white/[0.1] focus:border-sky-400/55 rounded-xl px-3.5 py-2.5 text-[13px] text-slate-50 placeholder:text-slate-500 transition-colors"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-[12px] font-medium text-slate-200">业态描述与经营特征</span>
            <textarea
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
              placeholder="描述产品卖点、客单价区间、目标客群、主攻时段、是否怕雨等，越具体选点越精准..."
              rows={4}
              maxLength={500}
              required
              className="w-full bg-[#090d14] border border-white/[0.1] focus:border-sky-400/55 rounded-xl px-3.5 py-2.5 text-[13px] text-slate-50 placeholder:text-slate-500 resize-none leading-relaxed transition-colors"
            />
          </label>

          {error && (
            <p className="text-[12px] text-rose-200 bg-rose-500/12 border border-rose-400/30 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/[0.06]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-slate-300 text-[12px] font-medium cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-100 hover:bg-white disabled:opacity-50 text-[#070a10] text-[12px] font-semibold shadow-sm cursor-pointer"
            >
              {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              <span>{loading ? 'AI 建模与竞品分析中…' : `分析并生成${city}方案`}</span>
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
