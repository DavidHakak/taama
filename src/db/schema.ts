import { pgTable, uuid, text, numeric, timestamp, integer, date, boolean, pgView, primaryKey } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'

export const ingredients = pgTable('ingredients', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  unit: text('unit').notNull(),
  cost_per_unit: numeric('cost_per_unit', { precision: 10, scale: 2 }).notNull().default('0.00'),
  category: text('category').notNull().default('אחר'),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
})

export const dishes = pgTable('dishes', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  category: text('category'),
  // false = מנה חיצונית: לא בתפריט ללקוחות, מופיעה ללקוח רק כשהוכנסה ידנית להזמנה
  is_menu_item: boolean('is_menu_item').notNull().default(true),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
})

export const dishIngredients = pgTable('dish_ingredients', {
  id: uuid('id').primaryKey().defaultRandom(),
  dish_id: uuid('dish_id')
    .references(() => dishes.id, { onDelete: 'cascade' })
    .notNull(),
  ingredient_id: uuid('ingredient_id')
    .references(() => ingredients.id, { onDelete: 'cascade' })
    .notNull(),
  quantity: numeric('quantity', { precision: 10, scale: 3 }).notNull().default('0.000'),
})

// מנה מורכבת (למשל שולחן שוק): תתי-מנות רגילות, כל אחת עם מספר מנות בכל מנה של ההורה.
// תת-מנה יכולה להיות מורכבת בעצמה (לחמניית שניצל › לחמניות ביס), עד MAX_COMPONENT_DEPTH רמות
// (src/utils/costing.ts). לולאות נחסמות במסך המנות.
export const dishComponents = pgTable('dish_components', {
  id: uuid('id').primaryKey().defaultRandom(),
  dish_id: uuid('dish_id')
    .references(() => dishes.id, { onDelete: 'cascade' })
    .notNull(),
  // 'restrict': תת-מנה שבשימוש לא נמחקת, כדי שהמנה המורכבת לא תשתנה בשקט
  component_dish_id: uuid('component_dish_id')
    .references(() => dishes.id, { onDelete: 'restrict' })
    .notNull(),
  quantity: numeric('quantity', { precision: 10, scale: 3 }).notNull().default('1.000'),
})

// ספר הלקוחות של הקייטרינג ושל חנות השבת
// (נפרד מ-profiles, שבה נמצאים המשתמשים הרשומים באתר)
export const customers = pgTable('customers', {
  id: uuid('id').primaryKey().defaultRandom(),
  customer_type: text('customer_type').notNull(), // 'private' | 'company'
  name: text('name').notNull(), // שם המזמין או שם החברה המזמינה
  phone: text('phone').notNull(),
  email: text('email'),
  company_number: text('company_number'), // ח.פ — חובה לחברה (9 ספרות), ריק ללקוח פרטי
  // שיוך: קייטרינג, חנות שבת או שניהם (לפחות אחד, נאכף במסד)
  is_catering: boolean('is_catering').notNull().default(false),
  is_shabbat: boolean('is_shabbat').notNull().default(false),
  // תנאי התשלום של הלקוח: 'immediate' | 'eom' | 'eom+N' | 'net+N' (src/utils/ledger.ts)
  payment_terms: text('payment_terms').notNull().default('immediate'),
  credit_limit: numeric('credit_limit', { precision: 12, scale: 2 }), // ריק = ללא מסגרת אשראי
  billing_notes: text('billing_notes'),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
})

