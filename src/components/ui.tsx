import React from 'react';
import {
  Activity, AlertCircle, AlertTriangle, Anchor, ArrowLeft, ArrowLeftRight, ArrowRight, ArrowUpDown,
  Award, Bell, BellOff, BellRing, BookOpen, Bookmark, BookmarkCheck, Calculator, Camera, Castle, Check, CheckCircle, CheckCircle2,
  CheckSquare, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Circle, CircleCheck, CircleDot, Clock, Coins,
  Columns, Columns3, Compass, Copy, CopyCheck, Crosshair, Crown, Database, Disc3, Download, Edit2, Edit3,
  Eye, EyeOff, FastForward, Feather, FileCheck2, FileCode, FileText, FileUp, Flag, Flame, FolderOpen, Forward,
  Gamepad2, Gauge, Gem, Gift, GitBranch, GraduationCap, Grid3x3, Hammer, HardDrive, Heart, HelpCircle,
  Home, ImagePlus, Images, Key, LayoutGrid, LibraryBig, Lightbulb, Link2, ListChecks, Loader, Lock,
  LockOpen, LogIn, Maximize, Maximize2, Medal, MessageSquare, Minimize, Minimize2, Minus, Monitor,
  Moon, Music, Palette, Pause, PenLine, Play, Plus, PlusCircle, Printer, RefreshCw, Rocket,
  RotateCcw, RotateCw, Save, ScanText, Search, Settings, Share2, Shield, ShieldOff, Shuffle,
  SkipForward, SlidersHorizontal, Smartphone, Snowflake, Sparkles, Square, Star, Sun, Swords, Table, Tag, Target,
  ThumbsDown, ThumbsUp, Timer, Trash2, Trophy, TvMinimalPlay, Type, User, UserCheck, Volume2,
  VolumeX, WandSparkles, X, XCircle, Zap,
} from 'lucide-react';

const ICON_MAP: Record<string, React.ComponentType<any>> = {
  Activity, AlertCircle, AlertTriangle, Anchor, ArrowLeft, ArrowLeftRight, ArrowRight, ArrowUpDown,
  Award, Bell, BellOff, BellRing, BookOpen, Bookmark, BookmarkCheck, Calculator, Camera, Castle, Check, CheckCircle, CheckCircle2,
  CheckSquare, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Circle, CircleCheck, CircleDot, Clock, Coins,
  Columns, Columns3, Compass, Copy, CopyCheck, Crosshair, Crown, Database, Disc3, Download, Edit2, Edit3,
  Eye, EyeOff, FastForward, Feather, FileCheck2, FileCode, FileText, FileUp, Flag, Flame, FolderOpen, Forward,
  Gamepad2, Gauge, Gem, Gift, GitBranch, GraduationCap, Grid3x3, Hammer, HardDrive, Heart, HelpCircle,
  Home, ImagePlus, Images, Key, LayoutGrid, LibraryBig, Lightbulb, Link2, ListChecks, Loader, Lock,
  LockOpen, LogIn, Maximize, Maximize2, Medal, MessageSquare, Minimize, Minimize2, Minus, Monitor,
  Moon, Music, Palette, Pause, PenLine, Play, Plus, PlusCircle, Printer, RefreshCw, Rocket,
  RotateCcw, RotateCw, Save, ScanText, Search, Settings, Share2, Shield, ShieldOff, Shuffle,
  SkipForward, SlidersHorizontal, Smartphone, Snowflake, Sparkles, Square, Star, Sun, Swords, Table, Tag, Target,
  ThumbsDown, ThumbsUp, Timer, Trash2, Trophy, TvMinimalPlay, Type, User, UserCheck, Volume2,
  VolumeX, WandSparkles, X, XCircle, Zap,
};

export const Icon = React.memo(function Icon({
  name,
  strokeWidth = 2.35,
  duotone = false,
  ...props
}: {
  name: string;
  size?: number;
  className?: string;
  style?: React.CSSProperties;
  strokeWidth?: number;
  duotone?: boolean;
}) {
  const IconComponent = ICON_MAP[name] || Circle;
  return (
    <IconComponent
      strokeWidth={strokeWidth}
      {...(duotone ? { fill: 'currentColor', fillOpacity: 0.18 } : {})}
      {...props}
    />
  );
});

interface BtnProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  children?: React.ReactNode;
  variant?: 'primary' | 'ghost' | 'outline' | 'accent' | 'danger';
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

