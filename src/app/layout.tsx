import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: '游击铺 PopUpPulse — 分时追流与动态空间调度官',
  description:
    '2026 高德空间智能开发者大赛「探图者计划」V2 形式 B 作品：基于高德千舆、MCP Server 2.0、Web 服务 API 与 JS API 2.0 3D 的流动商业动态追流与应急调度平台。',
};

export const viewport: Viewport = {
  themeColor: '#090E1A',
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
      <body className="bg-[#090E1A] text-slate-100 antialiased overflow-hidden selection:bg-cyan-500/30 selection:text-cyan-100">
        {children}
      </body>
    </html>
  );
}