export const orders = pgTable('orders', {
  id: uuid('id').primaryKey().defaultRandom(),
  client_name: text('client_name').notNull(),
  // 'restrict': לקוח עם הזמנות לא נמחק, כדי שההיסטוריה שלו תישאר שלמה
  customer_id: uuid('customer_id').references(() => customers.id, { onDelete: 'restrict' }),
  // null = טרם נבחר (הזמנות שנוצרו לפני שהשדה נוסף)
  issues_receipt: boolean('issues_receipt'),
  event_date: date('event_date').notNull(),
  status: text('status').notNull().default('Draft'),
  portions: integer('portions').notNull().default(10),
  quote_base_price: numeric('quote_base_price', { precision: 10, scale: 2 }).default('0.00'),
  quote_starters_extra: numeric('quote_starters_extra', { precision: 10, scale: 2 }).default('0.00'),
  quote_portion_discount: numeric('quote_portion_discount', { precision: 10, scale: 2 }).default('0.00'),
  quote_global_discount: numeric('quote_global_discount', { precision: 10, scale: 2 }).default('0.00'),
  quote_delivery_type: text('quote_delivery_type').default('self'),
  quote_delivery_price: numeric('quote_delivery_price', { precision: 10, scale: 2 }).default('0.00'),
  actual_cost: numeric('actual_cost', { precision: 10, scale: 2 }),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  user_id: uuid('user_id'),
  // כרטסת: ריק = תנאי התשלום של הלקוח; מועד ידני גובר על כל חישוב
  payment_terms: text('payment_terms'),
  payment_due_date: date('payment_due_date'),
  // מסמך החיוב. תאריך החשבונית הוא הבסיס למועד התשלום כשהוא קיים
  invoice_number: text('invoice_number'),
  invoice_date: date('invoice_date'),
  invoice_allocation_number: text('invoice_allocation_number'), // מספר הקצאה, לעוסק מורשה
  // תמונת מצב של המע"מ ביום יצירת האירוע (0 לעוסק פטור)
  vat_rate: numeric('vat_rate', { precision: 5, scale: 2 }).notNull().default('0'),
  prices_include_vat: boolean('prices_include_vat').notNull().default(true),
  // סה"כ לתשלום לקוח, מחושב במסד — מקביל ל-orderChargeTotal ב-src/utils/ledger.ts
  client_total: numeric('client_total', { precision: 12, scale: 2 }).generatedAlwaysAs(
    sql`round(((coalesce(quote_base_price, 0) + coalesce(quote_starters_extra, 0) - coalesce(quote_portion_discount, 0)) * coalesce(portions, 0) - coalesce(quote_global_discount, 0) + case when quote_delivery_type = 'delivery' then coalesce(quote_delivery_price, 0) else 0 end) * case when prices_include_vat then 1 else 1 + vat_rate / 100 end, 2)`
  ),
})

// תשלום שהתקבל מלקוח קייטרינג. החלוקה שלו לאירועים ב-payment_allocations, ומה שלא
// שויך הוא זכות לקוח. נכתב דרך save_customer_payment (src/db/migrate_customer_ledger.ts)
export const customerPayments = pgTable('customer_payments', {
  id: uuid('id').primaryKey().defaultRandom(),
  customer_id: uuid('customer_id')
    .references(() => customers.id, { onDelete: 'restrict' })
    .notNull(),
  payment_date: date('payment_date').notNull(),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  // 'bank_transfer' | 'cash' | 'credit_card' | 'check' | 'bit' | 'paybox' | 'other' | 'legacy'
  method: text('method').notNull(),
  reference: text('reference'), // אסמכתא / מספר אישור / מספר צ'ק
  installments: integer('installments'), // מספר תשלומים באשראי
  check_due_date: date('check_due_date'),
  receipt_number: text('receipt_number'),
  notes: text('notes'),
  created_by: uuid('created_by'),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
})

// כמה מכל תשלום הולך לכל אירוע. מחיקת אירוע מחזירה את הסכום לזכות הלקוח
export const paymentAllocations = pgTable('payment_allocations', {
  id: uuid('id').primaryKey().defaultRandom(),
  payment_id: uuid('payment_id')
    .references(() => customerPayments.id, { onDelete: 'cascade' })
    .notNull(),
  order_id: uuid('order_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull(),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
})

// הגדרות העסק לחיוב ולמסמכים: סטטוס עוסק, מע"מ, פרטים לדף החשבון (קריאה למאושרים, כתיבה למנהל)
export const businessSettings = pgTable('business_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull().default(''),
  updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
})