export function Btn({
  children,
  onClick,
  variant = 'primary',
  className = '',
  disabled,
  type = 'button',
  size = 'md',
  style: propStyle,
  ...rest
}: BtnProps) {
  const base =
    'btn inline-flex items-center justify-center gap-2 font-display font-bold rounded-2xl whitespace-nowrap transition-transform duration-75 active:scale-[0.97] active:translate-y-[1px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgb(var(--color-primary))] focus-visible:ring-offset-1 disabled:opacity-40 disabled:pointer-events-none no-select cursor-pointer touch-manipulation';
  const sizes = {
    sm: 'px-4 py-2 text-sm',
    md: 'px-6 py-2.5 text-base',
    lg: 'px-7 py-3.5 text-lg',
    xl: 'px-10 py-4 text-2xl',
  };
  const variants = {
    primary: 'btn-primary-themed text-white border-b-[3px] border-black/25 hover:brightness-110 shadow-md',
    ghost: 'bg-[rgb(var(--c-surface2))] text-[rgb(var(--c-text))] border border-[rgb(var(--c-border))] border-b-[3px] hover:border-[rgb(var(--color-primary))]/60',
    outline: 'surface border-2 border-[rgb(var(--c-border))] border-b-[3px] text-[rgb(var(--c-text))] hover:border-[rgb(var(--color-primary))]',
    accent: 'btn-accent-themed text-slate-950 font-black border-b-[3px] border-amber-700/45 hover:brightness-105 shadow-md',
    danger: 'bg-rose-500/15 text-rose-400 font-bold border border-rose-500/35 border-b-[3px] hover:bg-rose-500/25',
  };

  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      style={propStyle}
      className={`${base} ${sizes[size]} ${variants[variant]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

export function IconBtn({
  name,
  onClick,
  title,
  active,
  className = '',
  iconSize = 20,
}: {
  name: string;
  onClick?: () => void;
  title?: string;
  active?: boolean;
  className?: string;
  iconSize?: number;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={`w-10 h-10 rounded-xl flex items-center justify-center border transition-transform duration-75 active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgb(var(--color-primary))] no-select cursor-pointer shrink-0 touch-manipulation ${
        active
          ? 'btn-primary-themed text-white border-black/20 border-b-2 shadow-xs'
          : 'bg-[rgb(var(--c-surface2))] border-[rgb(var(--c-border))]/70 text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))] hover:border-[rgb(var(--color-primary))]/50'
      } ${className}`}
    >
      <Icon name={name} size={iconSize} />
    </button>
  );
}

export function Spinner({ label, size = 'md' }: { label?: string; size?: 'sm' | 'md' | 'lg' }) {
  if (size === 'sm') {
    return (
      <div className="inline-flex items-center gap-2 text-[rgb(var(--c-muted))]">
        <div
          className="w-4 h-4 rounded-full border-2 border-[rgb(var(--c-border))] animate-spin"
          style={{ borderTopColor: 'rgb(var(--color-primary))' }}
        />
        {label && <span className="font-display text-xs">{label}</span>}
      </div>
    );
  }

  const dim = size === 'lg' ? 'w-14 h-14 border-4' : 'w-8 h-8 border-3';

  return (
    <div className="flex flex-col items-center justify-center gap-4 py-8 text-[rgb(var(--c-muted))]">
      <div
        className={`${dim} rounded-full border-[rgb(var(--c-border))] animate-spin`}
        style={{ borderTopColor: 'rgb(var(--color-primary))' }}
      />
      {label && <p className="font-display text-base md:text-lg">{label}</p>}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  children,
  title,
  maxW = 'max-w-2xl',
}: {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  title?: string;
  maxW?: string;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-black/78"
      style={{ height: 'var(--visual-height, 100dvh)' }}
      onClick={onClose}
    >
      <div
        onClick={e => e.stopPropagation()}
        className={`w-full ${maxW} surface rounded-3xl border border-[rgb(var(--c-border))] tile-shadow overflow-y-auto animate-pop`}
        style={{ maxHeight: 'calc(var(--visual-height, 100dvh) - 3rem)' }}
      >
        {title && (
          <div className="flex items-center justify-between px-6 py-4 border-b border-[rgb(var(--c-border))] sticky top-0 surface z-10">
            <h3 className="font-display text-xl">{title}</h3>
            <IconBtn name="X" onClick={onClose} />
          </div>
        )}
        <div className="p-6">{children}</div>
      </div>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block mb-2 font-display text-sm text-[rgb(var(--c-muted))]">{label}</span>
      {children}
    </label>
  );
}
