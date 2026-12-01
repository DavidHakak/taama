import OrderBuilder from '@/components/OrderBuilder'

interface PageProps {
  searchParams: Promise<{ customer?: string }>
}

// ?customer=<id>: אירוע חדש שנפתח מכרטסת הלקוח, עם הלקוח כבר בחור
export default async function NewOrderPage({ searchParams }: PageProps) {
  const { customer } = await searchParams
  return <OrderBuilder initialCustomerId={customer} />
}