export const orderDishes = pgTable('order_dishes', {
  id: uuid('id').primaryKey().defaultRandom(),
  order_id: uuid('order_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull(),
  dish_id: uuid('dish_id')
    .references(() => dishes.id, { onDelete: 'cascade' })
    .notNull(),
  // מעקב הכנה אישי: האם המנה כבר הוכנה עבור האירוע
  is_prepared: boolean('is_prepared').notNull().default(false),
})

// מעקב רכש לרשימת הקניות של אירוע: מה כבר נקנה ומה עוד חסר
export const orderPurchases = pgTable('order_purchases', {
  order_id: uuid('order_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull(),
  ingredient_id: uuid('ingredient_id')
    .references(() => ingredients.id, { onDelete: 'cascade' })
    .notNull(),
  is_purchased: boolean('is_purchased').notNull().default(false),
  updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
})

// מעקב הכנה של תת-מנה בתוך הזמנה. מנה שנבחרה בהזמנה עצמה נשמרת ב-order_dishes.is_prepared.
export const orderComponentPrep = pgTable('order_component_prep', {
  order_id: uuid('order_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull(),
  dish_id: uuid('dish_id')
    .references(() => dishes.id, { onDelete: 'cascade' })
    .notNull(),
  is_prepared: boolean('is_prepared').notNull().default(false),
  updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
})

export const profiles = pgTable('profiles', {
  id: uuid('id').primaryKey(), // references auth.users.id
  email: text('email').notNull(),
  is_approved: boolean('is_approved').default(false).notNull(),
  is_admin: boolean('is_admin').default(false).notNull(),
  is_blocked: boolean('is_blocked').default(false).notNull(),
  full_name: text('full_name'),
  phone: text('phone'),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
})

// אירועי חלוקה/מכירה לשבתות וחגים
export const shopEvents = pgTable('shop_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  pickup_date: date('pickup_date').notNull(),
  is_active: boolean('is_active').default(true).notNull(),
  is_special: boolean('is_special').default(false).notNull(),
  announced_at: timestamp('announced_at', { withTimezone: true }),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
})

// מוצרי החנות (עצמאיים ומנותקים מטבלת המנות של הקייטרינג)
export const shopProducts = pgTable('shop_products', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  category: text('category').notNull(),
  is_visible: boolean('is_visible').default(true).notNull(),
  announcement_text: text('announcement_text'),
  image_url: text('image_url'),
})

// מידות ומחירים עבור מוצרי החנות (וריאנטים)
export const shopProductVariants = pgTable('shop_product_variants', {
  id: uuid('id').primaryKey().defaultRandom(),
  shop_product_id: uuid('shop_product_id')
    .references(() => shopProducts.id, { onDelete: 'cascade' })
    .notNull(),
  size_type: text('size_type').notNull(),
  price: numeric('price', { precision: 10, scale: 2 }).notNull(),
  stock_limit: integer('stock_limit'),
})

// רכיבים עבור מוצרי החנות (משויכים לווריאנט ספציפי)
export const shopProductIngredients = pgTable('shop_product_ingredients', {
  id: uuid('id').primaryKey().defaultRandom(),
  shop_product_variant_id: uuid('shop_product_variant_id')
    .references(() => shopProductVariants.id, { onDelete: 'cascade' })
    .notNull(),
  ingredient_id: uuid('ingredient_id')
    .references(() => ingredients.id, { onDelete: 'cascade' })
    .notNull(),
  quantity: numeric('quantity', { precision: 10, scale: 3 }).notNull().default('0.000'),
})

// קופונים בחנות
export const shopCoupons = pgTable('shop_coupons', {
  id: uuid('id').primaryKey().defaultRandom(),
  code: text('code').notNull().unique(),
  discount_type: text('discount_type').notNull(), // 'percentage' | 'fixed'
  discount_value: numeric('discount_value', { precision: 10, scale: 2 }).notNull(),
  min_order_value: numeric('min_order_value', { precision: 10, scale: 2 }).notNull().default('0.00'),
  max_uses: integer('max_uses'),
  used_count: integer('used_count').notNull().default(0),
  expiration_date: timestamp('expiration_date', { withTimezone: true }),
  is_active: boolean('is_active').default(true).notNull(),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
})

// הזמנות מהחנות
export const shopOrders = pgTable('shop_orders', {
  id: uuid('id').primaryKey().defaultRandom(),
  user_id: uuid('user_id').references(() => profiles.id).notNull(),
  event_id: uuid('event_id').references(() => shopEvents.id).notNull(),
  status: text('status').notNull().default('New'),
  total_price: numeric('total_price', { precision: 10, scale: 2 }).notNull(),
  coupon_id: uuid('coupon_id').references(() => shopCoupons.id, { onDelete: 'restrict' }),
  coupon_discount: numeric('coupon_discount', { precision: 10, scale: 2 }).notNull().default('0.00'),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
})

// פריטים בתוך הזמנת חנות
export const shopOrderItems = pgTable('shop_order_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  shop_order_id: uuid('shop_order_id').references(() => shopOrders.id, { onDelete: 'cascade' }).notNull(),
  shop_product_id: uuid('shop_product_id').references(() => shopProducts.id, { onDelete: 'restrict' }).notNull(),
  size_type: text('size_type').notNull(),
  quantity: integer('quantity').notNull(),
  price_at_purchase: numeric('price_at_purchase', { precision: 10, scale: 2 }).notNull(),
})

