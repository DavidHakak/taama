import { Check, Loader2 } from 'lucide-react'
import {
  componentServings,
  dishCostForPortions,
  isCompositeDish,
  ownRecipeCost,
  prepLineNote,
  type PrepLine,
  type RecipeDish,
} from '@/utils/costing'

/** Sub-dishes nested inside a sub-dish: their cost is already in the row above, so only servings. */
function NestedComponents({ dish, servings }: { dish: RecipeDish; servings: number }) {
  return (
    <ul className="mt-1.5 pr-3 border-r border-zinc-800 space-y-1">
      {dish.dish_components?.map((dc) => {
        if (!dc.component) return null
        const count = componentServings(servings, dc.quantity)
        return (
          <li key={dc.component.id ?? dc.component.name}>
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="text-zinc-400 min-w-0">{dc.component.name}</span>
              <span className="font-mono text-zinc-400 shrink-0">{count} מנות</span>
            </div>
            {isCompositeDish(dc.component) && <NestedComponents dish={dc.component} servings={count} />}
          </li>
        )
      })}
    </ul>
  )
}

/** What a composite on the order is made of: one row per sub-dish, adding up to the dish's total. */
export function CompositeBreakdown({ dish, servings }: { dish: RecipeDish; servings: number }) {
  const ownIngredients = (dish.dish_ingredients || []).flatMap((di) => di.ingredients?.name ?? [])

  return (
    <div className="mr-4 pr-3 border-r-2 border-amber-500/20 space-y-1.5">
      <p className="text-xs font-bold text-zinc-400 px-1">תכולת המנה וכמה להכין מכל אחד</p>
      {dish.dish_components?.map((dc) => {
        if (!dc.component) return null
        const count = componentServings(servings, dc.quantity)
        return (
          <div
            key={dc.component.id ?? dc.component.name}
            className="px-3.5 py-2.5 bg-zinc-900/30 border border-zinc-800/50 rounded-xl"
          >
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-bold text-zinc-200 min-w-0">{dc.component.name}</span>
              <span className="font-mono text-sm shrink-0">
                <span className="text-amber-500/70 text-xs ml-1">₪</span>
                <span className="font-bold text-amber-500">{dishCostForPortions(dc.component, count).toFixed(2)}</span>
                <span className="text-zinc-400 text-xs mr-1">({count} מנות)</span>
              </span>
            </div>
            {isCompositeDish(dc.component) && <NestedComponents dish={dc.component} servings={count} />}
          </div>
        )
      })}
      {ownIngredients.length > 0 && (
        <div className="flex items-center justify-between gap-3 px-3.5 py-2 text-xs">
          <span className="text-zinc-400 min-w-0">על המנה עצמה: {ownIngredients.join(' · ')}</span>
          <span className="font-mono text-amber-500/80 shrink-0">₪{(ownRecipeCost(dish) * servings).toFixed(2)}</span>
        </div>
      )}
    </div>
  )
}

/** One dish to make in the order's prep tracking, with a saved-as-you-click checkbox. */
export function PrepLineRow({
  line,
  isPrepared,
  isSaving,
  disabled,
  onToggle,
}: {
  line: PrepLine
  isPrepared: boolean
  isSaving: boolean
  disabled: boolean
  onToggle: () => void
}) {
  const note = prepLineNote(line)

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onToggle}
      className={`w-full flex items-center gap-3 p-3 rounded-xl border text-right transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
        isPrepared
          ? 'bg-emerald-500/5 border-emerald-500/20 hover:bg-emerald-500/10'
          : 'bg-zinc-900/30 border-zinc-800/50 hover:bg-zinc-900/50'
      }`}
    >
      <span
        className={`h-5 w-5 shrink-0 rounded-md border flex items-center justify-center transition-all ${
          isPrepared ? 'bg-emerald-500 border-emerald-500' : 'bg-black border-zinc-700'
        }`}
      >
        {isSaving ? (
          <Loader2 className="h-3 w-3 animate-spin text-white" />
        ) : (
          isPrepared && <Check className="h-3.5 w-3.5 text-white" />
        )}
      </span>
      <span className="flex-1 min-w-0">
        <span className={`block text-sm font-bold ${isPrepared ? 'text-emerald-300 line-through decoration-emerald-500/40' : 'text-zinc-200'}`}>
          {line.name}
        </span>
        {note && <span className="block text-[11px] text-zinc-500 mt-0.5 leading-relaxed">{note}</span>}
      </span>
      <span className="text-xs font-mono font-bold text-zinc-300 shrink-0">{line.servings} מנות</span>
      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md shrink-0 ${isPrepared ? 'text-emerald-400 bg-emerald-500/10' : 'text-zinc-500 bg-zinc-900'}`}>
        {isPrepared ? 'הוכן' : 'נשאר'}
      </span>
    </button>
  )
}
