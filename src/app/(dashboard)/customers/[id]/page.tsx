import CustomerLedgerView from '@/components/ledger/CustomerLedgerView'

interface PageProps {
  params: Promise<{ id: string }>
}

// כרטסת הלקוח: חיובים מול תשלומים, יתרות וגיול
export default async function CustomerLedgerPage({ params }: PageProps) {
  const { id } = await params
  return <CustomerLedgerView customerId={id} />
}
