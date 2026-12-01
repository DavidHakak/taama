import BillingSettingsForm from '@/components/ledger/BillingSettingsForm'

// הגדרות עסק ומע"מ (למנהל בלבד — הבדיקה בתוך הטופס, והכתיבה חסומה ב-RLS)
export default function BillingSettingsPage() {
  return <BillingSettingsForm />
}
