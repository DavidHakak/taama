import type { PushRecipient } from '@/components/shop-admin/types'
import { isStaff, loadAccountReach } from '@/utils/account-reach'
import BroadcastComposer from './BroadcastComposer'

export const revalidate = 0

export default async function BroadcastPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const [{ accounts }, { to }] = await Promise.all([loadAccountReach(), searchParams])

  // Only people a push can actually reach right now.
  const recipients: PushRecipient[] = accounts
    .filter((a) => !a.is_blocked && a.pushDevices > 0)
    .map((a) => ({
      id: a.id,
      name: a.full_name || a.email,
      phone: a.phone,
      email: a.email,
      isStaff: isStaff(a),
      pushDevices: a.pushDevices,
      hasApp: !!a.app,
      personalOptOut: a.personalOptOut,
      broadcastOptOut: a.broadcastOptOut,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'he'))

  const customers = accounts.filter((a) => !isStaff(a))
  const summary = {
    customers: customers.length,
    customersWithApp: customers.filter((a) => a.app).length,
    customersWithPush: customers.filter((a) => a.pushDevices > 0).length,
  }

  // `?to=<id>[,<id>…]` opens the composer with those customers picked.
  const initialSelected = (Array.isArray(to) ? to : (to ?? '').split(',')).filter(Boolean)

  return (
    <BroadcastComposer
      // A new `?to=` must reset the picker, not be ignored by kept state.
      key={initialSelected.join(',')}
      recipients={recipients}
      summary={summary}
      initialSelected={initialSelected}
    />
  )
}
