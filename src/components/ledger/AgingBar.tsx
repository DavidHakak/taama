import Money from "@/components/ledger/Money";
import { formatMoney } from "@/utils/money";
import {
  agingKeyForDays,
  type AgingBuckets,
  type AgingKey,
} from "@/utils/ledger";

// טווחי הגיול בסדר החומרה. מה שעוד לא הגיע מועדו באפור ניטרלי, והאיחור הוא סולם אדום אחד
// שמתחזק עם הוותק: ורוד עמום ב-1–30, ועד אדום חי וצועק ב-90+. בכל שלב הבהירות יורדת והרוויה עולה
// (נבדק מול רקע zinc-950 בבודק הפלטות של dataviz: גוון אחד, בהירות מונוטונית, פער ≥ 0.06 בין שלבים).
// כל צבעי האיחור קריאים גם כטקסט על הרקע הכהה (ניגודיות ≥ 4.9:1), ולכן אותם צבעים משמשים גם בטבלאות.
export const AGING_PARTS: {
  key: AgingKey;
  label: string;
  short: string;
  color: string;
}[] = [
  {
    key: "notDue",
    label: "עוד לא הגיע מועד",
    short: "עוד לא הגיע מועד",
    color: "#71717a",
  },
  { key: "d1_30", label: "1–30 ימי איחור", short: "1–30", color: "#f7b7bc" },
  { key: "d31_60", label: "31–60", short: "31–60", color: "#fa8f90" },
  { key: "d61_90", label: "61–90", short: "61–90", color: "#fd625e" },
  { key: "d90p", label: "90+", short: "90+", color: "#fc0f0d" },
];

export const AGING_COLOR = Object.fromEntries(
  AGING_PARTS.map((p) => [p.key, p.color]),
) as Record<AgingKey, string>;

/** צבע האיחור לפי ימי האיחור, או undefined כשאין איחור */
export function overdueColor(daysOverdue: number): string | undefined {
  return daysOverdue > 0
    ? AGING_COLOR[agingKeyForDays(daysOverdue)]
    : undefined;
}

/** נקודת צבע של טווח גיול, לכותרות ולמקראות */
export function AgingDot({ k }: { k: AgingKey }) {
  return (
    <span
      className="h-2 w-2 rounded-full shrink-0"
      style={{ backgroundColor: AGING_COLOR[k] }}
    />
  );
}

/** פס מפולח דק של היתרה הפתוחה לפי ותק האיחור, עם מקרא שמפרט כל חלק */
export default function AgingBar({ aging }: { aging: AgingBuckets }) {
  const total = AGING_PARTS.reduce((sum, p) => sum + aging[p.key], 0);
  if (total <= 0) return null;
  const parts = AGING_PARTS.filter((p) => aging[p.key] > 0);

  return (
    <div className="space-y-2.5">
      <div
        role="img"
        aria-label={`ניהול היתרה הפתוחה: ${parts.map((p) => `${p.label} ${formatMoney(aging[p.key])}`).join(", ")}`}
        className="flex h-2 w-full gap-[2px]"
      >
        {parts.map((p) => {
          const share = Math.round((aging[p.key] / total) * 100);
          return (
            <div
              key={p.key}
              title={`${p.label}: ${formatMoney(aging[p.key])} (${share}%)`}
              className="h-full rounded-full min-w-[6px]"
              style={{
                width: `${(aging[p.key] / total) * 100}%`,
                backgroundColor: p.color,
              }}
            />
          );
        })}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1.5">
        {parts.map((p) => (
          <span
            key={p.key}
            className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-zinc-400"
          >
            <AgingDot k={p.key} />
            {p.label}
            <Money value={aging[p.key]} whole className="text-zinc-200" />
          </span>
        ))}
      </div>
    </div>
  );
}