// מבצעים בחנות
export const shopPromotions = pgTable('shop_promotions', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  category: text('category').notNull(),
  package_qty: integer('package_qty').notNull(),
  package_price: numeric('package_price', { precision: 10, scale: 2 }).notNull(),
  is_active: boolean('is_active').default(true).notNull(),
  size_type: text('size_type'),
})

// הגדרות חנות
export const storeSettings = pgTable('store_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
})

// רשימות קניות שמורות בצד
export const savedShoppingLists = pgTable('saved_shopping_lists', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  notes: text('notes'),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
})

// פריטי רשימת קניות שמורה
export const savedShoppingListItems = pgTable('saved_shopping_list_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  listId: uuid('list_id')
    .references(() => savedShoppingLists.id, { onDelete: 'cascade' })
    .notNull(),
  ingredientId: uuid('ingredient_id')
    .references(() => ingredients.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  unit: text('unit').notNull(),
  category: text('category').notNull(),
  cateringQty: numeric('catering_qty', { precision: 10, scale: 3 }).notNull().default('0.000'),
  shopQty: numeric('shop_qty', { precision: 10, scale: 3 }).notNull().default('0.000'),
  totalQty: numeric('total_qty', { precision: 10, scale: 3 }).notNull().default('0.000'),
  isPurchased: boolean('is_purchased').default(false).notNull(),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
})

// קטגוריות של משימות
export const taskCategories = pgTable('task_categories', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  color: text('color').notNull().default('amber'),
  position: integer('position').notNull().default(0),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
})

// מנויי התראות דחיפה (שורה לכל מכשיר)
export const pushSubscriptions = pgTable('push_subscriptions', {
  id: uuid('id').primaryKey().defaultRandom(),
  user_id: uuid('user_id')
    .references(() => profiles.id, { onDelete: 'cascade' })
    .notNull(),
  endpoint: text('endpoint').notNull().unique(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  user_agent: text('user_agent'),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  last_success_at: timestamp('last_success_at', { withTimezone: true }),
})

// מכשירים שפתחו את המערכת כאפליקציה מותקנת (שורה לכל מכשיר, כולל אורחים).
// device_id נוצר במכשיר עצמו ונשמר באחסון של האפליקציה המותקנת.
export const appInstalls = pgTable('app_installs', {
  device_id: uuid('device_id').primaryKey(),
  // null = אורח שלא התחבר באפליקציה; נשמר גם אחרי התנתקות
  user_id: uuid('user_id').references(() => profiles.id, { onDelete: 'set null' }),
  platform: text('platform').notNull(), // 'ios' | 'android' | 'desktop'
  user_agent: text('user_agent'),
  first_seen_at: timestamp('first_seen_at', { withTimezone: true }).defaultNow().notNull(),
  last_seen_at: timestamp('last_seen_at', { withTimezone: true }).defaultNow().notNull(),
})

// כיבוי/הדלקה של סוג התראה מסוים עבור משתמש מסוים.
// שורה קיימת רק כשהמשתמש שינה את ברירת המחדל — היעדר שורה = מקבל.
export const notificationPreferences = pgTable(
  'notification_preferences',
  {
    user_id: uuid('user_id')
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    topic: text('topic').notNull(), // ראה NOTIFICATION_TOPICS ב-utils/push
    enabled: boolean('enabled').notNull().default(true),
    updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.user_id, table.topic] })]
)

// משימות בתוך קטגוריה
export const tasks = pgTable('tasks', {
  id: uuid('id').primaryKey().defaultRandom(),
  category_id: uuid('category_id')
    .references(() => taskCategories.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  details: text('details'),
  status: text('status').notNull().default('open'), // 'open' | 'in_progress' | 'waiting' | 'done'
  priority: text('priority').notNull().default('normal'), // 'low' | 'normal' | 'high'
  due_date: date('due_date'),
  completed_at: timestamp('completed_at', { withTimezone: true }),
  // מקושר לאירוע קייטרינג כשהמשימה היא מעקב תשלום (אינדקס ייחודי חלקי מונע כפילות)
  order_id: uuid('order_id').references(() => orders.id, { onDelete: 'set null' }),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
})

