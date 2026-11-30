import type { PackageCardView } from '../ai.types.js';
import { formatVnd } from '../time.js';

type PublicPackage = {
  id: string;
  slug: string;
  name: string;
  summary: string | null;
  priceVnd: number;
  durationMinutes: number;
  deliveredPhotoCount: number;
  editedPhotoCount: number;
  deliveryDays: number;
  styleTags: string[];
  coverImageUrl: string | null;
  category: { slug: string; name: string };
  addOns?: { id: string; name: string; priceVnd: number }[];
};

/**
 * Public view of a package for the model and the widget. `depositPercent`
 * is left out on purpose: new bookings take no deposit
 * (docs/payment-after-shoot.md).
 */
export function packageCard(item: PublicPackage): PackageCardView {
  return {
    id: item.id,
    slug: item.slug,
    name: item.name,
    category: { slug: item.category.slug, name: item.category.name },
    summary: item.summary,
    priceVnd: item.priceVnd,
    priceLabel: formatVnd(item.priceVnd),
    durationMinutes: item.durationMinutes,
    deliveredPhotoCount: item.deliveredPhotoCount,
    editedPhotoCount: item.editedPhotoCount,
    deliveryDays: item.deliveryDays,
    styleTags: item.styleTags,
    coverImageUrl: item.coverImageUrl,
    url: `/services/${item.slug}`,
    addOns: (item.addOns ?? []).map((addOn) => ({
      id: addOn.id,
      name: addOn.name,
      priceVnd: addOn.priceVnd,
      priceLabel: formatVnd(addOn.priceVnd),
    })),
  };
}

/** Keeps model-facing text short so a long description cannot flood the context. */
export function clip(value: string | null | undefined, max: number) {
  if (!value) return null;
  const text = value.replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
