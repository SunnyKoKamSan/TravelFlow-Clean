import { useMemo, useState, type KeyboardEvent, type ReactNode, type SyntheticEvent } from 'react';
import { cn } from '@/lib/utils';

export interface AccordionItemData {
  id: number;
  title: string;
  imageUrl: string;
}

interface AccordionItemProps {
  item: AccordionItemData;
  isActive: boolean;
  onActivate: () => void;
}

const defaultTravelItems: AccordionItemData[] = [
  {
    id: 1,
    title: 'AI Trip Builder',
    imageUrl: 'https://images.unsplash.com/photo-1526772662000-3f88f10405ff?q=80&w=2000&auto=format&fit=crop',
  },
  {
    id: 2,
    title: 'Route & Map Tracking',
    imageUrl: 'https://images.unsplash.com/photo-1469474968028-56623f02e42e?q=80&w=2000&auto=format&fit=crop',
  },
  {
    id: 3,
    title: 'Expense Splitting',
    imageUrl: 'https://images.unsplash.com/photo-1554224154-22dec7ec8818?q=80&w=2000&auto=format&fit=crop',
  },
  {
    id: 4,
    title: 'Travel Translation',
    imageUrl: 'https://images.unsplash.com/photo-1502920514313-52581002a659?q=80&w=2000&auto=format&fit=crop',
  },
  {
    id: 5,
    title: 'Cloud Sync Everywhere',
    imageUrl: 'https://images.unsplash.com/photo-1488085061387-422e29b40080?q=80&w=2000&auto=format&fit=crop',
  },
];

function AccordionItem({ item, isActive, onActivate }: AccordionItemProps) {
  const handleImageError = (event: SyntheticEvent<HTMLImageElement>) => {
    const target = event.currentTarget;
    target.onerror = null;
    target.src = 'https://placehold.co/640x900/2b2824/ffffff?text=TravelFlow';
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onActivate();
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      aria-expanded={isActive}
      aria-label={item.title}
      onMouseEnter={onActivate}
      onFocus={onActivate}
      onKeyDown={onKeyDown}
      className={cn(
        'relative h-[320px] sm:h-[380px] md:h-[420px] lg:h-[440px] xl:h-[460px] shrink-0 overflow-hidden rounded-2xl border border-white/60',
        'cursor-pointer transition-all duration-700 ease-in-out',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-700 focus-visible:ring-offset-2',
        isActive
          ? 'w-[220px] sm:w-[260px] md:w-[300px] lg:w-[280px] xl:w-[320px] 2xl:w-[360px]'
          : 'w-[48px] sm:w-[54px] md:w-[58px] lg:w-[52px] xl:w-[60px] 2xl:w-[66px]'
      )}
    >
      <img
        src={item.imageUrl}
        alt={item.title}
        className="absolute inset-0 h-full w-full object-cover"
        onError={handleImageError}
      />
      <div className="absolute inset-0 bg-gradient-to-b from-black/20 via-black/35 to-black/65" />

      <span
        className={cn(
          'absolute whitespace-nowrap text-white font-semibold tracking-wide transition-all duration-300',
          isActive
            ? 'left-6 bottom-6 text-base sm:text-lg rotate-0'
            : 'left-1/2 -translate-x-1/2 bottom-14 rotate-90 origin-center text-sm sm:text-base'
        )}
      >
        {item.title}
      </span>
    </div>
  );
}

export interface LandingAccordionItemProps {
  items?: AccordionItemData[];
  title?: string;
  description?: string;
  ctaText?: string;
  ctaHref?: string;
  defaultActiveIndex?: number;
  actions?: ReactNode;
}

export function LandingAccordionItem({
  items = defaultTravelItems,
  title = 'Travel planning that moves as fast as your ideas',
  description = 'Build complete trips with AI, map every location, and keep budgets in sync with your travel group.',
  ctaText = 'Start Planning',
  ctaHref = '#',
  defaultActiveIndex = 2,
  actions,
}: LandingAccordionItemProps) {
  const safeItems = items.length > 0 ? items : defaultTravelItems;
  const initialIndex = useMemo(
    () => Math.min(Math.max(defaultActiveIndex, 0), safeItems.length - 1),
    [defaultActiveIndex, safeItems.length]
  );

  const [activeIndex, setActiveIndex] = useState(initialIndex);

  return (
    <section className="relative isolate w-full overflow-hidden rounded-[34px] border border-white/70 bg-gradient-to-br from-[#efe3cf] via-[#f9efde] to-[#f3e8d4] p-5 shadow-[0_35px_90px_-35px_rgba(84,56,18,0.45)] sm:p-8">
      <div className="pointer-events-none absolute -top-20 -left-20 h-72 w-72 rounded-full bg-white/55 blur-3xl" />
      <div className="pointer-events-none absolute -right-24 -bottom-24 h-80 w-80 rounded-full bg-amber-200/30 blur-3xl" />

      <div className="relative grid items-center gap-10 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] xl:grid-cols-[minmax(0,0.86fr)_minmax(0,1.14fr)]">
        <div className="text-center lg:text-left" style={{ fontFamily: "'Plus Jakarta Sans', 'Quicksand', sans-serif" }}>
          <p className="inline-flex items-center rounded-full border border-stone-800/15 bg-white/75 px-4 py-1 text-xs font-bold uppercase tracking-[0.25em] text-stone-600">
            TravelFlow
          </p>
          <h1 className="mt-4 text-4xl font-bold leading-tight tracking-tight text-stone-900 sm:text-5xl lg:text-6xl">
            {title}
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-base leading-relaxed text-stone-600 sm:text-lg lg:mx-0">
            {description}
          </p>

          {actions ? (
            actions
          ) : (
            <div className="mt-8">
              <a
                href={ctaHref}
                className="inline-flex items-center justify-center rounded-xl bg-stone-900 px-7 py-3 text-sm font-semibold text-white transition-colors hover:bg-stone-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-700 focus-visible:ring-offset-2"
              >
                {ctaText}
              </a>
            </div>
          )}
        </div>

        <div className="w-full min-w-0">
          <div
            role="group"
            aria-label="TravelFlow feature showcase"
            className="flex items-center justify-start gap-3 overflow-x-auto p-2 hide-scrollbar"
          >
            {safeItems.map((item, index) => (
              <AccordionItem
                key={item.id}
                item={item}
                isActive={index === activeIndex}
                onActivate={() => setActiveIndex(index)}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
