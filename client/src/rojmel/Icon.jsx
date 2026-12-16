import { BookOpen, Users, Lock, BarChart3, Settings as Cog, ChevronLeft, ChevronRight, CalendarDays, Printer, Search, Plus, Trash2, Pin, Check, Download, Pencil, X, AlertTriangle, Camera, StickyNote, ArrowLeft, ChevronDown, LogOut, ArrowLeftRight, KeyRound, Wallet, UserRound, Truck } from 'lucide-react';

// Lucide outline icons, 16px, grey: used only where they add meaning (navigation, search, print, lock)
const MAP = { book: BookOpen, khata: Users, close: Lock, reports: BarChart3, set: Cog, prev: ChevronLeft, next: ChevronRight, cal: CalendarDays, print: Printer, search: Search, plus: Plus, trash: Trash2, pin: Pin, check: Check, csv: Download, edit: Pencil, x: X, warn: AlertTriangle, camera: Camera, note: StickyNote, back: ArrowLeft, down: ChevronDown, out: LogOut, swap: ArrowLeftRight, key: KeyRound, cash: Wallet, customer: UserRound, supplier: Truck, lock: Lock };
export default function Icon({ n, size = 16, className = '', ...rest }) {
  const C = MAP[n]; if (!C) return null;
  return <C size={size} strokeWidth={1.75} className={'rj-i ' + className} aria-hidden="true" {...rest} />;
}
