import {
  ArrowLeftRight,
  Award,
  Calculator,
  CalendarClock,
  Landmark,
  LayoutDashboard,
  RefreshCw,
  Repeat,
  Scale,
  Settings,
  Shield,
  Tags,
  TrendingUp,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

export interface NavItem {
  to:
    | '/'
    | '/cashflow'
    | '/transactions'
    | '/recurring'
    | '/accounts'
    | '/investments'
    | '/equity'
    | '/pension'
    | '/tax'
    | '/scenarios'
    | '/sources'
    | '/rules'
    | '/settings'
  label: string
  icon: LucideIcon
  keywords: ReadonlyArray<string>
  /** Keeps route searchable in ⌘K and preserves page title without crowding the sidebar. */
  hiddenFromSidebar?: boolean
}

export interface NavGroup {
  label: string
  items: ReadonlyArray<NavItem>
}

export const NAV_GROUPS: ReadonlyArray<NavGroup> = [
  {
    label: 'יום־יום',
    items: [
      {
        to: '/',
        label: 'סקירה',
        icon: LayoutDashboard,
        keywords: ['בית', 'ראשי', 'שווי נקי', 'overview', 'home', 'dashboard'],
      },
      {
        to: '/cashflow',
        label: 'תזרים חודשי',
        icon: CalendarClock,
        keywords: ['תזרים', 'תקציב', 'הוצאות', 'הכנסות', 'מעטפות', 'cashflow'],
      },
      {
        to: '/transactions',
        label: 'תנועות',
        icon: ArrowLeftRight,
        keywords: ['עסקאות', 'חיובים', 'יומן', 'transactions', 'ledger'],
      },
      {
        to: '/recurring',
        label: 'מנויים וקבועים',
        icon: Repeat,
        keywords: ['מנויים', 'קבועים', 'הוראות קבע', 'recurring', 'subscriptions'],
      },
    ],
  },
  {
    label: 'הון ותכנון',
    items: [
      {
        to: '/accounts',
        label: 'נכסים וחשבונות',
        icon: Landmark,
        keywords: [
          'בנק',
          'אשראי',
          'עו״ש',
          'יתרות',
          'נכסים',
          'דירה',
          'משכנתא',
          'הלוואה',
          'accounts',
          'cards',
          'assets',
        ],
      },
      {
        to: '/investments',
        label: 'השקעות',
        icon: TrendingUp,
        keywords: ['תיק', 'מניות', 'ibkr', 'investments', 'portfolio'],
      },
      {
        to: '/equity',
        label: 'מניות עובדים',
        icon: Award,
        keywords: ['אופציות', 'rsu', 'schwab', '102', 'equity', 'vesting'],
      },
      {
        to: '/pension',
        label: 'פנסיה וגמל',
        icon: Shield,
        keywords: ['השתלמות', 'מסלקה', 'קופות', 'pension', 'provident'],
      },
      {
        to: '/tax',
        label: 'מס ושכר',
        icon: Calculator,
        keywords: [
          'מס',
          'שכר',
          'תלוש',
          'נקודות זיכוי',
          'ברוטו',
          'נטו',
          'מס יסף',
          'tax',
          'salary',
          'payslip',
        ],
      },
      {
        to: '/scenarios',
        label: 'השוואות',
        icon: Scale,
        keywords: ['תרחישים', 'תחזית', 'סימולציה', 'scenarios', 'planning'],
      },
    ],
  },
  {
    label: 'ניהול',
    items: [
      {
        to: '/sources',
        label: 'מקורות וסנכרון',
        icon: RefreshCw,
        keywords: ['סנכרון', 'ייבוא', 'בנקים', 'חיבורים', 'sources', 'sync'],
      },
      {
        to: '/rules',
        label: 'כללי סיווג',
        icon: Tags,
        keywords: ['קטגוריות', 'כללים', 'סיווג', 'rules', 'categories'],
        hiddenFromSidebar: true,
      },
      {
        to: '/settings',
        label: 'הגדרות',
        icon: Settings,
        keywords: ['העדפות', 'גיבוי', 'ערכת נושא', 'settings', 'preferences'],
      },
    ],
  },
]

export const ALL_NAV_ITEMS: ReadonlyArray<NavItem> = NAV_GROUPS.flatMap(
  (group) => group.items,
)
