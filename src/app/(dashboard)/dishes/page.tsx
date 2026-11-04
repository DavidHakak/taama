'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { createClient } from '@/utils/supabase/client'
import {
  UtensilsCrossed,
  Plus,
  Trash2,
  Edit2,
  Loader2,
  AlertCircle,
  X,
  PlusCircle,
  DollarSign,
  Scale,
  Sparkles,
  Search,
  BookOpen,
  Layers,
} from 'lucide-react'
import { CustomSelect } from '@/components/ui/CustomSelect'
import { DISH_COMPONENTS_SELECT, dishCostPerPortion, isCompositeDish, MAX_COMPONENT_DEPTH } from '@/utils/costing'
import {
  DEFAULT_DISH_CATEGORIES,
  DEFAULT_INGREDIENT_CATEGORIES,
  FALLBACK_CATEGORY,
  collectCategories,
  inCategory,
  isOnMenu,
  normalizeCategory,
} from '@/utils/categories'
import { AnchoredDropdown } from '@/components/ui/AnchoredDropdown'
import { useCustomDialogs } from '@/hooks/useCustomDialogs'

interface Ingredient {
  id: string
  name: string
  unit: string
  cost_per_unit: number
  category?: string
}

interface DishIngredient {
  id?: string
  ingredient_id: string
  quantity: number
  ingredients?: Ingredient // nested from Supabase
}

interface DishComponent {
  quantity: number // מנות מתת-המנה בכל מנה של ההורה (בשולחן שוק: לכל סועד)
  component: {
    id: string
    name: string
    category?: string | null
    dish_ingredients: DishIngredient[]
    dish_components?: DishComponent[]
  } | null
}

interface Dish {
  id: string
  name: string
  category?: string
  is_menu_item: boolean
  dish_ingredients: DishIngredient[]
  dish_components?: DishComponent[]
}

interface TempLineItem {
  ingredientId: string
  quantity: string // string for input binding
}

interface TempComponentItem {
  dishId: string
  quantity: string // string for input binding
}

