import React from 'react'
import CustomersTab from '@/components/shop-admin/CustomersTab'
import AdminPageClient from '@/components/shop-admin/AdminPageClient'
import type { RegisteredUser, RegisteredUsersStats } from '@/components/shop-admin/types'
import { isStaff, loadAccountReach, type InstallRow } from '@/utils/account-reach'
import { UserCog } from 'lucide-react'

export const revalidate = 0

const DAY_MS = 24 * 60 * 60 * 1000

/** Install and push totals for customers; the staff's own devices stay out. */
function customerStats(accounts: RegisteredUser[], installs: InstallRow[]): RegisteredUsersStats {
  const staffIds = new Set(accounts.filter(isStaff).map((u) => u.id))
  const customers = accounts.filter((u) => !staffIds.has(u.id))
  const customerInstalls = installs.filter((i) => !i.userId || !staffIds.has(i.userId))
  const activeSince = Date.now() - 30 * DAY_MS

  return {
    customers: customers.length,
    customersWithApp: customers.filter((u) => u.app).length,
    customersWithPush: customers.filter((u) => u.pushDevices > 0).length,
    appDevices: customerInstalls.length,
    guestAppDevices: customerInstalls.filter((i) => !i.userId).length,
    activeAppDevices30d: customerInstalls.filter((i) => i.lastSeenAt.getTime() >= activeSince).length,
  }
}

export default async function RegisteredUsersPage() {
  const { accounts, installs } = await loadAccountReach()

  return (
    <AdminPageClient
      title="משתמשים רשומים וחסימות"
      subtitle="כל מי שנרשם לאתר: הרשאות, פרטי קשר, אפליקציה, התראות וחסימה מהזמנה בחנות"
      icon={<UserCog className="h-6 w-6 text-amber-500" />}
    >
      <CustomersTab customers={accounts} stats={customerStats(accounts, installs)} />
    </AdminPageClient>
  )
}
