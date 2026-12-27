import type { AccentStyleId } from '../types/receipt';

interface ReceiptAccentProps {
  accent: AccentStyleId;
  /** 紧凑模式用于打印机内纸面实时预览 */
  compact?: boolean;
}

/**
 * 渲染四款复古贴纸的纯矢量 SVG（纸面与设置面板图标共用，保证零图片开销与完全一致）
 */
function StickerGraphic({
  kind,
  size,
  withBackdrop = false,
}: {
  kind: 'star' | 'coffee' | 'cat' | 'clover';
  size: number;
  withBackdrop?: boolean;
}) {
  if (kind === 'star') {
    return (
      <svg viewBox="0 0 48 48" width={size} height={size}>
        {withBackdrop && <circle cx="24" cy="24" r="22" fill="#FFF4F0" />}
        <circle cx="24" cy="24" r="21" fill="none" stroke="currentColor" strokeWidth="2.4" />
        <circle cx="24" cy="24" r="16.5" fill="none" stroke="currentColor" strokeWidth="1" strokeDasharray="2 2.4" />
        <path
          d="M24 13.5l3.1 6.6 7.2.9-5.3 5 1.4 7.1L24 29.6l-6.4 3.5 1.4-7.1-5.3-5 7.2-.9z"
          fill="currentColor"
        />
      </svg>
    );
  }
  if (kind === 'coffee') {
    return (
      <svg viewBox="0 0 48 48" width={size} height={size}>
        <circle cx="24" cy="24" r="22" fill="#F7EBDD" stroke="#5B3B26" strokeWidth="2" />
        <path d="M14 20h17v8.5a7 7 0 0 1-7 7h-3a7 7 0 0 1-7-7z" fill="#8A5A3C" stroke="#4A2F1E" strokeWidth="1.6" />
        <path d="M31 22.5h2.2a3.3 3.3 0 0 1 0 6.6H30.6" fill="none" stroke="#4A2F1E" strokeWidth="1.8" />
        <path d="M19 11.5c-1.4 1.6 1.4 2.6 0 4.6M24 10.5c-1.4 1.6 1.4 2.8 0 5M29 11.5c-1.4 1.6 1.4 2.6 0 4.6" fill="none" stroke="#8A5A3C" strokeWidth="1.5" strokeLinecap="round" />
        <path d="M16.5 22.5h12" stroke="#C8946B" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }
  if (kind === 'cat') {
    return (
      <svg viewBox="0 0 48 48" width={size} height={size}>
        <circle cx="24" cy="24" r="22" fill="#FFF6E5" stroke="#2D2A26" strokeWidth="2" />
        <path d="M13 31c0-7 4.6-12 11-12s11 5 11 12c0 2.8-4.8 4.5-11 4.5S13 33.8 13 31z" fill="#F1A660" stroke="#2D2A26" strokeWidth="1.6" />
        <path d="M14.5 23.5L13.5 13l7.2 6M33.5 23.5l1-10.5-7.2 6" fill="#F1A660" stroke="#2D2A26" strokeWidth="1.6" strokeLinejoin="round" />
        <circle cx="20" cy="27" r="1.5" fill="#2D2A26" />
        <circle cx="28" cy="27" r="1.5" fill="#2D2A26" />
        <path d="M22.6 30.2l1.4 1.1 1.4-1.1" fill="none" stroke="#2D2A26" strokeWidth="1.3" strokeLinecap="round" />
        <path d="M11 28.5l5 .8M11 31.5l5-.2M37 28.5l-5 .8M37 31.5l-5-.2" stroke="#2D2A26" strokeWidth="1" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 48 48" width={size} height={size}>
      <circle cx="24" cy="24" r="22" fill="#EDF6EC" stroke="#2E6B47" strokeWidth="2" />
      <circle cx="19" cy="18.5" r="5.6" fill="#5DAE72" stroke="#2E6B47" strokeWidth="1.5" />
      <circle cx="29" cy="18.5" r="5.6" fill="#6EBE81" stroke="#2E6B47" strokeWidth="1.5" />
      <circle cx="19" cy="27.5" r="5.6" fill="#6EBE81" stroke="#2E6B47" strokeWidth="1.5" />
      <circle cx="29" cy="27.5" r="5.6" fill="#5DAE72" stroke="#2E6B47" strokeWidth="1.5" />
      <path d="M24 25c0 5 1.8 9.2 4.8 11.5" fill="none" stroke="#2E6B47" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/**
 * 小票顶部的纸胶带或贴纸装饰（纯 SVG / CSS 绘制，不引入图片资源）
 */
export function ReceiptAccent({ accent, compact }: ReceiptAccentProps) {
  if (accent === 'none') return null;

  if (accent.startsWith('tape-')) {
    return (
      <span
        className={`receipt-accent receipt-tape receipt-tape--${accent.slice(5)} ${compact ? 'is-compact' : ''}`}
        aria-hidden="true"
      />
    );
  }

  const kind = accent.slice(8) as 'star' | 'coffee' | 'cat' | 'clover';
  const size = compact ? 28 : kind === 'star' ? 46 : 44;

  return (
    <span
      className={`receipt-accent receipt-sticker receipt-sticker--${kind} ${compact ? 'is-compact' : ''}`}
      aria-hidden="true"
    >
      <StickerGraphic kind={kind} size={size} />
    </span>
  );
}

/**
 * 设置面板与编辑条里使用的装饰微型图标，一眼区分各种贴纸与胶带
 */
export function AccentOptionIcon({ accent }: { accent: AccentStyleId }) {
  if (accent.startsWith('sticker-')) {
    const kind = accent.slice(8) as 'star' | 'coffee' | 'cat' | 'clover';
    return (
      <span className={`accent-chip__svg accent-chip__svg--${kind}`} aria-hidden="true">
        <StickerGraphic kind={kind} size={17} withBackdrop={kind === 'star'} />
      </span>
    );
  }
  return <span className="accent-chip__dot" aria-hidden="true" />;
}
