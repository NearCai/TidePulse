import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: '逐潮 TidePulse — 城市流动商业分时追流与空间智能调度官',
  description:
    '2026 高德空间智能开发者大赛「探图者计划」V2 形式 B 作品：深度融合高德千舆 MCP、MCP Server 2.0、驾车 v5 实时路况与 JS API 2.0 3D 的动态追流与应急调度平台。',
};

export const viewport: Viewport = {
  themeColor: '#070B14',
  colorScheme: 'dark',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="zh-CN" className="dark">
      <head>
        <meta name="color-scheme" content="dark" />
      </head>
      <body className="bg-[var(--bg-canvas)] text-slate-100 antialiased overflow-hidden selection:bg-cyan-500/30 selection:text-cyan-100">
        {children}
      </body>
    </html>
  );
}