// מתג "בתפריט ללקוחות" — הידית בצד ימין כשכבוי ונעה שמאלה כשדולק (RTL)
function MenuSwitch({
  checked,
  disabled,
  busy,
  onToggle,
  label,
}: {
  checked: boolean
  disabled?: boolean
  busy?: boolean
  onToggle: () => void
  label: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={label}
      onClick={onToggle}
      disabled={disabled || busy}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
        checked ? 'bg-amber-500 border-amber-400' : 'bg-zinc-800 border-zinc-700'
      }`}
    >
      <span
        className={`absolute inset-s-0.5 h-3.5 w-3.5 rounded-full bg-white shadow flex items-center justify-center transition-transform ${
          checked ? '-translate-x-4' : 'translate-x-0'
        }`}
      >
        {busy && <Loader2 className="h-2.5 w-2.5 text-amber-600 animate-spin" />}
      </span>
    </button>
  )
}


export default function DishesPage() {
  const supabase = createClient()
  const router = useRouter()
  const { showAlert, showConfirm, CustomDialogs } = useCustomDialogs()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [dishes, setDishes] = useState<Dish[]>([])
  const [allIngredients, setAllIngredients] = useState<Ingredient[]>([])
  const [searchTerm, setSearchTerm] = useState('')

  // Modal / Builder State
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [modalMode, setModalMode] = useState<'create' | 'edit'>('create')
  const [selectedDish, setSelectedDish] = useState<Dish | null>(null)
  
  const [dishName, setDishName] = useState('')
  const [dishCategory, setDishCategory] = useState('')
  const [dishOnMenu, setDishOnMenu] = useState(true)
  const [lineItems, setLineItems] = useState<TempLineItem[]>([])
  const [componentItems, setComponentItems] = useState<TempComponentItem[]>([])
  const [formSubmitting, setFormSubmitting] = useState(false)

  // The dish whose menu switch is being saved right now
  const [togglingDishId, setTogglingDishId] = useState<string | null>(null)

  // Searchable combobox state inside the builder
  const [activeDropdown, setActiveDropdown] = useState<number | null>(null)
  // Points at the trigger of the row whose popover is open, so the portalled
  // dropdown knows what to anchor to.
  const ingredientTriggerRef = useRef<HTMLButtonElement | null>(null)
  const [ingredientSearch, setIngredientSearch] = useState('')

  // Open Builder for Edit
  const handleOpenEdit = (dish: Dish) => {
    setModalMode('edit')
    setSelectedDish(dish)
    setDishName(dish.name)
    setDishCategory(dish.category || '')
    setDishOnMenu(dish.is_menu_item !== false)
    setActiveDropdown(null)
    
    const initialLines = dish.dish_ingredients.map((di) => ({
      ingredientId: di.ingredient_id,
      quantity: di.quantity.toString(),
    }))
    
    setLineItems(initialLines.length > 0 ? initialLines : [{ ingredientId: '', quantity: '1' }])
    setComponentItems(
      (dish.dish_components || [])
        .filter((dc) => dc.component)
        .map((dc) => ({ dishId: dc.component!.id, quantity: dc.quantity.toString() }))
    )
    setIsModalOpen(true)
  }

  // Fetch Dishes and Ingredients
  const fetchData = async () => {
    try {
      setLoading(true)
      
      // Fetch dishes with nested ingredients
      const { data: dishesData, error: dishesError } = await supabase
        .from('dishes')
        .select(`
          id,
          name,
          category,
          is_menu_item,
          dish_ingredients (
            id,
            ingredient_id,
            quantity,
            ingredients (
              id,
              name,
              unit,
              cost_per_unit
            )
          ),
          ${DISH_COMPONENTS_SELECT}
        `)
        .order('name', { ascending: true })

      if (dishesError) throw dishesError

      // Fetch all ingredients for selection
      const { data: ingredientsData, error: ingredientsError } = await supabase
        .from('ingredients')
        .select('*')
        .order('name', { ascending: true })

      if (ingredientsError) throw ingredientsError

      setDishes(dishesData as unknown as Dish[] || [])
      setAllIngredients(ingredientsData || [])

      // Deep link from other screens (e.g. the event shopping list): /dishes?edit=<dishId>
      // opens that dish's recipe once the data has loaded.
      const params = new URLSearchParams(window.location.search)
      const editId = params.get('edit')
      if (editId) {
        const dish = (dishesData as unknown as Dish[] | null)?.find((d) => d.id === editId)
        if (dish) handleOpenEdit(dish)
        params.delete('edit')
        const query = params.toString()
        window.history.replaceState(null, '', window.location.pathname + (query ? `?${query}` : ''))
      }
    } catch (err: unknown) {
      console.error('Error fetching dishes data:', err)
      setError(err instanceof Error ? err.message : 'שגיאה בטעינת המנות')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchData()
  }, [supabase])

  // Helper to calculate the current form's dynamic cost
  const calculateCurrentFormCost = () => {
    const ingredientsCost = lineItems.reduce((sum, item) => {
      if (!item.ingredientId) return sum
      const ing = allIngredients.find((i) => i.id === item.ingredientId)
      const cost = ing ? Number(ing.cost_per_unit) : 0
      const qty = parseFloat(item.quantity) || 0
      return sum + cost * qty
    }, 0)
    const componentsCost = componentItems.reduce((sum, item) => {
      const componentDish = dishes.find((d) => d.id === item.dishId)
      return sum + dishCostPerPortion(componentDish) * (parseFloat(item.quantity) || 0)
    }, 0)
    return ingredientsCost + componentsCost
  }

  // Composites that use this dish as a direct sub-dish
  const parentsOf = (dishId: string) =>
    dishes.filter((d) => d.dish_components?.some((dc) => dc.component?.id === dishId))

  const childIdsOf = (dishId: string) =>
    dishes.find((d) => d.id === dishId)?.dish_components?.flatMap((dc) => (dc.component ? [dc.component.id] : [])) || []

  // Levels of sub-dishes under a dish (0 for a plain recipe) and of composites above it.
  // The depth argument only stops a loop in the data from recursing forever.
  const levelsBelow = (dishId: string, depth = 0): number => {
    const children = childIdsOf(dishId)
    if (children.length === 0 || depth > MAX_COMPONENT_DEPTH) return 0
    return 1 + Math.max(...children.map((id) => levelsBelow(id, depth + 1)))
  }
  const levelsAbove = (dishId: string, depth = 0): number => {
    const parents = parentsOf(dishId)
    if (parents.length === 0 || depth > MAX_COMPONENT_DEPTH) return 0
    return 1 + Math.max(...parents.map((p) => levelsAbove(p.id, depth + 1)))
  }

  // Every composite that holds the dish, directly or through other sub-dishes
  const ancestorIdsOf = (dishId: string) => {
    const found = new Set<string>()
    const visit = (id: string) =>
      parentsOf(id).forEach((p) => {
        if (found.has(p.id)) return
        found.add(p.id)
        visit(p.id)
      })
    visit(dishId)
    return found
  }

  // Whether a dish can be a sub-dish of the one being edited: no loops (a dish inside
  // itself), and the whole chain stays within MAX_COMPONENT_DEPTH levels
  const canBeSubDish = (candidateId: string) => {
    const editedId = selectedDish?.id
    if (candidateId === editedId) return false
    if (editedId && ancestorIdsOf(editedId).has(candidateId)) return false
    const above = editedId ? levelsAbove(editedId) : 0
    return above + 1 + levelsBelow(candidateId) <= MAX_COMPONENT_DEPTH
  }

  // Open Builder for Create
  const handleOpenCreate = () => {
    setModalMode('create')
    setSelectedDish(null)
    setDishName('')
    setDishCategory('')
    setDishOnMenu(true)
    setLineItems([{ ingredientId: '', quantity: '1' }])
    setComponentItems([])
    setActiveDropdown(null)
    setIsModalOpen(true)
  }

  // Add line item row
  const addLineItem = () => {
    setLineItems([...lineItems, { ingredientId: '', quantity: '1' }])
  }

  // Remove line item row
  const removeLineItem = (index: number) => {
    const newLines = [...lineItems]
    newLines.splice(index, 1)
    setLineItems(newLines.length > 0 ? newLines : [{ ingredientId: '', quantity: '1' }])
    if (activeDropdown === index) setActiveDropdown(null)
  }

  // Update line item details
  const updateLineItem = (index: number, field: keyof TempLineItem, value: string) => {
    const newLines = [...lineItems]
    newLines[index][field] = value
    setLineItems(newLines)
  }

  // Sub-dish rows of a composite dish (e.g. שולחן שוק)
  const addComponentItem = () => {
    setComponentItems([...componentItems, { dishId: '', quantity: '1' }])
  }

  const removeComponentItem = (index: number) => {
    setComponentItems(componentItems.filter((_, i) => i !== index))
  }

  const updateComponentItem = (index: number, field: keyof TempComponentItem, value: string) => {
    setComponentItems(componentItems.map((item, i) => (i === index ? { ...item, [field]: value } : item)))
  }

  // Submit recipe build
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormSubmitting(true)
    setError(null)

    if (!dishName.trim()) {
      setError('שם המנה הוא שדה חובה')
      setFormSubmitting(false)
      return
    }

    const validLines = lineItems.filter((line) => line.ingredientId && parseFloat(line.quantity) > 0)
    const validComponents = componentItems.filter((item) => item.dishId && parseFloat(item.quantity) > 0)
    if (validLines.length === 0 && validComponents.length === 0) {
      setError('יש להוסיף לפחות רכיב אחד או תת-מנה אחת עם כמות חיובית')
      setFormSubmitting(false)
      return
    }

    // בלי לולאות (מנה שמכילה את עצמה) ועד MAX_COMPONENT_DEPTH רמות של תתי-מנות
    const blocked = validComponents
      .filter((item) => !canBeSubDish(item.dishId))
      .map((item) => dishes.find((d) => d.id === item.dishId)?.name || item.dishId)
    if (blocked.length > 0) {
      setError(
        `לא ניתן להוסיף את ${blocked.join(', ')} כתת-מנה: זה יוצר מנה שמכילה את עצמה, או יותר מ-${MAX_COMPONENT_DEPTH} רמות של תתי-מנות`
      )
      setFormSubmitting(false)
      return
    }

    try {
      let dishId = selectedDish?.id

      if (modalMode === 'create') {
        const { data, error: insertError } = await supabase
          .from('dishes')
          .insert([{ name: dishName, category: dishCategory.trim(), is_menu_item: dishOnMenu }])
          .select()
          .single()

        if (insertError) throw insertError
        dishId = data.id
      } else if (modalMode === 'edit' && dishId) {
        const { error: updateError } = await supabase
          .from('dishes')
          .update({ name: dishName, category: dishCategory.trim(), is_menu_item: dishOnMenu })
          .eq('id', dishId)

        if (updateError) throw updateError

        // Clear existing mappings
        const { error: deleteError } = await supabase
          .from('dish_ingredients')
          .delete()
          .eq('dish_id', dishId)

        if (deleteError) throw deleteError

        const { error: deleteComponentsError } = await supabase
          .from('dish_components')
          .delete()
          .eq('dish_id', dishId)

        if (deleteComponentsError) throw deleteComponentsError
      }

      // Map lines to database schema
      const mappedIngredients = validLines.map((line) => ({
        dish_id: dishId!,
        ingredient_id: line.ingredientId,
        quantity: parseFloat(line.quantity),
      }))

      // Insert new ingredient mappings
      if (mappedIngredients.length > 0) {
        const { error: mappingError } = await supabase
          .from('dish_ingredients')
          .insert(mappedIngredients)

        if (mappingError) throw mappingError
      }

      if (validComponents.length > 0) {
        const { error: componentsError } = await supabase
          .from('dish_components')
          .insert(
            validComponents.map((item) => ({
              dish_id: dishId!,
              component_dish_id: item.dishId,
              quantity: parseFloat(item.quantity),
            }))
          )

        if (componentsError) throw componentsError
      }

      setIsModalOpen(false)
      fetchData()
      router.refresh()
    } catch (err: unknown) {
      console.error('Error saving recipe:', err)
      setError(err instanceof Error ? err.message : 'שגיאה בשמירת המתכון')
    } finally {
      setFormSubmitting(false)
    }
  }

  // Handle Delete Dish
  const handleDeleteDish = (id: string) => {
    const parents = parentsOf(id)
    if (parents.length > 0) {
      showAlert(
        `המנה הזו היא חלק מ-${parents.map((d) => d.name).join(', ')}. הסר אותה משם קודם.`,
        'לא ניתן למחוק',
        'error'
      )
      return
    }
    showConfirm(
      'האם אתה בטוח שברצונך למחוק מנה זו? היא תמחק גם מכל האירועים המשויכים אליה.',
      async () => {
        try {
          setLoading(true)
          const { error: deleteError } = await supabase
            .from('dishes')
            .delete()
            .eq('id', id)

          if (deleteError) throw deleteError
          fetchData()
          router.refresh()
        } catch (err: unknown) {
          console.error('Error deleting dish:', err)
          setError(err instanceof Error ? err.message : 'שגיאה במחיקת המנה')
          setLoading(false)
        }
      },
      'מחיקת מנה'
    )
  }

  // Switch a dish between the client menu and "external" (reaches the client only when added to an order)
  const handleToggleMenuItem = async (dish: Dish) => {
    const next = !dish.is_menu_item
    setTogglingDishId(dish.id)
    setError(null)
    try {
      const { error: updateError } = await supabase
        .from('dishes')
        .update({ is_menu_item: next })
        .eq('id', dish.id)

      if (updateError) throw updateError
      setDishes((prev) => prev.map((d) => (d.id === dish.id ? { ...d, is_menu_item: next } : d)))
      router.refresh()
    } catch (err: unknown) {
      console.error('Error updating dish menu flag:', err)
      setError(err instanceof Error ? err.message : 'שגיאה בעדכון שיוך המנה לתפריט')
    } finally {
      setTogglingDishId(null)
    }
  }

  const getUnitLabel = (unit: string) => {
    switch (unit) {
      case 'kg': return 'ק"ג'
      case 'g': return 'גרם'
      case 'liter': return 'ליטר'
      case 'ml': return 'מ"ל'
      case 'unit': return 'יח\''
      default: return unit
    }
  }

  // Filtering by search text — matches a dish name or any of its ingredients
  const normalizedSearch = searchTerm.trim().toLowerCase()

  const isMatchingIngredient = (name?: string) =>
    !!normalizedSearch && !!name && name.toLowerCase().includes(normalizedSearch)

  const filteredDishes = dishes.filter((dish) => {
    if (!normalizedSearch) return true
    if (dish.name.toLowerCase().includes(normalizedSearch)) return true
    if (dish.dish_ingredients?.some((di) => isMatchingIngredient(di.ingredients?.name))) return true
    // A composite also matches through its sub-dishes and their ingredients
    return (
      dish.dish_components?.some(
        (dc) =>
          isMatchingIngredient(dc.component?.name) ||
          dc.component?.dish_ingredients?.some((di) => isMatchingIngredient(di.ingredients?.name))
      ) ?? false
    )
  })

  // Grouping dishes by whatever categories the dishes themselves use
  const dishCategories = collectCategories(filteredDishes, DEFAULT_DISH_CATEGORIES)

  return (
    <div className="space-y-8" dir="rtl">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 text-right">
        <div>
          <h1 className="text-3xl font-extrabold text-white tracking-tight flex items-center gap-2.5 justify-start">
            <UtensilsCrossed className="h-8 w-8 text-amber-500" />
            מחשבון עלויות מתכונים
          </h1>
          <p className="text-zinc-400 text-sm mt-1">בנה מנות, הגדר רכיבים וחשב את עלות המנה באופן דינמי.</p>
        </div>
        <div className="flex flex-col sm:flex-row gap-3 shrink-0">
          <Link
            href="/dishes/menu"
            target="_blank"
            className="inline-flex items-center justify-center gap-2 px-5 py-3 bg-zinc-950 border border-zinc-800 hover:border-amber-500/40 hover:bg-amber-500/5 text-amber-400 font-bold text-sm rounded-xl active:scale-[0.98] transition-all cursor-pointer"
          >
            <BookOpen className="h-4 w-4" />
            ייצוא תפריט ללקוחות
          </Link>
          <button
            onClick={handleOpenCreate}
            className="inline-flex items-center justify-center gap-2 px-5 py-3 bg-gradient-to-r from-yellow-600 via-amber-500 to-yellow-600 hover:from-yellow-500 hover:via-amber-600 hover:to-yellow-500 text-pure-white font-bold text-sm rounded-xl shadow-lg shadow-amber-500/10 active:scale-[0.98] transition-all cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            בנה מתכון חדש
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 bg-red-500/10 border border-red-500/20 text-red-400 rounded-xl flex items-center gap-3 text-right">
          <AlertCircle className="h-5 w-5 shrink-0" />
          <p className="text-xs font-semibold">{error}</p>
          <button onClick={() => setError(null)} className="mr-auto ml-0 text-red-400 hover:text-red-300">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Search Bar */}
      <div className="relative max-w-md text-right">
        <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 h-5 w-5 text-zinc-400" />
        <input
          type="text"
          placeholder="חפש מנה / מתכון לפי שם או לפי רכיב..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="w-full pr-11 pl-4 py-3 bg-zinc-950 border border-zinc-900 rounded-xl text-white placeholder-zinc-500 text-sm focus:border-amber-500 focus:ring-1 focus:ring-amber-500 transition-all outline-none text-right"
        />
      </div>

      {/* Main Grid View / Grouped by Category */}
      {loading && dishes.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20">
          <Loader2 className="h-10 w-10 text-amber-500 animate-spin mb-4" />
          <p className="text-zinc-400 text-sm">טוען את מחשבון המתכונים...</p>
        </div>
      ) : filteredDishes.length === 0 ? (
        <div className="text-center py-16 bg-zinc-950 border border-zinc-900 rounded-2xl">
          <UtensilsCrossed className="h-12 w-12 text-zinc-700 mx-auto mb-4" />
          <p className="text-zinc-400 text-sm font-medium">לא נמצאו מנות התואמות לחיפוש (לפי שם מנה או רכיב).</p>
        </div>
      ) : (
        <div className="space-y-12">
          {dishCategories.map((category) => {
            const categoryDishes = inCategory(filteredDishes, category)
            if (categoryDishes.length === 0) return null
            const isOtherCategory = category === FALLBACK_CATEGORY
            const offMenuCount = categoryDishes.filter((d) => !isOnMenu(d)).length

            return (
              <div key={category} className="space-y-5">
                <div className="border-r-4 border-amber-500 pr-3 space-y-1">
                  <div className="flex items-center gap-3">
                    <h2 className="text-xl font-black text-white">{category}</h2>
                    <span className="text-xxs font-bold text-zinc-400 bg-zinc-950 px-2.5 py-0.5 rounded-full border border-zinc-900">
                      {categoryDishes.length} מנות
                    </span>
                    {!isOtherCategory && offMenuCount > 0 && (
                      <span className="text-xxs font-bold text-zinc-400 bg-zinc-950 px-2.5 py-0.5 rounded-full border border-dashed border-zinc-800">
                        {offMenuCount} מחוץ לתפריט
                      </span>
                    )}
                  </div>
                  {isOtherCategory && (
                    <p className="text-xs text-zinc-400">
                      מנות שאינן חלק מהתפריט — לא יופיעו בתפריט ללקוחות, ויופיעו בסיכום ללקוח רק כשתוסיף אותן ידנית להזמנה.
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {categoryDishes.map((dish) => {
                    const cost = dishCostPerPortion(dish)
                    const ingredientCount = dish.dish_ingredients?.length || 0
                    const componentCount = dish.dish_components?.length || 0
                    const onMenu = isOnMenu(dish)
                    return (
                      <div
                        key={dish.id}
                        className={`bg-zinc-950 border rounded-2xl p-6 shadow-xl hover:border-zinc-800 transition-all flex flex-col justify-between ${
                          onMenu ? 'border-zinc-900' : 'border-dashed border-zinc-800'
                        }`}
                      >
                        <div>
                          <div className="flex items-start justify-between gap-4 mb-3">
                            <h3 className="text-lg font-bold text-white leading-tight truncate">{dish.name}</h3>
                            {isCompositeDish(dish) ? (
                              <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 bg-amber-500/10 border border-amber-500/30 rounded-lg text-xxs font-extrabold text-amber-400">
                                <Layers className="h-3 w-3" />
                                {componentCount} תתי-מנות
                              </span>
                            ) : (
                              <span className="shrink-0 inline-flex items-center px-2 py-0.5 bg-zinc-900 border border-zinc-800 rounded-lg text-xxs font-extrabold text-zinc-400">
                                {ingredientCount} רכיבים
                              </span>
                            )}
                          </div>

                          {/* Client menu switch — dishes in "אחר" are always off the menu */}
                          <div className="flex items-center gap-2.5">
                            <MenuSwitch
                              checked={onMenu}
                              disabled={isOtherCategory}
                              busy={togglingDishId === dish.id}
                              onToggle={() => handleToggleMenuItem(dish)}
                              label={isOtherCategory ? 'מנות בקטגוריית אחר תמיד מחוץ לתפריט' : 'חלק מהתפריט ללקוחות'}
                            />
                            <span className={`text-xs font-bold ${onMenu ? 'text-amber-400' : 'text-zinc-400'}`}>
                              {onMenu ? 'בתפריט ללקוחות' : 'מחוץ לתפריט · רק בהוספה ידנית להזמנה'}
                            </span>
                          </div>

                          {/* Summary of ingredients */}
                          <div className="text-xs text-zinc-400 space-y-1 mt-4 border-t border-b border-zinc-900/50 py-3 mb-4 max-h-36 overflow-y-auto">
                            {dish.dish_components?.map((dc) => {
                              if (!dc.component) return null
                              const matched =
                                isMatchingIngredient(dc.component.name) ||
                                (dc.component.dish_ingredients?.some((di) => isMatchingIngredient(di.ingredients?.name)) ?? false)
                              return (
                                <div
                                  key={dc.component.id}
                                  className={`flex justify-between ${matched ? 'text-amber-400 font-bold' : 'text-zinc-300'}`}
                                >
                                  <span className="truncate">{dc.component.name}</span>
                                  <span className={`shrink-0 font-mono pl-2 ${matched ? 'text-amber-400' : 'text-zinc-400'}`}>
                                    {dc.quantity} למנה
                                  </span>
                                </div>
                              )
                            })}
                            {dish.dish_ingredients?.map((di) => {
                              const matched = isMatchingIngredient(di.ingredients?.name)
                              return (
                                <div
                                  key={di.id}
                                  className={`flex justify-between ${matched ? 'text-amber-400 font-bold' : ''}`}
                                >
                                  <span className="truncate">{di.ingredients?.name}</span>
                                  <span className={`shrink-0 font-mono pl-2 ${matched ? 'text-amber-400' : 'text-zinc-400'}`}>
                                    {di.quantity} {getUnitLabel(di.ingredients?.unit || '')}
                                  </span>
                                </div>
                              )
                            })}
                          </div>
                        </div>

                        <div className="flex items-center justify-between mt-auto pt-2">
                          <div>
                            <span className="block text-xxs text-zinc-400 font-semibold uppercase">עלות מנה מוערכת</span>
                            <span className="text-lg font-black text-amber-500">₪{cost.toFixed(2)}</span>
                          </div>

                          <div className="flex gap-2">
                            <button
                              onClick={() => handleOpenEdit(dish)}
                              className="p-2 bg-zinc-900 hover:bg-amber-500/10 text-zinc-400 hover:text-amber-400 rounded-lg transition-all cursor-pointer"
                            >
                              <Edit2 className="h-4 w-4" />
                            </button>
                            <button
                              onClick={() => handleDeleteDish(dish.id)}
                              className="p-2 bg-zinc-900 hover:bg-red-500/10 text-zinc-400 hover:text-red-400 rounded-lg transition-all cursor-pointer"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })}

        </div>
      )}

      {/* Recipe Builder Slide-over / Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm" dir="rtl">
          <div className="w-full max-w-3xl bg-zinc-950 border border-zinc-900 rounded-2xl overflow-hidden shadow-2xl relative flex flex-col max-h-[90vh]">
            
            {/* Modal Header */}
            <div className="h-16 flex items-center justify-between px-6 border-b border-zinc-900 bg-zinc-950/20 shrink-0">
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <UtensilsCrossed className="h-5 w-5 text-amber-500" />
                {modalMode === 'create' ? 'בונה המתכונים' : `עריכה: ${dishName}`}
              </h2>
              <button
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 hover:bg-zinc-900 text-zinc-400 hover:text-white rounded-lg transition-all"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Modal Body */}
            <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-6 text-right">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                    שם המתכון / המנה
                  </label>
                  <input
                    type="text"
                    required
                    value={dishName}
                    onChange={(e) => setDishName(e.target.value)}
                    placeholder="למשל: אסאדו עגל ברוזמרין"
                    className="w-full px-4 py-2.5 bg-black border border-zinc-900 rounded-xl text-white placeholder-zinc-650 placeholder-zinc-500 text-sm focus:border-amber-500 focus:ring-1 focus:ring-amber-500 transition-all outline-none text-right"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                    קטגוריה
                  </label>
                  <CustomSelect
                    options={collectCategories(dishes, DEFAULT_DISH_CATEGORIES, {
                      includeDefaults: true,
                    }).map((cat) => ({ value: cat, label: cat }))}
                    creatable
                    createLabel={(query) => `צור קטגוריה "${query}"`}
                    searchPlaceholder="חפש או הקלד קטגוריה חדשה..."

                    value={dishCategory}
                    onChange={setDishCategory}
                    placeholder="בחר קטגוריה..."
                  />
                </div>
              </div>

              {(() => {
                const otherSelected = normalizeCategory(dishCategory) === FALLBACK_CATEGORY
                const onMenu = dishOnMenu && !otherSelected
                return (
                  <div className="flex items-start gap-3 p-3.5 bg-zinc-900/30 border border-zinc-800/50 rounded-xl">
                    <div className="pt-0.5">
                      <MenuSwitch
                        checked={onMenu}
                        disabled={otherSelected || formSubmitting}
                        onToggle={() => setDishOnMenu(!dishOnMenu)}
                        label="חלק מהתפריט ללקוחות"
                      />
                    </div>
                    <div>
                      <span className={`block text-sm font-bold ${onMenu ? 'text-amber-400' : 'text-zinc-300'}`}>
                        {onMenu ? 'חלק מהתפריט ללקוחות' : 'מנה חיצונית — מחוץ לתפריט'}
                      </span>
                      <span className="block text-xs text-zinc-400 mt-0.5">
                        {otherSelected
                          ? 'מנות בקטגוריית "אחר" תמיד מחוץ לתפריט.'
                          : onMenu
                            ? 'תופיע בתפריט המיוצא ובסיכום ההזמנה ללקוח.'
                            : 'לא תופיע בתפריט המיוצא, ותופיע בסיכום ללקוח רק כשתוסיף אותה ידנית להזמנה.'}
                      </span>
                    </div>
                  </div>
                )
              })()}

              <div>
                <div className="flex items-center justify-between mb-4">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    פירוט חומרי הגלם למנה בודדת
                  </label>
                  <button
                    type="button"
                    onClick={addLineItem}
                    disabled={formSubmitting}
                    className="inline-flex items-center gap-1 text-xs font-bold text-amber-500 hover:text-amber-400 transition-all cursor-pointer animate-pulse disabled:animate-none disabled:opacity-50"
                  >
                    <PlusCircle className="h-4 w-4" />
                    הוסף שורת רכיב
                  </button>
                </div>

                {/* Line Items Rows */}
                <div className="space-y-3">
                  {lineItems.map((line, idx) => {
                    const selectedIng = allIngredients.find((i) => i.id === line.ingredientId)
                    const cost = selectedIng ? Number(selectedIng.cost_per_unit) : 0
                    const unit = selectedIng ? selectedIng.unit : '-'
                    const qty = parseFloat(line.quantity) || 0
                    const totalCost = cost * qty

                    // Filtering popover options by query
                    const filteredOptions = allIngredients.filter((i) =>
                      i.name.toLowerCase().includes(ingredientSearch.toLowerCase())
                    )

                    // Grouped by whatever categories the ingredients actually use,
                    // so none is ever silently dropped from the list
                    const optionCategories = collectCategories(
                      filteredOptions,
                      DEFAULT_INGREDIENT_CATEGORIES
                    )

                    return (
                      <div
                        key={idx}
                        className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 p-3.5 bg-zinc-900/30 border border-zinc-800/50 hover:bg-zinc-900/40 hover:border-zinc-800/80 rounded-xl transition-all duration-200"
                      >
                        {/* Custom Searchable Popover Dropdown */}
                        <div className="flex-1 min-w-[220px] relative">
                          <button
                            type="button"
                            onClick={(e) => {
                              ingredientTriggerRef.current = e.currentTarget
                              setActiveDropdown(activeDropdown === idx ? null : idx)
                              setIngredientSearch('')
                            }}
                            className="w-full text-right px-3.5 py-2.5 bg-zinc-950 border border-zinc-900 hover:border-zinc-800 rounded-lg text-zinc-200 text-sm focus:border-amber-500 transition-all outline-none flex items-center justify-between cursor-pointer"
                          >
                            <span className={selectedIng ? "text-zinc-200 font-bold" : "text-zinc-400 font-medium"}>
                              {selectedIng 
                                ? `${selectedIng.name} (₪${Number(selectedIng.cost_per_unit).toFixed(2)}/${getUnitLabel(selectedIng.unit)})` 
                                : "בחר חומר גלם..."}
                            </span>
                            <span className="text-zinc-400 text-xs shrink-0">▼</span>
                          </button>

                          {/* Searchable overlay content */}
                          {activeDropdown === idx && (
                            <AnchoredDropdown
                              anchorRef={ingredientTriggerRef}
                              open
                              onClose={() => setActiveDropdown(null)}
                              maxHeight={320}
                              className="p-2 gap-2"
                            >
                              <div className="shrink-0">
                                <input
                                  type="text"
                                  placeholder="חפש חומר גלם..."
                                  value={ingredientSearch}
                                  onChange={(e) => setIngredientSearch(e.target.value)}
                                  className="w-full px-3 py-2 bg-black border border-zinc-900 rounded-lg text-white text-xs placeholder-zinc-650 placeholder-zinc-500 focus:border-amber-500 outline-none text-right"
                                  autoFocus
                                />
                              </div>
                              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-3 pr-1">
                                  {filteredOptions.length === 0 ? (
                                    <p className="text-xxs text-zinc-600 py-3.5 text-center">לא נמצאו חומרי גלם</p>
                                  ) : (
                                    <>
                                      {optionCategories.map((cat) => {
                                        const catIngs = inCategory(filteredOptions, cat)
                                        if (catIngs.length === 0) return null
                                        return (
                                          <div key={cat} className="space-y-1">
                                            <span className="block text-[10px] font-black text-amber-500/80 px-2 py-0.5 bg-zinc-900/40 rounded border border-zinc-900/30">
                                              {cat}
                                            </span>
                                            {catIngs.map((i) => {
                                              const isSelected = i.id === line.ingredientId
                                              return (
                                                <button
                                                  key={i.id}
                                                  type="button"
                                                  onClick={() => {
                                                    updateLineItem(idx, 'ingredientId', i.id)
                                                    setActiveDropdown(null)
                                                  }}
                                                  className={`w-full text-right px-3 py-2 text-xs rounded-lg transition-colors cursor-pointer flex justify-between items-center ${
                                                    isSelected
                                                      ? 'bg-amber-500/10 text-amber-400 font-black'
                                                      : 'text-zinc-300 hover:bg-zinc-900/60'
                                                  }`}
                                                >
                                                  <span>{i.name}</span>
                                                  <span className="text-xxs text-zinc-400 shrink-0 font-mono">
                                                    ₪{Number(i.cost_per_unit).toFixed(2)}/{getUnitLabel(i.unit)}
                                                  </span>
                                                </button>
                                              )
                                            })}
                                          </div>
                                        )
                                      })}
                                    </>
                                  )}
                              </div>
                            </AnchoredDropdown>
                          )}
                        </div>

                        {/* Quantity input */}
                        <div className="w-full sm:w-28 flex items-center bg-zinc-950 border border-zinc-900 rounded-lg px-2 shrink-0">
                          <input
                            type="number"
                            step="0.001"
                            min="0.001"
                            required
                            placeholder="כמות"
                            value={line.quantity}
                            onChange={(e) => updateLineItem(idx, 'quantity', e.target.value)}
                            className="w-full bg-transparent border-none py-2 px-1 text-left text-sm text-white focus:outline-none"
                          />
                          <span className="text-zinc-400 text-xs font-semibold mr-1 shrink-0 bg-zinc-900 px-2 py-0.5 rounded-md flex items-center gap-1 font-mono">
                            <Scale className="h-3 w-3" />
                            {getUnitLabel(unit)}
                          </span>
                        </div>

                        {/* Pricing display */}
                        <div className="w-24 text-left flex items-center justify-start font-mono text-sm shrink-0">
                          <span className="text-amber-500/70 text-xs ml-1">₪</span>
                          <span className="font-bold text-amber-500">{totalCost.toFixed(2)}</span>
                        </div>

                        {/* Delete row */}
                        <button
                          type="button"
                          onClick={() => removeLineItem(idx)}
                          className="p-2 hover:bg-red-500/10 text-zinc-400 hover:text-red-400 rounded-lg transition-all shrink-0 cursor-pointer text-center flex items-center justify-center self-end sm:self-auto"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    )
                  })}
                </div>

                {/* Bottom add button, so long lists don't need scrolling back up */}
                <div className="flex justify-end mt-4">
                  <button
                    type="button"
                    onClick={addLineItem}
                    disabled={formSubmitting}
                    className="inline-flex items-center gap-1 text-xs font-bold text-amber-500 hover:text-amber-400 transition-all cursor-pointer animate-pulse disabled:animate-none disabled:opacity-50"
                  >
                    <PlusCircle className="h-4 w-4" />
                    הוסף שורת רכיב
                  </button>
                </div>
              </div>

              {/* Sub-dishes: makes this a composite dish (e.g. שולחן שוק) */}
              {(() => {
                return (
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                        תתי-מנות (כמות למנה)
                      </label>
                      <button
                        type="button"
                        onClick={addComponentItem}
                        disabled={formSubmitting}
                        className="inline-flex items-center gap-1 text-xs font-bold text-amber-500 hover:text-amber-400 transition-all cursor-pointer disabled:opacity-50"
                      >
                        <PlusCircle className="h-4 w-4" />
                        הוסף תת-מנה
                      </button>
                    </div>
                    <p className="text-xs text-zinc-500 mb-3">
                      למנה שמורכבת ממנות או ממתכוני בסיס אחרים. הכמות היא כמה מנות מתת-המנה בכל מנה של המנה הזו.
                      בשולחן שוק מנה = סועד, כך ש-0.8 = 40 מנות ל-50 איש. בלחמניית שניצל, 1 = לחמנייה אחת לכל כריך.
                    </p>

                    <div className="space-y-3">
                      {componentItems.map((item, idx) => {
                        const componentDish = dishes.find((d) => d.id === item.dishId)
                        const rowCost = dishCostPerPortion(componentDish) * (parseFloat(item.quantity) || 0)
                        const options = dishes
                          .filter(
                            (d) =>
                              (d.id === item.dishId || canBeSubDish(d.id)) &&
                              !componentItems.some((c, ci) => ci !== idx && c.dishId === d.id)
                          )
                          .map((d) => ({
                            value: d.id,
                            label: d.name,
                            category: normalizeCategory(d.category),
                            subText: `₪${dishCostPerPortion(d).toFixed(2)} / מנה`,
                          }))

                        return (
                          <div
                            key={idx}
                            className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 p-3.5 bg-zinc-900/30 border border-zinc-800/50 hover:bg-zinc-900/40 hover:border-zinc-800/80 rounded-xl transition-all duration-200"
                          >
                            <div className="flex-1 min-w-[220px]">
                              <CustomSelect
                                options={options}
                                value={item.dishId}
                                onChange={(value) => updateComponentItem(idx, 'dishId', value)}
                                placeholder="בחר מנה..."
                                searchPlaceholder="חפש מנה..."
                                groupByCategory
                                categoriesOrder={DEFAULT_DISH_CATEGORIES}
                                disabled={formSubmitting}
                              />
                            </div>

                            <div className="w-full sm:w-28 flex items-center bg-zinc-950 border border-zinc-900 rounded-lg px-2 shrink-0">
                              <input
                                type="number"
                                step="0.001"
                                min="0.001"
                                placeholder="כמות"
                                value={item.quantity}
                                disabled={formSubmitting}
                                onChange={(e) => updateComponentItem(idx, 'quantity', e.target.value)}
                                className="w-full bg-transparent border-none py-2 px-1 text-left text-sm text-white focus:outline-none"
                              />
                              <span className="text-zinc-400 text-xs font-semibold mr-1 shrink-0 bg-zinc-900 px-2 py-0.5 rounded-md">
                                למנה
                              </span>
                            </div>

                            <div className="w-24 text-left flex items-center justify-start font-mono text-sm shrink-0">
                              <span className="text-amber-500/70 text-xs ml-1">₪</span>
                              <span className="font-bold text-amber-500">{rowCost.toFixed(2)}</span>
                            </div>

                            <button
                              type="button"
                              onClick={() => removeComponentItem(idx)}
                              disabled={formSubmitting}
                              className="p-2 hover:bg-red-500/10 text-zinc-400 hover:text-red-400 rounded-lg transition-all shrink-0 cursor-pointer text-center flex items-center justify-center self-end sm:self-auto disabled:opacity-50"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )
              })()}
            </form>

            {/* Modal Footer (Cost Calculator) */}
            <div className="bg-zinc-950 border-t border-zinc-900 p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 shrink-0">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-amber-500/10 flex items-center justify-center border border-amber-500/20 shrink-0">
                  <Sparkles className="h-5 w-5 text-amber-400" />
                </div>
                <div className="text-right">
                  <span className="block text-xxs font-bold text-zinc-400 uppercase tracking-wider">עלות כוללת למנה בודדת</span>
                  <span className="text-2xl font-black text-amber-400">₪{calculateCurrentFormCost().toFixed(2)}</span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-5 py-3 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 font-semibold rounded-xl text-xs transition-all cursor-pointer"
                >
                  ביטול
                </button>
                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={formSubmitting}
                  className="inline-flex items-center justify-center gap-1.5 px-6 py-3 bg-gradient-to-r from-yellow-600 via-amber-500 to-yellow-600 hover:from-yellow-500 hover:via-amber-600 hover:to-yellow-500 text-pure-white font-bold rounded-xl text-xs shadow-lg shadow-amber-500/10 transition-all cursor-pointer disabled:opacity-50"
                >
                  {formSubmitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Plus className="h-4 w-4" />
                  )}
                  <span>{modalMode === 'create' ? 'שמור מתכון' : 'שמור שינויים'}</span>
                </button>
              </div>
            </div>

          </div>
        </div>
      )}
      <CustomDialogs />
      {loading && dishes.length > 0 && (
        <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-zinc-950/85 border border-zinc-900 rounded-2xl p-6 flex flex-col items-center shadow-2xl">
            <Loader2 className="h-10 w-10 text-amber-500 animate-spin mb-4" />
            <p className="text-zinc-200 text-sm font-bold">מעבד בקשה, אנא המתן...</p>
          </div>
        </div>
      )}
    </div>
  )
}
